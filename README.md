# Busy Library

**Are the Edward Boyle and Laidlaw libraries busier in warmer weather, or does the pattern change when we compare the same time on different days?**

Busy Library is an interactive dashboard for the University of Leeds. It pairs library headcounts with local weather estimates so readers can explore daily routines and compare occupancy across dates.

## Explore the dashboard

| Page | What to look for |
| --- | --- |
| [Overview](index.html) | See how many people are in each library, how full it is and what the weather is like. |
| [Daily trends](trends.html) | Follow headcounts or occupancy rates alongside temperature and weather conditions. |
| [Weather](weather.html) | Explore the relationship between temperature and occupancy in each library. |
| [Time comparison](time.html) | Compare the same quarter-hour across dates to account for daily routines. |
| [Findings](findings.html) | Review a one-hour drop in headcount and the overall weather pattern. |

The date selector applies to all five pages. **Live** shows the latest available snapshot and uses the last 24 hours for the Weather page. Selecting a date shows the last snapshot from that day, limits Weather to that day and includes earlier dates in Time comparison. All displayed times use Leeds local time.

Open **Methods** to see how the charts are calculated or download the two CSV files.

## How the analysis works

- **Occupancy** is the headcount divided by the library's capacity, expressed as a percentage. A headcount measures people present at one moment. It cannot distinguish arrivals from departures.
- **Sampling** targets one headcount per library every five minutes. The analysis averages three valid readings per quarter-hour and pairs them with one weather estimate using UTC timestamps. Closures and missing or invalid readings leave gaps. A recorded zero is valid.
- **Weather** uses complete quarter-hours shared by both libraries. Each library needs at least 12 paired intervals and variation in both values to calculate Pearson's correlation. A positive value means warmer periods tended to be busier. A negative value means they tended to be quieter.
- **Time comparison** matches each library with itself at the same local time across dates. For example, it compares 10:00 on Monday with 10:00 on Tuesday. It subtracts each time slot's average temperature and occupancy from the corresponding readings, then recalculates the correlation on the same observations. At least 12 distinct time slots must show temperature differences across dates.
- **Findings** highlights the largest combined fall in headcount among one-hour periods with complete readings for both libraries and a change in temperature. This filter applies only to the daily example.

Weekday routines and other factors can still affect attendance. The results describe associations and cannot establish whether weather caused a change in library use.

## Project files

| Path | Contents |
| --- | --- |
| `data/library.csv`, `data/weather.csv` | Timestamped observations used for charts and analysis. |
| `data/latest.json` | Most recent collection snapshot. |
| `data/analysis.json`, `data/daily/` | Current analysis and one report per Leeds calendar date. |
| `python/` | Collection, validation, statistical analysis, tests and site packaging. |
| `layout.js`, `script.js`, `chartscript.js`, `style.css` | Shared navigation, data loading, charts and styling. |
| `stocks/` | Library photographs and day and night weather backgrounds. |

## Data sources

- University of Leeds [library headcounts and capacities](https://floorplans.library.leeds.ac.uk/capacity.json) and [opening hours](https://library.leeds.ac.uk/locations/libraries/). Check the seasonal opening hours in [library_scraper.py](python/library_scraper.py) when the university changes its timetable.
- [Open-Meteo](https://open-meteo.com/en/docs) supplies 15-minute weather estimates near campus (53.8063, −1.5535) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The collector renames the temperature, precipitation and weather code fields and links them to library readings by UTC quarter-hour.
