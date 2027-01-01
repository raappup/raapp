#!/usr/bin/env python3
"""Load an independently reviewed beta commit from main; never resolve a branch."""
import argparse
import json
import re
import subprocess
from pathlib import Path

def read_pin(path):
    # Duplicate keys are ambiguous; reject rather than silently pick a value.
    def object_hook(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Duplicate release pin key")
            result[key] = value
        return result
    data = json.loads(Path(path).read_text(encoding="utf-8"), object_pairs_hook=object_hook)
    if (not isinstance(data, dict) or set(data) != {"beta_commit"}
            or not isinstance(data["beta_commit"], str)
            or not re.fullmatch(r"[a-f0-9]{40}", data["beta_commit"])
            or data["beta_commit"] == "0" * 40):
        raise ValueError("release-rings.json must contain exactly one full beta_commit SHA")
    return data["beta_commit"]

def verify_checkout(checkout, expected):
    checkout = Path(checkout).resolve()
    top = subprocess.check_output(
        ["git", "-C", str(checkout), "rev-parse", "--show-toplevel"], text=True
    ).strip()
    if Path(top).resolve() != checkout:
        raise ValueError("Beta checkout must be the root of its Git worktree")
    resolved = subprocess.check_output(
        ["git", "-C", str(checkout), "rev-parse", "--verify", "HEAD^{commit}"],
        text=True,
    ).strip()
    if resolved != expected:
        raise ValueError(f"Beta checkout mismatch: expected {expected}, got {resolved}")
    subprocess.run(["git", "-C", str(checkout), "diff", "--quiet", "HEAD", "--"], check=True)
    return resolved

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pin", type=Path)
    parser.add_argument("--checkout", type=Path)
    args = parser.parse_args()
    expected = read_pin(args.pin)
    if args.checkout is not None:
        verify_checkout(args.checkout, expected)
    print(expected)

if __name__ == "__main__":
    main()
