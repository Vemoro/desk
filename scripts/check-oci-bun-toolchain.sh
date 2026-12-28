#!/usr/bin/env bash
set -euo pipefail

revision=a7733435cf40429e3b35c36072769df2052b80f1
project=$(git rev-parse --show-toplevel)
work=$(mktemp -d "${RUNNER_TEMP:?}/desk-bun-toolchain.XXXXXX")
source_archive=$work/bun.tar.gz
source_dir=$work/bun-$revision
context=$work/toolchain
image=desk-bun-relink-toolchain:a7733435

curl --proto '=https' --fail --silent --show-error --location --retry 2 \
  "https://codeload.github.com/oven-sh/bun/tar.gz/$revision" --output "$source_archive"
printf 'f9815b6fbf8459d39936cf42cfd1f632b0e90eb5cd56af7437cac4b540bb6cf8  %s\n' \
  "$source_archive" | sha256sum --check
tar -xzf "$source_archive" -C "$work" \
  "bun-$revision/scripts/build/ci-images/spec.ts" "bun-$revision/scripts/agent.ts" \
  "bun-$revision/scripts/build/xmac.mjs" "bun-$revision/scripts/build/error.ts"
(cd "$source_dir" && node scripts/build/ci-images/spec.ts linux-x64-debian)
upstream=$source_dir/build/ci-images/linux-x64-debian/bootstrap.sh
mkdir "$context"
cp "$project/scripts/oci-bun-toolchain.Dockerfile" "$context/Dockerfile"

# Use upstream downloads and checksums, without provisioning runner services.
# The only Rust target needed here is the exact musl target being tested.
awk '
  BEGIN { print "set -eu" }
  /^# ---- / { include = $3 ~ /^(agent-account|nodejs|bun|bun-ninja|cmake|llvm|rust)$/ }
  !include { next }
  {
    sub(/http:\/\/archive\.ubuntu\.com/, "https://archive.ubuntu.com")
    if ($0 ~ /rustup-init.*--target /) sub(/--target [^[:space:]]+/, "--target x86_64-unknown-linux-musl")
    print
  }
' "$upstream" > "$context/bootstrap-selected.sh"
test "$(grep -c '^# ---- ' "$context/bootstrap-selected.sh")" -eq 7
sh -n "$context/bootstrap-selected.sh"
sha256sum "$context/bootstrap-selected.sh"
docker build --platform linux/amd64 --progress plain --tag "$image" "$context"

docker run --rm --platform linux/amd64 --network=none --read-only --tmpfs /tmp:exec \
  "$image" bash -euc '
    test "$(node --version)" = v26.12.1
    test "$(bun --version)" = 1.4.4
    clang++ --version | grep "clang version 23.1.1"
    rustup run nightly-2026-09-15 rustc --version
    rustup target list --installed | grep -Fx x86_64-unknown-linux-musl
    printf "#include <iostream>\nint main() { std::cout << 42; }\n" >/tmp/probe.cpp
    clang++ --target=x86_64-alpine-linux-musl --sysroot="$LINUX_MUSL_SYSROOT" \
      -fuse-ld=lld /tmp/probe.cpp -o /tmp/probe
    llvm-readelf -l /tmp/probe | grep -F /lib/ld-musl-x86_64.so.1
    test "$("$LINUX_MUSL_SYSROOT/lib/ld-musl-x86_64.so.1" \
      --library-path "$LINUX_MUSL_SYSROOT/usr/lib:$LINUX_MUSL_SYSROOT/lib" /tmp/probe)" = 42
    echo "Pinned toolchain linked and ran the x86-64 Musl control executable."
  '

if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'source_archive=%s\ntoolchain_image=%s\n' "$source_archive" "$image" >> "$GITHUB_OUTPUT"
fi
