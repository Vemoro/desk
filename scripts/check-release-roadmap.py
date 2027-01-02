#!/usr/bin/env python3
"""Compare exported Desk Roadmap issues with a local release candidate."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def object_value(value, label):
    require(isinstance(value, dict), f"{label}: JSON-Objekt erwartet.")
    return value


def positive_number(value):
    return type(value) is int and value > 0


def commit_id(value, label):
    require(isinstance(value, str) and re.fullmatch(r"[a-fA-F0-9]{40}", value),
            f"{label}: vollständige Commit-ID erwartet.")
    return value.lower()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def selected_issues(project_file, board_file):
    project = object_value(read_json(project_file), "Projekt")
    owner = object_value(project.get("owner"), "Organisation").get("login")
    require(isinstance(owner, str) and owner.casefold() == "vemoro"
            and project.get("number") == 2 and project.get("public") is True
            and project.get("id") == "PVT_kwDOEpPjwM4Bs7kV",
            "Erwartet wird die öffentliche Desk Roadmap Vemoro/2.")
    board = object_value(read_json(board_file), "Roadmap")
    items, count = board.get("items"), board.get("totalCount")
    require(isinstance(items, list) and positive_number(count) and count == len(items),
            "Roadmap-Export unvollständig: items und totalCount müssen übereinstimmen.")
    item_ids, issues = set(), set()
    for entry in items:
        item = object_value(entry, "Roadmap-Karte")
        item_id = item.get("id")
        require(isinstance(item_id, str) and re.fullmatch(r"PVTI_[A-Za-z0-9_-]+", item_id),
                "Ungültige Roadmap-Karten-ID.")
        require(item_id not in item_ids, f"Doppelte Roadmap-Karte {item_id}.")
        item_ids.add(item_id)
        if item.get("status") != "Im nächsten Release":
            continue
        content = object_value(item.get("content"), item_id)
        repository = content.get("repository")
        if (content.get("type") != "Issue" or not isinstance(repository, str)
                or repository.casefold() != "vemoro/desk"):
            continue
        issue = content.get("number")
        require(positive_number(issue), f"{item_id}: ungültige Issue-Nummer.")
        require(issue not in issues, f"Doppelte Zuordnung für Issue #{issue}.")
        issues.add(issue)
    require(issues, "Keine Desk-Issues in „Im nächsten Release“ gefunden.")
    return sorted(issues)


def read_merges(path):
    entries = read_json(path)
    require(isinstance(entries, list), "Merge-Belege müssen als JSON-Liste vorliegen.")
    by_issue, by_pr = {}, {}
    for entry in entries:
        item = object_value(entry, "Merge-Beleg")
        issue, prs = item.get("issue"), item.get("prs")
        require(positive_number(issue) and isinstance(prs, list), "Ungültiger Issue-Beleg.")
        require(issue not in by_issue, f"Doppelter Beleg für Issue #{issue}.")
        issue_prs = {}
        for entry_pr in prs:
            pr = object_value(entry_pr, f"Issue #{issue}")
            number = pr.get("pr")
            require(positive_number(number), f"Issue #{issue}: ungültige PR-Nummer.")
            oid = commit_id(pr.get("commit"), f"PR #{number}")
            require(pr.get("state") == "MERGED" and pr.get("baseRefName") == "main",
                    f"PR #{number}: Als in main gemergter PR belegen.")
            require(pr.get("url") == f"https://github.com/Vemoro/desk/pull/{number}",
                    f"PR #{number}: ungültige PR-Adresse.")
            require(number not in issue_prs, f"Issue #{issue}: doppelter PR #{number}.")
            require(by_pr.get(number, oid) == oid, f"Widersprüchliche Belege für PR #{number}.")
            issue_prs[number] = oid
            by_pr[number] = oid
        by_issue[issue] = issue_prs
    return by_issue


def git(repo, *args):
    # Legacy grafts can rewrite ancestry even with replacement refs disabled.
    environment = {**os.environ, "GIT_GRAFT_FILE": os.devnull}
    result = subprocess.run(["git", "--no-replace-objects", "-C", str(repo), *args],
                            env=environment, capture_output=True, text=True)
    require(result.returncode == 0, f"Git {args[0]} fehlgeschlagen: {result.stderr.strip()}")
    return result.stdout.strip()


def first_parents(repo, main, candidate):
    require(git(repo, "rev-parse", "--is-shallow-repository") == "false",
            "Die Prüfung benötigt einen Checkout mit vollständiger Historie.")
    for label, oid in (("Main", main), ("Kandidat", candidate)):
        require(git(repo, "cat-file", "-t", oid) == "commit", f"{label} muss ein Commit sein.")
    positions = {oid: index for index, oid in enumerate(git(repo, "rev-list", "--first-parent", main).splitlines())}
    require(candidate in positions, "Kandidat liegt außerhalb der First-Parent-Historie von main.")
    return positions


def classify(issue, prs, positions, candidate_position):
    merges = []
    for pr, oid in sorted(prs.items()):
        index = positions.get(oid)
        if index is None:
            status = "ungeklärt"
        else:
            status = "enthalten" if index >= candidate_position else "später"
        merges.append({"pr": pr, "commit": oid, "status": status})
    statuses = {merge["status"] for merge in merges}
    if not merges:
        status, reason = "ungeklärt", "Keine abschließenden Merge-Belege zugeordnet."
    elif "ungeklärt" in statuses:
        status, reason = "ungeklärt", "Mindestens ein Merge liegt außerhalb der belegten First-Parent-Historie."
    elif "später" in statuses:
        status, reason = "nicht_enthalten", "Mindestens ein abschließender PR wurde später gemergt."
    else:
        status, reason = "enthalten", "Alle zugeordneten abschließenden Merges sind enthalten."
    return {"issue": issue, "status": status, "grund": reason, "merges": merges}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--main", required=True, help="Beim Export beobachteter main-Commit")
    for option in ("project", "board", "evidence"):
        parser.add_argument(f"--{option}", type=Path, required=True)
    args = parser.parse_args()
    try:
        candidate = commit_id(args.candidate, "Kandidat")
        observed_main = commit_id(args.main, "Main")
        issues = selected_issues(args.project, args.board)
        evidence = read_merges(args.evidence)
        positions = first_parents(args.repo, observed_main, candidate)
        cards = [classify(issue, evidence.get(issue, {}), positions, positions[candidate]) for issue in issues]
    except (OSError, ValueError) as error:
        print(f"Roadmap-Prüfung abgebrochen: {error}", file=sys.stderr)
        return 1
    print(json.dumps({"candidate": candidate, "main": observed_main, "issues": cards},
                     ensure_ascii=False, indent=2))
    return 2 if any(card["status"] == "ungeklärt" for card in cards) else 0


if __name__ == "__main__":
    sys.exit(main())
