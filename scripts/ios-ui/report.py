"""Accept only the release test report from a fresh simulator's pasteboard."""
import json
from pathlib import Path
import sys


def report(family, stream):
    seed = {"salt": 421, "wind": 136}[family]
    try:
        data = json.loads(stream.read(128 * 1024))
        trial = data["trial"]
        timing = data["timing"]
        frames = trial["submissions"]
        peak = data["feedback"]["peak"]
        valid = (
            data["version"] == 1 and data["platform"] == "ios"
            and data["development"] is False and "replay" not in data
            and data["world"]["family"] == family and data["world"]["seed"] == seed
            and trial["recipe"] == "traversal-2" and trial["interruptions"] == 0
            and data["tick"] == trial["simulationTicks"] == 3600 and data["recoveries"] == 0
            and len(trial["seconds"]) == 30 and frames > 0
            and frames == timing["session"]["submissions"]
            and len(data["intervalsMs"]) == timing["samples"] == min(1800, frames)
            and timing["slowestDraw"]["drawMs"] > 0 and 0 < peak < 1
        )
    except (ValueError, KeyError, TypeError):
        valid = False
    if not valid:
        raise SystemExit("Missing or invalid " + family + " simulator test report")
    return data


if __name__ == "__main__":
    ride, output = sys.argv[1:]
    sample = report(ride, sys.stdin.buffer)
    Path(output).write_text(json.dumps(sample, allow_nan=False, indent=2))
    print(ride, sample["timing"]["session"])
