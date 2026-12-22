// Group the Open-Meteo weather codes into conditions, never a numeric severity scale.
function condition(code) {
  if (code===0) return ['Clear','#ffdb79','clear'];
  if (code===1) return ['Mainly clear','#ffedb8','clear'];
  if (code===2) return ['Partly cloudy','#d1e7f4','partly'];
  if (code===3) return ['Overcast','#d3d5d8','cloud'];
  if ([45,48].includes(code)) return ['Fog','#e8e8e8','fog'];
  if ([51,53,55,56,57].includes(code)) return ['Drizzle','#add6f2','rain'];
  if ([61,63,65,66,67].includes(code)) return ['Rain','#73afe3','rain'];
  if ([80,81,82].includes(code)) return ['Showers','#91c6ee','rain'];
  if ([71,73,75,77,85,86].includes(code)) return ['Snow','#e4f3ff','snow'];
  if ([95,96,97,99].includes(code)) return ['Storm','#464f61','storm'];
  return ['Unknown','#efefef',''];
}

// Estimate daylight at the Leeds weather coordinates, using the reading's UTC time.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
function isLeedsNight(time){
  const t=new Date(time), year=t.getUTCFullYear();
  const {cos,sin,PI}=Math, rad=PI/180;
  const start=Date.UTC(year,0,1);
  const g=2*PI*(t-start-12*3600000)/(Date.UTC(year+1,0,1)-start);
  const offset=229.18*(0.000075+0.001868*cos(g)-0.032077*sin(g)
    -0.014615*cos(2*g)-0.040849*sin(2*g));
  const decl=0.006918-0.399912*cos(g)+0.070257*sin(g)
    -0.006758*cos(2*g)+0.000907*sin(2*g)-0.002697*cos(3*g)+0.00148*sin(3*g);
  const latitude=53.8063*rad, longitude=-1.5535;
  const utcMinutes=t.getUTCHours()*60+t.getUTCMinutes();
  const angle=((utcMinutes+offset)/4+longitude-180)*rad;
  const cosine=sin(latitude)*sin(decl)+cos(latitude)*cos(decl)*cos(angle);
  return cosine<cos(90.833*rad);
}

function weatherIcon(type,night) {
  const moon='<path d="M19 16A9 9 0 0 1 8 4a9 9 0 1 0 11 12Z"/>';
  const disc = '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>';
  const cloud = '<path d="M6 16a4 4 0 0 1 0-8 6 6 0 0 1 11.7 1A3.5 3.5 0 1 1 18 16Z"/>';
  if (type==='clear') return night ? moon : disc;
  if (type==='fog') return '<path d="M3 7h14M6 12h15M3 17h15"/>';
  if (type==='partly' && night) return '<g transform="translate(1 -1) scale(.65)">'+moon+'</g><g transform="translate(5 7) scale(.78)">'+cloud+'</g>';
  if (type==='partly') return '<path d="M5 10A4 4 0 0 1 11 5M5 3l1 1M2 7h1M9 1v2"/><g transform="translate(3 5) scale(.85)">'+cloud+'</g>';
  if (type==='rain') return cloud+'<path d="M8 19l-1 2m6-2-1 2m6-2-1 2"/>';
  if (type==='snow') return cloud+'<path d="M6 20h.5m5 1h.5m5-1h.5"/>';
  if (type==='storm') return cloud+'<path d="M13 15l-3 4h4l-3 4"/>';
  return type==='cloud'?cloud:'';
}

// Draw the entire quarter-hour. Do not carry a condition across a missing sample.
function weatherStrip(day,x,y) {
  const runs=[];
  for (const p of day) {
    if (p.code==null) continue;
    const [label,dayColour,icon]=condition(p.code);
    const night=(icon==='clear'||icon==='partly') && isLeedsNight(p.t);
    // Follow the same local daylight boundary as the sun and moon icons.
    const colour=night ? (icon==='partly'?'#536881':p.code===0?'#243957':'#374e6b') : dayColour;
    const last=runs.at(-1);
    if (last && last.label===label && last.night===night && last.end===p.t) last.end+=15*minutes;
    else runs.push({start:p.t,end:p.t+15*minutes,label,colour,icon,night});
  }
  return runs.map(r=>{
    const left=x(r.start), width=x(r.end)-left;
    const ink=r.night || r.icon==='storm' ? '#fff' : 'var(--ink)';
    const showText=width>r.label.length*6.5+35;
    const centre=left+width/2;
    const iconLeft=centre-8-(showText?r.label.length*3+3:0);
    let mark='<rect x="'+left+'" y="'+y+'" width="'+width+'" height="28" rx="4" fill="'+r.colour+'" stroke="white"/>';
    if(width>=21)mark+='<g transform="translate('+iconLeft+' '+(y+6)+') scale(.67)" stroke="'+ink+'" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">'+weatherIcon(r.icon,r.night)+'</g>';
    if(showText)mark+='<text x="'+(iconLeft+21)+'" y="'+(y+18)+'" fill="'+ink+'">'+r.label+'</text>';
    return '<g class="weather-band" data-condition="'+r.label+'">'+mark+'</g>';
  }).join('');
}

