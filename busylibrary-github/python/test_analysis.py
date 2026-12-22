"""Run with python3 -B python/test_analysis.py. No network or project data needed."""
import unittest
from datetime import datetime, timezone, timedelta

from analysis import STEP, LIBRARIES, analyse, series_stats, cross_date_stats

END = datetime(2026, 12, 21, 0, 30, tzinfo=timezone.utc)


class AnalysisTests(unittest.TestCase):
    def test_midnight_trend_and_zero_baseline(self):
        points = {END - i * STEP: {"count": abs(6-i), "pct": i} for i in range(13)}
        result = series_stats(points, END)
        self.assertEqual(result["change_30m"], {"people": 6, "percent": None})
        self.assertEqual(result["trend_60m"]["net_pp"], -12)
        self.assertEqual(result["trend_60m"]["slope_pp_per_hour"], -12)
        self.assertEqual(result["peak_today"]["pct"], 6)

    def test_gap(self):
        points = {END - i * STEP: {"count": i+1, "pct": i} for i in range(13)}
        del points[END - 9 * STEP]
        self.assertIsNone(series_stats(points, END)["trend_60m"])
        self.assertEqual(series_stats(points, END)["change_30m"]["percent"], -85.7)
        del points[END - 3 * STEP]
        self.assertIsNone(series_stats(points, END)["change_30m"])

    def test_comparison_and_correlation(self):
        rows, weather = [], []
        end = END + 2 * STEP
        for i in range(36):
            stamp = (end - (35-i)*STEP).isoformat()
            for name, count in zip(LIBRARIES, (i, 40-i)):
                rows.append(dict(library=name, retrieved_utc=stamp, capacity="100",
                                 occupancy=str(count), occupancy_pct=str(count), status="ok"))
            if i % 3 == 0:
                weather.append(dict(weather_utc=stamp, temperature_c=str(i),
                                    interval_seconds="900", precipitation_mm="0"))
        report = analyse(rows, weather, end)
        self.assertEqual(report["comparison"], {"higher": LIBRARIES[0], "gap_pp": 30})
        corr = report["temperature"]["by_library"]
        self.assertEqual([corr[n]["pearson_r"] for n in LIBRARIES], [1, -1])
        self.assertEqual(analyse(rows, [], end)["temperature"]["sample_count"], 0)
        for r in weather:
            r["temperature_c"] = "5"
        self.assertEqual(analyse(rows, weather, end)["temperature"]["by_library"]
                         [LIBRARIES[0]]["status"], "no_variation")
        rows[-1]["status"] = "closed"
        report = analyse(rows, weather, end)
        self.assertIsNone(report["comparison"])
        self.assertIsNone(report["libraries"][LIBRARIES[1]]["change_30m"])
        self.assertEqual(report["temperature"]["sample_count"], 11)
        self.assertIsNone(report["temperature"]["by_library"][LIBRARIES[0]]["pearson_r"])



class DayReportTests(unittest.TestCase):
    def test_static_export_obeys_cutoff_and_refreshes_only_committed_dates(self):
        import csv
        import json
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from analysis import read_day, update

        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            source = folder / "latest.json"
            counts = folder / "library.csv"
            # In summer, 23:00 UTC is already the next day in Leeds.
            start = datetime(2026, 7, 1, 22, 55, tzinfo=timezone.utc)
            stamps = [start + n * STEP for n in range(3)]
            with counts.open("w", newline="") as file:
                writer = csv.writer(file)
                writer.writerow(["retrieved_utc", "library", "status", "capacity", "occupancy",
                                 "occupancy_pct", "weather_utc"])
                for n, stamp in enumerate(stamps):
                    for name in LIBRARIES:
                        writer.writerow([stamp.isoformat(), name, "ok", 100, n, n, ""])
            original = counts.read_bytes()
            first = folder / "daily" / "2026-07-01.json"
            second = folder / "daily" / "2026-07-02.json"
            for n, stamp in enumerate(stamps):
                commit = json.dumps({"retrieved_utc": stamp.isoformat()})
                source.write_text(commit)
                update(folder, since=None if not n else start.date() + (n-1)*timedelta(days=1))
                self.assertEqual(source.read_text(), commit)
                self.assertEqual(counts.read_bytes(), original)
                self.assertEqual(json.loads(first.read_bytes()), read_day(folder, start.date()))
                if not n:
                    self.assertFalse(second.exists())
                    first_mtime = first.stat().st_mtime_ns
                else:
                    self.assertEqual(first.stat().st_mtime_ns, first_mtime)
                    report = json.loads(second.read_bytes())
                    self.assertEqual(report["snapshot"]["retrieved_utc"], stamp.isoformat())
                    self.assertEqual(report, read_day(folder, start.date()+timedelta(days=1)))

    def test_local_day_bounds_and_earlier_comparisons(self):
        # The two Leeds clock-change days last 23 and 25 hours respectively.
        from analysis import LONDON, report_for_day
        for day, hours in [(datetime(2026, 3, 29), 23), (datetime(2026, 10, 25), 25)]:
            with self.subTest(day=day):
                start = day.replace(tzinfo=LONDON).astimezone(timezone.utc)
                stop = start + timedelta(hours=hours)
                rows, weather = [], []
                for t in (start - 3*STEP, start, stop - 3*STEP, stop):
                    weather.append(dict(weather_utc=t.isoformat(), interval_seconds="900",
                                        temperature_c="7", precipitation_mm="0", weather_code="2"))
                    for j in range(3):
                        for name in LIBRARIES:
                            rows.append(dict(library=name, status="ok", capacity="100",
                                             retrieved_utc=(t + j*STEP).isoformat(),
                                             weather_utc=t.isoformat(), occupancy="5", occupancy_pct="5"))
                result = report_for_day(rows, weather, day.date(), stop + 2*STEP)
                self.assertEqual(result["snapshot"]["retrieved_utc"], (stop - STEP).isoformat())
                stats = result["analysis"]["temperature"]
                self.assertEqual(stats["start_utc"], start.isoformat())
                self.assertEqual(stats["end_exclusive_utc"], stop.isoformat())
                self.assertEqual(stats["sample_count"], 2)
                coverage = result["analysis"]["cross_date"]["by_library"][LIBRARIES[0]]
                self.assertEqual(len(coverage["complete_by_date"]), 2)
                self.assertEqual(coverage["complete_by_date"][day.date().isoformat()], 2)
                self.assertIsNone(report_for_day(rows, weather, day.date(), start - STEP))
                early = report_for_day(rows, weather, day.date(), start + 2*STEP)
                self.assertEqual(early["analysis"]["temperature"]["sample_count"], 1)
                self.assertIsNone(report_for_day(rows, [], day.date(), stop)["snapshot"]["weather"])


