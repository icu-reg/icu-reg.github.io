/* Shows Vic Claims' anonymous counts from GoatCounter. The GoatCounter key is typed in on the phone and kept only there:
   it must never be put in this file, which anyone can read. */
(() => {
  'use strict';
  const API = 'https://zakdoherty.goatcounter.com/api/v0', KEY = 'vc-stats-key', LAST = 'vc-stats-last';
  const FIRST_DAY = '2026-12-01'; // counting began in December 2026
  const METRICS = [['registered', 'Registered'], ['added-to-home-screen', 'On Home Screen'], ['claim-overtime', 'Overtime claims'],
    ['claim-on-call', 'On-call claims'], ['opened-link', 'Opened the link'], ['opens', 'App visits']];
  const ABOUT = { registered: 'People who finished setting up.', 'added-to-home-screen': 'Phones it was added to, counted once each.', 'claim-overtime': 'Counted once per claim made.',
    'claim-on-call': 'Counted once per claim made.', 'opened-link': 'Counted once per browser.', opens: 'Someone using it again within about 8 hours counts once.' };
  const SPLITS = ['registered', 'claim-overtime', 'claim-on-call']; // the ones counted by hospital and year level
  const YEARS = [['intern', 'Intern'], ['hmo2', 'HMO Year 2'], ['hmo3', 'HMO Year 3'], ['reg1', 'Registrar Year 1'], ['reg2', 'Registrar Year 2'],
    ['reg3', 'Registrar Year 3'], ['reg4', 'Registrar Year 4'], ['reg5', 'Registrar Year 5'], ['reg6', 'Registrar Year 6+']];
  const TOGETHER_FROM = '2026-12-30'; // hospital and year level weren't counted together before this
  const VIEWS = [['one', 'One chart'], ['at', 'Each hospital'], ['year', 'Each year']];
  const PERIODS = [['7', '7 days'], ['30', '30 days'], ['all', 'All time']];
  const $ = (s) => document.querySelector(s), view = $('#view');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = (s) => new Date(`${s}T00:00:00`);
  const plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
  const show = (s, o = { day: 'numeric', month: 'short' }) => day(s).toLocaleDateString('en-AU', o);
  let period = '30', metric = 'registered', at = '', year = '', shape = 'one', picked = null, data = null, problem = '', demo = false, run = 0;

  const startOf = (p) => (p === 'all' ? FIRST_DAY : plus(iso(new Date()), 1 - Number(p)));

  // Everything counted in the period: { 'registered': { title, count, days: { '2026-12-30': 4 } } }
  async function load(p) {
    const start = startOf(p), end = new Date(), hits = [];
    end.setMinutes(0, 0, 0); end.setHours(end.getHours() + 1);
    for (let page = 0; page < 10; page++) {
      const q = new URLSearchParams({ start: day(start).toISOString(), end: end.toISOString(), limit: '100' });
      hits.forEach((h) => q.append('exclude_paths', h.path_id));
      const res = await fetch(`${API}/stats/hits?${q}`, { headers: { Authorization: `Bearer ${store.get(KEY)}`, 'Content-Type': 'application/json' }, cache: 'no-store' });
      if (res.status === 401 || res.status === 403) throw new Error('key');
      if (!res.ok) throw new Error('server');
      const body = await res.json(), fresh = (body.hits || []).filter((h) => !hits.some((x) => x.path_id === h.path_id));
      hits.push(...fresh);
      if (!body.more || !fresh.length) break;
      await new Promise((r) => setTimeout(r, 350)); // it allows four requests a second
    }
    return tidy(hits, p, start);
  }
  function tidy(hits, p, start) {
    const paths = {};
    hits.forEach((h) => {
      const path = h.event ? h.path.replace(/^\//, '') : 'opens';
      const e = paths[path] = paths[path] || { title: h.title || '', count: 0, days: {} };
      e.count += h.count || 0;
      (h.stats || []).forEach((s) => { if (s.daily) e.days[s.day] = (e.days[s.day] || 0) + s.daily; });
    });
    return { period: p, start, end: iso(new Date()), at: Date.now(), paths };
  }

  function example(p) {
    const start = startOf(p), hits = [], today = iso(new Date());
    const add = (path, title, rate) => {
      const stats = []; let count = 0, k = path.length;
      for (let d = start; d <= today; d = plus(d, 1)) { k = (k * 37 + 11) % 101; const daily = Math.round(rate * k / 50); count += daily; stats.push({ day: d, daily }); }
      hits.push({ path, title, event: path[0] !== '/', count, stats, path_id: hits.length });
    };
    add('/overtime', 'Vic Claims', 9); add('opened-link', '', 5); add('added-to-home-screen', '', 3);
    [['registered', 0.5], ['claim-overtime', 0.7], ['claim-on-call', 0.4]].forEach(([m, r]) => {
      const first = hits.length;
      [['alfred', 'Alfred', 1.3], ['monash', 'Monash Health', 0.8], ['rmh', 'Royal Melbourne', 0.7], ['austin', 'Austin Health', 0.6]].forEach(([h, n, f]) =>
        [['intern', 'Intern', 0.8], ['hmo2', 'HMO Year 2', 0.7], ['reg3', 'Registrar Year 3', 1]].forEach(([y, t, g]) => { if (h !== 'monash' || y === 'reg3') add(`${m}-for-${h}-${y}`, `x: ${n}, ${t}`, r * f * g); }));
      // The totals are the sums of those.
      hits.slice(first).forEach((x) => {
        const [h, y] = x.path.slice(m.length + 5).split('-'), [n, t] = x.title.slice(3).split(', ');
        [[m, ''], [`${m}-at-${h}`, `x: ${n}`], [`${m}-year-${y}`, `x: ${t}`]].forEach(([path, title]) => {
          let e = hits.find((o) => o.path === path);
          if (!e) hits.push(e = { path, title, event: true, count: 0, stats: x.stats.map((o) => ({ day: o.day, daily: 0 })) });
          e.count += x.count; e.stats.forEach((o, i) => { o.daily += x.stats[i].daily; });
        });
      });
    });
    return tidy(hits, p, start);
  }

  // Days, or weeks once there are too many days to tap on a phone.
  function spans(paths) {
    const first = [data.start, ...paths.flatMap((p) => Object.keys((data.paths[p] || { days: {} }).days))].sort()[0], all = [];
    for (let d = first; d <= data.end; d = plus(d, 1)) all.push(d);
    const size = all.length > 45 ? 7 : 1, cols = [];
    for (let i = all.length; i > 0; i -= size) { const part = all.slice(Math.max(0, i - size), i); cols.unshift({ from: part[0], to: part[part.length - 1], days: part }); }
    return { cols, weekly: size > 1 };
  }
  const tally = (path, cols) => { const { days } = data.paths[path] || { days: {} }; return cols.map((c) => c.days.reduce((t, d) => t + (days[d] || 0), 0)); };
  const total = (path) => (data.paths[path] || {}).count || 0;
  const label = (c) => (c.from === c.to ? show(c.from, { weekday: 'short', day: 'numeric', month: 'short' }) : `${show(c.from)} – ${show(c.to)}`);

  const yearName = (id) => (YEARS.find((y) => y[0] === id) || [id, id])[1];
  // Hospitals people have used, by name: { alfred: 'Alfred' }. Names come with the counts, so new hospitals appear by themselves.
  function hospitals() {
    const found = {};
    SPLITS.forEach((m) => Object.entries(data.paths).forEach(([p, e]) => {
      const id = p.startsWith(`${m}-at-`) ? p.slice(m.length + 4) : p.startsWith(`${m}-for-`) ? p.slice(m.length + 5).split('-')[0] : '';
      if (id) found[id] = found[id] || (e.title.includes(': ') ? e.title.slice(e.title.indexOf(': ') + 2).split(', ')[0] : id);
    }));
    if (at && !found[at]) found[at] = atName;
    return Object.entries(found).sort((x, y) => x[1].localeCompare(y[1]));
  }
  let atName = '';
  // Which count holds a measure for a hospital, a year level, both or neither.
  const pathOf = (m, h, y) => (h && y ? `${m}-for-${h}-${y}` : h ? `${m}-at-${h}` : y ? `${m}-year-${y}` : m);
  // One line for each hospital (or year level), keeping to the other choice.
  const parts = (kind) => (kind === 'at' ? hospitals().map(([id, n]) => [n, pathOf(metric, id, year)]) : YEARS.map(([id, n]) => [n, pathOf(metric, at, id)]));

  function breakdown(kind, heading) {
    const rows = parts(kind).map(([n, p]) => [n, total(p)]).filter((r) => r[1]).sort((x, y) => y[1] - x[1]);
    if (!rows.length) return '';
    return `<section class="card"><h2>${heading}</h2><div class="rows">${rows.map(([n, c]) => `<div class="row"><div><span>${esc(n)}</span><b>${c.toLocaleString()}</b></div>
      <div class="track" aria-hidden="true"><i style="width:${c / rows[0][1] * 100}%"></i></div></div>`).join('')}</div></section>`;
  }

  const bars = (nums, cols, max, name) => `<div class="bars${picked === null ? '' : ' picked'}">${nums.map((n, i) => `<button data-col="${i}" aria-pressed="${i === picked}" aria-label="${name ? `${esc(name)}, ` : ''}${label(cols[i])}: ${n}"><i style="height:${n / max * 100}%"></i></button>`).join('')}</div>`;
  const plot = (nums, cols, max, name, dates) => `<div class="plot"><div class="ylab" aria-hidden="true"><span>${max.toLocaleString()}</span><span>0</span></div>${bars(nums, cols, max, name)}
    ${dates ? `<div class="xlab" aria-hidden="true"><span>${show(cols[0].from)}</span><span>${show(cols[cols.length - 1].to)}</span></div>` : ''}</div>`;

  function figure() {
    const name = METRICS.find((x) => x[0] === metric)[1], can = SPLITS.includes(metric), h = can ? at : '', y = can ? year : '', view1 = can ? shape : 'one';
    const who = [h && atName, y && yearName(y)].filter(Boolean).join(', ');
    // Choosing "each hospital" sets that choice aside, and the same for year level.
    const lines = view1 === 'one' ? [[who || name, pathOf(metric, h, y)]] : parts(view1).filter(([, p]) => total(p)).sort((a, b) => (view1 === 'at' ? total(b[1]) - total(a[1]) : 0));
    const { cols, weekly } = spans(lines.length ? lines.map((l) => l[1]) : [metric]), nums = lines.map((l) => tally(l[1], cols)), max = Math.max(1, ...nums.flat());
    if (picked !== null && !cols[picked]) picked = null;
    const c = cols[picked], only = view1 === 'at' ? y && yearName(y) : view1 === 'year' ? h && atName : who;
    const both = lines.some((l) => l[1].includes('-for-')) || (h && y) || (view1 === 'at' && y) || (view1 === 'year' && h);
    const select = (id, title, all, list, value, off) => `<label><span>${title}</span><select data-pick="${id}"${off ? ' disabled' : ''}><option value="">${all}</option>${list.map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    let html = `<section class="card"><h2>${name} by ${weekly ? 'week' : 'day'}</h2>`;
    if (can) html += `<div class="picks">${select('at', 'Hospital', 'All hospitals', hospitals(), view1 === 'at' ? '' : h, view1 === 'at')}${select('year', 'Year level', 'All year levels', YEARS, view1 === 'year' ? '' : y, view1 === 'year')}</div>
      <div class="seg small" role="group" aria-label="How to show it">${VIEWS.map(([id, t]) => `<button data-shape="${id}" aria-pressed="${id === shape}">${t}</button>`).join('')}</div>`;
    const sum = view1 === 'one' ? total(lines[0][1]) : lines.reduce((t, l) => t + total(l[1]), 0);
    html += `<p class="read"><b>${sum.toLocaleString()}</b> ${only ? esc(only) : can ? 'in total' : name.toLowerCase()}</p>`;
    if (!lines.length || !sum) html += '<p class="muted">None counted in this period.</p>';
    else {
      html += `<p class="muted read" aria-live="polite">${c ? `${view1 === 'one' ? `<b>${nums[0][picked].toLocaleString()}</b> · ` : ''}${label(c)}` : `Tap a bar to see ${view1 === 'one' ? 'its number' : 'that day for everyone'}.`}</p>`;
      html += view1 === 'one' ? plot(nums[0], cols, max, '', true) : lines.map(([n], i) => `<div class="multi"><div class="mhead"><span>${esc(n)}</span><b>${c ? `${nums[i][picked].toLocaleString()} of ` : ''}${total(lines[i][1]).toLocaleString()}</b></div>${plot(nums[i], cols, max, n, i === lines.length - 1)}</div>`).join('');
      html += `<details><summary>Show as a table</summary><div class="wide"><table><tr><th scope="col">${weekly ? 'Week' : 'Day'}</th>${view1 === 'one' ? '<th scope="col">Number</th>' : lines.map((l) => `<th scope="col">${esc(l[0])}</th>`).join('')}</tr>${cols.map((k, i) => `<tr><th scope="row">${label(k)}</th>${nums.map((n) => `<td>${n[i].toLocaleString()}</td>`).join('')}</tr>`).reverse().join('')}</table></div></details>`;
    }
    html += `<p class="muted">${can ? ABOUT[metric] : `${ABOUT[metric]} This isn’t split by hospital or year level.`}</p>`;
    if (both) html += `<p class="note">Hospital and year level have only been counted together since ${show(TOGETHER_FROM)}, so earlier ${metric === 'registered' ? 'registrations show on the day that person next opened the app' : 'claims are missing here'}.</p>`;
    html += '</section>';
    if (can && view1 === 'one') html += (h ? '' : breakdown('at', `${name} by hospital${y ? `: ${yearName(y)}` : ''}`)) + (y ? '' : breakdown('year', `${name} by year level${h ? `: ${esc(atName)}` : ''}`));
    return html;
  }

  function render() {
    $('#refresh').hidden = !(store.get(KEY) || demo);
    if (!store.get(KEY) && !demo) return setup();
    let html = `${demo ? '<p class="note">Example with made-up numbers. <button class="link" data-act="leave">Close the example</button></p>' : ''}
      ${problem ? `<p class="note" role="alert">${problem}</p>` : ''}
      <div class="seg" role="group" aria-label="Period">${PERIODS.map(([id, t]) => `<button data-period="${id}" aria-pressed="${id === period}">${t}</button>`).join('')}</div>`;
    if (!data) html += problem ? '' : '<p class="muted" role="status">Loading…</p>';
    else {
      html += `<div class="tiles">${METRICS.map(([id, t]) => `<button class="tile" data-metric="${id}" aria-pressed="${id === metric}"><b>${((data.paths[id] || {}).count || 0).toLocaleString()}</b><span>${t}</span></button>`).join('')}</div>
        ${figure()}
        <p class="muted">Updated ${new Date(data.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.</p>`;
    }
    if (!demo) html += '<button class="link" data-act="forget">Remove my key from this phone</button>';
    view.innerHTML = html;
  }

  function setup() {
    view.innerHTML = `<section class="card"><form>
      <h2>Connect to GoatCounter</h2>
      <p class="muted">You only do this once. Add this page to your Home Screen first, then do it from there.</p>
      <ol><li>Sign in at <a href="https://zakdoherty.goatcounter.com/user/api" target="_blank" rel="noopener">GoatCounter</a>. Tap your name, then <b>API</b>.</li>
        <li>Make a new key. Tick only <b>Read statistics</b>.</li><li>Copy the key and paste it here.</li></ol>
      <label><span>Key</span><input name="key" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></label>
      ${problem ? `<p class="note" role="alert">${problem}</p>` : ''}
      <button class="big">Connect</button>
      <p class="muted">The key is like a password. It stays on this phone and is only sent to GoatCounter.</p></form></section>
      <button class="link" data-act="demo">See an example first</button>`;
  }

  async function refresh() {
    const mine = ++run, p = period;
    problem = ''; picked = null;
    if (demo) { data = example(p); return render(); }
    if (!store.get(KEY)) return render();
    if (data && data.period !== p) data = null;
    render(); $('#refresh').disabled = true;
    try {
      const got = await load(p);
      if (mine !== run) return;
      data = got; store.set(LAST, JSON.stringify(got));
    } catch (e) {
      if (mine !== run) return;
      if (e.message === 'key') { store.del(KEY); store.del(LAST); data = null; problem = 'GoatCounter didn’t accept that key. Check it was copied in full and has “Read statistics” ticked.'; }
      else problem = `Couldn’t reach GoatCounter.${data ? ' These are the last numbers it gave.' : ' Check your connection, then tap Refresh.'}`;
    }
    $('#refresh').disabled = false;
    render();
  }

  $('#refresh').addEventListener('click', refresh);
  view.addEventListener('submit', (e) => { e.preventDefault(); const k = new FormData(e.target).get('key').trim(); if (k) { store.set(KEY, k); refresh(); } });
  view.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.period) { period = d.period; refresh(); }
    else if (d.metric) { metric = d.metric; picked = null; render(); view.querySelector(`[data-metric="${metric}"]`).focus({ preventScroll: true }); }
    else if (d.shape) { shape = d.shape; picked = null; render(); view.querySelector(`[data-shape="${shape}"]`).focus({ preventScroll: true }); }
    else if (d.col) { picked = picked === +d.col ? null : +d.col; render(); view.querySelector(`[data-col="${d.col}"]`).focus({ preventScroll: true }); }
    else if (d.act === 'demo') { demo = true; refresh(); }
    else if (d.act === 'leave') { demo = false; data = null; refresh(); }
    else if (d.act === 'forget' && confirm('Remove the key from this phone? You’ll need to paste it again to see the numbers.')) { run++; store.del(KEY); store.del(LAST); data = null; problem = ''; $('#refresh').disabled = false; render(); }
  });
  view.addEventListener('change', (e) => {
    const k = e.target.dataset.pick; if (!k) return;
    if (k === 'at') { at = e.target.value; atName = at ? e.target.selectedOptions[0].text : ''; } else year = e.target.value;
    picked = null; render(); view.querySelector(`[data-pick="${k}"]`).focus({ preventScroll: true });
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !demo && store.get(KEY) && data && Date.now() - data.at > 3e5) refresh(); });
  try { data = store.get(KEY) ? JSON.parse(store.get(LAST)) : null; if (data) period = data.period; } catch {}
  refresh();
})();
