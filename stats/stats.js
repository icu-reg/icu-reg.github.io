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
  const PERIODS = [['7', '7 days'], ['30', '30 days'], ['all', 'All time']];
  const $ = (s) => document.querySelector(s), view = $('#view');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: (k) => { try { localStorage.removeItem(k); } catch {} } };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = (s) => new Date(`${s}T00:00:00`);
  const plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
  const show = (s, o = { day: 'numeric', month: 'short' }) => day(s).toLocaleDateString('en-AU', o);
  let period = '30', metric = 'registered', picked = null, data = null, problem = '', demo = false, run = 0;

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
    [['registered', 2.4], ['claim-overtime', 3], ['claim-on-call', 1.6]].forEach(([m, r]) => {
      add(m, '', r);
      [['alfred', 'Alfred', 0.5], ['monash', 'Monash', 0.25], ['rmh', 'Royal Melbourne', 0.15], ['austin', 'Austin Health', 0.1]].forEach(([id, n, f]) => add(`${m}-at-${id}`, `x: ${n}`, r * f * 1.4));
      [['hmo2', 'HMO Year 2', 0.4], ['reg1', 'Registrar Year 1', 0.3], ['reg3', 'Registrar Year 3', 0.4]].forEach(([id, n, f]) => add(`${m}-year-${id}`, `x: ${n}`, r * f * 1.3));
    });
    return tidy(hits, p, start);
  }

  // Days, or weeks once there are too many days to tap on a phone.
  function columns(m) {
    const days = (data.paths[m] || { days: {} }).days, first = [data.start, ...Object.keys(days)].sort()[0], all = [];
    for (let d = first; d <= data.end; d = plus(d, 1)) all.push(d);
    const size = all.length > 45 ? 7 : 1, cols = [];
    for (let i = all.length; i > 0; i -= size) { const part = all.slice(Math.max(0, i - size), i); cols.unshift({ from: part[0], to: part[part.length - 1], n: part.reduce((t, d) => t + (days[d] || 0), 0) }); }
    return { cols, weekly: size > 1 };
  }
  const label = (c) => (c.from === c.to ? show(c.from, { weekday: 'short', day: 'numeric', month: 'short' }) : `${show(c.from)} – ${show(c.to)}`);

  function breakdown(m, kind, heading) {
    const rows = Object.entries(data.paths).filter(([p, e]) => p.startsWith(`${m}-${kind}-`) && e.count)
      .map(([p, e]) => [e.title.includes(': ') ? e.title.slice(e.title.indexOf(': ') + 2) : p.slice(m.length + kind.length + 2), e.count]).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return '';
    return `<section class="card"><h2>${heading}</h2><div class="rows">${rows.map(([n, c]) => `<div class="row"><div><span>${esc(n)}</span><b>${c.toLocaleString()}</b></div>
      <div class="track" aria-hidden="true"><i style="width:${c / rows[0][1] * 100}%"></i></div></div>`).join('')}</div></section>`;
  }

  function render() {
    $('#refresh').hidden = !(store.get(KEY) || demo);
    if (!store.get(KEY) && !demo) return setup();
    const name = METRICS.find((x) => x[0] === metric)[1];
    let html = `${demo ? '<p class="note">Example with made-up numbers. <button class="link" data-act="leave">Close the example</button></p>' : ''}
      ${problem ? `<p class="note" role="alert">${problem}</p>` : ''}
      <div class="seg" role="group" aria-label="Period">${PERIODS.map(([id, t]) => `<button data-period="${id}" aria-pressed="${id === period}">${t}</button>`).join('')}</div>`;
    if (!data) html += problem ? '' : '<p class="muted" role="status">Loading…</p>';
    else {
      const { cols, weekly } = columns(metric), max = Math.max(1, ...cols.map((c) => c.n)), pick = cols[picked];
      html += `<div class="tiles">${METRICS.map(([id, t]) => `<button class="tile" data-metric="${id}" aria-pressed="${id === metric}"><b>${((data.paths[id] || {}).count || 0).toLocaleString()}</b><span>${t}</span></button>`).join('')}</div>
        <section class="card"><h2>${name} by ${weekly ? 'week' : 'day'}</h2>
          <p class="muted read" aria-live="polite">${pick ? `<b>${pick.n.toLocaleString()}</b> · ${label(pick)}` : 'Tap a bar to see its number.'}</p>
          <div class="plot"><div class="ylab" aria-hidden="true"><span>${max.toLocaleString()}</span><span>0</span></div>
            <div class="bars${pick ? ' picked' : ''}">${cols.map((c, i) => `<button data-col="${i}" aria-pressed="${i === picked}" aria-label="${label(c)}: ${c.n}"><i style="height:${c.n / max * 100}%"></i></button>`).join('')}</div>
            <div class="xlab" aria-hidden="true"><span>${show(cols[0].from)}</span><span>${show(cols[cols.length - 1].to)}</span></div></div>
          <details><summary>Show as a table</summary><table>${[...cols].reverse().map((c) => `<tr><th scope="row">${label(c)}</th><td>${c.n.toLocaleString()}</td></tr>`).join('')}</table></details>
          <p class="muted">${ABOUT[metric]}</p></section>
        ${breakdown(metric, 'at', `${name} by hospital`)}${breakdown(metric, 'year', `${name} by year level`)}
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
    else if (d.col) { picked = picked === +d.col ? null : +d.col; render(); view.querySelector(`[data-col="${d.col}"]`).focus({ preventScroll: true }); }
    else if (d.act === 'demo') { demo = true; refresh(); }
    else if (d.act === 'leave') { demo = false; data = null; refresh(); }
    else if (d.act === 'forget' && confirm('Remove the key from this phone? You’ll need to paste it again to see the numbers.')) { run++; store.del(KEY); store.del(LAST); data = null; problem = ''; $('#refresh').disabled = false; render(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !demo && store.get(KEY) && data && Date.now() - data.at > 3e5) refresh(); });
  try { data = store.get(KEY) ? JSON.parse(store.get(LAST)) : null; if (data) period = data.period; } catch {}
  refresh();
})();
