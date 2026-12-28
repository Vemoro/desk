#!/usr/bin/env bash
set -euo pipefail

revision=d6375c72affe0f70222cdcb45012b10f0bf3a9d5
root_tree=26b64acb953715409b4b484443baec30789eee75
reflect_blob=5c1fbe7a59663d0406c0faf8ea1b9799bbd00186
variant=bun-webkit-linux-amd64-musl-lto
runtime=oven/bun@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b
project=$(git rev-parse --show-toplevel)
work=$(mktemp -d "${RUNNER_TEMP:?}/desk-webkit-native.XXXXXX")
source_dir=$work/WebKit
patch=$project/scripts/oci-webkit-test-marker.patch

printf 'Runner storage before checkout\n'
df -h "$work"
free -h
printf 'ab389ff94c8000a1d80f86a6099f22603947cd12e5491965faacd004238b59f8  %s\n' "$patch" | sha256sum --check

git clone --filter=blob:none --single-branch --depth=1 --no-checkout \
  --branch "autobuild-$revision" https://github.com/oven-sh/WebKit.git "$source_dir"
git -C "$source_dir" sparse-checkout set --no-cone '/*' '!LayoutTests/' '!JSTests/' \
  '!PerformanceTests/' '!Websites/' '!ManualTests/' '!WebDriverTests/'
git -C "$source_dir" checkout --detach "$revision"
test "$(git -C "$source_dir" rev-parse HEAD)" = "$revision"
test "$(git -C "$source_dir" rev-parse 'HEAD^{tree}')" = "$root_tree"
reflect=Source/JavaScriptCore/runtime/ReflectObject.cpp
test "$(git -C "$source_dir" hash-object "$reflect")" = "$reflect_blob"
git -C "$source_dir" apply --unidiff-zero --check "$patch"
git -C "$source_dir" apply --unidiff-zero "$patch"
git -C "$source_dir" diff --check
test "$(git -C "$source_dir" diff --name-only)" = "$reflect"
printf 'Marked JavaScriptCore blob: %s\n' "$(git -C "$source_dir" hash-object "$reflect")"

# LLVM 23 links libxml2.so.16. Alpine 3.23 provides libxml2.so.2, so the
# matching runtime, development files, and tools must come from edge together.
# Alpine 3.24 still carries the static GCC 15.2 runtime that the Alpine 3.23
# cross sysroot expects. Edge has since moved to GCC 16.2.
toolchain=Dockerfile.musl
test "$(git -C "$source_dir" hash-object "$toolchain")" = c97f9f89c2022bbda24d7c9dafd46b4bfc3284c3
sed -i \
  -e '/^RUN apk update$/i RUN echo "@gcc15 https://dl-cdn.alpinelinux.org/alpine/v3.24/main" >> /etc/apk/repositories' \
  -e 's/ zlib-dev libxml2 libxml2-dev$/ zlib-dev libxml2@edge libxml2-dev@edge libxml2-utils@edge libgcc-static@gcc15=15.2.0-r5/' \
  "$source_dir/$toolchain"
test "$(git -C "$source_dir" diff --numstat -- "$toolchain")" = $'2\t1\tDockerfile.musl'
git -C "$source_dir" diff --check
git -C "$source_dir" diff -- "$toolchain"

original=$work/original.tar.gz
curl --proto '=https' --fail --silent --show-error --location --retry 2 \
  "https://github.com/oven-sh/WebKit/releases/download/autobuild-$revision/$variant.tar.gz" --output "$original"
printf '5715395309fef5b6d28dd50cc3f0f6c76146fcb40df47c6710bcec33c689096d  %s\n' "$original" | sha256sum --check
mkdir "$work/original"
tar -xzf "$original" -C "$work/original" bun-webkit/bin/jsc
original_library_hash=$(tar -xOzf "$original" bun-webkit/lib/libJavaScriptCore.a | sha256sum | cut -d ' ' -f1)

printf 'Runner storage before WebKit build\n'
df -h "$work"
if ! (cd "$source_dir" && node .github/scripts/lanes.mjs build "$variant" --output "$work/marked"); then
  df -h "$work"
  free -h
  exit 1
fi
test -x "$work/marked/bin/jsc"
marked_library_hash=$(sha256sum "$work/marked/lib/libJavaScriptCore.a" | cut -d ' ' -f1)
test "$marked_library_hash" != "$original_library_hash"
printf 'Original JavaScriptCore library SHA-256: %s\n' "$original_library_hash"
printf 'Marked JavaScriptCore library SHA-256: %s\n' "$marked_library_hash"

probe='try { Reflect.getOwnPropertyDescriptor(null,"x"); } catch (e) { print(e.name + ": " + e.message); } print(new Intl.DateTimeFormat("de-DE",{timeZone:"UTC",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date("2030-01-02T03:04:05Z")));'
run_jsc() {
  docker run --rm --network=none --read-only --cpus=1 --memory=256m --pids-limit=64 \
    --platform linux/amd64 --mount "type=bind,source=$1,target=/tmp/desk-jsc,readonly" \
    --entrypoint /tmp/desk-jsc "$runtime" -e "$probe"
}
original_output=$(run_jsc "$work/original/bun-webkit/bin/jsc")
marked_output=$(run_jsc "$work/marked/bin/jsc")
expected='TypeError: Reflect.getOwnPropertyDescriptor requires the first argument be an object'
test "$original_output" = "$expected"$'\n02.01.2030'
test "$marked_output" = "$expected [desk-relink-probe]"$'\n02.01.2030'
printf 'Native JSC control:\n%s\nNative marked JSC:\n%s\n' "$original_output" "$marked_output"
printf 'Runner storage after WebKit build\n'
df -h "$work"

if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'marked_output=%s\nmarked_library_hash=%s\n' "$work/marked" "$marked_library_hash" >> "$GITHUB_OUTPUT"
fi
