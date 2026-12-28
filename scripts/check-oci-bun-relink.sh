#!/usr/bin/env bash
set -euo pipefail

revision=a7733435cf40429e3b35c36072769df2052b80f1
base_image=oven/bun@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b
desk_commit=193f50479af8f2a777455dbed24d5f7c71099131
project=$(git rev-parse --show-toplevel)
work=$(mktemp -d "${RUNNER_TEMP:?}/desk-bun-relink.XXXXXX")
toolchain=${DESK_TOOLCHAIN_IMAGE:?}
source_archive=${DESK_BUN_SOURCE_ARCHIVE:?}
marked=${DESK_MARKED_WEBKIT_OUTPUT:?}
marked_hash=${DESK_MARKED_WEBKIT_SHA256:?}
tested_image=desk-bun-relink-probe:main

printf 'f9815b6fbf8459d39936cf42cfd1f632b0e90eb5cd56af7437cac4b540bb6cf8  %s\n' \
  "$source_archive" | sha256sum --check
printf '%s  %s/lib/libJavaScriptCore.a\n' "$marked_hash" "$marked" | sha256sum --check
tar -xzf "$source_archive" -C "$work"
python3 "$project/scripts/stage-oci-bun-prefetch.py" "$marked" "$work/prefetch" > "$work/prefetch.json"
cat "$work/prefetch.json"
df -h "$work"

docker run --rm --platform linux/amd64 --cpus=3 --memory=13g \
  --mount "type=bind,source=$work,target=/work" \
  --workdir "/work/bun-$revision" \
  --env "BUILDKITE_COMMIT=$revision" --env CARGO_BUILD_JOBS=2 \
  --env BUN_BUILD_PREFETCH_DIR=/work/prefetch \
  "$toolchain" node scripts/build.ts --profile=ci-build --os=linux --arch=x64 --abi=musl \
  --baseline=on --canary=off --buildkite=off --buildDir=/work/out -j2

test -x "$work/out/bun"
linked_library=$(find "$work/bun-$revision" "$work/out" -type f -name libJavaScriptCore.a -print)
test -n "$linked_library"
test "$(printf '%s\n' "$linked_library" | wc -l)" -eq 1
printf '%s  %s\n' "$marked_hash" "$linked_library" | sha256sum --check
grep -Fq 'libJavaScriptCore.a' "$work/out/build.ninja"
sha256sum "$work/out/bun" "$work/out/bun-profile.linker-map"

probe=$project/scripts/oci-bun-native-probe.mjs
docker run --rm --platform linux/amd64 --network=none --read-only --memory=256m \
  --mount "type=bind,source=$probe,target=/tmp/desk-bun-probe.mjs,readonly" \
  --entrypoint bun "$base_image" /tmp/desk-bun-probe.mjs
docker run --rm --platform linux/amd64 --network=none --read-only --memory=256m \
  --mount "type=bind,source=$work/out/bun,target=/tmp/desk-bun,readonly" \
  --mount "type=bind,source=$probe,target=/tmp/desk-bun-probe.mjs,readonly" \
  --entrypoint /tmp/desk-bun "$base_image" /tmp/desk-bun-probe.mjs --replacement

git -C "$project" archive --format=tar "$desk_commit" | docker build --platform linux/amd64 \
  --build-arg "DESK_BUILD_COMMIT=$desk_commit" \
  --build-arg "DESK_SOURCE_URL=https://github.com/Vemoro/desk/tree/$desk_commit" \
  --tag desk-bun-relink-probe:original -
mkdir "$work/desk-image"
cp "$work/out/bun" "$work/desk-image/bun"
printf 'FROM desk-bun-relink-probe:original\nCOPY --chmod=755 bun /usr/local/bin/bun\n' \
  > "$work/desk-image/Dockerfile"
docker build --platform linux/amd64 --tag "$tested_image" "$work/desk-image"
runtime_hash=$(docker run --rm --network=none --read-only --entrypoint sha256sum "$tested_image" /usr/local/bin/bun)
test "${runtime_hash%% *}" = "$(sha256sum "$work/out/bun" | cut -d ' ' -f1)"

git -C "$project" worktree add --detach "$work/desk-runtime" "$desk_commit"
printf 'runtime_image=%s\nruntime_worktree=%s\n' "$tested_image" "$work/desk-runtime" >> "${GITHUB_OUTPUT:?}"
