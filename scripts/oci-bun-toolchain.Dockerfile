FROM alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2 AS musl
RUN apk add --no-cache musl-dev libc-dev linux-headers g++ libstdc++-dev

FROM debian:13-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
  bash build-essential ca-certificates curl git golang libatomic1 libtool nasm perl pkg-config python3 ruby unzip xz-utils \
  && rm -rf /var/lib/apt/lists/*
COPY bootstrap-selected.sh /tmp/bootstrap-selected.sh
RUN sh /tmp/bootstrap-selected.sh && rm -f /tmp/bootstrap-selected.sh
COPY --from=musl / /opt/linux-sysroot-musl/
ENV PATH="/opt/llvm/bin:/opt/rust/bin:/opt/bun-ninja:${PATH}" \
  CARGO_HOME=/opt/rust RUSTUP_HOME=/opt/rust LINUX_MUSL_SYSROOT=/opt/linux-sysroot-musl
