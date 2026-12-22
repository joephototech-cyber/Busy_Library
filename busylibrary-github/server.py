"""Run Busy Library locally with: python3 -B server.py"""

import argparse
import fcntl
import json
import re
import signal
import sys
import time
from datetime import date, datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
from urllib.parse import parse_qs, urlsplit
from io import BytesIO

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "python"))
import collect
import analysis

DATA = ROOT / "data"
DATA_FILES = {"analysis.json", "latest.json", "library.csv", "weather.csv"}
WEB_FILES = {
    "index.html", "trends.html", "weather.html", "time.html", "findings.html",
    "style.css", "layout.js", "script.js", "chartscript.js",
    "stocks/Edward_Boyle.jpg", "stocks/laidlaw.jpg",
}
WEB_FILES.update(
    f"stocks/weather/{condition}-{phase}.webp"
    for condition in ("clear", "partly", "cloud", "fog", "rain", "snow", "storm")
    for phase in ("day", "night")
)


class Handler(SimpleHTTPRequestHandler):
    """Only publish the page and its data, never the project directory."""

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def day_report(self, query):
        # Dates are values, never file paths. Historical requests cannot update live files.
        value = parse_qs(query).get("date", [""])[0]
        try:
            day = date.fromisoformat(value)
        except ValueError:
            return self.send_error(400, "Invalid date")
        try:
            result = analysis.read_day(self.server.data_dir, day)
            if result is None:
                return self.send_error(404, "No data for this day")
            body = json.dumps(result, allow_nan=False).encode("utf-8")
        except (OSError, ValueError, KeyError, TypeError):
            return self.send_error(503, "Snapshot unavailable")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Collection-Mode", self.server.mode)
        self.end_headers()
        return BytesIO(body)

    def send_head(self):
        url = urlsplit(self.path)
        route = url.path
        if route == "/data/day.json":
            return self.day_report(url.query)
        if route == "/":
            if (ROOT / "index.html").is_file():
                route = "/index.html"
            else:
                route = "/data/latest.json"

        if route.startswith("/data/") and route[6:] in DATA_FILES:
            path = self.server.data_dir / route[6:]
        elif re.fullmatch(r"/data/daily/[0-9]{4}-[0-9]{2}-[0-9]{2}\.json", route):
            folder = self.server.data_dir / "daily"
            if folder.is_symlink():
                return self.send_error(404)
            path = folder / route.rsplit("/", 1)[1]
        elif route.startswith("/") and route[1:] in WEB_FILES:
            path = ROOT / route[1:]
        else:
            return self.send_error(404)

        if not path.is_file() or path.is_symlink():
            return self.send_error(404)
        self.send_response(200)
        mime = self.guess_type(str(path))
        self.send_header("Content-Type", mime if mime.startswith("image/") else mime + "; charset=utf-8")
        self.send_header("X-Collection-Mode", self.server.mode)
        self.end_headers()
        return path.open("rb")


def sample(server, preview):
    # collect.py holds this same lock while it waits for or runs a timed job.
    with open(collect.__file__, "rb") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            state = json.loads((DATA / "latest.json").read_text(encoding="utf-8"))
            start = state.get("scheduled_start_utc")
            if start and collect.now() < datetime.fromisoformat(start):
                mode, folder = "preview", preview
            else:
                # An independent collector already owns the current readings.
                server.mode, server.data_dir = "shared", DATA
                print("Using the scheduled collector.", flush=True)
                return
        else:
            mode, folder = "live", DATA

        collect.DATA = folder
        try:
            collect.collect()
        finally:
            collect.DATA = DATA
        server.mode, server.data_dir = mode, folder


def run_collector(server, preview, stop):
    while not stop.is_set():
        try:
            sample(server, preview)
        except (OSError, ValueError, KeyError) as error:
            print(f"Could not update data: {error}", file=sys.stderr, flush=True)
        # Stay aligned with the five-minute boundaries used by collect.py.
        stop.wait(collect.PERIOD - time.time() % collect.PERIOD)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Use a port from 1 to 65535.")
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as error:
        parser.error(f"Cannot start server: {error}. Try --port 8001.")

    DATA.mkdir(exist_ok=True)
    stop = Event()
    def interrupt(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupt)
    with server, TemporaryDirectory(prefix="library-flow-") as preview:
        server.data_dir, server.mode = DATA, "starting"
        worker = Thread(target=run_collector, args=(server, Path(preview), stop))
        # This reader never performs network requests or writes to the collector's files.
        analyst = Thread(target=analysis.watch, args=(DATA, stop), daemon=True)
        worker.start()
        analyst.start()
        print(f"Open http://127.0.0.1:{args.port}/  |  Ctrl+C to stop", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()
            worker.join()
            analyst.join(timeout=2)
            print("Server stopped.", flush=True)


if __name__ == "__main__":
    main()
