const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const insufficient='No Sufficient Data';
const names = ['Edward Boyle','Laidlaw'];
const uk = {timeZone:'Europe/London'};
const dateKey = new Intl.DateTimeFormat('sv-SE', uk);
const dayTitle = new Intl.DateTimeFormat('en-GB',{...uk, day:'numeric',month:'short',year:'numeric'});
const clock = new Intl.DateTimeFormat('en-GB',{...uk,hour:'2-digit',minute:'2-digit'});
const minutes = 60000;
let historyRows = [], latest, metric = 'pct';
const staleAfter=15*minutes;
let displayedDay=selectedDay;
const visible = [true,true,true,true];

function showStamp() {
  const stamp = new Date(latest.retrieved_utc);
  if(displayedDay){
    $('#status').classList.remove('live');
    $('#status').textContent='Last reading · '+clock.format(stamp)+' UK';
    return;
  }
  const age = Date.now()-stamp;
  const fresh = age>=-minutes && age<staleAfter;
  $('#status').classList.toggle('live',fresh && page==='overview');
  $('#status').textContent = (fresh?(page==='overview'?'Live · ':'Updated · '):'Last · '+dayTitle.format(stamp)+' · ')+clock.format(stamp)+' UK';
}

// Animate only the first successful snapshot. Later refreshes render directly.
let readingsShown=false;
function revealReadings(){
  const cards=$('#cards');
  if(readingsShown)return;
  readingsShown=true;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const finish=()=>{
    cards.classList.remove('revealing');
    cards.removeAttribute('aria-busy');
  };
  if(reduced.matches || document.hidden){finish();return;}
  const counters=[], articles=all('#cards article');
  const duration=820, stagger=90;
  articles.forEach((card,i)=>{
    const delay=i*stagger;
    card.style.setProperty('--enter',delay+'ms');
    for(const el of card.querySelectorAll('[data-count]')){
      counters.push({el,delay,value:Number(el.dataset.count),unit:el.dataset.unit||'',final:el.textContent});
    }
  });
  const start=performance.now();
  cards.classList.add('revealing');
  function frame(now){
    const elapsed=now-start;
    if(reduced.matches || document.hidden || elapsed>=duration+(articles.length-1)*stagger){
      for(const c of counters)c.el.textContent=c.final;
      finish();
      return;
    }
    for(const c of counters){
      const t=Math.max(0,Math.min(1,(elapsed-c.delay)/duration));
      const value=c.value*(1-(1-t)**3);
      const text=t===1?c.final:c.unit?value.toFixed(1)+c.unit:Math.round(value).toLocaleString('en-GB');
      if(c.el.textContent!==text)c.el.textContent=text;
    }
    requestAnimationFrame(frame);
  }
  frame(start);
}

function showLive() {
  names.forEach((name,i)=>{
    const r = latest.libraries.find(row=>row.library===name);
    const ok = r?.status==='ok', closed=r?.status==='closed';
    const capacity = Number(r?.capacity || 0).toLocaleString('en-GB');
    all('.reading')[i].innerHTML = ok ?
      '<strong data-count="'+r.occupancy_pct+'" data-unit="%">'+r.occupancy_pct.toFixed(1)+'%</strong>'+
      '<b class="people" data-count="'+Number(r.occupancy)+'">'+Number(r.occupancy).toLocaleString('en-GB')+'</b> / '+capacity+' people<span>Open</span>' :
      '<strong>'+(closed?'Closed':'—')+'</strong>'+(capacity?'Capacity '+capacity:'No reading')+
      (closed?'':'<span>Unavailable</span>');
  });
  const w=latest.weather;
  const card=$('.weather'), target=$('.weather .reading');
  const time=Date.parse(w?.weather_utc);
  if(!Number.isFinite(time)||!Number.isFinite(w.temperature_c)||!Number.isFinite(w.precipitation_mm)){
    target.textContent='Unavailable';
    card.style.removeProperty('--photo');
    return;
  }
  const [description,,type]=condition(w.weather_code);
  if(type){
    const phase=isLeedsNight(time)?'night':'day';
    card.style.setProperty('--photo','url("stocks/weather/'+type+'-'+phase+'.webp")');
  } else {
    card.style.removeProperty('--photo');
  }
  target.innerHTML='<strong data-count="'+w.temperature_c+'" data-unit="°C">'+w.temperature_c.toFixed(1)+'°C</strong>'+description+
    '<span><svg viewBox="0 0 24 24"><path d="M12 2C10 6 5 11 5 15a7 7 0 0 0 14 0c0-4-5-9-7-13Z"/></svg>'+Number(w.precipitation_mm)+' mm · '+clock.format(time)+'</span>';
}

