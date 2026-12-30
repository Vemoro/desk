"""Verify the public OCI release of an already approved Desk candidate."""

import argparse
from dataclasses import dataclass
import hashlib
from http.client import HTTPException
from io import BytesIO
import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from zipfile import BadZipFile, ZipFile


GITHUB_API = "https://api.github.com/repos/Vemoro/desk"
DOWNLOAD_BASE = "https://github.com/Vemoro/desk/releases/download"
REGISTRY = "https://ghcr.io"
IMAGE = "vemoro/desk"
PLATFORM = "linux/amd64"
MANIFEST_TYPES = (
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
)
FILENAME = r"[A-Za-z0-9][A-Za-z0-9._-]*"
HEX_SHA256 = r"[a-f0-9]{64}"
SHA256 = f"sha256:{HEX_SHA256}"
METADATA_LIMIT = 1024 * 1024
INSTALLER_LIMIT = 8 * 1024 * 1024


@dataclass(frozen=True)
class Asset:
    name: str
    size: int
    digest: str
    url: str


def fetch(url, *, accept="*/*", token=None, first_byte=False):
    request = Request(url, headers={"User-Agent": "Desk-OCI-release-check", "Accept": accept})
    if token:
        request.add_unredirected_header("Authorization", f"Bearer {token}")
    if first_byte:
        request.add_header("Range", "bytes=0-0")
    try:
        return urlopen(request, timeout=60)
    except HTTPError as error:
        error.close()
        raise ValueError(f"{url.split('?')[0]} antwortet mit HTTP {error.code}.") from None
    except URLError as error:
        raise ValueError(f"{url.split('?')[0]} ist nicht erreichbar ({type(error.reason).__name__}).") from None


def read_payload(url, *, limit=METADATA_LIMIT, **options):
    with fetch(url, **options) as response:
        payload = response.read(limit + 1)
    if len(payload) > limit:
        raise ValueError("Das Prüfartefakt überschreitet die erwartete Höchstgröße.")
    return payload


def digest_of(payload):
    return "sha256:" + hashlib.sha256(payload).hexdigest()


def release_assets(tag, commit):
    release = json.loads(read_payload(f"{GITHUB_API}/releases/tags/{tag}"))
    if release["tag_name"] != tag or release["draft"] or not release["published_at"]:
        raise ValueError(f"{tag} ist kein öffentliches Release.")
    ref = quote(f"tags/{tag}", safe="")
    revision = json.loads(read_payload(f"{GITHUB_API}/commits/{ref}"))
    if revision["sha"] != commit:
        raise ValueError(f"Git-Tag {tag} zeigt nicht auf den freigegebenen Quellcommit.")
    assets = {asset["name"]: asset for asset in release["assets"]}
    if len(assets) != len(release["assets"]):
        raise ValueError("Das Release enthält mehrdeutige Anhangsnamen.")
    return assets


def public_asset(assets, tag, name):
    metadata = assets.get(name, {})
    url = f"{DOWNLOAD_BASE}/{tag}/{quote(name, safe='')}"
    size = metadata.get("size")
    digest = metadata.get("digest")
    if (metadata.get("state") != "uploaded" or metadata.get("browser_download_url") != url
            or type(size) is not int or size <= 0 or not re.fullmatch(SHA256, digest or "")):
        raise ValueError(f"Fehlende oder ungültige GitHub-Metadaten für {name}.")
    return Asset(name, size, digest, url)


def verified_payload(asset, limit):
    if asset.size > limit:
        raise ValueError(f"{asset.name} ist größer als der erwartete Dateityp.")
    payload = read_payload(asset.url, limit=asset.size)
    if len(payload) != asset.size or digest_of(payload) != asset.digest:
        raise ValueError(f"Download und GitHub-Metadaten für {asset.name} weichen ab.")
    return payload


def checksum_entries(payload):
    entries = {}
    for line in payload.decode("utf-8").splitlines():
        if not line:
            continue
        match = re.fullmatch(f"({HEX_SHA256}) [ *]({FILENAME})", line)
        if not match or match[2] in entries:
            raise ValueError("Die OCI-Prüfsummenliste enthält eine ungültige oder mehrdeutige Zeile.")
        entries[match[2]] = "sha256:" + match[1]
    return entries


