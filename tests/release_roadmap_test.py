from pathlib import Path
import json
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts/check-release-roadmap.py"


class ReleaseRoadmapTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.repo = self.root / "repo"
        self.git("init", "--initial-branch=main", str(self.repo), cwd=self.root)
        self.git("config", "user.name", "Desk Test")
        self.git("config", "user.email", "desk@example.test")
        self.candidate = self.commit("candidate")
        self.git("switch", "-c", "side")
        self.side = self.commit("side")
        self.git("switch", "main")
        self.git("merge", "--no-ff", "side", "-m", "merge")
        self.main = self.git("rev-parse", "HEAD")
        self.project = {"id": "PVT_kwDOEpPjwM4Bs7kV", "number": 2, "public": True,
                        "owner": {"login": "Vemoro"}}
        self.board = {"items": [self.card(i) for i in range(1, 4)], "totalCount": 3}
        self.evidence = [{"issue": 1, "prs": [self.pr(1, self.candidate)]},
                         {"issue": 2, "prs": [self.pr(2, self.main)]},
                         {"issue": 3, "prs": [self.pr(1, self.candidate), self.pr(2, self.main)]}]

    def git(self, *args, cwd=None):
        return subprocess.check_output(["git", *args], cwd=cwd or self.repo, text=True,
                                       stderr=subprocess.PIPE).strip()

    def commit(self, title):
        self.git("commit", "--allow-empty", "-m", title)
        return self.git("rev-parse", "HEAD")

    def card(self, issue):
        return {"id": f"PVTI_{issue}", "status": "Im nächsten Release",
                "content": {"type": "Issue", "repository": "Vemoro/desk", "number": issue}}

    def pr(self, number, commit):
        return {"pr": number, "commit": commit, "state": "MERGED", "baseRefName": "main",
                "url": f"https://github.com/Vemoro/desk/pull/{number}"}

    def check(self, code, *, repo=None, candidate=None, main=None):
        command = [sys.executable, "-B", str(SCRIPT), "--repo", str(repo or self.repo),
                   "--candidate", candidate or self.candidate, "--main", main or self.main]
        for name in ("project", "board", "evidence"):
            path = self.root / (name + ".json")
            path.write_text(json.dumps(getattr(self, name)), encoding="utf-8")
            command += [f"--{name}", str(path)]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, code, result.stderr)
        if code == 1:
            self.assertEqual(result.stdout, "")
            return result.stderr
        return json.loads(result.stdout)["issues"]

    def test_included_later_and_partly_included(self):
        rows = self.check(0)
        self.assertEqual([row["status"] for row in rows], ["enthalten", "nicht_enthalten", "nicht_enthalten"])
        self.assertEqual([pr["commit"] for pr in rows[2]["merges"]], [self.candidate, self.main])
        self.assertEqual(rows, self.check(0))

    def test_unclear_keeps_other_cards_and_ignores_replacement(self):
        self.git("replace", self.main, self.candidate)
        self.check(0)
        self.evidence[1]["prs"] = [self.pr(1, self.candidate), self.pr(4, self.side)]
        self.evidence[2]["prs"] = [self.pr(5, "a" * 40)]
        self.board["items"].append(self.card(4))
        self.board["totalCount"] += 1
        self.assertEqual([row["status"] for row in self.check(2)],
                         ["enthalten", "ungeklärt", "ungeklärt", "ungeklärt"])

    def test_ignores_legacy_grafts(self):
        grafts = self.repo / ".git/info/grafts"
        grafts.write_text(f"{self.candidate} {self.side}\n{self.side}\n", encoding="utf-8")
        self.evidence[1]["prs"] = [self.pr(4, self.side)]
        self.assertEqual(self.check(2)[1]["status"], "ungeklärt")

    def test_rejects_bad_board_or_merge_evidence(self):
        self.project["id"] = "PVT_other"
        self.assertIn("Vemoro/2", self.check(1))
        self.project["id"] = "PVT_kwDOEpPjwM4Bs7kV"
        self.board["totalCount"] = 4
        self.assertIn("unvollständig", self.check(1))
        self.board["items"].append(self.card(1))
        self.assertIn("Doppelte Roadmap-Karte", self.check(1))
        self.board["items"][-1]["id"] = "PVTI_4"
        self.assertIn("Doppelte Zuordnung", self.check(1))
        self.board["items"].pop()
        self.board["totalCount"] = 3
        self.evidence[2]["prs"][0] = self.pr(1, self.main)
        self.assertIn("Widersprüchliche Belege", self.check(1))

    def test_rejects_shallow_or_invalid_target(self):
        shallow = self.root / "shallow"
        self.git("clone", "--depth=1", self.repo.as_uri(), str(shallow))
        self.assertIn("vollständiger Historie", self.check(1, repo=shallow))
        self.assertIn("First-Parent", self.check(1, candidate=self.side))
        self.assertIn("cat-file", self.check(1, main="a" * 40))
        self.assertIn("Commit-ID", self.check(1, candidate="main"))


if __name__ == "__main__":
    unittest.main()