// Both CSVs are produced locally with fixed, comma-free fields.
function rows(text) {
  const [header,...lines]=text.trim().split(/\r?\n/);
  const keys=header.split(',');
  return lines.map(line=>line.split(',')).filter(cells=>cells.length===keys.length)
    .map(cells=>Object.fromEntries(keys.map((k,i)=>[k,cells[i]])));
}
function merge(libraries,weather) {
  const byTime=new Map();
  function point(time) {
    const t=Math.floor(Date.parse(time)/(5*minutes))*5*minutes;
    if(!byTime.has(t)) byTime.set(t,{t,day:dateKey.format(t),pct:[null,null],people:[null,null],temp:null,closed:[false,false]});
    return byTime.get(t);
  }
  for(const r of libraries){
    const i=names.indexOf(r.library);
    if(i<0)continue;
    const p=point(r.retrieved_utc);
    p.closed[i]=r.status==='closed';
    if(r.status==='ok' && r.occupancy!=='' && r.occupancy_pct!==''){
      p.pct[i]=Number(r.occupancy_pct);
      p.people[i]=Number(r.occupancy);
    }
  }
  for(const r of weather) {
    const p=point(r.weather_utc);
    if(r.temperature_c) p.temp=Number(r.temperature_c);
    if(r.weather_code) p.code=Number(r.weather_code);
    if(r.precipitation_mm) p.mm=Number(r.precipitation_mm);
  }
  return [...byTime.values()].sort((a,b)=>a.t-b.t);
}

// Match three distinct five-minute slots to one temperature, as in temperature.py.
function paired(points){
  const byTime=new Map(points.map(p=>[p.t,p]));
  const result=[];
  for(const p of points){
    if(p.temp===null)continue;
    const group=[p,byTime.get(p.t+5*minutes),byTime.get(p.t+10*minutes)];
    if(!group.every(r=>r && r.pct.every(Number.isFinite)))continue;
    const mean=key=>names.map((_,i)=>group.reduce((sum,r)=>sum+r[key][i],0)/3);
    result.push({t:p.t,temp:p.temp,pct:mean('pct'),people:mean('people')});
  }
  return result;
}

function signed(value, decimals) {
  return (value > 0 ? '+' : '') + value.toFixed(decimals);
}

function paragraph(parent, text) {
  const p=document.createElement('p');
  p.textContent=text;
  parent.append(p);
}

// Use actual temperature readings at both endpoints, with no gaps in library data.
function findDailyDrop(day) {
  let fall=null, hasReadings=false;
  const duration=60*minutes, steps=duration/(5*minutes);
  for(let k=steps;k<day.length;k++) {
    const from=day[k-steps], to=day[k];
    if(to.t-from.t!==duration) continue;
    if(!day.slice(k-steps,k+1).every(p=>p.people.every(Number.isFinite))) continue;
    if(!Number.isFinite(from.temp)||!Number.isFinite(to.temp))continue;
    hasReadings=true;
    // Only compare changes visible at the same precision as the displayed readings.
    const delta=Number(to.temp.toFixed(1))-Number(from.temp.toFixed(1));
    if(delta===0)continue;
    // Rank intervals by the net drop across both libraries. Show the larger fall first.
    const changes=from.people.map((count,j)=>count-to.people[j]);
    const drop=changes[0]+changes[1];
    if(drop>0 && (!fall || drop>fall.drop)){
      fall={from,to,i:changes[0]>=changes[1]?0:1,drop,delta};
    }
  }
  return {fall,hasReadings};
}

