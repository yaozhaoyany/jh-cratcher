"""Candidate default _9s7fcd branch reconstructed from user-provided source/map.

Not yet checked against an actual helper output. Does not implement ft.encrypt.
The mode=2 branch is deliberately not guessed or implemented.
"""
import hashlib
import math
import time
import argparse
import json
from pathlib import Path


def default_extra_parameters(clock_delay=1, now=None):
    if isinstance(clock_delay, bool) or not isinstance(clock_delay, int):
        raise ValueError("Use the integer timedelay observed in the running app")
    seconds = math.floor(time.time() if now is None else now) - clock_delay
    # Date.parse(new Date()) in the provided helper drops milliseconds.
    suffix = "*H27" + "Jj2" + "1PV" + "w58"
    digest = hashlib.sha1((str(seconds) + suffix).encode("utf-8")).hexdigest()
    # r starts as v; default else appends e, then a/r/y => veary.
    return {"t": seconds, "veary": digest}


def compare_runtime_sample(sample):
    """Use the sample's own t so network delay/clock skew cannot affect comparison."""
    if not isinstance(sample, dict) or isinstance(sample.get("t"), bool) or not isinstance(sample.get("t"), int):
        raise ValueError("Expected the actual helper return object with integer t")
    expected = default_extra_parameters(clock_delay=0, now=sample["t"])
    return {"timestamp": sample["t"], "actual_keys": sorted(sample),
            "expected_keys": sorted(expected),
            "keys_match": set(sample) == set(expected),
            "digest_matches": sample.get("veary") == expected["veary"],
            "matches": sample == expected}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Compare candidate signature with an actual helper sample; no HTTP")
    parser.add_argument("--sample", required=True)
    args = parser.parse_args()
    report = compare_runtime_sample(json.loads(Path(args.sample).read_text(encoding="utf-8-sig")))
    print(json.dumps(report, ensure_ascii=False, indent=2))
    raise SystemExit(0 if report["matches"] else 2)
