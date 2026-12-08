#!/usr/bin/env python3
"""Check local Markdown links, card relationships and source references in map cards."""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
MAP = ROOT / "map"
LINK = re.compile(r"!?(?:\[[^\]]*\])\(([^)]+)\)")
SOURCE = re.compile(r"`((?:src|public|migrations|docs|\.github)/[^\`]+|wrangler\.toml)(?:#L\d+)?`")
RELATION = re.compile(r"^\s+-\s+(\.\.?/[^\s]+\.md)\s*$", re.M)


def exists_source(target: str) -> bool:
    path_part = target.split("#", 1)[0]
    candidate = ROOT / path_part
    if candidate.exists():
        return True
    if "*" in path_part:
        return (ROOT / path_part.split("*", 1)[0]).parent.exists()
    return False


def check() -> list[str]:
    errors: list[str] = []
    for file in sorted(MAP.rglob("*.md")):
        if "_templates" in file.parts:
            continue
        text = file.read_text(encoding="utf-8")
        for target in LINK.findall(text):
            target = target.strip().split()[0].strip("<>")
            if not target or target.startswith(("https://", "http://", "mailto:", "#")):
                continue
            path_part = target.split("#", 1)[0]
            if path_part and not (file.parent / path_part).resolve().exists():
                errors.append(f"{file.relative_to(ROOT)}: broken link: {target}")
        for target in SOURCE.findall(text):
            if not exists_source(target):
                errors.append(f"{file.relative_to(ROOT)}: missing source: {target}")
        for target in RELATION.findall(text):
            if not (file.parent / target).resolve().exists():
                errors.append(f"{file.relative_to(ROOT)}: broken consumes/produces path: {target}")
    return errors


def main() -> int:
    errors = check()
    if errors:
        print("\n".join(errors), file=sys.stderr)
        print(f"FAIL: {len(errors)} issue(s)")
        return 1
    print("PASS: all map links, card relationships and cited repository paths resolve")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
