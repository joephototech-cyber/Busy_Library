"""Interpret the two public University of Leeds building counts."""

from zoneinfo import ZoneInfo

URL = "https://floorplans.library.leeds.ac.uk/capacity.json"
HOURS_SOURCE = "https://library.leeds.ac.uk/locations/libraries/"
LIBRARIES = ("Edward Boyle", "Laidlaw")
LONDON = ZoneInfo("Europe/London")


def is_open(name, timestamp):
    """Scheduled hours including the published winter 2026 exceptions."""
    local = timestamp.astimezone(LONDON)
    day = local.date().isoformat()
    if name == "Edward Boyle":
        return not ("2026-12-24" <= day <= "2027-01-03")
    if day in {"2026-12-25", "2026-12-26", "2027-01-01"}:
        return False
    if "2026-12-24" <= day <= "2026-12-31":
        return 9 <= local.hour < 17
    start = 10 if local.weekday() >= 5 else 8
    end = 20 if "2026-12-14" <= day <= "2026-12-23" else 24
    return start <= local.hour < end


def integer(value):
    # The feed mixes quoted counts and numeric capacities. Reject fractions.
    text = str(value)
    if text.removeprefix("-").isdecimal() and len(text) <= 10:
        return int(text)
    return None


def parse(data, retrieved, modified, weather_time):
    rows = []
    for name in LIBRARIES:
        item = data.get(name) if isinstance(data, dict) else None
        if not isinstance(item, dict):
            item = {}
        count = integer(item.get("occupancy"))
        capacity = integer(item.get("capacity"))
        opened = is_open(name, retrieved)

        if data is None:
            status = "request_failed"
        elif count is None or not capacity or capacity < 0:
            status = "invalid_data"
        elif count < 0:
            status = "negative_count"
        elif not opened:
            status = "closed"
        elif count > capacity:
            status = "over_capacity"
        else:
            status = "ok"

        rows.append({
            "retrieved_utc": retrieved.isoformat(),
            "source_modified_utc": modified,
            "library": name,
            "raw_occupancy": count,
            "capacity": capacity,
            "open_scheduled": opened,
            "status": status,
            "occupancy": count if status == "ok" else None,
            "occupancy_pct": round(100 * count / capacity, 3) if status == "ok" else None,
            "weather_utc": weather_time,
        })
    return rows
