// Shared navigation for the five independent HTML pages.
const page=document.body.dataset.page;
const title=document.title.split(' · ')[0];
const isDaily=page==='trends'||page==='findings';
const requestedDay=new URLSearchParams(location.search).get('date');
const selectedDay=/^\d{4}-\d{2}-\d{2}$/.test(requestedDay) &&
  Number.isFinite(Date.parse(requestedDay+'T12:00:00Z')) ? requestedDay : null;
if(requestedDay!==null && !selectedDay){
  const url=new URL(location.href);
  url.searchParams.delete('date');
  history.replaceState(null,'',url);
}
function scopedLink(href){
  const url=new URL(href,location.href);
  if(selectedDay)url.searchParams.set('date',selectedDay);
  return url.href;
}
const datePicker=`<label class="calendar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18"/></svg>
          <select aria-label="View data for" id="day" autocomplete="off" disabled><option value="live">Live</option></select>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </label>`;
// Use the same vector from stocks/AdobeStock_654162644.svg in the header and browser tab.
const brandIcon=`<svg xmlns="http://www.w3.org/2000/svg" width="39" height="39" viewBox="0 0 3840 3840" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
  <path d="M1920,240c-19.766,0 -39.536,4.751 -57.422,14.531l-1320,720c-48.18,26.28 -72.424,81.84 -58.828,135c13.596,53.16 61.338,90.469 116.25,90.469l120,0l0,1080c0,66.24 53.76,120 120,120c66.24,0 120,-53.76 120,-120l0,-1080l240,0l0,1200c0,66.24 53.76,120 120,120c66.24,0 120,-53.76 120,-120l0,-1200l360,0l0,1200c0,66.24 53.76,120 120,120c66.24,0 120,-53.76 120,-120l0,-1200l360,0l0,1200c0,66.24 53.76,120 120,120c66.24,0 120,-53.76 120,-120l0,-1200l240,0l0,1080c0,66.24 53.76,120 120,120c66.24,0 120,-53.76 120,-120l0,-1080l120,0c54.912,0 102.654,-37.309 116.25,-90.469c13.596,-53.16 -10.648,-108.72 -58.828,-135l-1320,-720c-17.886,-9.78 -37.656,-14.531 -57.422,-14.531Zm0,256.64l849.374,463.36l-1698.75,0l849.374,-463.36Zm-1102.73,2144.06c-118.742,-0.993 -241.303,10.653 -364.922,39.844c-64.44,15.272 -104.303,79.951 -89.063,144.375c15.24,64.534 79.935,104.462 144.375,89.297c691.679,-163.376 1342.73,303.515 1342.73,303.515c0.843,0.6 1.727,1.066 2.579,1.64c1.92,1.298 3.877,2.574 5.859,3.752c1.452,0.861 2.978,1.548 4.453,2.343c2.342,1.259 4.621,2.419 7.032,3.515c2.111,0.965 4.181,1.98 6.327,2.813c0.396,0.153 0.774,0.32 1.173,0.469l0.234,0c6.368,2.378 12.884,4.376 19.453,5.624c2.011,0.384 4.066,0.658 6.094,0.938c1.096,0.15 2.182,0.35 3.28,0.469c2.644,0.293 5.31,0.351 7.97,0.469c1.716,0.072 3.441,0.235 5.156,0.234c1.715,0.001 3.44,-0.162 5.156,-0.234c5.808,-0.256 11.64,-0.788 17.344,-1.876c6.569,-1.248 13.085,-3.246 19.453,-5.624l0.234,0c0.394,-0.148 0.78,-0.317 1.173,-0.469c6.205,-2.397 12.036,-5.242 17.812,-8.671c1.988,-1.182 3.92,-2.441 5.859,-3.752c1.853,-1.25 3.836,-2.388 5.625,-3.748c16.761,-11.91 657.084,-462.64 1339.69,-301.407c64.44,15.165 129.135,-24.763 144.375,-89.297c15.24,-64.424 -24.623,-129.103 -89.063,-144.375c-648.265,-153.081 -1265.58,173.766 -1467.66,296.953c-163.546,-99.696 -598.786,-332.582 -1102.73,-336.797Zm-457.266,719.297c-66.24,0 -120,53.76 -120,120c0,66.24 53.76,120 120,120l3120,0c66.24,0 120,-53.76 120,-120c0,-66.24 -53.76,-120 -120,-120l-3120,0Z"/>
</svg>`;
const tabIcon=document.createElement('link');
tabIcon.rel='icon';
tabIcon.type='image/svg+xml';
const brandColour=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#111111';
tabIcon.href='data:image/svg+xml,'+encodeURIComponent(brandIcon.replace('currentColor',brandColour));
document.head.append(tabIcon);