function showDaily() {
  const key=dateKey.format(new Date(latest.retrieved_utc));
  const day=historyRows.filter(p=>p.day===key);
  if(!day.length) return;
  if(page==='findings'){
    showObservations(day);
    return;
  }
  const peaks=[];
  names.forEach((name,i)=>{
    if(!visible[i])return;
    const valid=day.filter(p=>Number.isFinite(p[metric][i]));
    if(!valid.length) {
      peaks.push(name+' —');
      return;
    }
    const peak=valid.reduce((a,b)=>b[metric][i]>a[metric][i]?b:a);
    const amount=metric==='people'?peak.people[i]+(peak.people[i]===1?' person':' people'):peak.pct[i].toFixed(2)+'%';
    peaks.push(name+' '+amount+' at '+clock.format(peak.t));
  });
  $('#peaks').textContent=peaks.length?'Peaks · '+peaks.join(' · '):'';
  $('#peaks').hidden=!peaks.length;

}

// The selected hour always has a drop at library i. Compare the other one separately.
function describeDailyDrop({from,to,i,delta}){
  const other=1-i;
  const change=to.people[other]-from.people[other];
  const people=change<0?'Both libraries had fewer people.':
    'Headcount fell at '+names[i]+(change>0?' but rose at ':' and stayed the same at ')+names[other]+'.';
  const weather='Temperature '+(delta>0?'rose':'fell')+' by '+Math.abs(delta).toFixed(1)+'°C.';
  return weather+' '+people;
}

function showObservations(day){
  const findings=$('#observations');
  findings.replaceChildren();
  const {fall,hasReadings}=findDailyDrop(day);
  if(fall){
    const {from,to,i}=fall;
    const readings=document.createElement('dl');
    function addReading(label,value){
      const dt=document.createElement('dt'), dd=document.createElement('dd');
      dt.textContent=label;
      dd.textContent=value;
      readings.append(dt,dd);
    }
    const interval=document.createElement('p');
    interval.className='drop-interval';
    const note=document.createElement('span');
    note.textContent='Largest one-hour drop in combined headcount with a temperature change';
    interval.append(clock.format(from.t)+'–'+clock.format(to.t)+' ',note);
    findings.append(interval);
    for(const k of [i,1-i]){
      addReading(names[k],from.people[k]+' → '+to.people[k]+(to.people[k]===1?' person':' people'));
    }
    addReading('Temperature',from.temp.toFixed(1)+'°C → '+to.temp.toFixed(1)+'°C');
    findings.append(readings);
    paragraph(findings,describeDailyDrop(fall));
    revealChart(findings);
  }
  else {
    paragraph(findings,hasReadings?'No one-hour headcount drop coincided with a temperature change.':insufficient);
  }
}

// Use the same rounded Pearson r as the chart. Bands describe magnitude only.
function correlationLabel(r){
  if(!Number.isFinite(r)) return null;
  const magnitude=Math.abs(r);
  if(magnitude<0.2) return 'Negligible';
  const band=magnitude<0.4?'Weak':magnitude<0.6?'Moderate':magnitude<0.8?'Strong':'Very strong';
  return band+(r>0?' positive':' negative');
}

// Describe the sign only when the project classifies the relationship as non-negligible.
function trendDirection(r){
  if(!Number.isFinite(r))return null;
  return Math.abs(r)<0.2?0:Math.sign(r);
}

// Group the two libraries only when their results tell the same story.
function describePatterns(rows){
  const groups=new Map();
  for(const {name,before,after} of rows){
    const direction=trendDirection(before), matched=trendDirection(after);
    if(direction===null && matched===null)continue;
    const key=direction+'/'+matched;
    if(!groups.has(key))groups.set(key,{direction,matched,libraries:[]});
    groups.get(key).libraries.push(name);
  }
  return Array.from(groups.values(),({direction,matched,libraries})=>{
    const both=libraries.length===2;
    const subject=both?'Both libraries':libraries[0];
    const where=both?'at either library':'at '+subject;
    const tendency=d=>d>0?'busier':'less busy';
    if(matched===null){
      return direction===0?'Temperature showed little link to occupancy '+where+'.':
        subject+' tended to be '+tendency(direction)+' in warmer periods.';
    }
    const intro=both?'both libraries':subject;
    if(matched===0){
      if(direction)return subject+' tended to be '+tendency(direction)+' in warmer periods. The link was negligible at matching times.';
      return 'At matching times, temperature showed little link to occupancy '+where+'.';
    }
    if(direction && direction!==matched){
      return subject+' tended to be '+tendency(direction)+' in warmer periods overall. However, when we compared the same time across days, '+
        (both?'both':'it')+' tended to be '+tendency(matched)+' on the warmer day.';
    }
    return 'At the same time on different days, '+intro+' tended to be '+tendency(matched)+' on the warmer day.';
  }).join(' ');
}