def distribution_assets(distribution, checksums, published, tag, commit, image_digest):
    if (distribution["desk_revision"], distribution["platform"], distribution["platform_manifest"]) != (
        commit, PLATFORM, image_digest,
    ):
        raise ValueError("OCI-Auslieferungsübersicht und freigegebener Desk-Stand weichen ab.")

    assets = {}
    groups = {}
    for entry in distribution["download_assets"]:
        name = entry["asset_name"]
        if not re.fullmatch(FILENAME, name) or name in assets:
            raise ValueError("Die OCI-Auslieferungsübersicht enthält einen ungültigen oder doppelten Dateinamen.")
        public = public_asset(published, tag, name)
        if public.size != entry["bytes"] or public.digest != "sha256:" + entry["sha256"]:
            raise ValueError(f"OCI-Auslieferungsübersicht und GitHub-Metadaten für {name} weichen ab.")
        assets[name] = public
        groups.setdefault(entry["group"], []).append(name)

    if checksums != {name: asset.digest for name, asset in assets.items()}:
        raise ValueError("OCI-Prüfsummenliste und Auslieferungsübersicht stimmen nicht überein.")
    if any(len(groups.get(group, [])) != 1 for group in ("desk", "installer", "notices", "build-provenance")):
        raise ValueError("Die OCI-Auslieferungsübersicht braucht je ein Desk-Quellarchiv, Installer, Hinweise und Baunachweis.")
    if groups["desk"] != [f"desk-{tag[1:]}-{commit}.tar.gz"]:
        raise ValueError("Das Desk-Quellarchiv bezeichnet nicht den freigegebenen Commit.")
    return assets, assets[groups["installer"][0]]


def verify_installer(asset, image_digest):
    payload = verified_payload(asset, INSTALLER_LIMIT)
    with ZipFile(BytesIO(payload)) as archive:
        if archive.namelist().count("DESK_IMAGE_REFERENCE") != 1:
            raise ValueError("Der Installer braucht genau eine Datei DESK_IMAGE_REFERENCE.")
        with archive.open("DESK_IMAGE_REFERENCE") as reference:
            expected = f"ghcr.io/{IMAGE}@{image_digest}".encode("ascii")
            if reference.read(len(expected) + 2) not in (expected, expected + b"\n"):
                raise ValueError("Die Image-Referenz im Installer stimmt nicht mit dem freigegebenen Digest überein.")


def verify_registry(version, commit, image_digest):
    query = urlencode({"service": "ghcr.io", "scope": f"repository:{IMAGE}:pull"})
    token = json.loads(read_payload(f"{REGISTRY}/token?{query}"))["token"]
    base = f"{REGISTRY}/v2/{IMAGE}"
    for ref in (version, image_digest):
        manifest_data = read_payload(f"{base}/manifests/{ref}", accept=", ".join(MANIFEST_TYPES), token=token)
        if digest_of(manifest_data) != image_digest:
            raise ValueError(f"GHCR-Manifest für {ref} weicht vom freigegebenen Digest ab.")
    manifest = json.loads(manifest_data)
    if manifest["schemaVersion"] != 2 or manifest["mediaType"] not in MANIFEST_TYPES:
        raise ValueError("Der freigegebene Digest muss ein einzelnes Plattformmanifest bezeichnen.")
    descriptor = manifest["config"]
    config_digest = descriptor["digest"]
    if not re.fullmatch(SHA256, config_digest):
        raise ValueError("Das OCI-Manifest enthält keinen gültigen Config-Digest.")
    config_data = read_payload(f"{base}/blobs/{config_digest}", token=token)
    if digest_of(config_data) != config_digest or len(config_data) != descriptor["size"]:
        raise ValueError("Die aus GHCR geladene Image-Konfiguration weicht vom Manifest ab.")
    config = json.loads(config_data)
    labels = config["config"]["Labels"]
    if (config["os"], config["architecture"], labels["org.opencontainers.image.revision"],
            labels["org.opencontainers.image.version"]) != ("linux", "amd64", commit, version):
        raise ValueError("OCI-Plattform, Quellcommit oder Versionslabel weichen vom freigegebenen Stand ab.")


def verify_reachable(asset):
    with fetch(asset.url, first_byte=True) as response:
        if response.status == 206:
            size_ok = response.headers.get("Content-Range") == f"bytes 0-0/{asset.size}"
        else:
            size_ok = response.status == 200 and response.headers.get("Content-Length") == str(asset.size)
        if not size_ok or len(response.read(1)) != 1:
            raise ValueError(f"Der anonyme Download von {asset.name} liefert nicht die erwartete Größe.")


