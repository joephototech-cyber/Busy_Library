"""Analyse saved Busy Library observations, independently of data collection."""

import csv
import json
import statistics
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

from library_scraper import LIBRARIES, LONDON
from temperature import paired_quarters

DATA = Path(__file__).resolve().parents[1] / "data"
STEP = timedelta(minutes=5)
MIN_PAIRS = 12  # Display threshold only, not a test of statistical significance.


def slot(stamp):
    stamp = stamp.astimezone(timezone.utc)
    return stamp.replace(minute=stamp.minute // 5 * 5, second=0, microsecond=0)


def series_stats(points, end):
    """Use complete five-minute windows, even across midnight."""
    today = end.astimezone(LONDON).date()
    valid = [p for t, p in sorted(points.items()) if t.astimezone(LONDON).date() == today]
    peak = max(valid, key=lambda p: p["pct"], default=None)
    result = {"peak_today": peak, "change_30m": None, "trend_60m": None}

    # Seven readings span 30 minutes. A zero baseline permits only an absolute delta.
    if all(end - i * STEP in points for i in range(7)):
        before = points[end - 6 * STEP]["count"]
        change = points[end]["count"] - before
        result["change_30m"] = {
            "people": change,
            "percent": round(100 * change / before, 1) if before else None,
        }

    if all(end - i * STEP in points for i in range(13)):
        values = [points[end - i * STEP]["pct"] for i in range(12, -1, -1)]
        # The fitted slope uses all 13 measurements. The net change uses the endpoints.
        slope = statistics.linear_regression(range(13), values).slope * 12
        result["trend_60m"] = {
            "net_pp": round(values[-1] - values[0], 3),
            "slope_pp_per_hour": round(slope, 3),
        }
    return result


def temperature_stats(rows, weather, end, day_start=None):
    """Compare the same completed quarter-hours in both buildings."""
    # If 00:40 is the newest sample, 00:30–00:45 has all three five-minute slots.
    right = end + STEP
    right = right.replace(minute=right.minute // 15 * 15)
    left = day_start if day_start is not None else right - timedelta(days=1)
    pairs = [pair for pair in paired_quarters(rows, weather)
             if left <= datetime.fromisoformat(pair["start_utc"]) < right]
    temperatures = [p["temperature_c"] for p in pairs]
    result = {"start_utc": left.isoformat(), "end_exclusive_utc": right.isoformat(),
              "sample_count": len(pairs), "minimum_pairs": MIN_PAIRS, "by_library": {}}
    for name, key in zip(LIBRARIES, ("edward_boyle_pct", "laidlaw_pct")):
        values = [p[key] for p in pairs]
        value = None
        if len(pairs) < MIN_PAIRS:
            status = "insufficient_pairs"
        elif len(set(temperatures)) < 2 or len(set(values)) < 2:
            status = "no_variation"
        else:
            status = "ok"
            value = round(statistics.correlation(temperatures, values), 3)
        result["by_library"][name] = {"pearson_r": value, "status": status}
    return result


def weather_contrast(groups, classify):
    """Compare the two conditions within each local time, then weight times equally."""
    differences = []
    for observations in groups:
        high, low = [], []
        for row in observations:
            side = classify(row)
            if side is not None:
                (high if side else low).append(row["pct"])
        if high and low:
            differences.append(statistics.mean(high) - statistics.mean(low))
    return {"slots": len(differences),
            "difference_pp": round(statistics.mean(differences), 3)
            if len(differences) >= MIN_PAIRS else None}


def cloudier(row):
    # Only contrast clear/mainly clear and cloudy/overcast on dry observations.
    if row["mm"] == 0 and row["code"] in (0, 1, 2, 3):
        return row["code"] in (2, 3)
    return None


def within_time(groups):
    """Remove each clock slot's mean from both series (time-of-day fixed effects)."""
    x, y, dx, dy = [], [], [], []
    varying = 0
    for group in groups:
        temps = [item["temp"] for item in group]
        rates = [item["pct"] for item in group]
        varying += len(set(temps)) > 1
        x.extend(temps)
        y.extend(rates)
        tx, ty = statistics.mean(temps), statistics.mean(rates)
        dx.extend(v - tx for v in temps)
        dy.extend(v - ty for v in rates)

    result = {"matched_slots": len(groups), "observations": len(x),
              "varying_slots": varying, "raw_r": None, "adjusted_r": None,
              "pp_per_c": None,
              "wet_minus_dry": weather_contrast(groups, lambda r:
                  None if r["mm"] is None else r["mm"] > 0),
              "cloudy_minus_clear": weather_contrast(groups, cloudier)}
    if varying < MIN_PAIRS:
        result["status"] = "no_overlap" if not groups else "insufficient_variation"
    else:
        # Identical occupancy on all matched dates gives a zero slope but no defined r.
        result["pp_per_c"] = round(statistics.linear_regression(dx, dy).slope, 3)
        if len(set(y)) > 1:
            result["raw_r"] = round(statistics.correlation(x, y), 3)
        if len(set(dy)) > 1:
            result["adjusted_r"] = round(statistics.correlation(dx, dy), 3)
            result["status"] = "ok"
        else:
            result["status"] = "constant_occupancy"
    return result


def cross_date_stats(rows, weather, stamp):
    """All available dates. Each building is matched only against itself."""
    windows = defaultdict(dict)
    for row in rows:
        if row["status"] != "ok" or not row["occupancy_pct"] or row["library"] not in LIBRARIES:
            continue
        t = datetime.fromisoformat(row["retrieved_utc"]).astimezone(timezone.utc)
        if t > stamp:
            continue
        quarter = t.replace(minute=t.minute // 15 * 15, second=0, microsecond=0)
        windows[row["library"], quarter][t.minute % 15 // 5] = float(row["occupancy_pct"])

    observed = {}
    for row in weather:
        if row["interval_seconds"] != "900" or not row["temperature_c"]:
            continue
        t = datetime.fromisoformat(row["weather_utc"])
        if t <= stamp:
            observed[t] = row

    result = {"minimum_slots": MIN_PAIRS, "by_library": {}}
    for name in LIBRARIES:
        times = defaultdict(dict)
        dates = Counter()
        for t, row in sorted(observed.items()):
            readings = windows.get((name, t), {})
            if len(readings) != 3:
                continue
            local = t.astimezone(LONDON)
            day = local.date().isoformat()
            key = local.strftime("%H:%M")
            # The repeated hour in autumn must never look like two different dates.
            if day in times[key]:
                continue
            dates[day] += 1
            times[key][day] = {
                "temp": float(row["temperature_c"]),
                "pct": statistics.mean(readings.values()),
                "mm": float(row["precipitation_mm"]) if row.get("precipitation_mm") else None,
                "code": int(row["weather_code"]) if row.get("weather_code") else None,
            }
        groups = [list(days.values()) for days in times.values() if len(days) >= 2]
        result["by_library"][name] = {"complete_by_date": dict(dates), **within_time(groups)}
    return result


def analyse(rows, weather, stamp, *, day_start=None):
    end = slot(stamp)
    points = {name: {} for name in LIBRARIES}
    current = {}
    recent = []
    for row in rows:
        t = datetime.fromisoformat(row["retrieved_utc"])
        name = row["library"]
        if name not in points or t > stamp or t < end - timedelta(hours=25):
            continue
        bucket = slot(t)
        if bucket == end:
            current[name] = row["status"]
        if row["status"] != "ok":
            continue
        count, capacity = int(row["occupancy"]), int(row["capacity"])
        if capacity <= 0 or not 0 <= count <= capacity:
            raise ValueError("Invalid count marked as usable")
        points[name][bucket] = {"time_utc": t.isoformat(), "count": count,
                                "pct": round(100 * count / capacity, 3)}
        recent.append(row)
    if set(current) != set(LIBRARIES):
        raise ValueError("Waiting for both library records")

    libraries = {name: {"status": current[name], **series_stats(points[name], end)}
                 for name in LIBRARIES}
    comparison = None
    if all(end in points[name] for name in LIBRARIES):
        first, second = LIBRARIES
        gap = round(points[first][end]["pct"] - points[second][end]["pct"], 3)
        comparison = {"higher": first if gap > 0 else second if gap < 0 else None,
                      "gap_pp": abs(gap)}
    return {"retrieved_utc": stamp.isoformat(), "libraries": libraries,
            "comparison": comparison, "temperature": temperature_stats(recent, weather, end, day_start),
            "cross_date": cross_date_stats(rows, weather, stamp)}


def report_for_day(rows, weather, day, cutoff):
    """Rebuild a read-only snapshot at the last committed pair on a Leeds date."""
    start = datetime.combine(day, datetime.min.time(), tzinfo=LONDON).astimezone(timezone.utc)
    stop = (start.astimezone(LONDON) + timedelta(days=1)).astimezone(timezone.utc)
    snapshots = defaultdict(dict)
    for row in rows:
        stamp = datetime.fromisoformat(row["retrieved_utc"])
        if start <= stamp < stop and stamp <= cutoff and row["library"] in LIBRARIES:
            snapshots[stamp][row["library"]] = row
    end = max((t for t, pair in snapshots.items() if len(pair) == len(LIBRARIES)), default=None)
    if end is None:
        return None
    libraries = []
    for name in LIBRARIES:
        row = snapshots[end][name]
        libraries.append({
            "library": name, "status": row["status"],
            "capacity": int(row["capacity"]) if row["capacity"] else None,
            "occupancy": int(row["occupancy"]) if row["status"] == "ok" else None,
            "occupancy_pct": float(row["occupancy_pct"]) if row["status"] == "ok" else None,
        })
    # Use only the weather actually attached to this snapshot, including missing readings.
    key = snapshots[end][LIBRARIES[0]]["weather_utc"]
    conditions = None
    for row in reversed(weather):
        if key and row["weather_utc"] == key:
            conditions = {"weather_utc": key, "temperature_c": float(row["temperature_c"]),
                          "precipitation_mm": float(row["precipitation_mm"]),
                          "weather_code": int(row["weather_code"])}
            break
    return {"snapshot": {"retrieved_utc": end.isoformat(), "libraries": libraries,
                         "weather": conditions},
            "analysis": analyse(rows, weather, end, day_start=start)}


def read_day(folder, day):
    cutoff = datetime.fromisoformat(json.loads((folder / "latest.json").read_bytes())["retrieved_utc"])
    rows, weather = read_history(folder)
    return report_for_day(rows, weather, day, cutoff)


def read_history(folder):
    with (folder / "library.csv").open(newline="", encoding="utf-8") as counts:
        rows = list(csv.DictReader(counts))
    weather = []
    try:
        with (folder / "weather.csv").open(newline="", encoding="utf-8") as conditions:
            weather = list(csv.DictReader(conditions))
    except FileNotFoundError:
        pass  # A first weather request can fail while the counts remain usable.
    return rows, weather


def write_report(path, report):
    """Replace one complete report at a time, without rewriting unchanged dates."""
    output = (json.dumps(report, indent=2, allow_nan=False) + "\n").encode("utf-8")
    if path.is_file() and path.read_bytes() == output:
        return
    with NamedTemporaryFile(dir=path.parent, prefix="." + path.name + "-", delete=False) as tmp:
        pending = Path(tmp.name)
        try:
            tmp.write(output)
            tmp.close()
            pending.replace(path)
        finally:
            pending.unlink(missing_ok=True)


def update(folder=DATA, *, since=None):
    """Build live and daily JSON from one committed snapshot. Never call the collector."""
    source = folder / "latest.json"
    snapshot = source.read_bytes()
    stamp = datetime.fromisoformat(json.loads(snapshot)["retrieved_utc"])
    rows, weather = read_history(folder)
    result = analyse(rows, weather, stamp)
    daily = folder / "daily"
    daily.mkdir(exist_ok=True)
    if daily.is_symlink():
        raise ValueError("Expected a local daily directory")
    dates = {t.astimezone(LONDON).date() for t in
             (datetime.fromisoformat(row["retrieved_utc"]) for row in rows)
             if t <= stamp}
    for day in sorted(dates):
        target = daily / (day.isoformat() + ".json")
        if since is not None and day < since and target.is_file():
            continue
        report = report_for_day(rows, weather, day, stamp)
        if report is None:
            continue
        if source.read_bytes() != snapshot:
            raise ValueError("A newer sample arrived during daily export")
        write_report(target, report)
    if source.read_bytes() != snapshot:
        raise ValueError("A newer sample arrived during analysis")
    write_report(folder / "analysis.json", result)
    return result


def watch(folder, stop):
    """Run on the web server's own thread. Do not block or call the collector."""
    processed = None
    since = None
    while not stop.is_set():
        try:
            current = (folder / "latest.json").stat().st_mtime_ns
            if current != processed or not (folder / "analysis.json").exists():
                # Rebuild all days on startup. At midnight also finish the previous day.
                result = update(folder, since=since)
                since = datetime.fromisoformat(result["retrieved_utc"]).astimezone(LONDON).date()
                processed = current
        except (OSError, ValueError, TypeError, KeyError, csv.Error) as error:
            print(f"Analysis will retry: {error}", file=sys.stderr, flush=True)
            stop.wait(10)
        stop.wait(3)


if __name__ == "__main__":
    print(json.dumps(update(), indent=2))
