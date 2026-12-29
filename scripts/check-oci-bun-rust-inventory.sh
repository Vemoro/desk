#!/usr/bin/env bash
set -euo pipefail

revision=a7733435cf40429e3b35c36072769df2052b80f1
project=$(git rev-parse --show-toplevel)
work=$(mktemp -d "${RUNNER_TEMP:?}/desk-bun-rust-inventory.XXXXXX")
source_archive=${DESK_BUN_SOURCE_ARCHIVE:?}
toolchain=${DESK_TOOLCHAIN_IMAGE:?}

printf 'f9815b6fbf8459d39936cf42cfd1f632b0e90eb5cd56af7437cac4b540bb6cf8  %s\n' \
  "$source_archive" | sha256sum --check
tar -xzf "$source_archive" -C "$work"

docker run --rm --platform linux/amd64 --cpus=3 --memory=13g \
  --mount "type=bind,source=$work,target=/work" \
  --mount "type=bind,source=$project/scripts/oci-bun-rust-inputs.mjs,target=/audit.mjs,readonly" \
  --workdir "/work/bun-$revision" \
  --env "BUILDKITE_COMMIT=$revision" --env CARGO_BUILD_JOBS=2 \
  "$toolchain" bash -euc '
    build_dir=build/desk-relink
    node scripts/build.ts --profile=ci-build --os=linux --arch=x64 --abi=musl \
      --baseline=on --canary=off --buildkite=off --buildDir="$build_dir" --configure-only
    ninja -C "$build_dir" build.ninja
    test ! -e "$build_dir/bun"
    ninja -C "$build_dir" -t query bun-profile >"$build_dir/link-query.txt"
    node /audit.mjs "$build_dir"
  '