function matchedReadings(entries){
  return entries.map((s,i)=>({name:names[i],before:s.raw_r,after:s.adjusted_r,dates:s.complete_by_date}))
    .filter(row=>Number.isFinite(row.after));
}

function caution(matched){
  if(!matched.length)return 'Time of day may also play a role. These readings cannot show cause and effect.';
  const days=[...new Set(matched.flatMap(row=>Object.keys(row.dates||{})))].sort();
  if(days.length===2){
    const weekday=new Intl.DateTimeFormat('en-GB',{...uk,weekday:'long'});
    const [a,b]=days.map(day=>weekday.format(new Date(day+'T12:00:00Z')));
    if(a!==b)return 'Only '+a+' and '+b+' were compared. Different routines could explain the pattern.';
    return 'Only two dates were compared. These readings cannot show cause and effect.';
  }
  return 'Daily routines may differ. These readings cannot show cause and effect.';
}

function addNote(parent,text){
  const note=document.createElement('p');
  note.className='interpretation-note';
  note.textContent=text;
  parent.append(note);
}

function showCorrelationFinding(entries,temperature){
  const verdict=$('#verdict');
  verdict.replaceChildren();
  // Never combine matched results and last-24-hour estimates in one comparison.
  const matched=matchedReadings(entries);
  const adjusted=matched.length>0;
  const series=adjusted?matched:names.map(name=>({name,before:temperature?.by_library?.[name]?.pearson_r}));
  const summary=describePatterns(series);
  if(!summary){
    verdict.textContent=insufficient;
    return;
  }
  const scope=document.createElement('span');
  const date=dayTitle.format(new Date(latest.retrieved_utc));
  const span=adjusted?(displayedDay?'Through '+date:'All dates'):(displayedDay?date:'Last 24h');
  scope.textContent='Temperature vs occupancy · '+span+(adjusted?' · Time-adjusted':' · Unadjusted');
  verdict.append(scope);
  paragraph(verdict,summary);
  addNote(verdict,caution(matched));
  revealChart(verdict);
}

let plotted=[];
function explainWeather(temperature) {
  $('#weather-results .interpretation-note')?.remove();
  const {sample_count:n,minimum_pairs:min,by_library:results}=temperature;
  const rs=names.map(name=>results[name].pearson_r);
  $('#weather-summary').textContent=n<min?insufficient:'';
  $('#weather-results').hidden=n<min;
  if(n<min) return;
  const message=describePatterns(names.map((name,i)=>({name,before:rs[i]})));
  $('#weather-summary').textContent=message||'Temperature or occupancy stayed constant.';
  const coefficients=$('#coefficients');
  coefficients.replaceChildren();
  names.forEach((name,i)=>{
    const p=document.createElement('p');
    const number=document.createElement('strong');
    const label=correlationLabel(rs[i]);
    number.textContent=label?'r = '+signed(rs[i],3):'r undefined';
    p.append(name,number);
    if(label){
      const strength=document.createElement('span');
      strength.textContent=label;
      p.append(strength);
    }
    coefficients.append(p);
  });
  const start=Date.parse(temperature.start_utc), end=Date.parse(temperature.end_exclusive_utc);
  const samples=paired(historyRows.filter(p=>p.t>=start && p.t<end));
  plotted=samples.length===n?samples:[];
  scatterPlot(plotted);
  const measured=historyRows.filter(p=>p.t>=start && p.t<end && Number.isFinite(p.mm));
  const dry=measured.length && measured.every(p=>p.mm===0);
  $('#weather-evidence').textContent=n+' × 15 min · Unadjusted'+(dry?' · No rain recorded':'');
  if(message)addNote($('#weather-results'),caution([]));
}

