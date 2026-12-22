"""Take one snapshot or run a timed or continuous series. See README.md."""

import argparse
import csv
import fcntl
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import library_scraper as library
import weather_scraper as weather

DATA = Path(__file__).resolve().parents[1] / "data"
PERIOD = 5 * 60


def now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def fetch(url):
    """Use macOS curl for HTTPS certificate verification. No API keys needed."""
    reply = subprocess.run(
        ["curl", "-q", "-fsS", "--retry", "2", "--retry-delay", "2",
         "--retry-max-time", "15", "--max-time", "12", "--write-out",
         "\n%header{last-modified}", url],
        capture_output=True, text=True, timeout=30,
    )
    if reply.returncode:
        raise OSError(reply.stderr.strip() or f"curl returned {reply.returncode}")
    body, _, header = reply.stdout.rpartition("\n")
    modified = None
    if header:
        modified = parsedate_to_datetime(header).astimezone(timezone.utc).isoformat()
    return json.loads(body), modified


def append(filename, rows):
    with (DATA / filename).open("a+", encoding="utf-8", newline="") as file:
        file.seek(0)
        header = next(csv.reader(file), None)
        fields = list(rows[0])
        if header is not None and header != fields:
            raise ValueError(f"Unexpected columns in {filename}")
        file.seek(0, 2)
        writer = csv.DictWriter(file, fieldnames=fields)
        if header is None:
            writer.writeheader()
        writer.writerows(rows)


def previous():
    path = DATA / "latest.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def slot(timestamp):
    return int(timestamp.timestamp()) // PERIOD


def collect():
    old = previous()
    start = now()
    # A restart in the same five-minute window must not duplicate a sample.
    if old.get("retrieved_utc") and slot(datetime.fromisoformat(old["retrieved_utc"])) == slot(start):
        print("Already recorded this five-minute window.", flush=True)
        return not old["errors"]

    errors = {}
    try:
        data, modified = fetch(library.URL)
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        errors["library"] = str(exc)
        data, modified = None, None
    stamp = now()

    # A weather record is shared by both libraries and normally three samples.
    conditions = old.get("weather")
    if not weather.matches(conditions, stamp):
        conditions = None
        try:
            payload, _ = fetch(weather.URL)
            reading = weather.parse(payload, now())
            if not weather.matches(reading, stamp):
                raise ValueError("Weather timestamp outside the sample's quarter-hour")
        except (OSError, ValueError, TypeError, KeyError, subprocess.TimeoutExpired) as exc:
            errors["weather"] = str(exc)
        else:
            conditions = reading
            append("weather.csv", [conditions])

    rows = library.parse(data, stamp, modified, conditions and conditions["weather_utc"])
    append("library.csv", rows)
    snapshot = {
        "retrieved_utc": stamp.isoformat(),
        "local_time": stamp.astimezone(library.LONDON).isoformat(),
        "libraries": rows,
        "weather": conditions,
        "errors": errors,
        "sources": {"library": library.URL, "hours": library.HOURS_SOURCE, "weather": weather.URL},
    }
    pending = DATA / ".latest.json.tmp"
    pending.write_text(json.dumps(snapshot, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    pending.replace(DATA / "latest.json")
    for source, message in errors.items():
        print(stamp, source, message, file=sys.stderr, flush=True)
    summary = [f"{r['library']} {r['raw_occupancy']} ({r['status']})" for r in rows]
    if conditions:
        summary.append(f"{conditions['temperature_c']} °C, {conditions['precipitation_mm']} mm")
    print(stamp.isoformat(), " | ".join(summary), flush=True)
    return not errors


def uk_time(text):
    value = datetime.fromisoformat(text)
    if value.tzinfo is None:
        value = value.replace(tzinfo=library.LONDON)
    return value.astimezone(timezone.utc)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=uk_time, help="UK start time YYYY-MM-DDTHH:MM")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--continuous", action="store_true", help="Collect until stopped")
    mode.add_argument("--hours", type=int, help="Run for this many hours")
    mode.add_argument("--until", type=uk_time, help="Stop at UK time YYYY-MM-DDTHH:MM")
    args = parser.parse_args()
    start = args.start or now()
    end = None
    if args.hours is not None:
        if args.hours <= 0:
            parser.error("--hours must be positive")
        end = start + timedelta(hours=args.hours)
    elif args.until:
        end = args.until
        if end <= start:
            parser.error("--until must be after the start")
    if end and end <= now():
        print("This collection window has ended.")
        return 0

    DATA.mkdir(exist_ok=True)
    # macOS releases this lock on exit, including after Ctrl+C.
    with open(__file__, "rb") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error("The collector is already running.")
        if start > now():
            print(f"Waiting for {start.isoformat()}. Stop: {end}", flush=True)
            # Recheck the clock after sleep. Avoid shifting a scheduled end time.
            while now() < start:
                time.sleep(max(0, min(60, start.timestamp() - time.time())))
        if end is None and not args.continuous:
            return 0 if collect() else 1
        print("Collecting until stopped" if args.continuous else
              f"Collecting until {end.isoformat()}", flush=True)
        while args.continuous or now() < end:
            collect()
            # Wait for the next wall-clock slot. Never backfill gaps after sleep.
            seconds = PERIOD - time.time() % PERIOD
            if end is not None:
                seconds = min(seconds, end.timestamp() - time.time())
            time.sleep(max(0, seconds))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("Stopped. Saved observations are retained.")
