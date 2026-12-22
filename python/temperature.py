"""Compare two libraries at the same time. Run python3 -B python/temperature.py
from busylibrary to print the paired observations as CSV. Source files stay intact.
"""
import csv
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parents[1] / "data"
LONDON = ZoneInfo("Europe/London")
COLUMNS = ("start_utc", "start_uk", "temperature_c", "precipitation_mm",
           "edward_boyle_pct", "laidlaw_pct", "laidlaw_minus_boyle_pp", "segment")


def paired_quarters(libraries, weather):
    """One model temperature and six valid occupancy readings per 15 minutes."""
    conditions = {}
    for row in weather:
        if row["temperature_c"] and row["interval_seconds"] == "900":
            conditions[datetime.fromisoformat(row["weather_utc"])] = row

    # Weather sometimes arrives on a retry. Match by UTC quarter even when
    # the first five-minute sample did not yet have a weather_utc value.
    groups = defaultdict(dict)
    for row in libraries:
        if row["status"] != "ok" or not row["occupancy_pct"]:
            continue
        time = datetime.fromisoformat(row["retrieved_utc"]).astimezone(timezone.utc)
        start = time.replace(minute=time.minute // 15 * 15, second=0, microsecond=0)
        slot = (time.minute % 15) // 5
        groups[start, row["library"]][slot] = float(row["occupancy_pct"])

    previous = None
    segment = 0
    for start, row in sorted(conditions.items()):
        boyle = groups[start, "Edward Boyle"]
        laidlaw = groups[start, "Laidlaw"]
        if len(boyle) != 3 or len(laidlaw) != 3:
            continue

        # Separate line segments prevent drawing through closures and gaps.
        if previous is None or start - previous != timedelta(minutes=15):
            segment += 1
        previous = start
        b, l = mean(boyle.values()), mean(laidlaw.values())
        yield {
            "start_utc": start.isoformat(),
            "start_uk": start.astimezone(LONDON).isoformat(),
            "temperature_c": float(row["temperature_c"]),
            "precipitation_mm": float(row["precipitation_mm"]) if row["precipitation_mm"] else None,
            "edward_boyle_pct": round(b, 3),
            "laidlaw_pct": round(l, 3),
            "laidlaw_minus_boyle_pp": round(l - b, 3),
            "segment": segment,
        }


def read_pairs(folder=DATA):
    with (folder / "library.csv").open(newline="", encoding="utf-8") as libraries, \
         (folder / "weather.csv").open(newline="", encoding="utf-8") as weather:
        return list(paired_quarters(csv.DictReader(libraries), csv.DictReader(weather)))


if __name__ == "__main__":
    writer = csv.DictWriter(sys.stdout, fieldnames=COLUMNS)
    writer.writeheader()
    writer.writerows(read_pairs())
