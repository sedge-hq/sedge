// Four small working apps for the garden dashboard in the desktop tour. Like the
// garden chat, the readings are examples. Only the temporary demo home sees them.
const style = `<style>
  main { height: 100%; box-sizing: border-box; padding: clamp(16px, 6vh, 28px) clamp(16px, 4vw, 30px);
    display: flex; flex-direction: column; justify-content: space-evenly; gap: 12px;
    font-size: 15px; font-variant-numeric: tabular-nums; }
  small { color: var(--sedge-fg2); font-size: 13px; font-weight: 400; }
  strong { font-size: 30px; line-height: 1.1; font-weight: 600; letter-spacing: -.04em; }
  .row { display: flex; gap: 10px; align-items: center; justify-content: space-between; }
  .meter { background: var(--sedge-border); border-radius: 5px; height: 7px; }
  .meter i { display:block; height: 100%; border-radius: inherit; background: #64cf96; }
  .key { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:9px; }
</style>`;

const temperature = [
    18.8, 18.6, 18.4, 18, 17.9, 18.2, 18.1, 18.6, 19.4, 20.5, 21, 20.8, 21.8, 22.3, 22.6, 22.1,
    23.2, 23.7, 23.2, 22.7, 22.8, 22.4, 21.8, 21.5, 21.7,
];
const chart = temperature.map((t, i) => `${i ? 'L' : 'M'}${i * 28} ${(25 - t) * 20}`).join(' ');

const climate = `${style}
<style>
  .chart { flex:1; min-height: 80px; display:flex; gap:12px; padding-top:10px }
  .axis { display:flex; flex-direction:column; justify-content:space-between; }
  svg { width:100%; height:100%; overflow:visible; }
  svg path, svg line { vector-effect:non-scaling-stroke; }
  .plot { flex:1; min-width:0; position:relative; margin:9px 0; }
  .dot { position:absolute; width:9px; height:9px; border-radius:50%; background:#69dba8; border:2px solid var(--sedge-raised);
    right:0; top: ${((25 - temperature.at(-1)!) / 8) * 100}%; transform:translate(50%,-50%); box-shadow:0 0 0 4px #69dba828; }
</style>
<main>
  <div class="row">
    <strong>${temperature.at(-1)} °C</strong>
    <small>Past 24 hours</small>
  </div>
  <div class="chart">
    <div class="axis">${[25, 23, 21, 19, 17].map((n) => `<small>${n}°</small>`).join('')}</div>
    <div class="plot">
      <svg viewBox="0 0 672 160" preserveAspectRatio="none" role="img" aria-label="Temperature rose from 17.9 to 23.7 degrees before settling at 21.7">
        <defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
          <stop stop-color="#63d6a4" stop-opacity=".34"/><stop offset="1" stop-color="#63d6a4" stop-opacity=".015"/>
        </linearGradient></defs>
        ${[0, 40, 80, 120, 160].map((y) => `<line x1="0" y1="${y}" x2="672" y2="${y}" stroke="var(--sedge-border)" stroke-dasharray="4 4"/>`).join('')}
        <path d="${chart}L672 160H0Z" fill="url(#wash)"/>
        <path d="${chart}" stroke="#69dba8" stroke-linejoin="round" stroke-width="2.5" fill="none"/>
      </svg>
      <i class="dot"></i>
    </div>
  </div>
  <small class="row" style="margin-left:32px">${['6 pm', '10 pm', '2 am', '6 am', '10 am', '2 pm', 'Now'].map((time) => `<span>${time}</span>`).join('')}</small>
</main>`;

const beds = [
    ['Basil', 32],
    ['Tomatoes', 48],
    ['Lettuce', 54],
    ['Peppers', 46],
] as const;
const moisture = `${style}
<main style="justify-content:space-between">
  <div class="row"><strong>${beds.reduce((n, [, v]) => n + v, 0) / beds.length}%</strong><small>Average across four beds</small></div>
  ${beds
      .map(
          ([name, value]) => `<div>
    <div class="row" style="margin-bottom:8px"><span>${name}</span><span>${value}%</span></div>
    <div class="meter"><i style="width:${value}%;background:${value < 35 ? '#eeb36c' : '#81baf7'}"></i></div>
  </div>`,
      )
      .join('')}
</main>`;