document.body.insertAdjacentHTML('afterbegin',`<header>
  <div class="wrap bar">
    <a class="brand" href="./">
      ${brandIcon}Busy Library
    </a>
    <nav aria-label="Pages">
      <a href="./" data-to="overview">Overview</a>
      <a href="trends.html" data-to="trends"><span class="wide-nav">Daily trends</span><span class="short-nav">Trends</span></a>
      <a href="weather.html" data-to="weather">Weather</a>
      <a href="time.html" data-to="time"><span class="wide-nav">Time comparison</span><span class="short-nav">Time</span></a>
      <a href="findings.html" data-to="findings">Findings</a>
    </nav>
    <div class="actions">
      ${datePicker}
    <button class="outline" id="about" aria-label="Methods" title="Methods"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.2"/></svg><span>Methods</span></button>
    </div>
  </div>
</header>
`);
document.querySelector('main').insertAdjacentHTML('afterbegin',`<div class="intro">
    <div>
      <div class="place"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1116 0Z"/><circle cx="12" cy="10" r="2.6"/></svg>University of Leeds</div>
      <h1>${title}</h1>
    </div>
    <div class="stamp"><span id="status" role="status">Loading…</span><button id="refresh" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 10-1 7M20 4v6h-6"/></svg></button></div>
  </div>
  <p id="warning" role="alert" hidden></p>
`);
document.body.insertAdjacentHTML('beforeend',`<footer class="wrap">Busy Library &nbsp;·&nbsp; Student project <span><a href="https://floorplans.library.leeds.ac.uk/capacity.json">University of Leeds</a> · <a href="https://open-meteo.com/">Open-Meteo</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)</span></footer>
<dialog id="methods" aria-labelledby="methods-title">
  <form method="dialog"><button aria-label="Close">×</button></form>
  <h2 id="methods-title">Methods</h2>
  <h3>Date</h3>
  <p>Live follows the latest readings. Pick a Leeds date for its last snapshot, daily weather and comparisons through that date.</p>
  <h3>Occupancy</h3>
  <p><a href="https://floorplans.library.leeds.ac.uk/capacity.json">Leeds headcount</a> ÷ capacity, every 5 min. Leeds time. Gaps reflect <a href="https://library.leeds.ac.uk/locations/libraries/">closures</a> or missing readings.</p>
  <p>30 min change in people · 1 hr change in percentage points (pp). Peaks use recorded values only.</p>
  <h3>Weather</h3>
  <p><a href="https://open-meteo.com/">Open-Meteo</a> estimates every 15 min. Rain covers the previous 15 min. Backgrounds illustrate conditions using estimated <a href="https://gml.noaa.gov/grad/solcalc/solareqns.PDF">daylight</a> in Leeds.</p>
  <h3>Correlation</h3>
  <p>Positive r means warmer periods tended to be busier. Negative r means they tended to be less busy. Near zero, there is little linear relationship.</p>
  <p>Pearson’s r compares temperature with mean occupancy. Minimum 12 complete 15-min intervals shared by both libraries.</p>
  <p>Descriptive |r| bands · Negligible &lt; 0.2 · Weak ≥ 0.2 · Moderate ≥ 0.4 · Strong ≥ 0.6 · Very strong ≥ 0.8. These labels do not test significance.</p>
  <h3>Time adjustment</h3>
  <p>Match each library by time across dates. Subtract each slot’s mean from both variables. Compare raw and adjusted r on matched data.</p>
  <p>Minimum 12 distinct slots per contrast. Cloud comparisons use dry periods. Correlation cannot establish cause.</p>
  <h3>Daily findings</h3>
  <p>We compare one-hour intervals with complete headcounts at both libraries and different temperature readings at the start and end. We show the largest combined drop. This filter applies only to the daily example.</p>
  <div class="downloads"><a href="data/library.csv" download>Library CSV ↓</a><a href="data/weather.csv" download>Weather CSV ↓</a></div>
</dialog>
`);
document.querySelector('[data-to="'+page+'"]').setAttribute('aria-current','page');

// Keep the reading guide available without expanding it on each data refresh.
if(page==='weather'||page==='time'){
  const anchor=document.querySelector(page==='weather'?'#weather-results':'#time-results');
  anchor.insertAdjacentHTML('afterend',`<details class="reading-guide">
    <summary>How to read <em>r</em></summary>
    <p><b>Positive (+)</b> · Warmer periods tend to be busier.</p>
    <p><b>Negative (−)</b> · Warmer periods tend to be less busy.</p>
    <p><b>Near zero</b> · Little linear relationship. The closer <em>r</em> is to +1 or −1, the stronger the link.</p>
    ${page==='time'?'<p>Both numbers use the same readings. The second compares matching times, such as 10 am on two days.</p><p><b>pp/°C</b> · A value of −2 means occupancy averaged 2 percentage points lower per 1°C increase, for example 12% instead of 14%.</p>':''}
    <p>Correlation alone cannot tell us whether temperature caused a change in occupancy.</p>
  </details>`);
}

// Only internal page links follow the selection. CSV downloads remain complete.
for(const link of document.querySelectorAll('header a')){
  link.href=scopedLink(link.href);
}
if(selectedDay){
  const label=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',dateStyle:'medium'}).format(new Date(selectedDay+'T12:00:00Z'));
  if(page==='overview'){
    document.querySelector('h1').textContent='Daily Overview';
    document.querySelector('#stats thead th:last-child').textContent='Day’s peak';
    document.querySelector('#stats h2').textContent='Changes at last reading';
  }
  if(page==='weather')document.querySelector('#weather .place').textContent=label;
  if(page==='time')document.querySelector('#time .place').textContent='Through '+label;
  document.title=(page==='overview'?'Daily Overview':title)+' · '+label+' · Busy Library';
}

// Keep older bookmarks working, including the original Insights section.
if(page==='overview'){
  const oldPage=location.hash.slice(1);
  const target=oldPage==='insights'?'findings':oldPage;
  if(['trends','weather','time','findings'].includes(target))location.replace(target+'.html'+location.search);
}
