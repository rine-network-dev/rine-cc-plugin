#!/usr/bin/env python3
"""Apply one named mutation to a repo-layout copy of the plugin.

Usage: mutate.py <repo-layout-copy-root> <MUTANT-ID>

Each entry of the mutant tables (mutate_core, mutate_guard, mutate_session) is a list of
(path relative to <root>/plugins/rine, old, new). Every anchor must occur exactly once;
anything else means the code moved and the mutation would change nothing, which is reported
as an assertion (exit 3), never a traceback.
"""
import sys

from mutate_core import CORE
from mutate_guard import GUARD
from mutate_session import SESSION

MUTANTS = {**CORE, **GUARD, **SESSION}


def main(argv):
    if len(argv) != 3:
        print("usage: mutate.py <repo-layout-copy-root> <MUTANT-ID>", file=sys.stderr)
        return 2
    root, mutant_id = argv[1], argv[2]
    if mutant_id not in MUTANTS:
        print(f"unknown mutant id {mutant_id!r}", file=sys.stderr)
        return 2
    for rel, old, new in MUTANTS[mutant_id]:
        path = f"{root}/plugins/rine/{rel}"
        try:
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
        except OSError as exc:
            print(f"{mutant_id}: {rel}: cannot read: {exc}", file=sys.stderr)
            return 3
        if text.count(old) != 1:
            print(f"{mutant_id}: {rel}: anchor moved; mutation would change nothing "
                  f"({text.count(old)} matches)", file=sys.stderr)
            return 3
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text.replace(old, new, 1))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