const harvest = [
    ['Tomatoes', 6.2, '#ee9679'],
    ['Peppers', 3.1, '#f3c86d'],
    ['Lettuce', 1.9, '#66cfa0'],
    ['Basil', 1.2, '#a09be9'],
] as const;
const total = harvest.reduce((sum, [, kg]) => sum + kg, 0);
const picked = `${style}
<style>
  main { flex-direction:row; align-items:center; gap:7vw }
  .ring { width:min(41vw,71vh); aspect-ratio:1; display:grid; place-content:center; text-align:center;
    position:relative; flex:none; gap:4px; }
  .ring:before { content:""; position:absolute; inset:0; border-radius:50%;
    background:conic-gradient(${harvest
        .map(([, kg, color], i) => {
            const start = (harvest.slice(0, i).reduce((s, [, v]) => s + v, 0) / total) * 360;
            return `${color} ${start}deg ${start + (kg / total) * 360 - 2}deg, transparent ${start + (kg / total) * 360 - 2}deg ${start + (kg / total) * 360}deg`;
        })
        .join(',')});
    mask:radial-gradient(circle, transparent 55%, black 56%); }
  .totals { flex:1; display:grid; gap:clamp(8px,5vh,16px); }
  @media(max-width:395px) { main {gap:12px;font-size:13px;} strong {font-size:20px;} .ring {width:32vw;} }
</style>
<main>
  <div class="ring"><strong>${total.toFixed(1)} kg</strong><small>This month</small></div>
  <div class="totals">
    ${harvest.map(([name, kg, color]) => `<div class="row"><span><i class="key" style="background:${color}"></i>${name}</span><small>${kg} kg</small></div>`).join('')}
  </div>
</main>`;

export const chores = [
    { title: 'Water the basil', time: '6:00 pm', done: false },
    { title: 'Close the greenhouse vents', time: '7:30 pm', done: false },
    { title: 'Pick the first tomatoes', time: '8:30 am', done: true },
    { title: 'Tie back the peppers', time: '9:15 am', done: true },
];

const checklist = `${style}
<style>
  label { display:flex; align-items:center; gap:12px; cursor:pointer; }
  input { appearance:none; margin:0; display:grid; place-content:center; width:18px; height:18px; border-radius:6px; border:1.5px solid var(--sedge-fg3); }
  input:checked { background:#66cfa0; border-color:#66cfa0; }
  input:checked:before { content:''; transform:rotate(-45deg) translate(1px,-1px); width:8px; height:4px; border:solid #11291d; border-width:0 0 2px 2px; }
  input:checked + span { text-decoration:line-through; color:var(--sedge-fg2); }
  small { margin-left:auto; }
</style>
<main><div class="row"><b id="count"></b><div class="meter" style="width:42%"><i></i></div></div></main>
<template><label><input type="checkbox"><span></span><small></small></label></template>
<script type="module">
  const main = document.querySelector('main');
  function render({records}) {
    const done = records.filter(r => r.done).length;
    document.querySelector('#count').textContent = done + ' of ' + records.length + ' done';
    document.querySelector('i').style.width = (100 * done / (records.length || 1)) + '%';
    main.querySelectorAll('label').forEach(label => label.remove());
    for(const task of records) {
      const label = document.querySelector('template').content.firstElementChild.cloneNode(true);
      const input = label.querySelector('input');
      input.checked = task.done;
      input.onchange = () => sedge.put({done: input.checked}, {id: task.id, merge:true});
      label.querySelector('span').textContent = task.title;
      label.querySelector('small').textContent = task.time ?? '';
      main.append(label);
    }
  }
  sedge.on('change',render);
  render(await sedge.ready);
</script>`;

export const garden = [
    { app: 'greenhouse', title: 'Greenhouse temperature', html: climate, x: 0, y: 0, w: 29, h: 14 },
    { app: 'moisture', title: 'Soil moisture', html: moisture, x: 29, y: 0, w: 19, h: 14 },
    { app: 'harvest', title: 'Harvest', html: picked, x: 0, y: 14, w: 19, h: 11 },
    { app: 'chores', title: 'Today in the garden', html: checklist, x: 19, y: 14, w: 29, h: 11 },
];
