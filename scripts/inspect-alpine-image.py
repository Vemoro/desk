"""List Alpine package database revisions from an OCI Docker image archive."""

import argparse
import gzip
import hashlib
import io
import json
import re
import tarfile
from pathlib import Path, PurePosixPath


APK_DATABASES = {"lib/apk/db/installed", "usr/lib/apk/db/installed", "var/lib/apk/db/installed"}
GZIP_LAYERS = {
    "application/vnd.oci.image.layer.v1.tar+gzip",
    "application/vnd.docker.image.rootfs.diff.tar.gzip",
}
TAR_LAYERS = {
    "application/vnd.oci.image.layer.v1.tar",
    "application/vnd.docker.image.rootfs.diff.tar",
}
PACKAGE_FIELDS = {
    "name": "P", "version": "V", "source": "o", "license": "L", "aports_commit": "c",
}


def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def read_file(archive, member):
    info = archive.getmember(member) if isinstance(member, str) else member
    if not info.isfile():
        raise ValueError(f"Expected a regular file in the OCI archive: {info.name}")
    with archive.extractfile(info) as stream:
        return stream.read()


def read_blob(archive, descriptor):
    expected = descriptor["digest"]
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", expected):
        raise ValueError(f"Unsupported OCI digest: {expected}")
    data = read_file(archive, "blobs/" + expected.replace(":", "/"))
    if len(data) != descriptor["size"] or digest(data) != expected:
        raise ValueError(f"Blob does not match its OCI descriptor: {expected}")
    return data


def package_index(data):
    packages = []
    for record in data.decode().split("\n\n"):
        fields = dict(line.split(":", 1) for line in record.splitlines() if ":" in line)
        if not record.strip():
            continue
        missing = [letter for letter in PACKAGE_FIELDS.values() if not fields.get(letter)]
        if missing:
            raise ValueError(f"Incomplete APK record for {fields.get('P', '(unnamed)')}: {', '.join(missing)}")
        packages.append({name: fields[letter] for name, letter in PACKAGE_FIELDS.items()})
    return sorted(packages, key=lambda package: package["name"])


def inspect_layers(archive, manifest, config):
    snapshots = []
    extra_packages = []
    for number, (layer, diff_id) in enumerate(
        zip(manifest["layers"], config["rootfs"]["diff_ids"], strict=True), start=1,
    ):
        data = read_blob(archive, layer)
        media_type = layer["mediaType"]
        if media_type in GZIP_LAYERS:
            data = gzip.decompress(data)
        elif media_type not in TAR_LAYERS:
            raise ValueError(f"Unsupported media type for layer {number}: {media_type}")
        if digest(data) != diff_id:
            raise ValueError(f"Uncompressed layer {number} does not match its diff ID")
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as layer_archive:
            for member in layer_archive:
                path = str(PurePosixPath(member.name)).lstrip("/")
                if member.isfile() and path in APK_DATABASES:
                    database = read_file(layer_archive, member)
                    snapshots.append({"layer": number, "path": path, "digest": digest(database),
                                      "packages": package_index(database)})
                if member.isfile() and path.endswith(".apk"):
                    extra_packages.append({"layer": number, "path": path})
    if not snapshots or any(not item["packages"] for item in snapshots):
        raise ValueError("Expected non-empty APK database snapshots in Alpine image layers")
    return snapshots, extra_packages


def inspect_image(archive, architecture):
    roots = json.loads(read_file(archive, "index.json"))["manifests"]
    if len(roots) != 1:
        raise ValueError("Export exactly one image for the inventory")
    [root] = roots
    descriptor = json.loads(read_blob(archive, root))
    platform = {"os": "linux", "architecture": architecture}
    if "manifests" in descriptor:
        matches = [
            item for item in descriptor["manifests"]
            if all(item.get("platform", {}).get(key) == value for key, value in platform.items())
        ]
        if len(matches) != 1:
            raise ValueError(f"Expected exactly one platform manifest for linux/{architecture}")
        [selected] = matches
        manifest = json.loads(read_blob(archive, selected))
    else:
        selected, manifest = root, descriptor
    config = json.loads(read_blob(archive, manifest["config"]))
    if any(config[key] != value for key, value in platform.items()):
        raise ValueError(f"Image configuration does not match requested platform: {platform}")
    snapshots, extra_packages = inspect_layers(archive, manifest, config)
    return {
        "platform": platform, "root_digest": root["digest"], "manifest_digest": selected["digest"],
        "config_digest": manifest["config"]["digest"], "layer_count": len(manifest["layers"]),
        "apk_snapshots": snapshots, "additional_apk_files": extra_packages,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="OCI tar from docker image save with one exported image")
    parser.add_argument("--architecture", default="amd64", help="OCI architecture, default amd64")
    options = parser.parse_args()
    with options.archive.open("rb") as stream:
        checksum = "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest()
        stream.seek(0)
        with tarfile.open(fileobj=stream) as archive:
            report = inspect_image(archive, options.architecture)
    print(json.dumps({"archive_digest": checksum, **report}, indent=2))


if __name__ == "__main__":
    main()
