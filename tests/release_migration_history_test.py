import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import call, patch


path = Path(__file__).resolve().parents[1] / "scripts" / "check-release-upgrade.py"
spec = importlib.util.spec_from_file_location("check_release_upgrade", path)
upgrade = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upgrade)


def release(number, tag, *, draft=False, prerelease=False):
    return {
        "id": number,
        "tag_name": tag,
        "draft": draft,
        "prerelease": prerelease,
        "published_at": None if draft else f"2026-01-{number:02d}T00:00:00Z",
    }


class PublishedMigrationHistoryTest(unittest.TestCase):
    def setUp(self):
        self.stable = release(1, "v0.4.0.0")
        self.maintenance = release(2, "v0.3.1.0")
        self.preview = release(3, "v0.5.0.0-rc.1", prerelease=True)
        self.draft = release(4, "v0.5.1.0", draft=True)
        self.core = "migrations/001_core.sql"
        self.reservations = "migrations/012_reservations.sql"
        self.preview_file = "migrations/027_preview.sql"
        self.draft_file = "migrations/028_draft.sql"
        self.files = {
            "v0.4.0.0": {self.core: b"core", self.reservations: b"reservations"},
            "v0.3.1.0": {self.core: b"core"},
            "v0.5.0.0-rc.1": {self.core: b"core", self.preview_file: b"preview"},
            "v0.5.1.0": {self.draft_file: b"draft"},
        }

    def test_latest_selects_upgrade_but_every_published_tag_protects_files(self):
        pages = [[self.draft, self.preview], [self.maintenance, self.stable]]
        with patch.object(upgrade, "release_commit", side_effect=lambda tag: tag) as resolve:
            commits, stable = upgrade.published_releases(pages, self.stable)
        self.assertEqual(stable, "v0.4.0.0")
        self.assertNotIn(call("v0.5.1.0"), resolve.call_args_list)
        with patch.object(upgrade, "migrations", side_effect=self.files.__getitem__):
            protected = upgrade.published_migrations(commits)
        self.assertEqual(set(protected), {self.core, self.reservations, self.preview_file})
        for path in (self.reservations, self.preview_file):
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, Path(path).stem):
                upgrade.require_history(protected, {name: blob for name, blob in protected.items() if name != path})
        upgrade.require_history(protected, protected | {"migrations/028_new.sql": b"next"})
        with self.assertRaisesRegex(ValueError, "migrations/013_new.sql"):
            upgrade.require_history(protected, protected | {"migrations/013_new.sql": b"too early"})

    def test_upgrade_follows_a_new_latest_stable_tag(self):
        newest = release(5, "v0.5.0.0")
        with patch.object(upgrade, "release_commit", side_effect=lambda tag: tag):
            _, stable = upgrade.published_releases([[self.stable, newest, self.preview]], newest)
        self.assertEqual(stable, "v0.5.0.0")

    def test_inconsistent_latest_or_missing_published_tag_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Release-Liste"):
            upgrade.published_releases([[self.maintenance]], self.stable)
        with self.assertRaisesRegex(ValueError, "Release-Liste"):
            upgrade.published_releases([[self.preview]], self.preview)
        with patch.object(upgrade, "git", side_effect=subprocess.CalledProcessError(1, "git")):
            with self.assertRaisesRegex(ValueError, "v0.4.0.0"):
                upgrade.published_releases([[self.stable]], self.stable)

    def test_conflicting_published_files_are_rejected(self):
        self.files["v0.3.1.0"][self.core] = b"different contents"
        commits = {tag: tag for tag in ("v0.4.0.0", "v0.3.1.0")}
        with patch.object(upgrade, "migrations", side_effect=self.files.__getitem__):
            with self.assertRaisesRegex(ValueError, "v0.4.0.0 und v0.3.1.0: migrations/001_core.sql"):
                upgrade.published_migrations(commits)


if __name__ == "__main__":
    unittest.main()