// These containers survive data refreshes and redraws. Only their first data animates.
const shownCharts=new WeakSet();
function revealChart(container){
  container.classList.toggle('chart-enter',!shownCharts.has(container) && !document.hidden &&
    matchMedia('(prefers-reduced-motion: no-preference)').matches);
  shownCharts.add(container);
}

// Both plots share one time axis, but their units and vertical scales are separate.
function renderChart(){
  const key=dateKey.format(new Date(latest.retrieved_utc));
  const day=historyRows.filter(p=>p.day===key);
  const svg=$('#chart'), plot=$('#plot'), tip=$('#tip');
  if(!day.length || !plot.clientWidth)return;
  tip.hidden=true;
  const w=plot.clientWidth, narrow=w<620;
  const left=narrow?39:49, right=w-(narrow?12:24);
  const hour=3600000;
  const start=Math.floor(day[0].t/hour)*hour;
  const last=day.at(-1).t;
  const end=Math.max(start+hour,Math.ceil((last+5*minutes)/hour)*hour);
  const x=t=>left+(right-left)*(t-start)/(end-start);
  const library=visible[0]||visible[1], weather=visible[2];
  const y0=17,y1=narrow?197:215;
  const y2=library?y1+40:y0, y3=library?y2+88:y1;
  const stripY=weather ? y3+16 : library ? y1+16 : y0;
  const bottom=visible[3] ? stripY+28 : weather ? y3 : y1;
  const colours=['var(--boyle)','var(--laidlaw)','var(--temperature)'];
  svg.setAttribute('height',bottom+38);
  let marks='<defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="7" height="7"><path d="M0 7L7 0" stroke="#e6e6e6" stroke-width="1"/></pattern>';
  colours.forEach((c,i)=>marks+='<linearGradient id="fill'+i+'" x2="0" y2="1"><stop stop-color="'+c+'" stop-opacity=".12"/><stop offset="1" stop-color="'+c+'" stop-opacity=".01"/></linearGradient>');
  marks+='</defs>';
  function label(x,y,value,anchor='middle'){
    return '<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+value+'</text>';
  }
  function grid(top,base,lo,step,count,unit){
    for(let j=0;j<=count;j++){
      const y=base-j/count*(base-top);
      marks+='<path d="M'+left+' '+y+'H'+right+'" stroke="var(--border)" '+(j?'stroke-dasharray="4 4"':'')+'/>';
      marks+=label(left-9,y+4,+(lo+step*j).toFixed(2)+unit,'end');
    }
  }
  const counts=day.flatMap(p=>p[metric].filter((n,i)=>visible[i]&&n!==null));
  const maximum=Math.max(1,...counts);
  const step=[.25,.5,1,2,2.5,5,10,20,25,40,50,100,200,250,500].find(v=>v>=maximum/4)||Math.ceil(maximum/4);
  if(library)grid(y0,y1,0,step,4,metric==='pct'?'%':'');
  const temps=day.map(p=>p.temp).filter(Number.isFinite);
  const lo=temps.length?Math.floor(Math.min(...temps)):0;
  const tempStep=Math.max(1,Math.ceil((Math.max(lo,...temps)-lo)/2));
  if(weather)grid(y2,y3,lo,tempStep,2,'°C');

  // Shade long interruptions across both sources. Short gaps still break each line.
  for(let j=1;j<day.length;j++){
    const a=day[j-1].t,b=day[j].t;
    if(b-a<=15*minutes)continue;
    const l=x(a+5*minutes), width=x(b)-l;
    marks+='<rect x="'+l+'" y="'+y0+'" width="'+width+'" height="'+(bottom-y0)+'" fill="url(#hatch)"/>';
    if(width>94){
      const mid=l+width/2, yy=(y0+bottom)/2;
      marks+='<rect x="'+(mid-46)+'" y="'+(yy-15)+'" width="92" height="26" fill="white" rx="5"/>'+label(mid,yy+2,'No readings');
    }
  }
  const tick=[1,2,3,4,6,8,12].find(n=>(end-start)/hour/n<=(right-left)/(narrow?55:76))||12;
  for(let t=start;t<=end;t+=tick*hour)marks+=label(x(t),bottom+25,clock.format(t));
  // Reveal the lines, fills and weather strip together; keep axes and gaps fixed.
  marks+='<g class="trend-data">';
  function trace(i,points,base,interval){
    const colour=colours[i];
    let run=[];
    function draw(){
      if(!run.length)return;
      const path='M'+run.map(p=>x(p.t)+' '+p.y).join('L');
      if(run.length>1){
        marks+='<path d="'+path+'V'+base+'H'+x(run[0].t)+'Z" fill="url(#fill'+i+')"/>';
        marks+='<path d="'+path+'" stroke="'+colour+'" stroke-width="2.4" fill="none" stroke-linejoin="round" stroke-linecap="round"/>';
      }
      for(const point of new Set([run[0],run.at(-1)])){
        const symbol=i===0?'<circle r="3.8"/>':'<rect x="-3.6" y="-3.6" width="7.2" height="7.2" rx="1"/>';
        marks+='<g transform="translate('+x(point.t)+' '+point.y+') rotate('+(i===2?45:0)+')" fill="'+colour+'" stroke="white" stroke-width="1.4">'+symbol+'</g>';
      }
      run=[];
    }
    for(const p of points){
      if(run.length && p.t-run.at(-1).t!==interval*minutes)draw();
      run.push(p);
    }
    draw();
  }
  for(const i of [0,1])if(visible[i]){
    trace(i,day.filter(p=>p[metric][i]!==null).map(p=>({t:p.t,y:y1-p[metric][i]/(4*step)*(y1-y0)})),y1,5);
  }
  if(weather)trace(2,day.filter(p=>p.temp!==null).map(p=>({t:p.t,y:y3-(p.temp-lo)/(2*tempStep)*(y3-y2)})),y3,15);
  if(library && !counts.length)marks+=label((right+left)/2,(y0+y1)/2,'No data');
  if(weather && !temps.length)marks+=label((right+left)/2,(y2+y3)/2,'No data');
  if(visible[3]) {
    marks+=weatherStrip(day,x,stripY)||label((left+right)/2,stripY+18,'No data');
  }
  svg.innerHTML=marks+'</g><path id="guide" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/>';
  plot.dataset.drawnWidth=w;
  revealChart(svg);
  const byTime=new Map(day.map(p=>[p.t,p]));
  function reading(p,i){
    if(p?.closed[i])return 'Closed';
    const v=p?.[metric][i];
    return v==null?'—':metric==='pct'?v.toFixed(2)+'%':String(v);
  }
  function values(t) {
    const p=byTime.get(t);
    const quarter=Math.floor(t/(15*minutes))*15*minutes;
    const readingAtQuarter=byTime.get(quarter);
    const temp=readingAtQuarter?.temp;
    const code=readingAtQuarter?.code;
    const mm=readingAtQuarter?.mm;
    const sky=code==null?'—':condition(code)[0]+(mm==null?'':' · '+mm+' mm');
    return [reading(p,0),reading(p,1),temp==null?'—':temp.toFixed(1)+'°C',sky];
  }
  const titles=[...names,'Temperature','Weather'];
  let selected=day[0].t;
  function inspect(t){
    svg.classList.remove('chart-enter');
    selected=Math.min(end,Math.max(start,t));
    const px=x(selected);
    const guide=$('#guide');
    guide.setAttribute('d','M'+px+' '+y0+'V'+bottom);
    guide.setAttribute('visibility','visible');
    tip.innerHTML='<b>'+clock.format(selected)+'</b>'+values(selected).map((v,i)=>
      visible[i]?'<div><span>'+titles[i]+'</span><b>'+v+'</b></div>':'').join('');
    tip.hidden=false;
    tip.style.left=Math.max(0,px+tip.offsetWidth+14<w?px+14:px-tip.offsetWidth-14)+'px';
    tip.style.top=library||weather?'15px':'40px';
  }
  function hide(){
    tip.hidden=true;
    $('#guide').setAttribute('visibility','hidden');
  }
  function track(e){
    const px=e.clientX-plot.getBoundingClientRect().left;
    const t=start+(px-left)/(right-left)*(end-start);
    inspect(Math.round(t/(5*minutes))*5*minutes);
  }
  plot.onpointermove=track;
  plot.onpointerdown=track;
  plot.onpointerleave=hide;
  plot.onblur=hide;
  plot.onkeydown=e=>{
    if(e.key==='Escape')hide();
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();
      inspect(tip.hidden?day[0].t:selected+(e.key==='ArrowRight'?1:-1)*5*minutes);
    }
  };
  $('#table').innerHTML='<table><thead><tr><th>Time</th>'+titles.map((name,i)=>visible[i]?'<th>'+name+'</th>':'').join('')+
    '</tr></thead><tbody>'+day.map(p=>'<tr><td>'+clock.format(p.t)+'</td>'+
    values(p.t).map((v,i)=>visible[i]?'<td>'+v+'</td>':'').join('')+'</tr>').join('')+'</tbody></table>';
}

