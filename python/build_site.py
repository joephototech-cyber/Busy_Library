"""Validate a snapshot and copy only browser assets into a new Pages directory."""
import argparse
import csv
import json
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from shutil import copyfile

from library_scraper import LIBRARIES, LONDON

ROOT = Path(__file__).resolve().parents[1]
ASSETS = (
    "index.html", "trends.html", "weather.html", "time.html", "findings.html",
    "style.css", "layout.js", "chartscript.js", "script.js",
    "stocks/Edward_Boyle.jpg", "stocks/laidlaw.jpg",
)
SKIES = ("clear", "cloud", "fog", "partly", "rain", "snow", "storm")


def reports(data):
    """Only publish complete, current reports from the same dataset."""
    latest = json.loads((data / "latest.json").read_bytes())
    stamp = latest["retrieved_utc"]
    if latest["errors"] or not latest["weather"]:
        raise ValueError("Incomplete source data. Keep the previous deployment.")
    if not any(row["status"] in ("ok", "closed") for row in latest["libraries"]):
        raise ValueError("Both library feeds are unusable.")
    if json.loads((data / "analysis.json").read_bytes())["retrieved_utc"] != stamp:
        raise ValueError("Live analysis is out of date.")

    days = {}
    with (data / "library.csv").open(newline="") as file:
        for row in csv.DictReader(file):
            t = datetime.fromisoformat(row["retrieved_utc"])
            key = t.astimezone(LONDON).date().isoformat()
            days[key] = max(t, days.get(key, t))
    if not days or max(days.values()) != datetime.fromisoformat(stamp):
        raise ValueError("Library CSV and latest snapshot disagree.")
    for key, end in sorted(days.items()):
        name = f"daily/{key}.json"
        day = json.loads((data / name).read_bytes())
        snapshot = day["snapshot"]
        if (datetime.fromisoformat(snapshot["retrieved_utc"]) != end
                or day["analysis"]["retrieved_utc"] != snapshot["retrieved_utc"]
                or {row["library"] for row in snapshot["libraries"]} != set(LIBRARIES)):
            raise ValueError(f"Incomplete daily report for {key}")
        yield name


def publish_dashboard(destination, files):
    """Bundle only validated public inputs, without changing the collection files."""
    data = destination / "data"
    contents = {name[5:]: (destination / name).read_text(encoding="utf-8")
                for name in files if name.startswith("data/")}
    # Include the history in the version. Backfills may leave the latest timestamp unchanged.
    body = json.dumps(contents, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()
    version = sha256(body).hexdigest()[:24]
    body = json.dumps({"version": version, "files": contents}, ensure_ascii=False,
                      separators=(",", ":")).encode()
    (data / "version.json").write_text(json.dumps({"version": version}), encoding="utf-8")
    (data / f"dashboard-{version}.json").write_bytes(body)
    # A cached manifest may still point to the previous, retired Pages deployment.
    (data / "dashboard.json").write_bytes(body)

    # Only the published site uses bundles. server.py keeps reading its live files.
    script_id = sha256((destination / "script.js").read_bytes()).hexdigest()[:12]
    for name in ASSETS:
        if name.endswith(".html"):
            target = destination / name
            html = target.read_text(encoding="utf-8")
            html = html.replace('src="script.js"', f'data-bundled src="script.js?v={script_id}"')
            target.write_text(html, encoding="utf-8")


def build(destination):
    files = list(ASSETS)
    files.extend(f"stocks/weather/{sky}-{phase}.webp"
                 for sky in SKIES for phase in ("day", "night"))
    files.extend(("data/library.csv", "data/weather.csv", "data/latest.json", "data/analysis.json"))
    files.extend("data/" + name for name in reports(ROOT / "data"))
    destination.mkdir(parents=True, exist_ok=False)
    for name in files:
        source = ROOT / name
        if source.resolve() != source or not source.is_file():
            raise ValueError(f"Expected a regular project file: {name}")
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        copyfile(source, target)
    publish_dashboard(destination, files)
    print(f"Prepared {len(files) + 3} files for GitHub Pages.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="New directory for the website")
    build(parser.parse_args().destination)