function explainTime(data) {
  const results=$('#time-results');
  results.replaceChildren();
  const entries=names.map(name=>data.by_library[name]);
  const ready=matchedReadings(entries);
  if(ready.length){
    const caption=document.createElement('strong');
    caption.className='comparison-label';
    caption.textContent='Before → after accounting for time of day';
    results.append(caption);
  }
  entries.forEach((s,i)=>{
    const values=[];
    if(Number.isFinite(s.adjusted_r)){
      const raw=Number.isFinite(s.raw_r)?signed(s.raw_r,3):'—';
      values.push('r '+raw+' → '+signed(s.adjusted_r,3)+' ('+correlationLabel(s.adjusted_r)+')');
      if(Number.isFinite(s.pp_per_c)) values.push(signed(s.pp_per_c,3)+' pp/°C');
    }
    for(const [key,label] of [['cloudy_minus_clear','Cloudy − clear'],['wet_minus_dry','Wet − dry']]){
      const value=s[key]?.difference_pp;
      if(Number.isFinite(value))values.push(label+' '+signed(value,2)+' pp');
    }
    if(values.length)paragraph(results,names[i]+' · '+values.join(' · '));
  });
  $('#time-summary').textContent=ready.length?describePatterns(ready):
    results.childElementCount?'Weather contrasts':insufficient;
  if(ready.length)addNote(results,caution(ready));
  showCoverage();
}

function showAnalysis(report) {
  if(page==='weather')return explainWeather(report.temperature);
  if(page==='time')return explainTime(report.cross_date);
  if(page==='findings'){
    return showCorrelationFinding(names.map(name=>report.cross_date.by_library[name]),report.temperature);
  }
  showOverview(report);
}

function showOverview(report) {
  const comparison = report.comparison;
  const status = name => report.libraries[name].status;
  const available = names.filter(name => status(name)==='ok');
  let summary='';
  if(comparison){
    summary=comparison.higher
      ? comparison.higher+' leads by '+comparison.gap_pp.toFixed(2)+' pp'
      : 'Equal occupancy';
  } else if(available.length===1){
    const name=available[0], change=report.libraries[name].change_30m;
    if(change)summary=name+' · '+(change.people?signed(change.people,0)+(Math.abs(change.people)===1?' person':' people'):'No change')+' in 30 min';
  }
  $('#comparison').textContent = summary;
  const body = $('#stats tbody');
  body.replaceChildren();
  for (const name of names) {
    const {status,change_30m:change,trend_60m:trend,peak_today:peak} = report.libraries[name];
    const missing = status==='closed' ? 'Closed' : '—';
    const delta = change ? signed(change.people,0) +
      (change.percent===null?'':' ('+signed(change.percent,1)+'%)') : missing;
    const hourly = trend ? signed(trend.net_pp,3)+' pp' : missing;
    const high = peak ? peak.pct.toFixed(2)+'% at '+clock.format(new Date(peak.time_utc)) : '—';
    const row = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = name;
    row.append(th);
    [delta,hourly,high].forEach((value,i)=>{
      const cell = row.insertCell();
      cell.dataset.label = $('#stats thead tr').cells[i+1].textContent;
      cell.textContent = value;
    });
  }
  $('#stats').hidden=false;
}

function noReport(){
  for(const el of all('#stats,#weather-results,#coverage'))el.hidden=true;
  for(const el of all('#time-results,#comparison'))el.replaceChildren();
  for(const el of all('#time-summary,#weather-summary,#verdict'))el.textContent='Analysis unavailable';
}

async function loadAnalysis() {
  try {
    for (let i=0;i<3;i++){
      const report = JSON.parse(await read('analysis.json'));
      if (report.retrieved_utc===latest.retrieved_utc) {
        showAnalysis(report);
        return;
      }
      if (i<2) await new Promise(resolve=>setTimeout(resolve,2000));
    }
  } catch(error) {
    console.warn('Analysis unavailable',error);
  }
  noReport();
}