// Plot exactly the paired quarters used by the 24-hour report.
function scatterPlot(points){
  const box=$('#scatter');
  if(!points.length){box.replaceChildren();return;}
  const w=Math.max(235,box.clientWidth),h=w<550?245:293;
  const left=46,right=w-23,bottom=h-44,top=30;
  const temps=points.map(p=>p.temp);
  const lo=Math.floor(Math.min(...temps)),hi=Math.max(lo+1,Math.ceil(Math.max(...temps)));
  const topRate=Math.max(...points.flatMap(p=>p.pct));
  const step=[.25,.5,1,2,2.5,5,10,15,20,25].find(v=>v>=topRate/4)||25;
  const x=t=>left+(t-lo)*(right-left)/(hi-lo);
  const y=r=>bottom-r*(bottom-top)/(4*step);
  let svg='<text x="0" y="13">Occupancy</text>';
  for(let i=0;i<=4;i++){
    const yy=y(step*i);
    svg+='<path d="M'+left+' '+yy+'H'+right+'" stroke="var(--border)" stroke-dasharray="4 4"/>'+
      '<text x="'+(left-8)+'" y="'+(yy+4)+'" text-anchor="end">'+step*i+'%</text>';
  }
  const count=w<480?2:4;
  for(let i=0;i<=count;i++){
    const temp=lo+i*(hi-lo)/count;
    svg+='<text x="'+x(temp)+'" y="'+(bottom+19)+'" text-anchor="middle">'+temp+'°C</text>';
  }
  svg+='<text x="'+((left+right)/2)+'" y="'+(h-2)+'" text-anchor="middle">Temperature</text>';
  for(const p of points)names.forEach((name,i)=>{
    const label=name+' · '+dayTitle.format(p.t)+' '+clock.format(p.t)+' · '+p.temp+'°C · '+p.pct[i].toFixed(2)+'%';
    const delay=Math.round(540*(p.temp-lo)/(hi-lo));
    svg+='<g style="--delay:'+delay+'ms" transform="translate('+x(p.temp)+' '+y(p.pct[i])+')" stroke="white" fill-opacity=".83">'+
      '<title>'+label+'</title>'+(i?'<rect x="-4" y="-4" width="8" height="8" fill="var(--laidlaw)" rx="1"/>':'<circle r="4.5" fill="var(--boyle)"/>')+'</g>';
  });
  box.innerHTML='<svg width="100%" height="'+h+'" role="img" aria-label="Temperature and occupancy for '+points.length+' shared intervals">'+svg+'</svg>';
  box.dataset.drawnWidth=box.clientWidth;
  revealChart(box);
}