def verify_download(asset):
    with fetch(asset.url) as response:
        if response.status != 200:
            raise ValueError(f"{asset.name} wurde nicht vollständig angeboten.")
        sha256 = hashlib.sha256()
        size = 0
        while chunk := response.read(4 * 1024 * 1024):
            size += len(chunk)
            if size > asset.size:
                raise ValueError(f"{asset.name} überschreitet die freigegebene Größe.")
            sha256.update(chunk)
    if size != asset.size or "sha256:" + sha256.hexdigest() != asset.digest:
        raise ValueError(f"Die übertragenen Bytes für {asset.name} weichen von Größe oder SHA-256 ab.")


def verify_release(args):
    tag = "v" + args.version
    published = release_assets(tag, args.commit)
    overview = public_asset(published, tag, args.distribution)
    if overview.digest != "sha256:" + args.distribution_sha256:
        raise ValueError("Die veröffentlichte Prüfsumme der OCI-Auslieferungsübersicht weicht von der Freigabe ab.")
    list_asset = public_asset(published, tag, args.checksums)
    distribution = json.loads(verified_payload(overview, METADATA_LIMIT))
    checksums = checksum_entries(verified_payload(list_asset, METADATA_LIMIT))
    assets, installer = distribution_assets(distribution, checksums, published, tag, args.commit, args.digest)
    source_checksum_asset = public_asset(published, tag, "SHA256SUMS")
    source_checksums = checksum_entries(verified_payload(source_checksum_asset, METADATA_LIMIT))
    source_name = f"desk-{args.version}-{args.commit}.tar.gz"
    if source_checksums.get(source_name) != assets[source_name].digest:
        raise ValueError("Die Quell-SHA256SUMS stimmt für das Desk-Archiv nicht mit der OCI-Übersicht überein.")
    verify_registry(args.version, args.commit, args.digest)
    verify_installer(installer, args.digest)
    for asset in assets.values():
        if asset == installer:
            continue
        try:
            if args.full:
                print(f"{asset.name}: Übertragung wird geprüft.", flush=True)
                verify_download(asset)
                print(f"{asset.name}: Download und SHA-256 geprüft.", flush=True)
            else:
                verify_reachable(asset)
        except (OSError, HTTPException) as error:
            raise ValueError(f"Download von {asset.name} unterbrochen ({type(error).__name__}).") from None
    print(f"{tag}: Git-Tag, OCI-Tag und -Digest, {PLATFORM}, Image-Konfiguration und Installer geprüft.")
    if args.full:
        print(f"{len(assets)} öffentliche Anhänge vollständig heruntergeladen und SHA-256 geprüft.")
    else:
        print(f"{len(assets)} öffentliche Anhänge erreichbar. Größen und SHA-256 mit GitHub-Metadaten abgeglichen.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True, help="Freigegebene vierteilige Desk-Version ohne v")
    parser.add_argument("--commit", required=True, help="Freigegebener vollständiger Desk-Quellcommit")
    parser.add_argument("--digest", required=True, help="Freigegebener Plattformmanifestdigest (sha256:...)")
    parser.add_argument("--distribution", required=True, help="Name der veröffentlichten OCI-Auslieferungsübersicht")
    parser.add_argument("--distribution-sha256", required=True, help="Freigegebene SHA-256 der OCI-Auslieferungsübersicht")
    parser.add_argument("--checksums", required=True, help="Name der veröffentlichten OCI-Prüfsummenliste")
    parser.add_argument("--full", action="store_true", help="Alle zugehörigen Dateidownloads vollständig hashen")
    args = parser.parse_args()
    patterns = (
        (args.version, r"[0-9]+(?:\.[0-9]+){3}"),
        (args.commit, r"[a-f0-9]{40}"),
        (args.digest, SHA256),
        (args.distribution, FILENAME),
        (args.distribution_sha256, HEX_SHA256),
        (args.checksums, FILENAME),
    )
    if any(not re.fullmatch(pattern, value) for value, pattern in patterns):
        parser.error("Version, Commit, Digest, SHA-256 und Anhangsnamen müssen vollständig und eindeutig sein.")
    if len({args.distribution, args.checksums, "SHA256SUMS"}) != 3:
        parser.error("Die Auslieferungsübersicht und beide Prüfsummenlisten müssen drei getrennte Anhänge sein.")
    try:
        verify_release(args)
    except ValueError as error:
        parser.exit(1, f"OCI-Prüfung fehlgeschlagen: {error}\n")
    except (OSError, HTTPException, KeyError, TypeError, BadZipFile) as error:
        parser.exit(1, f"OCI-Prüfung abgebrochen: Ungültige oder unvollständige Antwort ({type(error).__name__}).\n")


if __name__ == "__main__":
    main()
