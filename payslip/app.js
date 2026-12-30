/* Vic Payslip: enter a fortnight's hours, see an example payslip. Everything stays on this phone. */
(() => {
  'use strict';
  const KEY = 'vic-payslip-v1', P = window.Pay, $ = (s, r = document) => r.querySelector(s), view = $('#view'), sheet = $('#sheet');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const money = (n) => `$${n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const num = (n) => (Math.round(n * 100) / 100).toLocaleString('en-AU');
  const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
  const show = (d, o) => P.day(d).toLocaleDateString('en-AU', o || { day: 'numeric', month: 'short' });
  const time = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`; };
  const length = (m) => [m >= 60 ? `${Math.floor(m / 60)}h` : '', m % 60 ? `${m % 60}m` : ''].filter(Boolean).join(' ');
  let state = { settings: {}, days: {} };
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.settings && s.days) state = s; } catch {}
  const st = state.settings;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { alert('This couldn’t be saved. The phone’s storage may be full.'); } };
  const monday = (d) => P.plus(d, -((P.day(d).getDay() + 6) % 7));
  // Pay fortnights run Monday to Sunday. st.anchor is the Monday one starts, chosen by the person (arrows move a week the first time).
  const today = P.iso(new Date());
  const fortnightOf = (d) => { const gap = Math.round((P.day(d) - P.day(st.anchor)) / 864e5); return P.plus(st.anchor, Math.floor(gap / 14) * 14); };
  let tab = 'hours', start = st.anchor ? fortnightOf(today) : '', draft = null, open = new Set();
  const slip = () => P.payslip(st, start, state.days);
  const filled = () => Array.from({ length: 14 }, (_, i) => state.days[P.plus(start, i)]).filter((e) => e && (e.type !== 'off' || e.oncall)).length;
  const options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');

  function levelField() {
    const G = [['hmo', 'Interns and HMOs'], ['reg', 'Registrars'], ['mo', 'Medical officers'], ['smo', 'Senior medical officers']];
    return `<label><span>Your level</span><select data-set="level"><option value="">Choose…</option>${G.map(([g, t]) => `<optgroup label="${t}">${options(P.LEVELS.filter((l) => l[5] === g).map((l) => [l[0], `${l[1]} (${l[4]})`]), st.level)}</optgroup>`).join('')}</select></label>`;
  }
  const hoursField = () => `<div><div class="lab">Your hours</div><div class="seg" role="group" aria-label="Your hours"><button data-act="full" aria-pressed="${!st.partTime}">Full-time</button><button data-act="part" aria-pressed="${!!st.partTime}">Part-time</button></div></div>
    ${st.partTime ? `<label><span>Contracted hours a week${(P.level(st.level) || [])[5] === 'reg' ? ', including training time' : ''}</span><input data-set="partHours" inputmode="decimal" value="${esc(st.partHours)}" placeholder="e.g. 19"></label>` : ''}`;
  const periodField = () => {
    const a = monday(today), known = (m) => (Math.round((P.day(m) - P.day('2026-12-14')) / 864e5) % 14 === 0 ? 'Alfred, Monash, RMH' : 'Austin, Grampians');
    const opts = [P.plus(a, -7), a].map((m) => [m, `${show(m)} – ${show(P.plus(m, 13))} (${known(m)})`]);
    const value = st.anchor ? opts.map((o) => o[0]).find((m) => fortnightOf(m) === m) : '';
    return `<label><span>Which of these is your pay fortnight?</span><select data-set="anchor"><option value="">Choose…</option>${options(opts, value)}</select></label>
      <p class="muted">If your hospital isn’t named, check the pay period on a payslip and count forward two weeks at a time.</p>`;
  };

  function setup() {
    const ready = st.level && st.anchor && (!st.partTime || parseFloat(st.partHours) > 0);
    return `<h1>Vic Payslip</h1><p>Enter the hours you worked and see what your payslip should look like, line by line.</p>
      <section class="card stack">${levelField()}${hoursField()}${periodField()}</section>
      <button class="big" data-act="begin"${ready ? '' : ' disabled'}>Start</button>
      <p class="muted">For doctors in training in Victorian public hospitals. Amounts are estimates before tax. Everything you enter stays on this phone.</p>`;
  }

  const nav = () => `<div class="nav"><button data-act="prev" aria-label="Earlier fortnight">‹</button><div><b>${show(start)} – ${show(P.plus(start, 13), { day: 'numeric', month: 'short', year: 'numeric' })}</b>
    <span class="muted">${start === fortnightOf(today) ? 'This fortnight' : start === P.plus(fortnightOf(today), -14) ? 'Last fortnight' : 'Pay fortnight'}</span></div><button data-act="next" aria-label="Later fortnight">›</button></div>`;

  function summary(d) {
    const e = state.days[d] || {}, bits = [];
    let main = '<span class="off">Day off</span>';
    if (e.type === 'work') { main = `${time(e.start)} – ${time(e.finish)}`; if (Number(e.early)) bits.push(`${length(+e.early)} overtime before`); if (Number(e.late)) bits.push(`${length(+e.late)} overtime after`); if (Number(e.breakMins)) bits.push(`${e.breakMins}m unpaid break`); }
    if (e.type === 'leave') main = `${{ annual: 'Annual leave', sick: 'Personal leave', study: 'Exam or conference leave', other: 'Other paid leave' }[e.leave || 'annual']}, ${num(+e.leaveHours || 0)}h`;
    if (e.oncall) bits.push(['On call', e.calls > 0 ? plural(+e.calls, 'paid call') : '', (e.recalls || []).length ? `went in ${e.recalls.length === 1 ? 'once' : `${e.recalls.length} times`}` : ''].filter(Boolean).join(', '));
    const hol = typeof e.ph === 'boolean' ? (e.ph ? P.HOLIDAYS[d] || 'Public holiday' : '') : P.HOLIDAYS[d];
    return `<span class="t">${main}${hol ? `<small class="hol">${esc(hol)}</small>` : ''}${bits.length ? `<small>${esc(bits.join(' · '))}</small>` : ''}</span>`;
  }
  function hoursView() {
    const p = slip(), prev = P.plus(start, -14), any = Array.from({ length: 14 }, (_, i) => state.days[P.plus(prev, i)]).some((e) => e && (e.type !== 'off' || e.oncall));
    const week = (w) => `<section class="card days">${Array.from({ length: 7 }, (_, i) => { const d = P.plus(start, w * 7 + i); return `<button data-day="${d}"><span class="d">${show(d, { weekday: 'short' })}<small>${show(d)}</small></span>${summary(d)}<span class="go" aria-hidden="true">›</span></button>`; }).join('')}</section>`;
    return `${nav()}${filled() ? '' : `<p class="muted">Tap a day to add the hours you were rostered, and any overtime.</p>${any ? '<button class="plain" data-act="copy">Copy last fortnight’s shifts</button>' : ''}`}
      ${week(0)}${week(1)}<div class="total"><button data-tab="slip"><span>Gross pay<br><span class="muted">See the payslip ›</span></span><b>${money(p.gross)}</b></button></div>`;
  }

  function noteText(n) {
    if (n.key === 'over') return `<div class="note stack"><p>Your shifts come to <b>${num(n.hours)} hours more</b> than the usual ${n.full} for a fortnight. ${st.average ? 'They’re not being paid as overtime here.' : 'Here they’re paid as overtime.'} Hospitals can average hours over 4 weeks, so they may not be extra if your other fortnight is shorter.</p>
      <div class="seg" role="group" aria-label="Extra hours"><button data-act="as-ot" aria-pressed="${!st.average}">Overtime</button><button data-act="as-avg" aria-pressed="${!!st.average}">Averaged out</button></div></div>`;
    if (n.key === 'under') return `<p class="muted">You’ve entered ${num(n.hours)} of the usual ${n.full} hours. Full-time ordinary pay is the same either way, but penalties and overtime only count on days you’ve filled in.</p>`;
    return '<p class="note">You’ve entered more leave than your ordinary hours for the fortnight. Check the leave hours.</p>';
  }
  function slipView() {
    const p = slip(), R = p.rates, unit = { h: 'h', shift: '', day: '', week: 'weeks', km: 'km' };
    const qty = (l) => (l.unit === 'h' ? `${num(l.units)}h` : l.unit === 'shift' ? plural(l.units, 'shift') : l.unit === 'day' ? plural(l.units, 'day') : `${num(l.units)} ${unit[l.unit]}`);
    const daysOf = (l) => Object.entries(l.days || {}).map(([d, n]) => `<li><span>${show(d, { weekday: 'short', day: 'numeric', month: 'short' })}</span><span>${l.unit === 'h' ? `${num(n / 60)}h` : num(n)}</span></li>`).join('');
    return `${nav()}${filled() ? '' : '<p class="note">No days filled in yet, so this is ordinary pay only. <button class="link" data-tab="hours">Add your hours</button></p>'}
      ${p.notes.map(noteText).join('')}
      <article class="slip"><span class="tag">Example only, not a real payslip</span><h2>${esc((st.name || '').trim() || 'Your payslip')}</h2>
        <dl><dt>Level</dt><dd>${esc(R.level[1])} (${R.level[4]})</dd><dt>Pay period</dt><dd>${show(p.start)} – ${show(p.end, { day: 'numeric', month: 'short', year: 'numeric' })}</dd>
          <dt>Hourly rate</dt><dd>${money(R.hourly)}</dd><dt>Contracted hours</dt><dd>${num(R.ordinary)}</dd></dl>
        ${p.lines.map((l) => `<details data-line="${l.key}"${open.has(l.key) ? ' open' : ''}><summary><b>${l.name}</b><span>${money(l.amount)}</span><small>${qty(l)} × ${l.rate >= 1000 ? money(l.rate) : `$${l.rate.toFixed(l.unit === 'h' ? 4 : 2)}`}</small></summary><div class="why">${l.why}${l.days ? `<ul>${daysOf(l)}</ul>` : ''}</div></details>`).join('')}
        <div class="gross"><span>Gross pay</span><b>${money(p.gross)}</b></div></article>
      <p class="muted">Tap a line to see why it’s there and which days it came from. Names and order will differ on your real payslip, and overtime or recalls may be paid in a later fortnight.</p>
      <p class="muted">This is an estimate before tax. Super, salary packaging and other deductions aren’t included yet.</p>`;
  }

  function settingsView() {
    const R = P.rates(st);
    return `<h1>Settings</h1><section class="card stack">${levelField()}${hoursField()}<p class="muted">${R ? `${money(R.hourly)} an hour, ${num(R.ordinary)} ordinary hours a fortnight.` : ''}</p></section>
      <section class="card stack">${periodField()}</section>
      <section class="card stack"><label><span>Name on the example (optional)</span><input data-set="name" value="${esc(st.name)}" autocomplete="name"></label>
        <label><span>Your own hourly rate (optional)</span><input data-set="customRate" inputmode="decimal" value="${esc(st.customRate)}" placeholder="Leave blank to use your level"></label>
        <label class="check"><input type="checkbox" data-check="mou"${st.mou === false ? '' : ' checked'}><span>Include the 6% increase from the October 2026 MOU. Untick this if your payslip doesn’t have it yet.</span></label>
        <label><span>Car engine, for the km allowance</span><select data-set="engine">${options([['small', 'Under 3800cc: $0.95 a km'], ['large', '3800cc and over: $1.16 a km']], st.engine || 'small')}</select></label></section>
      <section class="card stack"><h2>About the amounts</h2><p class="muted">From the Doctors in Training (Victorian Public Health Sector) Enterprise Agreement 2022–2026, at the ${P.RATES_FROM} rates. It’s a guide, not payroll advice, and isn’t from any hospital or AMA Victoria.</p>
        <p class="muted">Not covered yet: tax, super, deductions, casual rates, higher duties, meal, uniform and rotation allowances, and training time you couldn’t take.</p></section>
      <button class="plain" data-act="erase">Erase everything</button>`;
  }

  // ---------- one day ----------
  const USUAL = [['08:00', '16:30'], ['13:00', '21:30'], ['21:00', '08:00']];
  function recent() {
    const seen = [];
    Object.keys(state.days).sort().reverse().forEach((d) => { const e = state.days[d]; if (e.type === 'work' && !seen.some((s) => s[0] === e.start && s[1] === e.finish)) seen.push([e.start, e.finish]); });
    return [...seen, ...USUAL.filter((u) => !seen.some((s) => s[0] === u[0] && s[1] === u[1]))].slice(0, 5);
  }
  const STEPS = [['', 'None'], ...[15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360].map((m) => [m, length(m)])];
  // Times that aren't in the list still show, for example one typed in before.
  const withValue = (list, v) => (v && !list.some((o) => String(o[0]) === String(v)) ? [...list, [v, length(+v)]] : list);
  function openDay(d) { draft = { date: d, e: JSON.parse(JSON.stringify(state.days[d] || { type: 'off' })) }; drawDay(); sheet.showModal(); sheet.scrollTop = 0; }
  function drawDay() {
    const { date, e } = draft, hol = typeof e.ph === 'boolean' ? e.ph : !!P.HOLIDAYS[date], at = sheet.scrollTop;
    let html = `<div class="seg" role="group" aria-label="What was this day?">${[['off', 'Day off'], ['work', 'Worked'], ['leave', 'Leave']].map(([v, t]) => `<button data-type="${v}" aria-pressed="${(e.type || 'off') === v}">${t}</button>`).join('')}</div>`;
    if (e.type === 'work') {
      const x = P.shiftOf(e);
      html += `<div class="chips" role="group" aria-label="Usual shifts">${recent().map(([a, b]) => `<button data-shift="${a}|${b}" aria-pressed="${e.start === a && e.finish === b}">${time(a)} – ${time(b)}</button>`).join('')}</div>
        <div class="two"><label><span>Rostered start</span><input type="time" data-f="start" value="${esc(e.start)}"></label><label><span>Rostered finish</span><input type="time" data-f="finish" value="${esc(e.finish)}"></label></div>
        <p class="muted" id="len">${x ? lengthText(x) : 'Enter both times.'}</p>
        <label><span>Unpaid meal break</span><select data-f="breakMins">${options([['', 'None'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour']], e.breakMins)}</select></label>
        <div class="two"><label><span>Overtime before</span><select data-f="early">${options(withValue(STEPS, e.early), e.early)}</select></label><label><span>Overtime after</span><select data-f="late">${options(withValue(STEPS, e.late), e.late)}</select></label></div>
        <p class="muted">Put the rostered times above, and time you stayed late or started early as overtime.</p>`;
    }
    if (e.type === 'leave') html += `<label><span>Type of leave</span><select data-f="leave">${options([['annual', 'Annual leave'], ['sick', 'Personal (sick or carer’s) leave'], ['study', 'Exam or conference leave'], ['other', 'Other paid leave']], e.leave || 'annual')}</select></label>
      <label><span>Hours of leave</span><input data-f="leaveHours" inputmode="decimal" value="${esc(e.leaveHours)}"></label>`;
    html += `<div><label class="check"><input type="checkbox" data-f="ph"${hol ? ' checked' : ''}><span>Public holiday${P.HOLIDAYS[date] ? ` (${esc(P.HOLIDAYS[date])})` : ''}</span></label>
      ${hol && (e.type || 'off') === 'off' && !st.partTime ? `<label class="check"><input type="checkbox" data-f="phRostered"${e.phRostered ? ' checked' : ''}><span>I’d normally work this day, but was given it off</span></label>` : ''}
      <label class="check"><input type="checkbox" data-f="oncall"${e.oncall ? ' checked' : ''}><span>On call</span></label></div>`;
    if (e.oncall) html += `<section class="card stack"><label><span>Phone calls you’re paid for</span><select data-f="calls">${options([['', 'None'], ...Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)])], e.calls)}</select></label>
      <p class="muted">Each is paid as 1 hour. Count calls within the same hour once.</p>
      <div><div class="lab">Times you went in</div>${(e.recalls || []).map((h, i) => `<div class="recall"><select data-recall="${i}" aria-label="Hours for time ${i + 1}">${options([[3, 'Up to 3 hours'], ...[3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10, 11, 12].map((n) => [n, `${n} hours`])], h)}</select><button data-act="less" data-i="${i}" aria-label="Remove time ${i + 1}">×</button></div>`).join('')}
        <button class="plain" data-act="more">Add a time you went in</button></div>
      ${(e.recalls || []).length ? `<p class="muted">Count from leaving home to getting back.</p><label><span>Total km driven in your own car</span><input data-f="km" inputmode="decimal" value="${esc(e.km)}"></label>` : ''}</section>`;
    sheet.innerHTML = `<div class="head"><button class="link" data-act="cancel">Cancel</button><b>${show(date, { weekday: 'long', day: 'numeric', month: 'short' })}</b><button class="link" data-act="done">Save</button></div><div class="body">${html}<p class="note" id="bad" role="alert" hidden></p><button class="big" data-act="done">Save</button></div>`;
    sheet.scrollTop = at;
  }
  const lengthText = (x) => `${length(x.paid)} paid${x.overnight ? ', finishing the next day' : ''}.`;
  function finishDay() {
    const { date, e } = draft, bad = (m) => { const b = $('#bad'); b.textContent = m; b.hidden = false; b.scrollIntoView({ block: 'nearest' }); };
    if (e.type === 'work' && !P.shiftOf(e)) return bad('Enter the rostered start and finish.');
    if (e.type === 'work' && P.shiftOf(e).paid > 16 * 60) return bad('That shift is over 16 hours. Check the times, and am or pm.');
    if (e.type === 'leave' && !(parseFloat(e.leaveHours) > 0 && parseFloat(e.leaveHours) <= 24)) return bad('Enter the hours of leave for this day.');
    if (e.km && !(parseFloat(e.km) >= 0)) return bad('Enter the km as a number.');
    if ((e.type || 'off') === 'off' && !e.oncall && typeof e.ph !== 'boolean' && !e.phRostered) delete state.days[date]; else state.days[date] = e;
    save(); sheet.close(); draft = null; render();
  }

  function render(top) {
    const on = !!st.ready; $('#tabs').hidden = !on;
    view.innerHTML = !on ? setup() : tab === 'slip' ? slipView() : tab === 'settings' ? settingsView() : hoursView();
    document.querySelectorAll('#tabs button').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    if (top) window.scrollTo(0, 0);
  }

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset, e = draft && draft.e;
    if (d.tab) { tab = d.tab; return render(true); }
    if (d.day) return openDay(d.day);
    if (d.type) { e.type = d.type; if (d.type === 'leave' && !e.leaveHours) e.leaveHours = String(P.level(st.level)[3] / 5); return drawDay(); }
    if (d.shift) { [e.start, e.finish] = d.shift.split('|'); return drawDay(); }
    ({
      full() { st.partTime = false; save(); render(); }, part() { st.partTime = true; save(); render(); },
      begin() { st.ready = true; start = fortnightOf(today); save(); render(true); },
      prev() { start = P.plus(start, -14); render(); }, next() { start = P.plus(start, 14); render(); },
      copy() { for (let i = 0; i < 14; i++) { const x = state.days[P.plus(start, i - 14)]; if (x && x.type === 'work') state.days[P.plus(start, i)] = { type: 'work', start: x.start, finish: x.finish, breakMins: x.breakMins }; } save(); render(); },
      'as-ot'() { st.average = false; save(); render(); }, 'as-avg'() { st.average = true; save(); render(); },
      cancel() { sheet.close(); draft = null; }, done: finishDay,
      more() { (e.recalls = e.recalls || []).push(3); drawDay(); }, less() { e.recalls.splice(+d.i, 1); if (!e.recalls.length) delete e.km; drawDay(); },
      erase() { if (confirm('Erase your settings and every day you’ve entered? This can’t be undone.')) { localStorage.removeItem(KEY); location.reload(); } },
    }[d.act] || (() => {}))();
  });
  document.addEventListener('change', (ev) => {
    const t = ev.target, d = t.dataset;
    if (d.set) {
      st[d.set] = t.value.trim(); if (d.set === 'anchor') { if (!st.anchor) delete st.anchor; else start = fortnightOf(start || today); }
      save(); if (!['name'].includes(d.set)) render(); return;
    }
    if (d.check) { st[d.check] = t.checked; save(); return render(); }
    if (!draft) return;
    const e = draft.e;
    if (d.recall) { e.recalls[+d.recall] = +t.value; return; }
    if (d.f) {
      if (t.type === 'checkbox') { if (d.f === 'ph' && t.checked === !!P.HOLIDAYS[draft.date]) delete e.ph; else e[d.f] = t.checked; return drawDay(); }
      if (t.value === '') delete e[d.f]; else e[d.f] = t.value;
      const x = P.shiftOf(e), l = $('#len'); if (l) l.textContent = x ? lengthText(x) : 'Enter both times.';
    }
  });
  view.addEventListener('toggle', (ev) => { const k = ev.target.dataset && ev.target.dataset.line; if (k) { if (ev.target.open) open.add(k); else open.delete(k); } }, true);
  sheet.addEventListener('cancel', () => { draft = null; });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  render();
})();
