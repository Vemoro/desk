from contextlib import redirect_stderr
import importlib.util
from io import BytesIO, StringIO
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from zipfile import ZipFile


path = Path(__file__).resolve().parents[1] / "scripts" / "check-public-oci-release.py"
spec = importlib.util.spec_from_file_location("check_public_oci_release", path)
check = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = check
spec.loader.exec_module(check)

VERSION = "0.5.0.0"
TAG = "v" + VERSION
COMMIT = "a" * 40
DIGEST = "sha256:" + "b" * 64
OVERVIEW = "distribution.json"
CHECKSUMS = "oci-SHA256SUMS"


def published_asset(name, payload):
    return {
        "state": "uploaded",
        "browser_download_url": f"{check.DOWNLOAD_BASE}/{TAG}/{name}",
        "size": len(payload),
        "digest": check.digest_of(payload),
    }


class PublicOciReleaseTest(unittest.TestCase):
    def test_removed_source_cannot_pass_even_when_all_public_lists_agree(self):
        files = {
            f"desk-{VERSION}-{COMMIT}.tar.gz": "desk",
            "installer.zip": "installer",
            "notices.zip": "notices",
            "recipes.zip": "build-provenance",
            "webkit.tar.gz": "webkit",
        }
        published = {name: published_asset(name, b"example") for name in files}
        overview = {
            "desk_revision": COMMIT,
            "platform": check.PLATFORM,
            "platform_manifest": DIGEST,
            "download_assets": [
                {"asset_name": name, "group": group, "bytes": 7, "sha256": published[name]["digest"][7:]}
                for name, group in files.items()
            ],
        }
        approved_digest = check.digest_of(json.dumps(overview).encode())[7:]
        overview["download_assets"].pop()
        del published["webkit.tar.gz"]
        sums = "\n".join(f"{published[name]['digest'][7:]}  {name}" for name in published)
        published[CHECKSUMS] = published_asset(CHECKSUMS, sums.encode())
        published[OVERVIEW] = published_asset(OVERVIEW, json.dumps(overview).encode())
        args = SimpleNamespace(
            version=VERSION, commit=COMMIT, digest=DIGEST, distribution=OVERVIEW,
            distribution_sha256=approved_digest, checksums=CHECKSUMS, full=False,
        )
        with (patch.object(check, "release_assets", return_value=published),
              patch.object(check, "read_payload") as fetch_payload,
              self.assertRaisesRegex(ValueError, "weicht von der Freigabe ab")):
            check.verify_release(args)
        fetch_payload.assert_not_called()

    def test_cli_rejects_reusing_a_checksum_list_before_network_access(self):
        for overview, sums in ((OVERVIEW, "SHA256SUMS"), ("SHA256SUMS", CHECKSUMS), (OVERVIEW, OVERVIEW)):
            with self.subTest(overview=overview, sums=sums):
                argv = [
                    "check-public-oci-release.py", "--version", VERSION, "--commit", COMMIT, "--digest", DIGEST,
                    "--distribution", overview, "--distribution-sha256", "a" * 64, "--checksums", sums,
                ]
                with (patch.object(sys, "argv", argv),
                      patch.object(check, "release_assets", side_effect=AssertionError("unexpected network check")),
                      redirect_stderr(StringIO()) as stderr,
                      self.assertRaises(SystemExit) as result):
                    check.main()
                self.assertEqual(result.exception.code, 2)
                self.assertIn("drei getrennte Anhänge", stderr.getvalue())

    def test_checksum_list_rejects_duplicate_or_bad_rows(self):
        entry = b"a" * 64 + b"  desk.tar.gz\n"
        self.assertEqual(check.checksum_entries(entry), {"desk.tar.gz": "sha256:" + "a" * 64})
        for payload in (entry + entry, b"not-a-digest  desk.tar.gz\n", b"a" * 64 + b"  ../desk.tar.gz\n"):
            with self.subTest(payload=payload), self.assertRaisesRegex(ValueError, "Prüfsummenliste"):
                check.checksum_entries(payload)

    def test_registry_checks_platform_revision_and_tag(self):
        for os, revision, valid_tag in (("linux", COMMIT, True), ("windows", COMMIT, True),
                                        ("linux", "c" * 40, True), ("linux", COMMIT, False)):
            with self.subTest(os=os, revision=revision, valid_tag=valid_tag):
                config = json.dumps({
                    "architecture": "amd64",
                    "os": os,
                    "config": {"Labels": {
                        "org.opencontainers.image.revision": revision, "org.opencontainers.image.version": VERSION,
                    }},
                }).encode()
                manifest = json.dumps({
                    "schemaVersion": 2, "mediaType": check.MANIFEST_TYPES[1],
                    "config": {"size": len(config), "digest": check.digest_of(config)},
                }).encode()
                payloads = [b'{"token":"anonymous"}', manifest if valid_tag else b"wrong", manifest, config]
                with patch.object(check, "read_payload", side_effect=payloads):
                    if os == "linux" and revision == COMMIT and valid_tag:
                        check.verify_registry(VERSION, COMMIT, check.digest_of(manifest))
                    else:
                        with self.assertRaisesRegex(ValueError, "OCI-Plattform|GHCR-Manifest"):
                            check.verify_registry(VERSION, COMMIT, check.digest_of(manifest))

    def test_installer_requires_the_exact_public_image_reference(self):
        expected = f"ghcr.io/vemoro/desk@{DIGEST}\n"
        for reference in (expected, expected + "\nextra", f"ghcr.io/muster/desk@{DIGEST}\n"):
            with self.subTest(reference=reference):
                archive = BytesIO()
                with ZipFile(archive, "w") as installer:
                    installer.writestr("DESK_IMAGE_REFERENCE", reference)
                with patch.object(check, "verified_payload", return_value=archive.getvalue()):
                    if reference == expected:
                        check.verify_installer(None, DIGEST)
                    else:
                        with self.assertRaisesRegex(ValueError, "Image-Referenz"):
                            check.verify_installer(None, DIGEST)

    def test_full_download_rejects_short_or_altered_bytes(self):
        content = b"container source"
        asset = check.Asset("source.tar.gz", len(content), check.digest_of(content), "https://example.test/asset")
        for payload in (content, content[:-1], b"X" + content[1:]):
            with self.subTest(payload=payload):
                response = BytesIO(payload)
                response.status = 200
                with patch.object(check, "fetch", return_value=response):
                    if payload == content:
                        check.verify_download(asset)
                    else:
                        with self.assertRaisesRegex(ValueError, "übertragenen Bytes"):
                            check.verify_download(asset)


if __name__ == "__main__":
    unittest.main()