// Each stripe is one library's complete quarters, before matching dates.
function showCoverage(){
  const days=new Map();
  const byTime=new Map(historyRows.map(p=>[p.t,p]));
  for(const p of historyRows){
    if(!days.has(p.day))days.set(p.day,[new Set(),new Set()]);
    if(!Number.isFinite(p.temp))continue;
    const [hour,minute]=clock.format(p.t).split(':').map(Number);
    for(const i of [0,1]){
      if([0,5,10].every(delta=>Number.isFinite(byTime.get(p.t+delta*minutes)?.pct[i]))){
        days.get(p.day)[i].add(hour*4+minute/15);
      }
    }
  }
  const parent=$('#days');
  parent.replaceChildren();
  for(const [date,series] of [...days].reverse()){
    const row=document.createElement('div');
    row.style.setProperty('--delay',Math.min(parent.childElementCount*90,270)+'ms');
    const dateLabel=document.createElement('time');
    dateLabel.dateTime=date;
    dateLabel.textContent=dayTitle.format(new Date(date+'T12:00:00Z'));
    row.append(dateLabel);
    series.forEach((slots,i)=>{
      const bar=document.createElement('div');
      bar.setAttribute('role','img');
      const label=names[i]+' · '+slots.size+' complete intervals';
      bar.setAttribute('aria-label',label);
      bar.title=label;
      const path=Array.from(slots,n=>'M'+n+' 0h1v1h-1Z').join('');
      bar.innerHTML='<svg width="100%" height="100%" viewBox="0 0 96 1" preserveAspectRatio="none"><path fill="currentColor" d="'+path+'"/></svg>';
      row.append(bar);
    });
    parent.append(row);
  }
  $('#coverage').hidden=days.size===0;
  if(days.size)revealChart(parent);
}
