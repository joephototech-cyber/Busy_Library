"""Read Open-Meteo current model estimates near both libraries."""

from datetime import datetime, timezone
from math import isfinite

URL = ("https://api.open-meteo.com/v1/forecast?latitude=53.8063&longitude=-1.5535"
       "&current=temperature_2m,precipitation,weather_code&timezone=GMT")


def parse(data, retrieved):
    if not isinstance(data, dict) or data.get("utc_offset_seconds") != 0:
        raise ValueError("Expected a UTC weather response")
    current = data.get("current")
    if not isinstance(current, dict):
        raise ValueError("Missing current weather")
    time = datetime.fromisoformat(current["time"]).replace(tzinfo=timezone.utc)
    temp = current["temperature_2m"]
    rain = current["precipitation"]
    code = current["weather_code"]
    if not all(type(v) in (int, float) and isfinite(v) for v in (temp, rain)):
        raise ValueError("Missing or invalid weather value")
    if rain < 0 or type(code) is not int or current["interval"] != 900:
        raise ValueError("Unexpected weather code, precipitation or interval")
    return {
        "weather_utc": time.isoformat(),
        "retrieved_utc": retrieved.isoformat(),
        "temperature_c": temp,
        "precipitation_mm": rain,
        "interval_seconds": current["interval"],
        "weather_code": code,
    }


def matches(row, timestamp):
    """Only attach the weather for this UTC quarter-hour."""
    if not row:
        return False
    quarter = timestamp.replace(minute=timestamp.minute // 15 * 15, second=0, microsecond=0)
    return row["weather_utc"] == quarter.isoformat()