class MatchedTimeTests(unittest.TestCase):
    def observations(self, effects=(0, 2, 4), temperatures=(0, 1, 2)):
        # Later hours are busier but colder. Within an hour it is +2 pp per degree.
        rows, weather = [], []
        for day, (effect, offset) in enumerate(zip(effects, temperatures)):
            for k in range(12):
                t = END + timedelta(days=day, minutes=15*k)
                weather.append(dict(weather_utc=t.isoformat(), interval_seconds="900",
                                    temperature_c=str(14-k+offset),
                                    precipitation_mm="1" if day==2 else "0",
                                    weather_code=str([0, 3, 61][day])))
                for j in range(3):
                    rows.append(dict(library=LIBRARIES[0], status="ok",
                                     retrieved_utc=(t+j*STEP).isoformat(),
                                     occupancy_pct=str(2*k+effect)))
        return rows, weather

    def result(self, rows, weather, cutoff=END+timedelta(days=3)):
        return cross_date_stats(rows, weather, cutoff)["by_library"][LIBRARIES[0]]

    def test_time_confounding_and_conditions(self):
        rows, weather = self.observations()
        s = self.result(rows,weather)
        self.assertEqual((s["matched_slots"],s["observations"]), (12,36))
        self.assertLess(s["raw_r"],0)
        self.assertEqual(s["adjusted_r"],1)
        self.assertEqual(s["pp_per_c"],2)
        self.assertEqual(s["wet_minus_dry"]["difference_pp"],3)
        self.assertEqual(s["cloudy_minus_clear"]["difference_pp"],2)
        earlier = self.result(rows,weather,END+timedelta(hours=4))
        self.assertEqual(earlier["status"],"no_overlap")
        self.assertIsNone(earlier["pp_per_c"])

    def test_incomplete_closed_and_duplicate_windows(self):
        rows, weather = self.observations()
        rows[-1]["status"]="closed"
        rows[-37]["status"]="negative_count"
        s = self.result(rows+rows,weather+weather)
        self.assertEqual(s["matched_slots"],11)
        self.assertIsNone(s["adjusted_r"])
        self.assertIsNone(s["cloudy_minus_clear"]["difference_pp"])
        self.assertIsNone(s["wet_minus_dry"]["difference_pp"])

    def test_constant_weather_and_constant_occupancy(self):
        s = self.result(*self.observations(temperatures=(0,0,0)))
        self.assertEqual(s["varying_slots"],0)
        self.assertIsNone(s["adjusted_r"])
        s = self.result(*self.observations(effects=(0,0,0)))
        self.assertEqual(s["status"],"constant_occupancy")
        self.assertEqual(s["pp_per_c"],0)
        self.assertIsNone(s["adjusted_r"])

    def test_summer_and_winter_match_by_uk_clock(self):
        rows, weather = self.observations()
        for record in rows+weather:
            key = "retrieved_utc" if "retrieved_utc" in record else "weather_utc"
            when = datetime.fromisoformat(record[key])
            if when.date()==END.date():
                record[key] = (when.replace(month=7)-timedelta(hours=1)).isoformat()
        self.assertEqual(self.result(rows,weather)["observations"],36)


if __name__ == "__main__":
    unittest.main()