// Pages publishes one consistent set of readings, reports and CSV downloads.
// The local Python server has no CDN and keeps using its original endpoints.
const bundled=document.currentScript?.hasAttribute('data-bundled');
let dashboard=null;
async function fetchData(file){
  const response=await fetch('data/'+file,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error(file);
  return response.json();
}
async function readBundle(path,expected){
  const {version,files}=await fetchData(path);
  const snapshot=JSON.parse(files['latest.json']);
  const stamp=Date.parse(snapshot.retrieved_utc);
  const analysis=JSON.parse(files['analysis.json']);
  if(!/^[0-9a-f]{24}$/.test(version)||(expected&&version!==expected)||
     !Number.isFinite(stamp)||analysis.retrieved_utc!==snapshot.retrieved_utc||
     !files['library.csv']?.includes('\n'+snapshot.retrieved_utc+',')||
     !files['weather.csv']?.includes('\n'+snapshot.weather?.weather_utc+',')){
    throw Error('Incomplete dashboard');
  }
  // Ignore stale responses, including an older copy from before a backfill.
  if(dashboard&&(stamp<dashboard.stamp||(stamp===dashboard.stamp&&
      files['library.csv'].length<dashboard.files['library.csv'].length))){
    throw Error('Older deployment');
  }
  return {version,stamp,files};
}
async function syncDashboard(force){
  const check=force?Date.now():Math.floor(Date.now()/minutes);
  let next;
  try{
    const {version}=await fetchData('version.json?v='+check);
    if(typeof version!=='string'||!/^[0-9a-f]{24}$/.test(version))throw Error('Invalid version');
    if(dashboard?.version===version){
      if(!force&&Date.now()-dashboard.stamp<7*minutes)return;
      // Check the stable URL if the manifest may be stale.
      next=await readBundle('dashboard.json?v='+Date.now());
    }else{
      next=await readBundle('dashboard-'+version+'.json',version);
    }
  }catch(error){
    // A cached manifest can point to a retired deployment. Retry atomically.
    next=await readBundle('dashboard.json?retry='+Date.now());
  }
  if(next.version===dashboard?.version)return;
  dashboard=next;
  const files=next.files;
  for(const link of all('.downloads a[download]')){
    const file=link.download||link.getAttribute('href').split('/').pop();
    if(!files[file])continue;
    const url=URL.createObjectURL(new Blob([files[file]],{type:'text/csv'}));
    if(link.href.startsWith('blob:'))URL.revokeObjectURL(link.href);
    link.download=file;
    link.href=url;
  }
}

async function read(file) {
  if(bundled){
    if(typeof dashboard.files[file]!=='string')throw Error(file);
    return dashboard.files[file];
  }
  const response=await fetch('data/'+file,{cache:'no-store'});
  if(!response.ok) throw Error(file);
  return response.text();
}
// Explicit dates stay pinned. A bare URL follows the feed, including recovery.
const showLatest=!selectedDay && new URLSearchParams(location.search).get('latest')==='1';
if(showLatest){
  for(const link of all('header a')){
    const url=new URL(link.href);
    url.searchParams.set('latest','1');
    link.href=url.href;
  }
}
const dayPicker=$('#day');
function populateCalendar(records,cutoff){
  const dates=new Map();
  for(const row of records){
    const t=Date.parse(row.retrieved_utc);
    if(t<=cutoff){
      const key=dateKey.format(t);
      if(!dates.has(key))dates.set(key,dayTitle.format(t));
    }
  }
  const keys=[...dates.keys()].sort().reverse();
  if(keys.join()!==Array.from(dayPicker.options).slice(1).map(opt=>opt.value).join()){
    dayPicker.replaceChildren(new Option('Live','live'),...keys.map(key=>new Option(dates.get(key),key)));
  }
  if(selectedDay && !dates.has(selectedDay)){
    const url=new URL(location.href);
    url.searchParams.delete('date');
    location.replace(url);
    return false;
  }
  dayPicker.value=displayedDay||'live';
  dayPicker.disabled=false;
  return true;
}
function updateDay(){
  if(!latest || !isDaily)return;
  $('.day-label').textContent=dayTitle.format(new Date(latest.retrieved_utc));
  showDaily();
  if(page==='trends')renderChart();
}
// Relative URLs also work below a GitHub Pages project path.
async function readDay(day){
  const report=JSON.parse(await read('daily/'+day+'.json'));
  const stamp=report?.snapshot?.retrieved_utc;
  if(!stamp || dateKey.format(new Date(stamp))!==day || report.analysis?.retrieved_utc!==stamp){
    throw Error('Daily report does not match the selected date');
  }
  return report;
}

// Check the entire Leeds day in UTC slots, including 23/25-hour clock changes.
// A failed request stays a gap. Require 95% usable coverage for each series.
async function previousReport(points){
  const today=dateKey.format(Date.now()), days=new Map();
  for(const p of points){
    if(p.day>=today)continue;
    if(!days.has(p.day))days.set(p.day,[]);
    days.get(p.day).push(p);
  }
  for(const [day,group] of [...days].reverse()){
    const start=group[0].t, end=group.at(-1).t;
    if(clock.format(start)!=='00:00'||clock.format(end)!=='23:55')continue;
    if(end-start!==(group.length-1)*5*minutes)continue;
    if(names.some((_,i)=>group.filter(p=>p.closed[i]||Number.isFinite(p.pct[i])).length<group.length*.95))continue;
    if(group.filter(p=>Number.isFinite(p.temp)&&Number.isFinite(p.mm)).length<group.length*.95/3)continue;
    try{
      const report=await readDay(day);
      const snapshot=report.snapshot;
      if(Math.floor(Date.parse(snapshot.retrieved_utc)/(5*minutes))*5*minutes===end &&
         snapshot.weather && names.every(name=>snapshot.libraries.some(r=>r.library===name && ['ok','closed'].includes(r.status))))return report;
    }catch(error){ console.warn('Archive unavailable',day,error); }
  }
  return null;
}

// Keep automatic fallback out of the URL so the next refresh can return to Live.
const liveLabels=all('h1,#stats thead th:last-child,#stats h2,#weather .place,#time .place')
  .map(el=>[el,el.textContent]);
const liveTitle=document.title;
function showFeedState(delayed,stamp){
  const label=displayedDay?dayTitle.format(Date.parse(latest.retrieved_utc)):'';
  const warning=$('#warning');
  warning.hidden=!delayed;
  const last=Number.isFinite(stamp)?dayTitle.format(stamp)+' · '+clock.format(stamp)+' UK':'unavailable';
  const message=delayed?'Live updates delayed · '+(label?'Showing '+label+' archive · ':'')+'Last update '+last:'';
  if(warning.textContent!==message)warning.textContent=message;
  dayPicker.options[0].textContent=delayed?'Latest reading':'Live';
  dayPicker.options[0].disabled=!Number.isFinite(stamp);
  for(const [el,text] of liveLabels)if(el.textContent!==text)el.textContent=text;
  document.title=liveTitle;
  if(!delayed)return;
  if(page==='overview')$('h1').textContent=label?'Daily Overview':'Latest reading';
  document.title=$('h1').textContent+' · '+(label||'Delayed')+' · Busy Library';
  if(!label)return;
  if(page==='overview'){
    $('#stats thead th:last-child').textContent='Day’s peak';
    $('#stats h2').textContent='Changes at last reading';
  }
  if(page==='weather')$('#weather .place').textContent=label;
  if(page==='time')$('#time .place').textContent='Through '+label;
}

async function refresh(force=false){
  if($('#refresh').disabled)return;
  $('#refresh').disabled=true;
  if(page==='overview' && !readingsShown)$('#cards').setAttribute('aria-busy','true');
  try{
    let offline=false;
    if(bundled){
      try{ await syncDashboard(force); }
      catch(error){
        if(!dashboard)throw error;
        offline=true;
        console.warn('Keeping the last complete dashboard',error);
      }
    }
    const [current,lib]=await Promise.all([
      read('latest.json').then(JSON.parse).catch(()=>null),read('library.csv')
    ]);
    const records=rows(lib);
    if(!records.length)throw Error('Empty history');
    const stamp=Array.isArray(current?.libraries)&&current.libraries.length?Date.parse(current.retrieved_utc):NaN;
    const age=Date.now()-stamp;
    const delayed=!Number.isFinite(age)||age>=staleAfter||age < -minutes;
    if(showLatest&&!delayed){
      const url=new URL(location.href);
      url.searchParams.delete('latest');
      location.replace(url);
      return;
    }
    if(selectedDay&&!populateCalendar(records,Infinity))return;
    const fallback=delayed&&!selectedDay&&!showLatest;
    const weather=page==='overview'?(fallback?await read('weather.csv').catch(()=>''):''):await read('weather.csv');
    const points=weather?merge(records,rows(weather)):[];
    const archive=selectedDay?await readDay(selectedDay):fallback?await previousReport(points):null;
    if(!archive&&!Number.isFinite(stamp))throw Error('No usable snapshot');
    latest=archive?archive.snapshot:current;
    displayedDay=archive?dateKey.format(Date.parse(latest.retrieved_utc)):null;
    if(!selectedDay)populateCalendar(records,delayed?Infinity:stamp);
    if(selectedDay)$('#warning').hidden=true;
    else showFeedState(delayed,stamp);
    showStamp();
    if(page==='overview'){
      showLive();
      revealReadings();
    }
    else {
      const cutoff=Date.parse(latest.retrieved_utc);
      historyRows=points.filter(p=>p.t<=cutoff);
      if(!historyRows.length)throw Error('No observations');
      updateDay();
    }
    if(page!=='trends'){
      if(archive)showAnalysis(archive.analysis);
      else await loadAnalysis();
    }
    if(offline){
      $('#status').classList.remove('live');
      if(!displayedDay)$('#status').textContent='Last · '+dayTitle.format(stamp)+' · '+clock.format(stamp)+' UK';
      if($('#warning').hidden){
        $('#warning').hidden=false;
        $('#warning').textContent='Update delayed · Showing saved data';
      }
    }
  }catch(error){
    noReport();
    $('#cards')?.removeAttribute('aria-busy');
    console.error(error);
    $('#status').classList.remove('live');
    $('#status').textContent=latest?'Last · '+clock.format(new Date(latest.retrieved_utc))+' UK':'Data unavailable';
    $('#warning').hidden=false;
    $('#warning').textContent=location.protocol==='file:'?'Run python3 -B server.py · Open http://127.0.0.1:8000/':'Update failed. Try refreshing.';
  }finally{ $('#refresh').disabled=false; }
}
$('#about').onclick=()=>$('#methods').showModal();
$('#refresh').onclick=()=>refresh(true);
dayPicker.onchange=()=>{
  const url=new URL(location.href);
  url.searchParams.delete('latest');
  if(dayPicker.value==='live'){
    url.searchParams.delete('date');
    if(!selectedDay && displayedDay)url.searchParams.set('latest','1');
  }
  else url.searchParams.set('date',dayPicker.value);
  location.assign(url);
};
window.addEventListener('pageshow',event=>{
  if(event.persisted){
    dayPicker.value=displayedDay||'live';
    refresh();
  }
});
all('[data-mode]').forEach(button=>button.onclick=()=>{
  metric=button.dataset.mode;
  all('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b===button));
  updateDay();
});
all('[data-line]').forEach((button,i)=>button.onclick=()=>{
  if(visible[i]&&visible.filter(Boolean).length===1)return;
  visible[i]=!visible[i];
  button.setAttribute('aria-pressed',visible[i]);
  updateDay();
});
if(page==='trends')$('#table-toggle').onclick=()=>{
  const table=$('#table');
  table.hidden=!table.hidden;
  $('#table-toggle').setAttribute('aria-expanded',!table.hidden);
  $('#table-toggle span').textContent=table.hidden?'View table':'Hide table';
};
// Setting an SVG's height also triggers ResizeObserver. Only redraw on width changes.
if(page==='weather'||page==='trends'){
  const plot=$(page==='weather'?'#scatter':'#plot');
  new ResizeObserver(()=>{
    if(!plot.clientWidth || plot.clientWidth===Number(plot.dataset.drawnWidth))return;
    if(page==='weather' && plotted.length)scatterPlot(plotted);
    if(page==='trends' && historyRows.length)renderChart();
  }).observe(plot);
}
refresh();
setInterval(refresh,60000);
