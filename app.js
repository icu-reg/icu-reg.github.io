/* On-Call Log — everything is stored on this device only (localStorage). */
(() => {
  'use strict';

  const KEY = 'oncall-log-v1';
  const TYPES = { phone: 'Remote', recall: 'Physical' };
  const TYPE_LABELS = { phone: 'Remote', recall: 'Went in' };
  const HOUR = 3600000;
  // Registrar weekly rates, Victorian Doctors in Training Agreement 2022-2026 (AMA Victoria/ASMOF),
  // as at the first full pay period on or after 1 March 2025. Update here when a new agreement lands.
  const RATES_FROM = '1 March 2025';
  const WEEKLY = { 1: 2481.70, 2: 2623.33, 3: 2723.30, 4: 2859.75, 5: 3253.02, 6: 3415.81 };
  const WEEK_HOURS = 43; // registrar hourly rate for overtime = weekly rate / 43
  // Base rates are 6% higher under the MOU, so every payment here is worked out from the higher rate.
  const MOU_UPLIFT = 1.06;
  const yearRate = (y) => (WEEKLY[y] ? WEEKLY[y] * MOU_UPLIFT / WEEK_HOURS : 0);
  // Travelling allowance per km (Table 2.3, from 1 March 2025).
  const KM_RATES = { small: 0.95, large: 1.16 };
  const ENGINES = [['small', 'Engine under 3800cc — $0.95/km'], ['large', 'Engine 3800cc and over — $1.16/km']];
  const money = (n) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Inside the Overtime app (overtime/oncall/), details come from Overtime and its Main menu is one tap away.
  const EMBED = window.ONCALL_EMBED === true;

  // ---------- state ----------
  let state = load();
  let route = { tab: 'home', shiftId: null };
  let ticker = null;

  function load() {
    const base = { settings: {}, shifts: [], calls: [] };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      return saved && typeof saved === 'object' ? { ...base, ...saved } : base;
    } catch {
      return base;
    }
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      if (isMonash()) pushDetailsToOvertime();
    } catch {
      toast('Could not save — phone storage is full');
    }
  }
  // Monash Health doctors use only the on-call section, so their details are edited here
  // and copied back to the Overtime app's settings, which the boot sync reads from.
  const isMonash = () => EMBED && otSettings().workplace === 'monash';
  // Grampians Health and Royal Melbourne have one form for overtime and on call, made in the Overtime app.
  const isGrampians = () => EMBED && otSettings().workplace === 'grampians';
  const isRmh = () => EMBED && otSettings().workplace === 'rmh';
  const isAustin = () => EMBED && otSettings().workplace === 'austin';
  const isCombined = () => isGrampians() || isRmh() || isAustin();
  // Their forms describe each call in words.
  const describesCalls = () => isGrampians() || isAustin();
  function otSettings() { try { return (JSON.parse(localStorage.getItem('overtime-log-v1')) || {}).settings || {}; } catch { return {}; } }
  function pushDetailsToOvertime() {
    const all = JSON.parse(localStorage.getItem('overtime-log-v1')) || {};
    const ot = all.settings || (all.settings = {}), st = state.settings;
    ['name', 'employeeId', 'signature'].forEach((k) => { if (st[k] != null) ot[k] = st[k]; });
    if (st.year && (!ot.level || /^reg/.test(ot.level))) ot.level = 'reg' + st.year;
    localStorage.setItem('overtime-log-v1', JSON.stringify(all));
  }

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');

  const toInput = (d) => {
    d = new Date(d);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const toDateInput = (d) => toInput(d).slice(0, 10);
  const fromInput = (v) => { const d = new Date(v); return isNaN(d) ? null : d.toISOString(); };
  const fmtTime = (d) => { d = new Date(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtDate = (d, withYear) => new Date(d).toLocaleDateString('en-AU', {
    weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
  const fmtDateTime = (d, withYear) => `${fmtDate(d, withYear)}, ${fmtTime(d)}`;
  const fmtDur = (ms) => {
    const m = Math.max(0, Math.round(ms / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)} min`;
  };

  // An end time can be entered ahead of time, so an on-call is only over once that time has passed.
  const isOver = (s) => !!s.end && new Date(s.end).getTime() <= Date.now();
  const isLive = (s) => !s.end || (!isOver(s) && new Date(s.start).getTime() <= Date.now());
  const activeShift = () => state.shifts.find(isLive) || null;
  // Why a call time doesn't fit its on-call ('' if it does); an hour's leeway at each end.
  function outsideShift(time, shift) {
    if (!shift) return '';
    const t = new Date(time).getTime();
    if (t < new Date(shift.start).getTime() - HOUR) return 'That’s before this on-call started';
    if (shift.end && t > new Date(shift.end).getTime() + HOUR) return 'That’s after this on-call ended — enter the time with Manual';
    return '';
  }
  const shiftCalls = (id) => state.calls.filter((c) => c.shiftId === id)
    .sort((a, b) => a.time.localeCompare(b.time));
  const paidInfo = (calls = state.calls) => window.Hospitals.paidInfo(calls);
  const paidIds = () => new Set([...paidInfo()].filter(([, v]) => v.paid).map(([k]) => k));
  // On-call allowance: one per day on call, counted in 24-hour blocks or part of one, so an overnight is 1
  // and a weekend (Fri 5pm to Mon 8am, 63 h) is 3. Can be overridden per on-call.
  function allowancePeriods(s) {
    if (s.allowancePeriods !== '' && s.allowancePeriods != null && parseInt(s.allowancePeriods, 10) >= 0) return parseInt(s.allowancePeriods, 10);
    const end = isOver(s) ? new Date(s.end) : new Date();
    return Math.max(1, Math.ceil((end - new Date(s.start)) / (24 * HOUR) - 1e-9));
  }
  // How many of an on-call's 24-hour blocks touch a public holiday: each of those gets the higher allowance.
  // The tick box in Edit times overrides it: ticked when no holiday was found = every day, unticked = none.
  function autoHolidayDays(s) {
    const list = window.Hospitals.PUBLIC_HOLIDAYS;
    const start = new Date(s.start).getTime(), end = Math.max(start + 1, isOver(s) ? new Date(s.end).getTime() : Date.now());
    let n = 0;
    for (let a = start; a < end; a += 24 * HOUR) {
      if (list.has(toDateInput(new Date(a))) || list.has(toDateInput(new Date(Math.min(a + 24 * HOUR, end) - 1)))) n += 1;
    }
    return n;
  }
  function holidayDays(s) {
    const days = allowancePeriods(s), auto = autoHolidayDays(s);
    if (s.ph === false) return 0;
    return Math.min(days, (s.ph || s.publicHoliday) && !auto ? days : auto);
  }
  function hourlyRate() {
    const st = state.settings;
    const custom = parseFloat(st.customRate);
    if (custom > 0) return custom;
    return yearRate(st.year);
  }
  function payFor(calls, shift) {
    const info = paidInfo();
    const remote = calls.filter((c) => c.type !== 'recall');
    const paidCalls = remote.filter((c) => (info.get(c.id) || {}).paid);
    const physical = calls.filter((c) => c.type === 'recall');
    const rate = hourlyRate();
    const mult = parseFloat(state.settings.multiplier) || 1.5;
    // Remote: minimum 1 hour per paid call at the overtime rate.
    const remoteHours = paidCalls.reduce((sum, c) => sum + info.get(c.id).hours, 0);
    // Physical: from leaving home to getting back (travel included), minimum 3 hours;
    // first 2 hours at 1.5x, then 2x. Plus the travelling allowance for the km driven.
    let physHours = 0, physUnits = 0, km = 0;
    physical.forEach((c) => {
      const h = Math.max(3, physMins(c) / 60);
      physHours += h;
      physUnits += Math.min(h, 2) * 1.5 + Math.max(0, h - 2) * 2;
      km += (Number(c.kmTo) || 0) + (Number(c.kmFrom) || 0);
    });
    const kmRate = KM_RATES[state.settings.engine] || KM_RATES.small;
    // Allowance: 2.5% of the weekly rate per day on call, 3.5% for a day that touches a public holiday.
    const periods = shift ? allowancePeriods(shift) : 0;
    const phDays = shift ? holidayDays(shift) : 0, allowEach = rate * WEEK_HOURS * 0.025, allowHoliday = rate * WEEK_HOURS * 0.035;
    const cents = (n) => Math.round(n * 100) / 100;
    const remotePay = cents(remoteHours * rate * mult), physPay = cents(physUnits * rate), allowance = cents((periods - phDays) * allowEach + phDays * allowHoliday);
    const carPay = cents(km * kmRate);
    return { paid: paidCalls.length, unpaid: remote.length - paidCalls.length, physical: physical.length,
      remoteHours, physHours, rate, mult, periods, phDays, allowEach, allowHoliday, remotePay, physPay, allowance, km, kmRate, carPay,
      total: remotePay + physPay + allowance + carPay };
  }
  // Minutes between two "HH:MM" times; a later time that looks earlier is after midnight.
  const spanMins = (a, b) => {
    if (!/^\d\d:\d\d$/.test(a || '') || !/^\d\d:\d\d$/.test(b || '')) return 0;
    const t = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
    let m = t(b) - t(a); if (m <= 0) m += 1440; return m;
  };
  // Paid time for a physical recall: leaving home to getting back, or time on site if those aren't entered.
  function physMins(c) {
    return spanMins(c.leftHome, c.backHome) || Number(c.duration) || 0;
  }
  // Travel time for the form: the time away from home that wasn't on site.
  function travelMinsOf(c) {
    const away = spanMins(c.leftHome, c.backHome), site = Number(c.duration) || 0;
    return away && site && away > site ? away - site : (Number(c.travelMins) || 0);
  }
  const sortedShifts = () => [...state.shifts].sort((a, b) => b.start.localeCompare(a.start));
  const shiftRange = (s) => {
    const sameDay = s.end && new Date(s.start).toDateString() === new Date(s.end).toDateString();
    if (!s.end) return `${fmtDateTime(s.start)} – now`;
    return sameDay
      ? `${fmtDate(s.start)}, ${fmtTime(s.start)} – ${fmtTime(s.end)}`
      : `${fmtDateTime(s.start)} – ${fmtDateTime(s.end)}`;
  };

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- rendering ----------
  function render() {
    clearInterval(ticker);
    const view = $('#view');
    paidCache = paidIds();
    const welcoming = !state.settings.onboarded;
    document.body.classList.toggle('welcoming', welcoming);
    if (welcoming) {
      $('#back').hidden = true;
      $('#title').textContent = 'Set up';
      view.innerHTML = welcomeView();
      if (welcomeStep === 2) mountPad($('#sigpad'));
      return;
    }
    // Logging a call, one question at a time.
    if (cw) {
      $('#back').hidden = true;
      $('#title').textContent = 'Log a call';
      view.innerHTML = callWizView();
      document.body.classList.toggle('has-foot', !!view.querySelector('.wiz-foot'));
      measureTabbar();
      return;
    }
    document.body.classList.remove('has-foot');
    const inShift = route.tab === 'history' && route.shiftId;
    $('#back').hidden = !inShift;
    document.querySelectorAll('.tabbar button').forEach((b) => {
      if (b.dataset.tab === route.tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });

    // In the Overtime app, Back on the main on-call screens returns to its Main menu.
    if (EMBED && !inShift && !isMonash()) { $('#back').hidden = false; $('#back').textContent = route.from === 'claims' ? '‹ Claims' : '‹ Main menu'; }
    else $('#back').textContent = '‹ Back';
    if (route.tab === 'home') { $('#title').textContent = EMBED ? 'On call' : 'On-Call Log'; view.innerHTML = homeView(); startTicker(); }
    else if (inShift) { $('#title').textContent = 'On-call period'; view.innerHTML = shiftView(route.shiftId); }
    else if (route.tab === 'history') { $('#title').textContent = EMBED ? 'Previous claims' : 'History'; view.innerHTML = historyView(); }
    else if (route.tab === 'payslip') { $('#title').textContent = 'Check my payslip'; $('#back').hidden = false; $('#back').textContent = '‹ Back'; view.innerHTML = payslipView(); }
    else if (route.tab === 'summary') { $('#title').textContent = 'Call summary'; $('#back').hidden = false; $('#back').textContent = '‹ Back'; view.innerHTML = summaryView(route.shiftId); }
    else { $('#title').textContent = EMBED ? 'Settings' : 'My details'; view.innerHTML = settingsView(); }
  }

  let paidCache = new Set();
  function callRow(c) {
    const meta = [c.from, c.reason].filter(Boolean).join(' · ') || 'No details';
    const dur = c.duration ? ` · ${c.duration} min` : '';
    return `<button class="row" data-act="edit-call" data-id="${esc(c.id)}">
      <span class="time">${fmtTime(c.time)}</span>
      <span class="body">
        <span class="line1">${esc([c.urn ? 'URN ' + c.urn : '', c.patient].filter(Boolean).join(' · ') || (c.cleared ? 'Patient details cleared' : 'No patient details'))}${
          c.type === 'recall' ? '<span class="badge recall">Went in</span>' : (paidCache.has(c.id) ? '<span class="badge">Paid</span>' : '<span class="badge unpaid">Unpaid</span>')}</span>
        <span class="line2">${esc(meta)}${dur}</span>
      </span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`;
  }

  function callList(calls, emptyMsg) {
    return calls.length
      ? `<div class="list">${calls.map(callRow).join('')}</div>`
      : `<div class="list"><div class="empty">${emptyMsg}</div></div>`;
  }

  // ---------- install & share ----------
  const APP_URL = new URL(EMBED ? '../' : './', location.href).href;
  const SHARE_ICON = '<svg class="inline-ico" viewBox="0 0 24 24" aria-label="Share"><path d="M12 3v12M8 6.5 12 3l4 3.500M6 10.500H5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8.500a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (route.tab === 'home') render(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; render(); });

  function installCard() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const otherIosBrowser = ios && /CriOS|FxiOS|EdgiOS/.test(ua);
    let body;
    if (installPrompt) {
      body = `<p>Install it so it opens like a normal app and works without signal.</p>
        <button class="btn primary" data-act="install" style="margin-top:12px">Install app</button>`;
    } else if (ios) {
      body = `<ol class="steps">
          <li>Tap ${SHARE_ICON} <b>Share</b> ${otherIosBrowser ? 'at the top right, next to the address' : 'at the bottom of Safari'}</li>
          <li>Scroll down and tap <b>Add to Home Screen</b></li>
          <li>Tap <b>Add</b>, then open it from the new icon</li>
        </ol>
        <p class="small">Do this first — calls you log are kept by the Home Screen app.</p>`;
    } else {
      body = `<p>On an iPhone, open this page in Safari, tap ${SHARE_ICON} <b>Share</b>, then <b>Add to Home Screen</b>.</p>`;
    }
    return `<div class="card tip"><b class="tip-title">Add On-Call Log to your Home Screen</b>${body}
      <button class="link small" data-act="hide-install" style="padding:8px 0 0">Not now</button></div>`;
  }

  function qrSvg(text) {
    if (!window.qrcode) return '';
    try {
      const q = window.qrcode(0, 'M');
      q.addData(text); q.make();
      return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch { return ''; }
  }

  // ---------- paid or not ----------
  // Recall forms already sent: the on-calls marked at the same moment were one form.
  const PAY_CHECK_DAYS = 21; // by then it should have been on a payslip
  function sentClaims() {
    const groups = new Map();
    state.shifts.filter((s) => s.sentAt).forEach((s) => { groups.set(s.sentAt, [...(groups.get(s.sentAt) || []), s]); });
    return [...groups.entries()].map(([sentAt, shifts]) => ({ sentAt, paidAt: shifts[0].paidAt || null,
      shifts: shifts.sort((a, b) => a.start.localeCompare(b.start)) })).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  }
  const unpaidTooLong = (c) => !c.paidAt && Date.now() - new Date(c.sentAt) > PAY_CHECK_DAYS * 864e5;
  function payslipButton() {
    if (!EMBED) return '';
    const n = sentClaims().filter(unpaidTooLong).length;
    return `<button class="btn soft" data-act="go-payslip">Check my payslip${n ? ` · ${n} not paid yet?` : ''}</button>`;
  }
  function payslipView() {
    const claims = sentClaims(), waiting = unsentShifts().length, rate = hourlyRate();
    const line = (label, detail, amount) => (amount ? `<div class="payline"><span><b>${label}</b><small>${detail}</small></span><span>${money(amount)}</span></div>` : '');
    const h = (n) => `${Math.round(n * 100) / 100} h`;
    return `<p class="muted" style="margin:0 4px 14px">Look for these amounts on your payslip, then mark each claim as paid.</p>
      ${waiting ? `<button class="btn soft" data-act="send-unsent" style="margin-bottom:16px">Create ${isCombined() ? '' : 'recall '}claim form · ${waiting} on-call${waiting === 1 ? '' : 's'} not sent</button>` : ''}
      ${claims.length ? claims.map((c) => {
        const t = { remotePay: 0, remoteHours: 0, physPay: 0, physHours: 0, carPay: 0, km: 0, allowance: 0, periods: 0, phDays: 0, total: 0 };
        c.shifts.forEach((s) => { const p = payFor(shiftCalls(s.id), s); Object.keys(t).forEach((k) => { t[k] += p[k]; }); });
        const late = unpaidTooLong(c);
        return `<section class="card">
          <p class="muted small">Sent ${esc(fmtDate(c.sentAt))}</p>
          ${c.shifts.map((s) => `<p style="font-weight:600;margin:2px 0">${esc(shiftRange(s))}</p>`).join('')}
          ${rate ? `<div style="margin-top:8px">${line('Remote recall', h(t.remoteHours), t.remotePay)}${line('Went in', h(t.physHours), t.physPay)}${line('Car', `${t.km} km`, t.carPay)}${line('On-call allowance', `${t.periods} day${t.periods === 1 ? '' : 's'}${t.phDays ? `, ${t.phDays === t.periods ? '' : `${t.phDays} `}public holiday` : ''}`, t.allowance)}${line('Total', 'Estimate before tax', t.total)}</div>`
            : '<p class="small muted" style="margin-top:8px">Add your year level in Settings to see the amount to look for.</p>'}
          <div class="paid-box ${c.paidAt ? 'paid' : late ? 'overdue' : ''}">
            <span>${c.paidAt ? `✓ Paid · marked ${esc(fmtDate(c.paidAt))}` : late ? 'Not marked as paid after 3 weeks' : 'Waiting for payment'}</span>
            <button type="button" class="btn ${c.paidAt ? 'outline' : 'primary'}" data-act="toggle-claim-paid" data-sent="${esc(c.sentAt)}">${c.paidAt ? 'Undo' : 'Mark as paid'}</button>
          </div>
          ${late ? '<p class="small muted" style="margin-top:8px">If it isn’t on your payslip, follow it up with whoever you sent the form to.</p>' : ''}
        </section>`;
      }).join('') : '<div class="list"><div class="empty">No claims sent yet. Once you mark a recall form as sent, it appears here so you can check it was paid.</div></div>'}`;
  }

  function homeView() {
    const s = activeShift();
    const standalone = window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    const tip = EMBED || standalone || state.settings.hideInstall ? '' : installCard();

    if (!s) {
      const last = sortedShifts()[0];
      return `${tip}
        <section class="card status">
          <span class="pill">NOT ON CALL</span>
          <p class="big">Ready when you are</p>
          <p class="sub">Start an on-call period to begin logging calls.</p>
          <button class="btn primary huge" data-act="start-shift">Start on-call</button>
        </section>
        ${sentClaims().some(unpaidTooLong) ? payslipButton() : ''}
        ${EMBED && unsentShifts().length ? `<button class="btn soft" data-act="send-unsent">Create ${isCombined() ? '' : 'recall '}claim form · ${unsentShifts().length} on-call${unsentShifts().length === 1 ? '' : 's'} not sent</button>` : ''}
        ${last ? `<h2 class="section-title">Last on-call</h2>
        <div class="list"><button class="row" data-act="open-shift" data-id="${esc(last.id)}">
          <span class="body"><span class="line1">${esc(shiftRange(last))}</span>
          <span class="line2">${shiftCalls(last.id).length} call(s) · tap to review or make the PDF</span></span>
          <span class="chev" aria-hidden="true">›</span></button></div>` : ''}
        ${EMBED ? window.Hospitals.tag() : ''}`;
    }

    const calls = shiftCalls(s.id);
    const p = payFor(calls, s);
    return `${tip}
      <section class="card status on">
        <span class="pill">ON CALL</span>
        <p class="big">Since ${esc(fmtDateTime(s.start))}</p>
        <button class="link small" data-act="change-start" style="padding:0 0 4px">Change start time</button>
        <p class="sub" id="elapsed"></p>
        ${p.rate ? `<div class="earn-now"><span>Earned this on-call</span><b>${money(p.total)}</b>
          <small>${[p.remotePay ? `calls ${money(p.remotePay)}` : '', p.physPay ? `went in ${money(p.physPay)}` : '', p.carPay ? `car ${money(p.carPay)}` : '', `allowance ${money(p.allowance)}`].filter(Boolean).join(' · ')}</small></div>` : ''}
        <button class="btn primary huge" data-act="new-call" data-shift="${esc(s.id)}">+ Log a call</button>
        <button class="btn outline" data-act="end-shift">End on-call</button>
      </section>
      ${timelineCard(s, true)}
      <h2 class="section-title">Calls this period</h2>
      ${summaryButton(s.id)}
      ${callList([...calls].reverse(), 'No calls yet.')}
      ${EMBED ? window.Hospitals.tag() : ''}`;
  }

  // Running totals of on-call pay: by pay fortnight (an on-call counts in the fortnight it started)
  // and for the clinical year from 1 February.
  function fortnightStart(d) {
    const known = isCombined() && ((!isAustin() && otSettings().periodEnd) || window.Hospitals.PERIOD_END[otSettings().workplace]);
    const anchor = known ? new Date(known + 'T00:00') : new Date(2026, 10, 16), x = new Date(d); x.setHours(12, 0, 0, 0);
    if (known) anchor.setDate(anchor.getDate() + 1);
    const k = Math.floor(Math.round((x - anchor) / 864e5) / 14);
    const st = new Date(anchor); st.setDate(st.getDate() + k * 14); st.setHours(0, 0, 0, 0);
    return st;
  }
  function earnedBetween(a, b) {
    const list = state.shifts.filter((s) => { const t = new Date(s.start); return t >= a && t < b; });
    return { total: list.reduce((t, s) => t + payFor(shiftCalls(s.id), s).total, 0), count: list.length };
  }
  function earningsCard() {
    if (!hourlyRate() || !state.shifts.length) return '';
    const now = new Date();
    const start = fortnightStart(now);
    const end = new Date(start); end.setDate(end.getDate() + 14);
    const prev = new Date(start); prev.setDate(prev.getDate() - 14);
    const lastDay = (d) => { const x = new Date(d); x.setDate(x.getDate() - 1); return x; };
    const day = (d) => d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
    const cy = now.getMonth() >= 1 ? now.getFullYear() : now.getFullYear() - 1;
    const cyStart = new Date(cy, 1, 1);
    const far = new Date(8.64e15);
    const row = (label, detail, e) => `<div class="payline"><span><b>${label}</b><small>${detail}${e.count ? ` · ${e.count} on-call${e.count === 1 ? '' : 's'}` : ''}</small></span><span>${money(e.total)}</span></div>`;
    return `<h2 class="section-title">On-call earnings</h2>
      <section class="card">
        ${row('This pay period', `${day(start)} – ${day(lastDay(end))}`, earnedBetween(start, far))}
        ${row('Last pay period', `${day(prev)} – ${day(lastDay(start))}`, earnedBetween(prev, start))}
        ${row(`${cy} clinical year`, 'Since 1 Feb', earnedBetween(cyStart, far))}
        <p class="muted small" style="margin-top:8px">Estimates before tax, including allowances.</p>
      </section>`;
  }

  // ---------- timeline ----------
  // Every call drawn against the clock: 6 hours to a row. Paid calls are on top, inside the time they're paid for; unpaid calls
  // and times you went in have their own lines underneath. Stretches with no calls are folded into one line.
  // Uses paidInfo, so it always agrees with the pay sums and the claim form.
  const ROW_HOURS = 6;
  let tlPick = null, tlAll = false;
  const paidUntil = () => Math.max(-Infinity, ...[...paidInfo().values()].map((v) => v.until ?? -Infinity));
  function timeline(s, live) {
    const now = Date.now(), calls = shiftCalls(s.id), info = paidInfo(), until = live ? paidUntil() : -Infinity, waiting = until > now;
    const start = new Date(s.start).getTime(), end = s.end ? new Date(s.end).getTime() : now;
    const spans = calls.map((c) => {
      const a = new Date(c.time).getTime(), went = c.type === 'recall', v = info.get(c.id) || {};
      return { c, a, b: a + (went ? physMins(c) : Number(c.duration) || 0) * 60000, went, v, kind: went ? 'went' : v.paid ? 'paid' : 'unpaid' };
    });
    const first = new Date(Math.min(start, ...spans.map((x) => x.a))); first.setMinutes(0, 0, 0);
    const last = Math.max(end, now < end || live ? now : 0, waiting ? until : 0, ...spans.map((x) => Math.max(x.b, x.v.paid && !x.went ? x.v.until : 0)));
    const base = first.getTime(), size = ROW_HOURS * HOUR, count = Math.max(1, Math.ceil((last - base) / size));
    const nowRow = Math.floor((now - base) / size);
    const at = (i) => base + i * size, inRow = (x, i) => x.a < at(i + 1) && Math.max(x.b, x.a + 1, x.v.paid && !x.went ? x.v.until : 0) > at(i);
    const busy = (i) => (live && (i === nowRow || waiting && until >= at(i) && until < at(i + 1))) || spans.some((x) => inRow(x, i));
    // A long, busy on-call: the main screen shows the latest rows until asked for the rest.
    const all = Array.from({ length: count }, (_, i) => i), used = all.filter(busy), short = live && !tlAll && used.length > 4;
    const from0 = short ? used[used.length - 3] : 0;
    const wide = Math.max(240, Math.min(innerWidth, 640) - 66), pct = (px) => px / wide * 100; // the drawing's width, to keep labels apart
    const row = (i) => {
      const from = at(i), to = from + size, pc = (t) => (t - from) / size * 100;
      const box = (a, b) => { const l = Math.max(0, pc(a)); return [l, Math.max(0, Math.min(100, pc(b)) - l)]; };
      const style = ([l, w]) => `style="left:${l.toFixed(3)}%;width:${w.toFixed(3)}%"`;
      const on = (x) => (tlPick === x.c.id ? ' on' : ''), here = spans.filter((x) => inRow(x, i)), touches = (x) => x.a < to && Math.max(x.b, x.a + 1) > from;
      const mark = (t) => t >= from && t < to;
      const nowHere = live && mark(now), untilHere = waiting && mark(until), nowAt = pc(now), untilAt = pc(until), edge = untilHere && untilAt > 84;
      const top = nowHere || untilHere ? `<div class="tl-top">${nowHere && !(edge && nowAt > 60) && !(untilHere && nowAt < 12) ? `<span class="${nowAt < 12 ? '' : 'left'}" style="left:${nowAt.toFixed(3)}%">Now</span>` : ''}${
        untilHere ? `<span class="next${edge ? ' left' : ''}" style="left:${edge ? 100 : untilAt.toFixed(3)}%">${fmtTime(until)}</span>` : ''}</div>` : '';
      const paid = here.filter((x) => x.kind === 'paid').map((x) => {
        // Time paid for that crosses into the next row is named once, on its longer side.
        const share = Math.min(to, x.v.until) - Math.max(from, x.v.from), named = share > 0 && share * 2 >= x.v.until - x.v.from;
        const slim = share < HOUR * .8;
        return `${share > 0 ? `<span class="tl-paid${slim ? ' slim' : ''}" ${style(box(x.v.from, x.v.until))}>${named ? `<b>Paid</b>${slim ? '' : `<em>${fmtTime(x.a)}</em>`}` : ''}</span>` : ''}${
          touches(x) ? `<i class="call paid${on(x)}" ${style(box(x.a, x.b))}></i>` : ''}`;
      }).join('');
      // Unpaid calls close together share a label, so the words never sit on top of each other.
      const line = (kind, word, px) => {
        const list = here.filter((x) => x.kind === kind && touches(x)); if (!list.length) return '';
        const groups = [];
        list.forEach((x) => { const l = Math.min(box(x.a, x.b)[0], 100 - pct(px)), g = groups[groups.length - 1]; if (g && l < g.l + pct(px)) g.n.push(x); else groups.push({ l, n: [x] }); });
        return `<div class="tl-line ${kind}">${list.map((x) => `<i class="call ${kind}${on(x)}" ${style(box(x.a, x.b))}></i>`).join('')}${
          groups.map((g) => `<em style="left:${g.l.toFixed(3)}%">${g.n.length > 1 ? `${g.n.length} ${word.toLowerCase()}` : `${word} ${fmtTime(g.n[0].a)}`}</em>`).join('')}</div>`;
      };
      const [ol, ow] = box(start, end);
      return `<div class="tl-row">${top}<div class="tl-track" data-from="${from}"><i class="oncall" ${style([ol, ow])}></i><div class="tl-line main">${paid}</div>${line('unpaid', 'Unpaid', 94)}${line('went', 'Went in', 102)}${
        nowHere ? `<i class="now" style="left:${nowAt.toFixed(3)}%"></i>` : ''}</div>
        <div class="tl-axis">${[0, 2, 4].map((h) => { const t = new Date(from + h * HOUR); return `<span style="left:${(h / ROW_HOURS * 100).toFixed(3)}%">${h ? '' : `${t.toLocaleDateString('en-AU', { weekday: 'short' })} `}${fmtTime(t)}</span>`; }).join('')}</div></div>`;
    };
    const drawn = [];
    for (let i = from0; i < count; i++) {
      if (busy(i) || !spans.length && !live) { drawn.push(row(i)); continue; }
      let j = i; while (j + 1 < count && !busy(j + 1)) j++;
      const a = Math.max(start, at(i)), b = Math.min(at(j + 1), Math.max(end, a));
      if (b > a) drawn.push(`<p class="tl-gap">${new Date(a).toLocaleDateString('en-AU', { weekday: 'short' })} ${fmtTime(a)} to ${dayKey(new Date(a)) === dayKey(new Date(b)) ? '' : `${new Date(b).toLocaleDateString('en-AU', { weekday: 'short' })} `}${fmtTime(b)}: no calls</p>`);
      i = j;
    }
    const picked = spans.find((x) => x.c.id === tlPick);
    const about = (x) => `<b>${fmtTime(x.a)}</b>${x.b > x.a ? ` to ${fmtTime(x.b)}, ${fmtDur(x.b - x.a)}` : ''}. ${x.went ? 'Went in.' : x.v.paid ? `${x.v.carried ? `Ran past ${fmtTime(x.v.from)}, so paid from then` : 'Paid'}, covers you until ${fmtTime(x.v.until)}.` : `Unpaid, already covered until ${fmtTime(x.v.until)}.`}`;
    const total = (k) => spans.filter((x) => x.kind === k).length;
    const spoken = `Timeline of this on-call. ${spans.map((x) => `${fmtTime(x.a)}, ${x.went ? 'went in' : x.v.paid ? `paid until ${fmtTime(x.v.until)}` : 'unpaid'}`).join('. ') || 'No calls yet'}.`;
    return `${live ? `<div class="tl-next${waiting ? '' : ' ok'}"><b>${waiting ? `Next paid call from ${fmtTime(until)}` : 'A call now would be paid'}</b>
        <small>${waiting ? `In ${fmtDur(Math.ceil((until - now) / 60000) * 60000)}. A call before then is only paid if it runs past ${fmtTime(until)}.` : 'Each paid call covers at least the hour from when it starts.'}</small></div>` : ''}
      ${calls.length ? `<div class="tl-count"><span class="paid"><b>${total('paid')}</b> paid</span><span class="unpaid"><b>${total('unpaid')}</b> unpaid</span>${total('went') ? `<span class="went"><b>${total('went')}</b> went in</span>` : ''}</div>` : ''}
      <div role="img" aria-label="${esc(spoken)}">${drawn.join('')}</div>
      ${short || live && tlAll && used.length > 4 ? `<button class="link small" data-act="tl-all">${tlAll ? 'Show less' : 'Show the whole on-call'}</button>` : ''}
      ${calls.length ? `<p class="tl-about small" aria-live="polite">${picked ? about(picked) : `<span class="muted">${total('paid') ? 'The dark strip is the call, the shading is the time it’s paid for. ' : ''}Tap a call for its times.</span>`}</p>` : ''}`;
  }
  const timelineCard = (s, live) => `<section class="card tl" id="timeline" data-id="${esc(s.id)}" data-live="${live ? 1 : ''}">${timeline(s, live)}</section>`;
  function drawTimeline() {
    const el = $('#timeline'), s = el && state.shifts.find((x) => x.id === el.dataset.id);
    if (s) el.innerHTML = timeline(s, !!el.dataset.live);
  }
  // The bars are thin, so a tap picks the closest call on that row.
  document.addEventListener('click', (e) => {
    const track = e.target.closest('.tl-track'); if (!track) return;
    const box = track.getBoundingClientRect(), at = Number(track.dataset.from) + (e.clientX - box.left) / box.width * ROW_HOURS * HOUR;
    let best = null, gap = HOUR;
    shiftCalls($('#timeline').dataset.id).forEach((c) => {
      const a = new Date(c.time).getTime(), b = a + (c.type === 'recall' ? physMins(c) : Number(c.duration) || 0) * 60000;
      const d = at < a ? a - at : at > b ? at - b : 0;
      if (d < gap || (d === gap && c.type !== 'recall')) { gap = d; best = c.id; }
    });
    tlPick = best; drawTimeline();
  });

  function startTicker() {
    const s = activeShift();
    const el = $('#elapsed');
    if (!s || !el) return;
    const tick = () => {
      const n = shiftCalls(s.id).length;
      const until = paidUntil(), next = until > Date.now() ? ` · next paid call from ${fmtTime(until)}` : '';
      el.textContent = `${fmtDur(Date.now() - new Date(s.start))} · ${n} call${n === 1 ? '' : 's'}${next}`;
    };
    tick();
    ticker = setInterval(() => { tick(); drawTimeline(); }, 15000);
  }

  function historyView() {
    const shifts = sortedShifts();
    if (!shifts.length) {
      return `<div class="list"><div class="empty">Nothing here yet. On-call periods appear here once you start one.</div></div>`;
    }
    return `${payslipButton()}
      <h2 class="section-title">On-call periods <span class="muted">· tap to view</span></h2>
      <div class="list">${shifts.map((s) => {
        const n = shiftCalls(s.id).length;
        return `<button class="row" data-act="open-shift" data-id="${esc(s.id)}">
          <span class="body">
            <span class="line1">${esc(shiftRange(s))}${isLive(s) ? '<span class="badge">Active</span>' : ''}</span>
            <span class="line2">${n} call${n === 1 ? '' : 's'}${s.end ? ' · ' + fmtDur(new Date(s.end) - new Date(s.start)) : ''}${s.paidAt ? ' · ✓ paid' : s.sentAt ? ' · ✓ sent' : ''}</span>
          </span><span class="chev" aria-hidden="true">›</span></button>`;
      }).join('')}</div>
      <button class="btn soft" data-act="range-pdf">${isCombined() ? 'Claim' : 'Recall'} form for a date range</button>
      ${earningsCard()}`;
  }

  function shiftView(id) {
    const s = state.shifts.find((x) => x.id === id);
    if (!s) { route.shiftId = null; return historyView(); }
    const calls = shiftCalls(id);
    const recalls = calls.filter((c) => c.type === 'recall').length;
    return `<section class="card">
        <p class="muted small">On-call period</p>
        <p style="font-size:20px;font-weight:700;margin:2px 0 4px">${esc(shiftRange(s))}</p>
        <p class="muted">${calls.length} call${calls.length === 1 ? '' : 's'}${recalls ? ` · ${recalls} recall${recalls === 1 ? '' : 's'}` : ''}${
          isLive(s) ? ' · still active' : ' · ' + fmtDur(new Date(s.end) - new Date(s.start))}</p>
        <div style="margin-top:16px">
          ${s.sentAt ? `<p class="sent-tag">✓ ${isCombined() ? 'Claim' : 'Recall'} form sent ${esc(fmtDate(s.sentAt))}${EMBED ? ` · <button class="link small" data-act="unsend-shift" data-id="${esc(id)}">Undo</button>` : ''}</p>` : ''}
          <button class="btn primary" data-act="shift-pdf" data-id="${esc(id)}">${isCombined() ? 'Create claim form' : EMBED ? 'Create recall claim form' : 'Create recall form (PDF)'}</button>
          <div class="btn-row" style="margin-top:10px">
            <button class="btn soft" data-act="new-call" data-shift="${esc(id)}">+ Add call</button>
            <button class="btn outline" data-act="edit-shift" data-id="${esc(id)}">Edit times</button>
          </div>
        </div>
      </section>
      ${calls.length ? timelineCard(s, false) : ''}
      ${payCard(calls, s)}
      ${isLive(s) ? '' : payslipButton()}
      <h2 class="section-title">Calls</h2>
      ${summaryButton(id)}
      ${callList(calls, 'No calls logged for this period.')}
      <button class="btn danger" data-act="delete-shift" data-id="${esc(id)}">Delete this on-call period</button>`;
  }

  // ---------- call summary, for handover ----------
  const summaryButton = (id) => (shiftCalls(id).length ? `<button class="btn soft" data-act="call-summary" data-id="${esc(id)}" style="margin-bottom:12px">Call summary for handover</button>` : '');
  // Copied for handover: the day of the on-call once at the top, then "URN 1234567 · AB · ED" and the clinical info
  // for each patient, with no dates or times.
  const summaryHead = (c) => [c.urn ? `URN ${c.urn}` : '', c.patient,
    [c.from, c.from === 'External hospital' && c.reason ? `(${c.reason})` : ''].filter(Boolean).join(' '), c.type === 'recall' ? 'Went in' : ''].filter(Boolean).join(' · ');
  const summaryText = (c) => [summaryHead(c), (c.notes || '').trim()].filter(Boolean).join('\n') || 'No patient details';
  function summaryDay(id) {
    const s = state.shifts.find((x) => x.id === id), calls = shiftCalls(id); if (!s) return '';
    const a = fmtDate(s.start), b = calls.length ? fmtDate(calls[calls.length - 1].time) : a;
    return a === b ? a : `${a} to ${b}`;
  }
  function summaryView(id) {
    const s = state.shifts.find((x) => x.id === id), calls = s ? shiftCalls(id) : [];
    if (!calls.length) return '<div class="list"><div class="empty">No calls logged for this period.</div></div>';
    return `<p class="muted small" style="margin:0 4px 12px">${esc(shiftRange(s))} · ${calls.length} call${calls.length === 1 ? '' : 's'}</p>
      <button class="btn primary" data-act="copy-summary" data-id="${esc(id)}">Copy all calls</button>
      ${calls.map((c) => `<section class="card call-sum">
        <p class="sum-head"><b>${esc(fmtDateTime(c.time))}</b>${c.type === 'recall' ? '<span class="badge recall">Went in</span>' : ''}</p>
        <dl><div><dt>URN</dt><dd>${esc(c.urn) || (c.cleared ? 'Cleared' : '–')}</dd></div><div><dt>Initials</dt><dd>${esc(c.patient) || (c.cleared ? 'Cleared' : '–')}</dd></div>
          <div><dt>Call from</dt><dd>${esc([c.from, c.from === 'External hospital' ? c.reason : ''].filter(Boolean).join(': ')) || '–'}</dd></div></dl>
        ${(c.notes || '').trim() ? `<p class="sum-notes">${esc(c.notes.trim())}</p>` : '<p class="muted small sum-notes">No clinical info</p>'}
        <div class="btn-row"><button class="btn soft" data-act="copy-call" data-id="${esc(c.id)}">Copy</button>
          <button class="btn outline" data-act="edit-call" data-id="${esc(c.id)}">${(c.notes || '').trim() ? 'Edit' : 'Add info'}</button></div>
      </section>`).join('')}
      <p class="muted small center" style="margin-top:14px">Contains patient details. Paste it only where your hospital allows.</p>`;
  }

  function payCard(calls, shift) {
    const p = payFor(calls, shift);
    const hrs = (h) => (h % 1 ? h.toFixed(2) : h);
    const counts = `${p.paid} paid remote call${p.paid === 1 ? '' : 's'}${p.unpaid ? ` · ${p.unpaid} not paid (within the hour)` : ''}${p.physical ? ` · ${p.physical} physical` : ''}`;
    if (!p.rate) {
      return `<section class="card"><p class="muted small">Estimated pay</p>
        <p style="font-weight:600;margin:4px 0">${counts}</p>
        <p class="muted small">Choose your registrar year in ${EMBED ? 'Settings' : 'My details'} to see the dollar amount.</p></section>`;
    }
    const st = state.settings;
    const who = parseFloat(st.customRate) > 0 ? 'Your rate' : `Registrar Year ${st.year}${st.year === '6' ? '+' : ''}`;
    const line = (label, detail, amount) => `<div class="payline"><span><b>${label}</b><small>${detail}</small></span><span>${money(amount)}</span></div>`;
    return `<section class="card">
      <p class="muted small">Estimated pay for this on-call (before tax)</p>
      <p style="font-size:30px;font-weight:700;margin:2px 0 10px">${money(p.total)}</p>
      ${line('Remote recalls', `${p.paid} paid × min 1 h = ${hrs(p.remoteHours)} h × ${p.mult}${p.unpaid ? ` · ${p.unpaid} not paid` : ''}`, p.remotePay)}
      ${p.physical ? line('Physical recalls', `${p.physical} × min 3 h, home to home = ${hrs(Math.round(p.physHours * 100) / 100)} h · first 2 h at 1.5, then 2`, p.physPay) : ''}
      ${p.km ? line('Car allowance', `${p.km} km × ${money(p.kmRate)}`, p.carPay) : ''}
      ${line('On-call allowance', [p.periods - p.phDays ? `${p.periods - p.phDays} day${p.periods - p.phDays === 1 ? '' : 's'} × ${money(p.allowEach)}` : '',
        p.phDays ? `${p.phDays} public holiday × ${money(p.allowHoliday)}` : ''].filter(Boolean).join(' + ') || '0 days', p.allowance)}
      <p class="muted small" style="margin-top:10px">${who}, ${money(p.rate)}/h (base rate + 6% MOU). Physical recalls count travel time.</p>
    </section>`;
  }

  function settingsView() {
    const st = state.settings;
    const f = (key, label, extra = '') => `<label class="field"><span>${label}</span>
      <input data-setting="${key}" value="${esc(st[key])}" autocomplete="off" ${extra}></label>`;
    const sel = (key, label, opts) => `<label class="field"><span>${label}</span>
      <select data-setting="${key}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(st[key] ?? opts[0][0]) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    if (isMonash()) {
      return `<p class="muted small" style="margin:0 4px 14px">These details go on your Monash Health recall form.</p>
      ${f('name', 'Full name', 'autocapitalize="words"')}
      ${f('employeeId', 'Employee number (optional)', 'inputmode="numeric"')}
      ${f('costCentre', 'Cost centre (if you know it)')}
      ${f('monashTo', 'Email recall forms to', 'type="email" inputmode="email" autocapitalize="off" placeholder="e.g. your rosters or manager"')}
      ${sel('include', 'Remote calls to put on the form', [['paid', 'Paid calls only (one per hour)'], ['all', 'All calls']])}
      <h2 class="section-title">Pay</h2>
      ${sel('year', 'Registrar year level', [['', 'Choose…'], ...[1, 2, 3, 4, 5, 6].map((y) => [String(y), `Registrar Year ${y}${y === 6 ? ' and above' : ''} — ${money(yearRate(y))}/h`])])}
      ${sel('multiplier', 'Overtime rate for remote recall', [['1.5', 'Time and a half (1.5×)'], ['2', 'Double time (2×)']])}
      ${f('customRate', 'Your own hourly rate (optional, overrides year level)', 'inputmode="decimal" placeholder="e.g. 63.33"')}
      ${sel('engine', 'Car engine size (for the km allowance)', ENGINES)}
      <p class="muted small" style="margin:-6px 4px 0">Weekly rate × 1.06 (MOU) ÷ ${WEEK_HOURS}. Each paid remote call is a minimum of 1 hour at the overtime rate.</p>
      <h2 class="section-title">Signature</h2>
      <div class="card center">
        ${st.signature ? `<img class="sigpreview" src="${esc(st.signature)}" alt="Your signature">
        <div class="btn-row" style="margin-top:10px"><button class="btn soft" data-act="draw-signature">Redo</button><button class="btn danger" data-act="remove-signature">Remove</button></div>`
        : '<button class="btn soft" data-act="draw-signature">Add my signature</button>'}
      </div>
      ${window.Hospitals.card()}
      <h2 class="section-title">Share with a colleague</h2>
      <div class="card center">
        <div class="qr">${qrSvg(APP_URL)}</div>
        <p class="small muted" style="margin:10px 0 12px">They scan this with their iPhone camera, or you send them the link.</p>
        <button class="btn soft" data-act="share-app">Send the link</button>
      </div>
      ${window.CONTACT.feedbackCard()}
      <h2 class="section-title">Backup</h2>
      <div class="card">
        ${window.Hospitals.others().some(window.Hospitals.saved) ? `<p class="small muted" style="margin-bottom:12px">This covers ${window.Hospitals.short(window.Hospitals.current())} only. Change hospital to back up the other one.</p>` : ''}
        <p class="small muted" style="margin-bottom:12px">The file includes patient URNs, so keep it somewhere safe. Patient URNs and initials are cleared from this phone 4 weeks after you send the claim. Your name, signature and claim details are stored only on this phone.</p>
        <button class="btn soft" data-act="backup">Save a backup file</button>
        <button class="btn outline" data-act="restore">Restore from a backup file</button>
        <input type="file" id="restore-file" accept="application/json,.json" hidden>
      </div>
      <button class="btn danger" data-act="wipe">Erase all data on this phone</button>
      <p class="muted small center" style="margin-top:18px">Contains patient identifiers — keep this phone passcode-locked.</p>
      <p class="muted small center" style="margin-top:10px">${window.Hospitals.DISCLAIMER}</p>`;
    }
    return `<p class="muted small" style="margin:0 4px 14px">These details are printed on the recall claim form.</p>
      ${f('name', 'Full name', 'autocapitalize="words"')}
      ${f('position', 'Position', 'placeholder="e.g. Registrar" autocapitalize="words"')}
      ${f('employeeId', 'Employee number (optional)')}
      ${f('department', 'Department / unit', 'autocapitalize="words"')}
      ${sel('form', 'Claim form', [['alfred', 'Alfred Health — Recall Claim Form'], ['monash', 'Monash Health — Recall Form (without return)']])}
      ${st.form === 'monash' ? f('costCentre', 'Cost centre (if you know it)') : sel('cylinders', 'Car (for travel claims)', [['', 'Not set'], ['4', '4 cylinder'], ['6', '6 cylinder']])}
      ${sel('include', 'Remote calls to put on the form', [['paid', 'Paid calls only (one per hour)'], ['all', 'All calls']])}
      ${sel('engine', 'Car engine size (for the km allowance)', ENGINES)}
      <h2 class="section-title">Pay</h2>
      ${sel('year', 'Registrar year level', [['', 'Choose…'], ...[1, 2, 3, 4, 5, 6].map((y) => [String(y), `Registrar Year ${y}${y === 6 ? ' and above' : ''} — ${money(yearRate(y))}/h`])])}
      ${sel('multiplier', 'Overtime rate for remote recall', [['1.5', 'Time and a half (1.5×)'], ['2', 'Double time (2×)']])}
      ${f('customRate', 'Your own hourly rate (optional, overrides year level)', 'inputmode="decimal" placeholder="e.g. 63.33"')}
      <p class="muted small" style="margin:-6px 4px 0">Rates from the AMA Victoria Doctors in Training Agreement 2022–2026, as at ${RATES_FROM}, plus 6% (MOU): weekly rate × 1.06 ÷ ${WEEK_HOURS}. Each paid remote call is a minimum of 1 hour at the overtime rate.</p>
      <h2 class="section-title">Signature</h2>
      <div class="card center">
        ${st.signature ? `<img class="sigpreview" src="${esc(st.signature)}" alt="Your signature">
        <p class="small muted" style="margin:8px 0 12px">Added to every claim form you create.</p>
        <div class="btn-row"><button class="btn soft" data-act="draw-signature">Redo</button><button class="btn danger" data-act="remove-signature">Remove</button></div>`
        : `<p class="small muted" style="margin-bottom:12px">Sign once with your finger and it is placed on every claim form, so only your consultant still needs to sign.</p>
        <button class="btn soft" data-act="draw-signature">Add my signature</button>`}
      </div>
      <h2 class="section-title">Share with a colleague</h2>
      <div class="card center">
        <div class="qr">${qrSvg(APP_URL)}</div>
        <p class="small muted" style="margin:10px 0 12px">They point their iPhone camera at this code, or you send them the link. Everyone's calls stay on their own phone.</p>
        <button class="btn soft" data-act="share-app">Send the link</button>
      </div>
      <h2 class="section-title">Backup</h2>
      <div class="card">
        <p class="small muted" style="margin-bottom:12px">Everything is stored only on this phone — nothing is uploaded anywhere. The app only counts anonymous app opens, so we know how many people use it. Save a backup file now and then in case the phone is lost or replaced.</p>
        <button class="btn soft" data-act="backup">Save a backup file</button>
        <button class="btn outline" data-act="restore">Restore from a backup file</button>
        <input type="file" id="restore-file" accept="application/json,.json" hidden>
      </div>
      <button class="btn danger" data-act="wipe">Erase all data on this phone</button>
      <p class="muted small center" style="margin-top:18px">Contains patient identifiers — keep this phone passcode-locked.</p>`;
  }

  // ---------- bottom sheet ----------
  let sheetSubmit = null;
  function openSheet(title, html, onSubmit, saveLabel = 'Save') {
    $('#sheet-title').textContent = title;
    $('#sheet-body').innerHTML = html;
    $('#sheet-save').textContent = saveLabel;
    $('#sheet-save').style.visibility = '';
    sheetSubmit = onSubmit;
    const dlg = $('#sheet');
    // One sheet can lead straight into the next (e.g. unit, then sending), so reuse it if open.
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    $('#sheet-body').scrollTop = 0;
  }
  function closeSheet() {
    const dlg = $('#sheet');
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
    sheetSubmit = null;
  }
  $('#sheet-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!sheetSubmit) return;
    const data = Object.fromEntries(new FormData(e.target).entries());
    if (sheetSubmit(data) !== false) { closeSheet(); render(); }
  });
  $('#sheet').addEventListener('cancel', () => { sheetSubmit = null; });

  // ---------- signature pad ----------
  let sigPad = null;
  function mountPad(canvas) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * ratio; canvas.height = h * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0a1a3a';
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const grow = ([x, y]) => { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); };
    sigPad = {
      canvas, drawn: false,
      clear() { ctx.clearRect(0, 0, w, h); this.drawn = false; box.x0 = box.y0 = Infinity; box.x1 = box.y1 = -Infinity; },
      // Crop to the ink so the signature fills its box on the form.
      export() {
        const m = 4;
        const x = Math.max(0, box.x0 - m), y = Math.max(0, box.y0 - m);
        const cw = Math.min(w, box.x1 + m) - x, ch = Math.min(h, box.y1 + m) - y;
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(cw * ratio)); out.height = Math.max(1, Math.round(ch * ratio));
        out.getContext('2d').drawImage(canvas, x * ratio, y * ratio, cw * ratio, ch * ratio, 0, 0, out.width, out.height);
        return out.toDataURL('image/png');
      },
    };
    let last = null;
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); last = pos(e); grow(last); });
    canvas.addEventListener('pointermove', (e) => {
      if (!last) return;
      const p = pos(e);
      ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke();
      last = p; grow(p); sigPad.drawn = true;
    });
    const stop = () => { last = null; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
  }
  function signatureForm() {
    openSheet('Signature', `<p class="muted small" style="margin:0 4px 10px">Sign inside the box with your finger.</p>
      <canvas id="sigpad" class="sigpad"></canvas>
      <button type="button" class="btn outline" data-act="clear-pad" style="margin-top:10px">Clear</button>
      <button type="submit" class="btn primary">Save signature</button>`, () => {
      if (!sigPad || !sigPad.drawn) { toast('Sign in the box first'); return false; }
      state.settings.signature = sigPad.export();
      save(); sigPad = null; toast('Signature saved');
    });
    mountPad($('#sigpad'));
  }

  // ---------- first-run setup ----------
  let welcomeStep = 0;
  function welcomeView() {
    const st = state.settings;
    const dots = `<div class="dots" aria-hidden="true">${[0, 1, 2].map((i) => `<i class="${i === welcomeStep ? 'on' : ''}"></i>`).join('')}</div>`;
    const back = welcomeStep ? '<button class="link" data-act="welcome-back">‹ Back</button>' : '';
    if (welcomeStep === 0) {
      const f = (key, label, extra = '') => `<label class="field"><span>${label}</span>
        <input data-setting="${key}" value="${esc(st[key])}" autocomplete="off" ${extra}></label>`;
      return `<div class="welcome">
        <h2>Welcome to On-Call Log</h2>
        <p class="muted">A minute of setup, then your claim forms fill themselves in. Everything stays on this phone.</p>
        ${dots}
        ${f('name', 'Your full name', 'autocapitalize="words" autocomplete="name"')}
        ${f('employeeId', 'Employee number (optional)', 'inputmode="numeric" placeholder="Skip if you prefer"')}
        ${f('department', 'Department / unit', 'autocapitalize="words" placeholder="e.g. Lung Transplant"')}
        <label class="field"><span>Which claim form do you use?</span>
          <select data-setting="form">
            <option value="alfred" ${st.form !== 'monash' ? 'selected' : ''}>Alfred Health</option>
            <option value="monash" ${st.form === 'monash' ? 'selected' : ''}>Monash Health</option>
          </select></label>
        <button class="btn primary huge" data-act="welcome-next">Continue</button>
        <button class="link small" data-act="restore">Moving phones? Restore a backup file</button>
        <input type="file" id="restore-file" accept="application/json,.json" hidden>
      </div>`;
    }
    if (welcomeStep === 1) {
      return `<div class="welcome">
        <h2>Your year level</h2>
        <p class="muted">Used to estimate your recall pay after each on-call.</p>
        ${dots}
        <div class="list">${[1, 2, 3, 4, 5, 6].map((y) => `<button class="row" data-act="pick-year" data-year="${y}">
          <span class="body"><span class="line1">Registrar Year ${y}${y === 6 ? ' and above' : ''}</span>
          <span class="line2">${money(yearRate(y))} an hour</span></span>
          <span class="chev" aria-hidden="true">${st.year === String(y) ? '✓' : '›'}</span></button>`).join('')}</div>
        <button class="btn outline" data-act="welcome-next">Skip for now</button>
        ${back}
      </div>`;
    }
    return `<div class="welcome">
      <h2>Your signature</h2>
      <p class="muted">Sign once with your finger. It goes on every claim form, so only your consultant still has to sign.</p>
      ${dots}
      <canvas id="sigpad" class="sigpad"></canvas>
      <button class="btn outline" data-act="clear-pad" style="margin-top:10px">Clear</button>
      <button class="btn primary huge" data-act="welcome-finish">Save and finish</button>
      <button class="btn outline" data-act="welcome-skip-sign">Skip for now</button>
      ${back}
    </div>`;
  }
  function finishWelcome() {
    state.settings.onboarded = true; save();
    if (window.Usage) window.Usage.registered();
    route = { tab: 'home', shiftId: null }; render(); window.scrollTo(0, 0);
    toast('All set');
  }

  // Draws the saved signature into a box on the PDF, keeping its proportions.
  function drawSignature(doc, x, y, maxW, maxH) {
    const sig = state.settings.signature;
    if (!sig) return;
    try {
      const p = doc.getImageProperties(sig);
      const k = Math.min(maxW / p.width, maxH / p.height);
      doc.addImage(sig, 'PNG', x, y + (maxH - p.height * k) / 2, p.width * k, p.height * k);
    } catch { /* a damaged image should never block the form */ }
  }

  // ---------- call form ----------
  function recentFroms() {
    const seen = new Set();
    return [...state.calls].sort((a, b) => b.time.localeCompare(a.time))
      .map((c) => (c.from || '').trim()).filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()))
      .slice(0, 5);
  }

  const FROM_PRESETS = ['Ward', 'ED', 'ICU', 'Switch', 'External hospital'];
  let formCallId = null, formShift = null;
  // "HH:MM" of a date, for time-only inputs; the date comes from the on-call period (homeTime).
  const toHM = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const DUR_CHOICES = [5, 10, 15, 20];
  // The date and time someone left home: within an ended on-call period, or the most recent such time.
  // On-calls over 24 hours (e.g. a weekend) can't tell which day a time is on, so they ask for the day.
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayLabel = (k) => new Date(k + 'T12:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
  function shiftDays(shift) {
    if (!shift) return [];
    const endT = isOver(shift) ? new Date(shift.end) : new Date();
    if (endT - new Date(shift.start) <= 24 * HOUR) return [];
    const out = [], d = new Date(shift.start), last = dayKey(endT);
    d.setHours(12, 0, 0, 0);
    while (out.length < 14) { const k = dayKey(d); out.push(k); if (k === last) break; d.setDate(d.getDate() + 1); }
    return out;
  }
  function homeTime(hhmm, shift, day) {
    const [h, m] = hhmm.split(':').map(Number);
    if (day) { const d = new Date(day + 'T00:00'); d.setHours(h, m, 0, 0); return d.toISOString(); }
    if (shift && isOver(shift)) {
      const d = new Date(shift.start); d.setHours(h, m, 0, 0);
      if (d < new Date(new Date(shift.start).getTime() - HOUR)) d.setDate(d.getDate() + 1);
      return d.toISOString();
    }
    const d = new Date(); d.setHours(h, m, 0, 0);
    if (d.getTime() > Date.now() + 5 * 60000) d.setDate(d.getDate() - 1);
    return d.toISOString();
  }
  // Travel for the form's "Travel time & distance" column.
  const travelText = (c) => {
    if (!('kmTo' in c)) return c.travel || '';
    const km = (Number(c.kmTo) || 0) + (Number(c.kmFrom) || 0);
    // Recalls logged with only home times: the form's start and finish are home to home.
    const homeOnly = c.leftHome && c.backHome && spanMins(c.leftHome, c.backHome) === Number(c.duration);
    const tm = homeOnly ? 0 : travelMinsOf(c);
    return [homeOnly ? 'Times are home to home' : '', tm ? `${tm} min` : '', km ? `${km} km` : '', c.kmTo !== '' && c.kmFrom !== '' && km ? `(${c.kmTo} + ${c.kmFrom})` : '']
      .filter(Boolean).join(', ').replace(', (', ' (');
  };

  function callForm(shiftId, call) {
    const isNew = !call;
    const c = call || { time: new Date().toISOString(), type: 'phone', urn: '', patient: '', travel: '', from: '', reason: '', duration: 5, notes: '' };
    const shift = state.shifts.find((s) => s.id === shiftId);
    formCallId = isNew ? '__new' : c.id; formShift = shift;
    // New calls start on "Now"; existing ones show the exact time to edit.
    const ago = isNew ? 0 : null;
    const durManual = c.duration !== '' && c.duration != null && !DUR_CHOICES.includes(Number(c.duration));
    // Physical recalls: distances to and from work, remembered from the last one.
    const lastPhys = [...state.calls].filter((x) => x.type === 'recall').sort((a, b) => b.time.localeCompare(a.time))[0] || {};
    const kmTo = c.kmTo ?? (isNew ? (lastPhys.kmTo ?? '') : ''), kmFrom = c.kmFrom ?? (isNew ? (lastPhys.kmFrom ?? '') : '');
    const seen = new Set();
    const froms = [...FROM_PRESETS.slice(0, 2), ...recentFroms(), ...FROM_PRESETS].filter((v) => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase())).slice(0, 7);
    const chip = (target, value, label) => `<button type="button" class="chip" data-act="chip" data-target="${target}" data-value="${esc(value)}">${esc(label ?? value)}</button>`;
    const html = `<div class="cf">
      <div class="paybanner" id="paybanner"></div>
      <div class="seg" role="radiogroup" aria-label="Type of recall">
        ${Object.entries(TYPE_LABELS).map(([k, v]) => `<label><input type="radio" name="type" value="${k}" ${c.type === k ? 'checked' : ''} ${k === 'recall' && isMonash() && c.type !== 'recall' ? 'disabled' : ''}><span>${v}</span></label>`).join('')}
      </div>
      <div class="urn-row">
        <label class="cf-field"><span>Patient URN</span>
          <input class="urn" name="urn" value="${esc(c.urn)}" inputmode="numeric" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" placeholder="1234567"></label>
        <label class="cf-field"><span>Initials</span>
          <input class="urn" name="patient" value="${esc(c.patient)}" maxlength="5" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" placeholder="NH"></label>
      </div>
      <div class="cf-field"><span>Called by</span>
        <div class="cf-line">
          <input name="from" class="from" value="${esc(c.from)}" autocomplete="off" autocapitalize="words" placeholder="Type or pick" aria-label="Called by">
          <div class="scroller">${froms.map((v) => chip('from', v)).join('')}</div>
        </div>
      </div>
      ${shiftDays(shift).length ? `<label class="cf-field" id="day-group"><span>Day</span>
        <select name="day">${shiftDays(shift).map((k) => `<option value="${k}" ${k === dayKey(new Date(c.time)) ? 'selected' : ''}>${esc(dayLabel(k))}</option>`).join('')}</select></label>` : ''}
      <div class="cf-field" id="start-group"><span>Started</span>
        <div class="opt-grid" id="time-chips">
          ${[[0, 'Now'], [5, '5 mins ago'], [10, '10 mins ago'], [15, '15 mins ago']].map(([m, label]) => `<button type="button" class="chip ${ago === m ? 'on' : ''}" data-act="time-ago" data-min="${m}">${label}</button>`).join('')}
        </div>
        <button type="button" class="chip manual-opt ${ago === null ? 'on' : ''}" data-act="time-manual">Manual</button>
        <input type="time" name="time" id="time-input" class="minutes-wide" value="${toHM(c.time)}" data-ago="${ago ?? ''}" data-at="${esc(c.time)}" ${ago === null ? '' : 'hidden'} required aria-label="Start time">
      </div>
      <div class="cf-field" id="dur-group"><span><b id="dur-label">Duration of call</b> <em id="finish-label"></em></span>
        <div class="opt-grid" id="dur-chips">${DUR_CHOICES.map((m) => `<button type="button" class="chip" data-act="dur-pick" data-min="${m}">${m} mins</button>`).join('')}</div>
        <button type="button" class="chip manual-opt ${durManual ? 'on' : ''}" id="dur-manual" data-act="dur-manual">Manual</button>
        <input name="duration" id="dur-input" class="minutes-wide" value="${esc(c.duration)}" data-manual="${durManual ? '1' : ''}" inputmode="numeric" pattern="[0-9]*" placeholder="Minutes" aria-label="Minutes" ${durManual ? '' : 'hidden'}>
      </div>
      <div class="cf-field" id="travel-group"><span>Paid from leaving home to getting back</span>
        <div class="two">
          <label class="mini"><small>Left home</small><input type="time" name="leftHome" value="${esc(c.leftHome || '')}" aria-label="Time you left home"></label>
          <label class="mini"><small>Got back home</small><input type="time" name="backHome" value="${esc(c.backHome || '')}" aria-label="Time you got back home"></label>
          <label class="mini"><small>Km to work</small><input name="kmTo" value="${esc(kmTo)}" inputmode="decimal" placeholder="km" aria-label="Distance to work in km"></label>
          <label class="mini"><small>Km back home</small><input name="kmFrom" value="${esc(kmFrom)}" inputmode="decimal" placeholder="km" aria-label="Distance back home in km"></label>
        </div>
        <p class="muted small" id="travel-note" style="margin:6px 4px 0"></p>
      </div>
      <label class="cf-field"><span>Clinical info (private, never on the claim form)</span>
        <textarea class="notes" name="notes" rows="7" autocapitalize="sentences" placeholder="e.g. what the call was about, your advice, the plan">${esc(c.notes)}</textarea></label>
      <details class="more" ${c.reason ? 'open' : ''}>
        <summary>${isNew ? 'Reason' : 'Reason &amp; delete'}</summary>
        <label class="cf-field"><span>${isRmh() ? 'Comment on the form (hospital, if not an RMH patient)' : describesCalls() ? 'Description on the form (optional)' : 'Reason (added under the URN on the form)'}</span>
          <input name="reason" value="${esc(c.reason)}" autocomplete="off" placeholder="${describesCalls() ? (c.type === 'recall' ? 'Return to hospital' : 'Phone advice') : 'e.g. which external hospital'}"></label>
        ${isRmh() ? `<label class="cf-field"><span>Reason code on the form</span>
          <select name="code"><option value="">Usual for this type of call</option>${Object.entries(window.Rmh.RECALL).map(([n, t]) => `<option value="${n}" ${String(c.code || '') === n ? 'selected' : ''}>${n}. ${t}</option>`).join('')}</select></label>` : ''}
        ${isNew ? '' : `<button type="button" class="btn danger" data-act="delete-call" data-id="${esc(c.id)}">Delete this call</button>`}
      </details>
    </div>`;

    openSheet(isNew ? 'Log a call' : 'Edit call', html, (d) => {
      // A quick choice ("5 mins ago") is fixed when it's tapped ("Now" to begin with: when the form opened).
      const { ago: agoSel, at: agoAt } = $('#time-input')?.dataset || {};
      const physical = d.type === 'recall';
      // Physical recalls are logged from leaving home to getting back; that span is the time claimed.
      if (physical && (!d.leftHome || !d.backHome)) { toast('Enter when you left home and got back'); return false; }
      const time = physical ? homeTime(d.leftHome, shift, d.day)
        : agoSel !== '' && agoSel != null ? agoAt : d.time ? homeTime(d.time, shift, d.day) : null;
      if (!time) { toast('Please enter the time of the call'); return false; }
      const outside = physical ? '' : outsideShift(time, shift);
      if (outside) { toast(outside); return false; }
      const num = (v) => { const n = parseFloat(String(v || '').replace(',', '.')); return n >= 0 ? Math.round(n * 10) / 10 : ''; };
      const fields = {
        time,
        urn: d.urn.trim().toUpperCase(),
        patient: d.patient.trim().toUpperCase(),
        travel: d.type === 'recall' ? (call && !('kmTo' in call) ? call.travel || '' : '') : '',
        kmTo: d.type === 'recall' ? num(d.kmTo) : '',
        kmFrom: d.type === 'recall' ? num(d.kmFrom) : '',
        leftHome: d.type === 'recall' ? d.leftHome || '' : '',
        backHome: d.type === 'recall' ? d.backHome || '' : '',
        type: TYPES[d.type] ? d.type : 'phone',
        from: d.from.trim(),
        reason: d.reason.trim(),
        ...('code' in d ? { code: d.code } : {}),
        duration: physical ? spanMins(d.leftHome, d.backHome) : d.duration.trim() ? Math.max(0, parseInt(d.duration, 10) || 0) : '',
        notes: d.notes.trim(),
      };
      if (isNew) state.calls.push({ id: uid(), shiftId, ...fields });
      else Object.assign(call, fields);
      save();
      toast(isNew ? 'Call logged' : 'Call updated');
    });
    refreshCallForm();
  }

  // ---------- step-by-step call logging (inside Overtime) ----------
  // Remote: type → time → length → who called → URN. Went in: type → left home → got back → km → who → URN.
  let cw = null;
  const CW_FROM = ['Ward', 'ED', 'ICU', 'Switch', 'External hospital'];
  const CW_STEPS = { phone: ['type', 'time', 'dur', 'from', 'urn'], recall: ['type', 'left', 'back', 'km', 'from', 'urn'] };
  const t12 = (hhmm) => {
    if (!/^\d\d:\d\d$/.test(hhmm || '')) return '';
    const [h, m] = hhmm.split(':').map(Number);
    return `${h % 12 || 12}${m ? ':' + pad(m) : ''}${h < 12 ? 'am' : 'pm'}`;
  };
  const nowHHMM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  function measureTabbar() {
    const bar = $('.tabbar');
    if (bar && bar.offsetHeight) document.documentElement.style.setProperty('--tabbar-h', bar.offsetHeight + 'px');
  }
  function startCallWiz(shiftId) {
    const shift = state.shifts.find((x) => x.id === shiftId);
    const lastPhys = [...state.calls].filter((x) => x.type === 'recall').sort((a, b) => b.time.localeCompare(a.time))[0] || {};
    cw = { shiftId, back: { ...route }, step: 'type', hist: [], type: '',
      ago: null, time: toHM(Date.now()), manualTime: false,
      duration: '', manualDur: false, manualHome: '', leftHome: '', backHome: '', kmTo: lastPhys.kmTo ?? '', kmFrom: lastPhys.kmFrom ?? '',
      from: '', otherFrom: false, why: '', otherWhy: false, code: '', reason: '', urn: '', patient: '', notes: '', savedId: null,
      day: shiftDays(shift).length && !isOver(shift) ? dayKey(new Date()) : '' };
    render(); window.scrollTo(0, 0); $('#view').scrollTop = 0;
  }
  function cwGo(step) {
    if (cw.step !== step) cw.hist.push(cw.step);
    cw.step = step; render(); $('#view').scrollTop = 0;
  }
  // When the call started: a quick choice is fixed at the moment it was tapped.
  const cwDays = () => shiftDays(state.shifts.find((x) => x.id === cw.shiftId));
  const cwTime = () => (cw.ago != null ? cw.agoTime
    : cw.time ? homeTime(cw.time, state.shifts.find((x) => x.id === cw.shiftId), cw.day) : null);
  const cwLeftAt = () => new Date(homeTime(cw.leftHome, state.shifts.find((x) => x.id === cw.shiftId), cw.day)).getTime();
  function cwSoFar() {
    const bits = [cw.type === 'recall' ? 'Went in' : 'Remote'];
    if (cw.type === 'phone' && cw.hist.includes('time')) bits.push(cw.ago != null ? t12(toHM(cw.agoTime)) : `${cw.day ? dayLabel(cw.day) + ' ' : ''}${t12(cw.time)}`);
    if (cw.type === 'phone' && cw.hist.includes('dur') && cw.duration) bits.push(`${cw.duration} min`);
    if (cw.type === 'recall' && cw.hist.includes('left')) bits.push(`left ${cw.day ? dayLabel(cw.day) + ' ' : ''}${t12(cw.leftHome)}`);
    if (cw.type === 'recall' && cw.hist.includes('back')) bits.push(`back ${t12(cw.backHome)}`);
    if (cw.type === 'recall' && cw.hist.includes('km')) { const km = (parseFloat(cw.kmTo) || 0) + (parseFloat(cw.kmFrom) || 0); if (km) bits.push(`${km} km`); }
    if (cw.hist.includes('from') && cw.from) bits.push(cw.reason ? `${cw.from} (${cw.reason})` : cw.from);
    return bits.join(' · ');
  }
  function callWizView() {
    const steps = CW_STEPS[cw.type || 'phone'].flatMap((s) => (s === 'km' && isRmh() ? ['km', 'why'] : [s]));
    const pos = cw.step === 'hospital' ? steps.indexOf('from') : steps.indexOf(cw.step);
    const head = (q) => `<div class="wiz-head">
        <button class="link" data-act="cw-back">‹ ${cw.step === 'type' ? 'Cancel' : 'Back'}</button>
        <span class="wiz-dots" aria-label="Step ${pos + 1} of ${steps.length}">${steps.map((_, i) => `<i class="${i <= pos ? 'on' : ''}"></i>`).join('')}</span>
      </div>
      ${cw.step !== 'type' ? `<p class="wiz-sofar">${esc(cwSoFar())}</p>` : ''}
      <h2 class="wiz-q">${q}</h2>`;
    const foot = (html) => `<div class="wiz-foot">${html}</div>`;
    const next = (act, label = 'Next') => foot(`<button class="btn primary huge" data-act="${act}">${label}</button>`);
    const opt = (act, data, label, sub = '') => `<button class="choice row-choice" data-act="${act}" ${data}><b>${label}</b>${sub ? `<span>${sub}</span>` : ''}</button>`;
    const manual = (act, sub = 'Enter it yourself') => `<button class="choice row-choice manual" data-act="${act}"><b>Manual</b><span>${sub}</span></button>`;
    const wizDays = cwDays();
    const dayPick = wizDays.length ? `<p class="center muted small" style="margin:0 0 6px">Which day?</p>
      <div class="chips" style="justify-content:center;margin:0 0 12px">${wizDays.map((k) => `<button class="chip ${cw.day === k ? 'on' : ''}" data-act="cw-day" data-day="${k}">${esc(dayLabel(k))}</button>`).join('')}</div>` : '';

    if (cw.step === 'type') {
      return `${head('What kind of call?')}
        <div class="choices">
          <button class="choice kind-choice" data-act="cw-type" data-type="phone"><b>Remote</b><span>By phone or computer, from home</span></button>
          <button class="choice kind-choice" data-act="cw-type" data-type="recall" ${isMonash() ? 'disabled' : ''}><b>Went in</b><span>You had to go into the hospital</span></button>
        </div>
        ${isMonash() ? '<p class="note" style="margin-top:12px">⚠️ Physical recall for Monash Health is in development. For now, only remote calls can be logged here.</p>' : ''}`;
    }
    if (cw.step === 'time') {
      if (cw.manualTime) {
        return `${head('When did the call start?')}
          ${dayPick}
          <input type="time" class="big-time" data-cw="time" value="${esc(cw.time)}" aria-label="Call start">
          <p class="center muted small" style="margin-top:10px">Tap to change it, then Next.</p>
          ${next('cw-time-typed')}`;
      }
      return `${head('When did the call start?')}
        <div class="choices">
          ${[[0, 'Now'], [5, '5 mins ago'], [10, '10 mins ago'], [15, '15 mins ago']].map(([m, label]) => opt('cw-ago', `data-min="${m}"`, label, fmtTime(Date.now() - m * 60000))).join('')}
          ${manual('cw-manual-time', 'Enter the time')}
        </div>`;
    }
    if (cw.step === 'dur') {
      if (cw.manualDur) {
        return `${head('How long was the call?')}
          <input class="big-time" data-cw="duration" value="${esc(cw.duration)}" inputmode="numeric" pattern="[0-9]*" placeholder="mins" aria-label="Minutes">
          <p class="center muted small" style="margin-top:10px">Minutes</p>
          ${next('cw-dur-typed')}`;
      }
      return `${head('How long was the call?')}
        <div class="choices">
          ${DUR_CHOICES.map((m) => opt('cw-dur', `data-min="${m}"`, `${m} mins`)).join('')}
          ${manual('cw-manual-dur', 'Enter the minutes')}
        </div>`;
    }
    if (cw.step === 'left' || cw.step === 'back') {
      const left = cw.step === 'left', key = left ? 'leftHome' : 'backHome';
      const q = head(left ? 'When did you leave home?' : 'When did you get back home?');
      const hint = `<p class="center muted small" style="margin-top:10px">${left ? 'Travel time is paid, so this is when you set off.' : `Paid from ${t12(cw.leftHome)} until you got home.`}</p>`;
      if (cw.manualHome === cw.step) {
        return `${q}
          ${left ? dayPick : ''}
          <input type="time" class="big-time" data-cw="${key}" value="${esc(cw[key])}" aria-label="${left ? 'Left home' : 'Got back home'}">
          ${hint}
          ${next('cw-home-next')}`;
      }
      return `${q}
        <div class="choices">
          ${[[0, 'Now'], [15, '15 mins ago'], [30, '30 mins ago'], [45, '45 mins ago'], [60, '1 hour ago']].map(([m, label]) => {
            const at = Date.now() - m * 60000, tooEarly = !left && at < cwLeftAt() + 60000;
            return opt('cw-home-ago', `data-min="${m}" ${tooEarly ? 'disabled' : ''}`, label, tooEarly ? 'before you left' : fmtTime(at));
          }).join('')}
          ${manual('cw-manual-home', 'Enter the time')}
        </div>
        ${hint}`;
    }
    if (cw.step === 'km') {
      const km = (parseFloat(cw.kmTo) || 0) + (parseFloat(cw.kmFrom) || 0);
      const rate = KM_RATES[state.settings.engine] || KM_RATES.small;
      return `${head('How far did you drive?')}
        <div class="two">
          <label class="field"><span>Km to work</span><input class="big-input" data-cw="kmTo" value="${esc(cw.kmTo)}" inputmode="decimal" placeholder="km"></label>
          <label class="field"><span>Km back home</span><input class="big-input" data-cw="kmFrom" value="${esc(cw.kmFrom)}" inputmode="decimal" placeholder="km"></label>
        </div>
        <p class="center muted small" id="cw-km-note">${km ? `${km} km × ${money(rate)} = ${money(km * rate)} car allowance` : 'Used for the car allowance.'}</p>
        ${isCombined() ? `<p class="center muted small" style="margin-top:6px">${isRmh() || isAustin() ? 'This goes in the form’s Comments box.' : 'The form has no box for travel, so this goes in your email.'}</p>` : ''}
        ${next('cw-km-next')}`;
    }
    if (cw.step === 'why') {
      if (cw.otherWhy) {
        return `${head('Why did you go in?')}
          <input class="big-input" data-cw="why" value="${esc(cw.why)}" maxlength="50" autocomplete="off" placeholder="Goes on the form" aria-label="Why you went in">
          ${next('cw-why-typed')}`;
      }
      return `${head('Why did you go in?')}
        <div class="choices">${['2', '3'].map((n) => opt('cw-why', `data-code="${n}"`, window.Rmh.RECALL[n])).join('')}${opt('cw-other-why', '', 'Other')}</div>`;
    }
    if (cw.step === 'from') {
      if (cw.otherFrom) {
        return `${head('Who called?')}
          <input class="big-input" data-cw="from" value="${esc(cw.from)}" maxlength="40" autocapitalize="words" autocomplete="off" placeholder="e.g. Pharmacy" aria-label="Who called">
          ${next('cw-from-typed')}`;
      }
      const extra = recentFroms().filter((v) => !CW_FROM.some((x) => x.toLowerCase() === v.toLowerCase())).slice(0, 2);
      return `${head('Who called?')}
        <div class="choices">
          ${[...CW_FROM, ...extra].map((v) => opt('cw-from', `data-from="${esc(v)}"`, esc(v))).join('')}
          ${manual('cw-other-from', 'Type it in')}
        </div>`;
    }
    if (cw.step === 'hospital') {
      return `${head('Which hospital?')}
        <input class="big-input" data-cw="reason" value="${esc(cw.reason)}" maxlength="50" autocapitalize="words" autocomplete="off" placeholder="e.g. Box Hill Hospital" aria-label="Which hospital">
        <p class="muted small" style="margin:10px 4px 0">The form asks which external hospital called.</p>
        ${next('cw-hospital-next')}`;
    }
    if (cw.step === 'urn') {
      return `${head('Patient details')}
        <input class="big-input urn" data-cw="urn" value="${esc(cw.urn)}" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="1234567" aria-label="Patient URN">
        <input class="big-input" data-cw="patient" value="${esc(cw.patient)}" maxlength="5" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Initials (optional)" aria-label="Patient initials">
        <label class="cf-field" style="margin-top:14px"><span>Clinical info (optional, never on the claim form)</span>
          <textarea class="notes" data-cw="notes" rows="6" autocapitalize="sentences" placeholder="e.g. what the call was about, your advice, the plan">${esc(cw.notes)}</textarea></label>
        ${next('cw-save', 'Save call')}`;
    }
    // Saved
    const c = state.calls.find((x) => x.id === cw.savedId);
    if (!c) { cw = null; return homeView(); }
    let line;
    if (c.type === 'recall') {
      line = `<p class="paybanner paid">✓ Went in · ${fmtDur(physMins(c) * 60000)} home to home</p>`;
    } else {
      const info = paidInfo().get(c.id) || { paid: true };
      line = info.paid ? `<p class="paybanner paid">✓ Paid call${info.carried ? ` · ran past ${fmtTime(info.from)}, paid from then` : ''}</p>`
        : `<p class="paybanner unpaid">No extra pay · within the hour of your last paid call (next paid from ${fmtTime(info.until)})</p>`;
    }
    return `<div class="done">
        <div class="tick" aria-hidden="true">✓</div>
        <h2 class="wiz-q" style="text-align:center">Call logged</h2>
        <p class="center muted">${esc(fmtDateTime(c.time))}${c.type === 'phone' && c.duration ? ` · ${c.duration} min` : ''}${c.from ? ` · ${esc(c.from)}` : ''}${c.urn ? ` · URN ${esc(c.urn)}` : ''}</p>
        ${line}
        ${hourlyRate() ? (() => { const sh = state.shifts.find((x) => x.id === c.shiftId); const t = sh ? payFor(shiftCalls(sh.id), sh).total : 0; return `<p class="center" style="margin:6px 0 2px">Earned this on-call so far: <b>${money(t)}</b></p>`; })() : ''}
        <p class="center"><button class="link small" data-act="cw-undo">Undo — remove this call</button></p>
        ${foot(`<button class="btn primary huge" data-act="cw-again">Log another call</button>
          <button class="btn soft" data-act="cw-done">Done</button>`)}
      </div>`;
  }
  function cwSave() {
    const time = cw.type === 'recall' ? homeTime(cw.leftHome, state.shifts.find((x) => x.id === cw.shiftId), cw.day) : cwTime();
    if (!time) { toast('Check the start time'); return; }
    const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return n >= 0 ? Math.round(n * 10) / 10 : ''; };
    const recall = cw.type === 'recall';
    const call = { id: uid(), shiftId: cw.shiftId, time, type: recall ? 'recall' : 'phone',
      urn: cw.urn.trim().toUpperCase(), patient: cw.patient.trim().toUpperCase(), from: cw.from.trim(), reason: [cw.reason, recall ? cw.why : ''].map((x) => x.trim()).filter(Boolean).join(', '),
      ...(recall && cw.code ? { code: cw.code } : {}),
      duration: recall ? spanMins(cw.leftHome, cw.backHome) : (parseInt(cw.duration, 10) || ''), notes: cw.notes.trim(), travel: '',
      kmTo: recall ? num(cw.kmTo) : '', kmFrom: recall ? num(cw.kmFrom) : '', leftHome: recall ? cw.leftHome : '', backHome: recall ? cw.backHome : '' };
    state.calls.push(call); save();
    cw.savedId = call.id; cw.step = 'saved'; cw.hist = [];
    render(); $('#view').scrollTop = 0;
  }
  const cwActions = {
    'cw-type'(el) { cw.type = el.dataset.type; cwGo(cw.type === 'recall' ? 'left' : 'time'); },
    'cw-ago'(el) {
      const min = Number(el.dataset.min);
      // Long after the on-call ended, "Now" can't be right: go to typing the time instead.
      if (outsideShift(Date.now() - min * 60000, state.shifts.find((x) => x.id === cw.shiftId))) {
        cw.ago = null; cw.manualTime = true; render(); toast('This on-call has ended — enter the call’s time'); return;
      }
      cw.ago = min; cw.agoTime = new Date(Date.now() - min * 60000).toISOString(); cwGo('dur');
    },
    'cw-manual-time'() { cw.manualTime = true; cw.ago = null; render(); },
    'cw-time-typed'() {
      if (!cw.time) { toast('Enter the time'); return; }
      if (cwDays().length && !cw.day) { toast('Choose the day'); return; }
      if (new Date(cwTime()) > new Date(Date.now() + 5 * 60000)) { toast('That time is in the future'); return; }
      const sh = state.shifts.find((x) => x.id === cw.shiftId);
      const outside = outsideShift(cwTime(), sh);
      if (outside) { toast(outside.replace(' — enter the time with Manual', '')); return; }
      cw.ago = null; cwGo('dur');
    },
    'cw-dur'(el) { cw.duration = el.dataset.min; cw.manualDur = false; cwGo('from'); },
    'cw-manual-dur'() { cw.manualDur = true; render(); setTimeout(() => $('[data-cw=duration]')?.focus(), 50); },
    'cw-dur-typed'() { if (!(parseInt(cw.duration, 10) > 0)) { toast('Enter the minutes'); return; } cwGo('from'); },
    'cw-day'(el) { cw.day = el.dataset.day; render(); },
    'cw-home-ago'(el) {
      const at = Date.now() - Number(el.dataset.min) * 60000, left = cw.step === 'left';
      const typeIt = (msg) => { cw.manualHome = cw.step; render(); toast(msg); };
      if (left) {
        const outside = outsideShift(at, state.shifts.find((x) => x.id === cw.shiftId));
        if (/before/.test(outside)) { toast(outside); return; }
        if (outside) { typeIt('This on-call has ended — enter when you left home'); return; }
        cw.leftHome = toHM(at); if (cwDays().length) cw.day = dayKey(new Date(at));
        cw.manualHome = ''; cwGo('back'); return;
      }
      // Compared as real times: left on another day, "Now" would otherwise look like a short trip.
      if (at - cwLeftAt() > 16 * 36e5) { typeIt('You left over 16 hours ago — enter when you got back'); return; }
      cw.backHome = toHM(at); cw.manualHome = ''; cwGo('km');
    },
    'cw-manual-home'() { cw.manualHome = cw.step; render(); },
    'cw-home-next'() {
      if (cw.step === 'left') {
        if (!cw.leftHome) { toast('Enter when you left home'); return; }
        if (cwDays().length && !cw.day) { toast('Choose the day'); return; }
        cwGo('back'); return;
      }
      if (!cw.backHome) { toast('Enter when you got back'); return; }
      if (spanMins(cw.leftHome, cw.backHome) > 16 * 60) { toast('Over 16 hours — check the times'); return; }
      cwGo('km');
    },
    'cw-km-next'() { cwGo(isRmh() ? 'why' : 'from'); },
    'cw-why'(el) { cw.code = el.dataset.code; cw.why = ''; cw.otherWhy = false; cwGo('from'); },
    'cw-other-why'() { cw.otherWhy = true; render(); setTimeout(() => $('[data-cw=why]')?.focus(), 50); },
    'cw-why-typed'() { if (!cw.why.trim()) { toast('Enter why you went in'); return; } cw.code = '4'; cwGo('from'); },
    'cw-from'(el) {
      cw.from = el.dataset.from; cw.otherFrom = false;
      if (cw.from === 'External hospital' && !describesCalls()) { cwGo('hospital'); return; }
      cw.reason = ''; cwGo('urn');
    },
    'cw-other-from'() { cw.otherFrom = true; if (CW_FROM.includes(cw.from)) cw.from = ''; render(); setTimeout(() => $('[data-cw=from]')?.focus(), 50); },
    'cw-from-typed'() { if (!cw.from.trim()) { toast('Enter who called'); return; } cw.reason = ''; cwGo('urn'); },
    'cw-hospital-next'() { if (!cw.reason.trim()) { toast('Enter which hospital'); return; } cwGo('urn'); },
    'cw-save'() { cwSave(); },
    'cw-back'() {
      if (cw.step === 'time' && cw.manualTime) { cw.manualTime = false; render(); return; }
      if ((cw.step === 'left' || cw.step === 'back') && cw.manualHome === cw.step) { cw.manualHome = ''; render(); return; }
      if (cw.step === 'dur' && cw.manualDur) { cw.manualDur = false; render(); return; }
      if (cw.step === 'why' && cw.otherWhy) { cw.otherWhy = false; render(); return; }
      if (cw.step === 'from' && cw.otherFrom) { cw.otherFrom = false; render(); return; }
      if (!cw.hist.length) { route = cw.back; cw = null; render(); return; }
      cw.step = cw.hist.pop(); render();
    },
    'cw-undo'() {
      state.calls = state.calls.filter((x) => x.id !== cw.savedId); save();
      route = cw.back; cw = null; render(); toast('Call removed');
    },
    'cw-again'() { startCallWiz(cw.shiftId); },
    'cw-done'() { route = cw.back; cw = null; render(); },
  };

  // Keeps the call sheet's live hints in step with what has been entered.
  function refreshCallForm() {
    const form = $('#sheet-form');
    const banner = $('#paybanner');
    if (!banner) return;
    const d = Object.fromEntries(new FormData(form).entries());
    const start = d.time ? new Date(homeTime(d.time, formShift, d.day)) : new Date();
    const physical = d.type === 'recall';
    $('#travel-group').hidden = !physical;
    $('#start-group').hidden = physical;
    $('#dur-group').hidden = physical;
    // Physical recalls are typed in (time on site); remote calls have quick choices.
    const durIn = $('#dur-input');
    const manual = physical || durIn.dataset.manual === '1';
    $('#dur-chips').hidden = physical;
    $('#dur-manual').hidden = physical;
    durIn.hidden = !manual;
    $('#dur-manual').classList.toggle('on', !physical && manual);
    $('#dur-chips').querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', !manual && durIn.value === b.dataset.min));
    $('#dur-label').textContent = physical ? 'Minutes on site (not including travel)' : 'Duration of call';

    const mins = parseInt(d.duration, 10) || 0;
    $('#finish-label').textContent = mins && !isNaN(start) ? `· finishes ${fmtTime(start.getTime() + mins * 60000)}` : '';

    form.querySelectorAll('.chip[data-target]').forEach((el) => {
      el.classList.toggle('on', (d[el.dataset.target] || '').trim().toLowerCase() === el.dataset.value.toLowerCase());
    });

    let cls = 'paid', text = '✓ Paid call';
    if (isNaN(start)) { cls = 'unpaid'; text = 'Enter the start time'; }
    else if (physical) {
      const away = spanMins(d.leftHome, d.backHome);
      text = away ? `✓ Went in — ${fmtDur(away * 60000)} home to home` : '✓ Went in — always claimable';
      const km = (parseFloat(d.kmTo) || 0) + (parseFloat(d.kmFrom) || 0);
      const note = $('#travel-note');
      if (note) note.textContent = km ? `${km} km × ${money(KM_RATES[state.settings.engine] || KM_RATES.small)} = ${money(km * (KM_RATES[state.settings.engine] || KM_RATES.small))} car allowance` : '';
    }
    else {
      const cand = { id: formCallId, time: start.toISOString(), type: 'phone', duration: d.duration };
      const info = paidInfo([...state.calls.filter((c) => c.id !== formCallId), cand]).get(formCallId);
      if (!info.paid) {
        cls = 'unpaid';
        text = `No pay · next paid call from ${fmtTime(info.until)}`;
      } else if (info.carried) text = `✓ Paid from ${fmtTime(info.from)} — the call ran past the hour`;
    }
    banner.className = 'paybanner ' + cls;
    banner.textContent = text;
  }

  function shiftForm(shift) {
    const wasHoliday = holidayDays(shift) > 0;
    const html = `
      <label class="field"><span>On-call started</span>
        <input type="datetime-local" name="start" value="${toInput(shift.start)}" required></label>
      <label class="field"><span>On-call ended ${shift.end ? '' : '(leave empty if still on call)'}</span>
        <input type="datetime-local" name="end" value="${shift.end ? toInput(shift.end) : ''}"></label>
      <label class="field"><span>On-call allowances (blank = 1 per day on call)</span>
        <input name="allowancePeriods" value="${esc(shift.allowancePeriods ?? '')}" inputmode="numeric" pattern="[0-9]*" placeholder="${allowancePeriods({ ...shift, allowancePeriods: '' })}"></label>
      <label class="check"><input type="checkbox" name="publicHoliday" ${wasHoliday ? 'checked' : ''}><span>Public holiday (higher allowance). Ticked automatically for Victorian public holidays.</span></label>`;
    openSheet('Edit times', html, (d) => {
      const start = fromInput(d.start);
      const end = d.end ? fromInput(d.end) : null;
      if (!start) { toast('Please enter a start time'); return false; }
      if (end && end <= start) { toast('End must be after the start'); return false; }
      if (isLive({ start, end }) && state.shifts.some((s) => isLive(s) && s.id !== shift.id)) {
        toast('Another on-call period is already active'); return false;
      }
      shift.start = start; shift.end = end;
      shift.allowancePeriods = d.allowancePeriods.trim();
      // Left alone, it keeps following the dates.
      if ((d.publicHoliday === 'on') !== wasHoliday) { shift.ph = d.publicHoliday === 'on'; delete shift.publicHoliday; }
      save();
    });
  }

  function rangeForm() {
    const to = new Date();
    const from = new Date(Date.now() - 13 * 864e5);
    const html = `<p class="muted small" style="margin:0 4px 14px">Makes one ${isCombined() ? 'claim' : 'recall'} form covering every on-call period that started between these dates — handy for a pay fortnight.</p>
      <div class="two">
        <label class="field"><span>From</span><input type="date" name="from" value="${toDateInput(from)}" required></label>
        <label class="field"><span>To</span><input type="date" name="to" value="${toDateInput(to)}" required></label>
      </div>`;
    openSheet('Date range', html, (d) => {
      const a = new Date(d.from + 'T00:00'), b = new Date(d.to + 'T23:59:59');
      if (isNaN(a) || isNaN(b) || b < a) { toast('Check the dates'); return false; }
      const shifts = state.shifts.filter((s) => { const t = new Date(s.start); return t >= a && t <= b; });
      if (!shifts.length) { toast('No on-call periods in that range'); return false; }
      makePdf(shifts);
      if (EMBED) return false; // the sheet now shows the sending steps
    }, 'Create');
  }

  // ---------- PDF: Recall Form (without return to Hospital) ----------
  const ROWS_PER_PAGE = 15;
  const fmtDmy = (d) => { d = new Date(d); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };

  function claimRows(shifts) {
    const ids = new Set(shifts.map((s) => s.id));
    const paid = paidIds();
    // One row per call with its start and finish; "Number of calls in Single Hour" is left blank on purpose.
    return state.calls
      .filter((c) => ids.has(c.shiftId) && c.type !== 'recall' && (state.settings.include === 'all' || paid.has(c.id)))
      .sort((a, b) => a.time.localeCompare(b.time))
      .map((c) => {
        const t = new Date(c.time).getTime(), mins = Number(c.duration) || 0;
        const time = fmtTime(t) + (mins ? ` – ${fmtTime(t + mins * 60000)}  (${mins} min)` : '');
        return [fmtDmy(t), time, '', (c.patient || '').trim(), (c.urn || '').trim()];
      });
  }

  function makeMonashPdf(shifts) {
    if (!window.jspdf) { toast('PDF tools did not load — reopen the app with signal once'); return; }
    shifts = [...shifts].sort((a, b) => a.start.localeCompare(b.start));
    const rows = claimRows(shifts);
    if (!rows.length) { toast('No phone-only calls to put on the form'); return; }
    while (rows.length % ROWS_PER_PAGE) rows.push(['', '', '', '', '']);

    const st = state.settings;
    const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 16;

    const pageFrame = () => {
      doc.setTextColor(0);
      doc.setFont('helvetica', 'bold').setFontSize(15).text('Monash Health', M, 15);
      doc.setFont('helvetica', 'normal').setFontSize(20).text('Recall Form (without return to Hospital)', M, 27);
      doc.setFont('helvetica', 'italic').setFontSize(8);
      doc.text('Doctors in Training (Victorian Public Health Sector) (AMA Victoria/ASMOF)', M, 33);
      doc.text('Agreement 2022-2026 (and its successor Enterprise Agreements)', M, 37);
      doc.setFont('helvetica', 'normal').setFontSize(11);
      doc.text('Name :', M, 46);
      doc.text('Employee Number:', M + 120, 46);
      doc.setFont('helvetica', 'bold');
      doc.text(st.name || '', M + 16, 46);
      doc.text(st.employeeId || '', M + 156, 46);
      doc.setFont('helvetica', 'normal').setFontSize(10);
      doc.text('EACH CLAIM must be authorised by your Consultant or Unit Head.', M, 53);

      doc.setFont('helvetica', 'bold').setFontSize(11);
      doc.text('Doctors Signature:', M, H - 16);
      drawSignature(doc, M + 38, H - 25, 56, 12);
      doc.text('Authorised Manager:', M + 100, H - 16);
      doc.text('Cost Centre:', M + 195, H - 16);
      if (st.costCentre) doc.setFont('helvetica', 'normal').text(st.costCentre, M + 221, H - 16);
      doc.setFont('helvetica', 'normal').setFontSize(9)
        .text(String(doc.getCurrentPageInfo().pageNumber), W / 2, H - 7, { align: 'center' });
    };

    doc.autoTable({
      startY: 57,
      margin: { top: 57, left: M, right: M, bottom: 24 },
      head: [['Date', 'Time of Recall & Duration', 'Number of calls in Single Hour', 'Patient Names (s)', 'Patient UR number(s)']],
      body: rows,
      theme: 'grid',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 10, cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 }, minCellHeight: 7.4, valign: 'middle', textColor: 0, lineColor: 60, lineWidth: 0.2, overflow: 'linebreak' },
      headStyles: { fillColor: [170, 170, 170], textColor: 0, fontStyle: 'bold', halign: 'center' },
      columnStyles: { 0: { cellWidth: 28 }, 1: { cellWidth: 50 }, 2: { cellWidth: 56, halign: 'center' }, 3: { cellWidth: 'auto' }, 4: { cellWidth: 55 } },
      didDrawPage: pageFrame,
    });

    const first = shifts[0], last = shifts[shifts.length - 1];
    const who = (st.name || '').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const name = `Recall-Form${who ? '_' + who : ''}_${toDateInput(first.start)}${shifts.length > 1 ? '_to_' + toDateInput(last.start) : ''}.pdf`;
    return { blob: doc.output('blob'), name };
  }

  // ---------- PDF: Alfred Health Recall Claim Form ----------
  const ALFRED_ROWS = 11;
  function makeAlfredPdf(shifts, unit = '') {
    if (!window.jspdf) { toast('PDF tools did not load — reopen the app with signal once'); return; }
    shifts = [...shifts].sort((a, b) => a.start.localeCompare(b.start));
    const st = state.settings;
    const ids = new Set(shifts.map((s) => s.id));
    const paid = paidIds();
    const calls = state.calls
      .filter((c) => ids.has(c.shiftId) && (c.type === 'recall' || st.include === 'all' || paid.has(c.id)))
      .sort((a, b) => a.time.localeCompare(b.time));
    if (!calls.length) { toast('No calls to put on the form'); return; }

    const rows = calls.map((c) => {
      const d = new Date(c.time);
      const mins = Number(c.duration) || 0;
      const who = [c.urn ? 'URN ' + c.urn : '', c.patient].filter(Boolean).join(' - ');
      return [`${d.getDate()}/${d.getMonth() + 1}`, TYPES[c.type] || TYPES.phone, c.from || '',
        [who, c.reason].filter(Boolean).join('\n'), fmtTime(d), mins ? fmtTime(d.getTime() + mins * 60000) : '',
        c.type === 'recall' ? travelText(c) : ''];
    });
    while (rows.length % ALFRED_ROWS) rows.push(['', '', '', '', '', '', '']);

    const doc = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 14, IW = W - 2 * M;
    const maroon = [134, 22, 54], grey = [217, 217, 217];
    const TOP = 80, FOOT = H - 58;

    const bar = (y, h, label) => {
      doc.setFillColor(...maroon).rect(M, y, IW, h, 'F');
      doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(255).text(label, M + 2, y + h / 2 + 1.1);
      doc.setTextColor(0);
    };
    const cell = (x, y, w, h, text, opts = {}) => {
      if (opts.fill) doc.setFillColor(...grey);
      doc.setDrawColor(0).setLineWidth(0.2).rect(x, y, w, h, opts.fill ? 'FD' : 'S');
      if (text) doc.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(opts.size || 8).text(String(text), x + 2, y + h / 2 + 1.2);
    };

    const pageFrame = () => {
      doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(200, 30, 45).text('Alfred Health', M - 4, 13);
      doc.setTextColor(0).setFontSize(13).text('Recall Claim Form', W / 2, 21, { align: 'center' });
      bar(27, 6, 'INSTRUCTIONS');
      doc.setDrawColor(0).setLineWidth(0.2).rect(M, 33, IW, 41);
      doc.setFont('helvetica', 'normal').setFontSize(7.6);
      [
        [2, 'Please use this form if you are on-call and recalled to duty, to complete either:'],
        [8, '•     Remote work by electronic means from off-site  i.e. telephone and/or computer'],
        [8, '•     Physical return to the health service'],
        [2, 'Please ensure the following:'],
        [6, '1.    Select whether you remotely worked electronically or whether you physically went into the health service'],
        [6, '2.    Record the reason for recall, the start and end time of the recall, and enter travel details if applicable'],
        [6, '3.    Ask your Head of Unit or supervising consultant to approve. Contact Medical Workforce Unit if you need support'],
        [6, '4.    Email the approved form to medicalrosters@alfred.org.au or hand deliver it to the Medical Workforce Unit by 0900'],
        [11.5, 'Monday of the pay period end'],
      ].forEach(([indent, line], i) => doc.text(line, M + indent, 37.5 + i * 4.25));
      bar(74, 6, 'RECALL INFORMATION');

      // footer
      let y = FOOT;
      doc.rect(M, y, IW, 7);
      doc.setFont('helvetica', 'bold').setFontSize(7.5).text('For travel, *tick* number of cylinders in vehicle:', M + 2, y + 4.4);
      [['4cyl', 68, '4'], ['6cyl', 84, '6']].forEach(([label, x, v]) => {
        doc.text(label, M + x, y + 4.4);
        doc.rect(M + x + 7, y + 1, 5, 5);
        if (st.cylinders === v) { doc.setLineWidth(0.5).line(M + x + 8, y + 3.6, M + x + 9.4, y + 5).line(M + x + 9.4, y + 5, M + x + 11.2, y + 1.8); doc.setLineWidth(0.2); }
      });
      y += 7; bar(y, 6, 'EMPLOYEE DECLARATION'); y += 6;
      const a = 24, b = 76, c = 26, d = IW - a - b - c;
      cell(M, y, a, 8, 'Name', { fill: true, bold: true }); cell(M + a, y, b, 8, st.name, { size: 11 });
      cell(M + a + b, y, c, 8, 'Employee #', { fill: true, bold: true }); cell(M + a + b + c, y, d, 8, st.employeeId, { size: 11 });
      y += 8;
      cell(M, y, a, 8, 'Department', { fill: true, bold: true }); cell(M + a, y, b, 8, unit ?? st.department, { size: 11 });
      cell(M + a + b, y, c, 8, 'Signature', { fill: true, bold: true }); cell(M + a + b + c, y, d, 8, '');
      drawSignature(doc, M + a + b + c + 1.5, y + 0.4, d - 3, 7.2);
      y += 8; bar(y, 6, 'SUPERVISING CONSULTANT / UNIT HEAD APPROVAL'); y += 6;
      cell(M, y, a, 9, 'Name', { fill: true, bold: true }); cell(M + a, y, b, 9, '');
      cell(M + a + b, y, c, 9, 'Signature', { fill: true, bold: true }); cell(M + a + b + c, y, d, 9, '');
    };

    doc.autoTable({
      startY: TOP,
      margin: { top: TOP, left: M, right: M, bottom: H - FOOT },
      head: [['Date', 'Recall Type (e.g. physical, remote)', 'Called by (e.g. ED, wards, external hospital)',
        'Reason for Recall\n(if called by an external hospital, please specify which hospital)',
        'Recall Start time\n(not including travel)', 'Recall Finish time\n(not including travel)',
        'Travel Time & Distance travelled (kms)\n(physical recall only)']],
      body: rows,
      theme: 'grid',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 1.2, minCellHeight: 12.4, valign: 'middle', textColor: 0, lineColor: 0, lineWidth: 0.2, overflow: 'linebreak' },
      headStyles: { fillColor: 255, textColor: 0, fontStyle: 'bold', halign: 'center', fontSize: 7.5, minCellHeight: 18 },
      columnStyles: {
        0: { cellWidth: 17, halign: 'center', fontSize: 12 }, 1: { cellWidth: 20, halign: 'center' }, 2: { cellWidth: 31 },
        3: { cellWidth: 'auto', halign: 'center' }, 4: { cellWidth: 20, halign: 'center', fontSize: 12 },
        5: { cellWidth: 20, halign: 'center', fontSize: 12 }, 6: { cellWidth: 28, halign: 'center' },
      },
      didDrawPage: pageFrame,
    });

    const first = shifts[0], last = shifts[shifts.length - 1];
    const who = (st.name || '').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const name = `Recall-Claim${who ? '_' + who : ''}_${toDateInput(first.start)}${shifts.length > 1 ? '_to_' + toDateInput(last.start) : ''}.pdf`;
    return { blob: doc.output('blob'), name };
  }

  function buildRecallPdf(shifts, unit) {
    return state.settings.form === 'monash' ? makeMonashPdf(shifts) : makeAlfredPdf(shifts, unit);
  }
  // Inside Overtime the recall form goes through the same steps as an overtime claim.
  function makePdf(shifts) {
    if (isCombined()) {
      if (!ticksOnCall() && !shifts.some((s) => shiftCalls(s.id).length)) { toast('No calls to put on the form'); return; }
      // Not sent yet: everything waiting goes on the one form, overtime included. Otherwise just what was picked.
      const waiting = unsentShifts();
      location.href = `../?claim=${shifts.length === 1 && waiting.includes(shifts[0]) ? 'all' : shifts.map((s) => s.id).join(',')}`; return;
    }
    if (EMBED) { askRecallUnit(shifts); return; }
    const out = buildRecallPdf(shifts);
    if (out) shareFile(out.blob, out.name, 'application/pdf');
  }

  // ---------- sending (inside Overtime) ----------
  const DEFAULT_TO = 'medicalrosters@alfred.org.au';
  const recipient = () => (isMonash() ? (state.settings.monashTo || '') : (otSettings().emailTo || '')).trim() || (isMonash() ? '' : DEFAULT_TO);
  const greeting = () => (isMonash() ? 'Hello' : 'Hello MWU');
  // Pay fortnights (one ran 16–29 Nov 2026); claims are due 9am on the Monday after.
  const PAY_ANCHOR = new Date(2026, 10, 16);
  function claimDue(iso) {
    const d = new Date(iso); d.setHours(12, 0, 0, 0);
    const k = Math.floor(Math.round((d - PAY_ANCHOR) / 864e5) / 14);
    const due = new Date(PAY_ANCHOR); due.setDate(due.getDate() + k * 14 + 14); due.setHours(9, 0, 0, 0);
    return due;
  }
  // Alfred and Monash share the same pay cycle and claim deadlines.
  const isLateShift = (s) => Date.now() > claimDue(s.start).getTime();
  const dueText = (d) => `${d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}, 9am`;
  // Finished on-call periods with calls on them that haven't been sent yet.
  // RMH on-calls that aren't in RosterOn are ticked on the form, so they count even without a call.
  const ticksOnCall = () => isRmh() && otSettings().rosterOn === 'no';
  const unsentShifts = () => state.shifts.filter((s) => isOver(s) && !s.sentAt && (ticksOnCall() || shiftCalls(s.id).length))
    .sort((a, b) => a.start.localeCompare(b.start));
  let pendingSend = null;
  // Adds one to the anonymous total of claims made (see usage.js).
  const countClaim = (p) => { if (window.Usage && window.Usage.claim('on-call', p.shifts)) save(); };

  function askRecallUnit(shifts) {
    const st = state.settings;
    const last = st.lastUnit ?? st.department ?? ''; // left blank last time: stays blank
    const late = shifts.filter(isLateShift);
    const recentUnits = (st.recentUnits || []).filter((x) => x !== last).slice(0, 3);
    // The Monash form has no unit box: only a late claim needs a question first.
    const monash = isMonash();
    if (monash && !late.length) { openRecallSend(shifts, '', ''); return; }
    openSheet('Recall form', `
      ${monash ? '' : `<label class="field"><span>What unit were you working in? (optional)</span>
        <input name="unit" value="${esc(last)}" autocapitalize="words" autocomplete="off" placeholder="e.g. Respiratory" enterkeyhint="go"></label>
      ${recentUnits.length ? `<div class="chips" style="margin-top:-4px">${recentUnits.map((x) => `<button type="button" class="chip" data-act="pick-unit" data-unit="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}`}
      ${late.length ? `<p class="note" style="margin:6px 0 10px">${late.length === shifts.length ? 'This on-call is' : `${late.length} of these on-calls are`} past the claim deadline (${esc(dueText(claimDue(late[0].start)))}).</p>
        <label class="field"><span>Reason for late submission</span>
          <textarea name="lateReason" rows="2" placeholder="e.g. On leave"></textarea></label>` : ''}
      <button type="submit" class="btn primary huge" style="margin-top:8px">Continue</button>`, (d) => {
      const unit = String(d.unit || '').trim();
      if (monash) { const lr = String(d.lateReason || '').trim(); if (!lr) { toast('Add a reason for late submission'); return false; } openRecallSend(shifts, '', lr); return false; }
      const lateReason = late.length ? String(d.lateReason || '').trim() : '';
      if (late.length && !lateReason) { toast('Add a reason for late submission'); $('#sheet-form [name=lateReason]')?.focus(); return false; }
      st.lastUnit = unit;
      if (unit) st.recentUnits = [unit, ...(st.recentUnits || []).filter((x) => x !== unit)].slice(0, 4);
      save();
      openRecallSend(shifts, unit, lateReason);
      return false;
    }, 'Next');
    $('#sheet-save').style.visibility = 'hidden';
    if (st.lastUnit == null && !last) setTimeout(() => $('#sheet-form [name=unit]')?.focus(), 80);
  }

  function openRecallSend(shifts, unit, lateReason) {
    const out = buildRecallPdf(shifts, unit);
    if (!out) return;
    const who = (state.settings.name || '').trim();
    const sorted = [...shifts].sort((a, b) => a.start.localeCompare(b.start));
    const day = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
    const a = day(sorted[0].start), b = day(sorted[sorted.length - 1].start);
    const subject = `Recall claim – ${who || 'Doctor'} – ${a === b ? a : `${a} to ${b}`}`;
    const body = lateReason
      ? `${greeting()} - please see the attached recall claim form.\n\nReason for late submission: ${lateReason.replace(/[.\s]+$/, '')}.\n\nMany thanks,\n${who}`
      : `${greeting()} - please see the attached recall claim form,\n\nMany thanks,\n${who}`;
    const filename = `${subject.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
    const calls = sorted.reduce((n, s) => n + shiftCalls(s.id).length, 0);
    const pay = sorted.reduce((t, s) => t + payFor(shiftCalls(s.id), s).total, 0);
    pendingSend = { shifts: sorted, unit, lateReason, subject, body, filename, calls, pay, view: 'choose',
      file: new File([out.blob], filename, { type: 'application/pdf' }) };
    openSheet('Recall form', '', null);
    $('#sheet-save').style.visibility = 'hidden';
    renderRecallSend();
  }

  function renderRecallSend() {
    const p = pendingSend, body = $('#sheet-body');
    if (!p || !body) return;
    const n = p.shifts.length;
    const summary = `<p><b>${n} on-call${n === 1 ? '' : 's'}</b> · ${p.calls} call${p.calls === 1 ? '' : 's'}${hourlyRate() ? ` · ${money(p.pay)}` : ''}</p>`;
    if (p.view === 'email') {
      body.innerHTML = `${summary}
        <button type="button" class="btn outline preview-btn" data-act="preview-recall">Preview the form</button>
        <ol class="send-steps">
          ${recipient() ? `<li class="addr-step"><span class="n">1</span><div><b>Copy the email address</b></div>
            <button type="button" class="btn soft" data-act="copy-to" id="copy-btn">Copy</button>
            <span class="addr">${esc(recipient())}</span></li>` : `<li><span class="n">1</span><label class="field" style="flex:1;margin:0"><span>Who does it go to? (remembered)</span>
            <input type="email" inputmode="email" autocapitalize="off" autocomplete="email" data-setting="monashTo" placeholder="Email address"></label></li>`}
          <li><span class="n">2</span><div><b>Open email</b></div>
            <button type="button" class="btn primary" data-act="share-recall">Open</button></li>
          <li><span class="n">3</span><div><b>Paste the address into “To”</b></div></li>
          <li><span class="n">4</span><div><b>Send</b></div></li>
        </ol>
        <button type="button" class="link" data-act="send-view" data-view="choose">‹ Back</button>`;
      return;
    }
    body.innerHTML = `${summary}
      <div class="choices" style="margin-top:14px">
        <button type="button" class="choice home-choice" data-act="send-view" data-view="email"><b>${isMonash() ? 'Email the form' : 'Email direct to MWU'}</b></button>
        <button type="button" class="choice home-choice save-later" data-act="save-recall"><b>Save form to send later</b></button>
      </div>
      <p class="muted small center" style="margin-top:14px">${window.Hospitals.DISCLAIMER}</p>`;
  }

  function askIfRecallSent(saved = false) {
    if (!pendingSend) return;
    const one = pendingSend.shifts.length === 1;
    openSheet(saved ? 'Form saved' : 'Did it send?', saved
      ? `<p style="margin-bottom:16px">Mark ${one ? 'this on-call' : 'these on-calls'} as claimed, so ${one ? 'it doesn’t' : 'they don’t'} go on your next form too?</p>
        <button type="button" class="btn primary huge" data-act="mark-recall-sent">Yes, mark as claimed</button>
        <button type="button" class="btn outline" data-act="sheet-cancel">No, keep for next time</button>`
      : `<p style="margin-bottom:16px">Mark ${one ? 'this on-call' : 'these on-calls'} as sent?</p>
        <button type="button" class="btn primary huge" data-act="mark-recall-sent">Yes, mark as sent</button>
        <button type="button" class="btn outline" data-act="sheet-cancel">Not yet</button>`, null);
    $('#sheet-save').style.visibility = 'hidden';
  }
  const copyCalls = (calls, done, day = '') => {
    const fail = () => toast('Could not copy. Press and hold the text instead');
    try { navigator.clipboard.writeText([day, ...calls.map(summaryText)].filter(Boolean).join('\n\n')).then(() => toast(done), fail); } catch { fail(); }
  };
  const copyText = (t) => { try { navigator.clipboard.writeText(t).catch(() => {}); return true; } catch { return false; } };
  function downloadFile(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name.replace(/[–—]/g, '-');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  async function shareFile(blob, name, type) {
    const file = new File([blob], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('PDF saved');
  }

  // ---------- backup ----------
  function restore(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || !Array.isArray(data.shifts) || !Array.isArray(data.calls)) throw new Error('bad');
        const from = (data.settings || {}).form;
        if (isMonash() && from && from !== 'monash') { toast(`That backup is for ${window.Hospitals.short(from)} — change hospital first`); return; }
        if (!confirm(`Replace ${isMonash() ? 'your Monash Health records' : 'everything on this phone'} with the backup (${data.shifts.length} on-call periods, ${data.calls.length} calls)?`)) return;
        state = { settings: { ...(data.settings || {}), onboarded: true }, shifts: data.shifts, calls: data.calls };
        save(); render(); toast('Backup restored');
      } catch { toast('That file is not an On-Call Log backup'); }
    };
    reader.readAsText(file);
  }

  function startShiftAt(iso) {
    if (activeShift()) return;
    state.shifts.push({ id: uid(), start: iso, end: null });
    save(); route = { tab: 'home' }; render(); toast('On-call started');
  }

  // ---------- actions ----------
  const actions = {
    // Starting late is common, so the start can be set back (even to an earlier day for a weekend).
    'start-shift'() {
      if (activeShift()) return;
      const opts = [[0, 'Now'], [30, '30 mins ago'], [60, '1 hour ago'], [120, '2 hours ago']];
      openSheet('Start on-call', `<p class="muted" style="margin:0 0 12px">When did your on-call start?</p>
        <div class="opt-grid">${opts.map(([m, l]) => `<button type="button" class="chip" data-act="start-ago" data-min="${m}">${l}<br><small>${fmtTime(Date.now() - m * 60000)}</small></button>`).join('')}</div>
        <label class="field" style="margin-top:16px"><span>Earlier — pick the day and time</span>
          <input type="datetime-local" name="start" value="${toInput(Date.now())}" max="${toInput(Date.now() + 5 * 60000)}"></label>`, (d) => {
        const start = fromInput(d.start);
        if (!start) { toast('Pick a day and time'); return false; }
        if (new Date(start) > new Date(Date.now() + 5 * 60000)) { toast('That time is in the future'); return false; }
        startShiftAt(start);
      }, 'Start');
    },
    'change-hospital'() { openSheet('Change hospital', window.Hospitals.sheet(), null); $('#sheet-save').style.visibility = 'hidden'; },
    'hospital-switch'(el) {
      if (window.Hospitals.switchTo(el.dataset.to)) location.replace('../'); else toast('Could not switch — phone storage may be full');
    },
    'start-ago'(el) { closeSheet(); startShiftAt(new Date(Date.now() - Number(el.dataset.min) * 60000).toISOString()); },
    'change-start'() { const s = activeShift(); if (s) shiftForm(s); },
    'end-shift'() {
      const s = activeShift();
      if (!s || !confirm('End this on-call period now?')) return;
      s.end = new Date().toISOString(); save();
      route = { tab: 'history', shiftId: s.id }; render();
    },
    'new-call'(el) { if (EMBED) startCallWiz(el.dataset.shift); else callForm(el.dataset.shift, null); },
    ...cwActions,
    'send-unsent'() { if (isCombined()) { location.href = '../?claim=all'; return; } const u = unsentShifts(); if (u.length) makePdf(u); },
    'pick-unit'(el) { const i = $('#sheet-form [name=unit]'); if (i) i.value = el.dataset.unit; },
    'send-view'(el) { if (pendingSend) { pendingSend.view = el.dataset.view; renderRecallSend(); } },
    'copy-to'() {
      const ok = copyText(recipient());
      const b = $('#copy-btn'); if (ok && b) { b.textContent = 'Copied ✓'; b.classList.add('copied'); }
      toast(ok ? 'Address copied' : recipient());
    },
    'preview-recall'() {
      const p = pendingSend; if (!p) return;
      const url = URL.createObjectURL(p.file);
      if (!window.open(url, '_blank')) downloadFile(p.file, p.filename);
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    },
    // Called straight from the tap so iOS allows the share sheet.
    'share-recall'() {
      const p = pendingSend; if (!p) return;
      if (!recipient()) { toast('Enter the email address first'); $('#sheet [data-setting=monashTo]')?.focus(); return; }
      copyText(recipient());
      countClaim(p);
      const fallback = () => {
        downloadFile(p.file, p.filename);
        setTimeout(() => { location.href = `mailto:${encodeURIComponent(recipient())}?subject=${encodeURIComponent(p.subject)}&body=${encodeURIComponent(p.body + '\n\n(The recall form PDF has been saved to your downloads — please attach it.)')}`; }, 400);
        setTimeout(() => askIfRecallSent(), 1200);
      };
      if (navigator.canShare && navigator.canShare({ files: [p.file] })) {
        navigator.share({ files: [p.file], title: p.subject, text: p.body })
          .then(() => askIfRecallSent()).catch((e) => { if (e && e.name !== 'AbortError') fallback(); });
      } else fallback();
    },
    'save-recall'() {
      const p = pendingSend; if (!p) return;
      countClaim(p);
      if (navigator.canShare && navigator.canShare({ files: [p.file] })) {
        navigator.share({ files: [p.file], title: p.filename }).then(() => askIfRecallSent(true))
          .catch((e) => { if (e && e.name !== 'AbortError') { downloadFile(p.file, p.filename); askIfRecallSent(true); } });
      } else { downloadFile(p.file, p.filename); toast('PDF saved'); setTimeout(() => askIfRecallSent(true), 800); }
    },
    'mark-recall-sent'() {
      if (!pendingSend) return;
      const now = new Date().toISOString();
      pendingSend.shifts.forEach((s) => { const x = state.shifts.find((y) => y.id === s.id); if (x) Object.assign(x, { sentAt: now, paidAt: null, sentUnit: pendingSend.unit, lateReason: pendingSend.lateReason }); });
      pendingSend = null; save(); closeSheet(); render(); toast('Marked as sent');
    },
    'unsend-shift'(el) {
      const s = state.shifts.find((x) => x.id === el.dataset.id);
      if (s) { s.sentAt = null; s.paidAt = null; save(); render(); toast('Marked as not sent'); }
    },
    'tl-all'() { tlAll = !tlAll; drawTimeline(); },
    'edit-call'(el) {
      const c = state.calls.find((x) => x.id === el.dataset.id);
      if (c) callForm(c.shiftId, c);
    },
    'delete-call'(el) {
      if (!confirm('Delete this call?')) return;
      state.calls = state.calls.filter((c) => c.id !== el.dataset.id);
      save(); closeSheet(); render(); toast('Call deleted');
    },
    chip(el) {
      const i = $(`#sheet-form [name="${el.dataset.target}"]`);
      if (i) { i.value = el.dataset.value; refreshCallForm(); }
    },
    'time-ago'(el) {
      const i = $('#time-input');
      if (!i) return;
      i.dataset.ago = el.dataset.min; i.hidden = true;
      i.dataset.at = new Date(Date.now() - Number(el.dataset.min) * 60000).toISOString();
      i.value = toHM(i.dataset.at);
      $('#time-chips').querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b === el));
      $('#sheet-form [data-act=time-manual]').classList.remove('on');
      refreshCallForm();
    },
    'time-manual'(el) {
      const i = $('#time-input');
      if (!i) return;
      i.dataset.ago = ''; i.hidden = false;
      $('#time-chips').querySelectorAll('.chip').forEach((b) => b.classList.remove('on'));
      el.classList.add('on'); i.focus(); refreshCallForm();
    },
    'dur-pick'(el) {
      const i = $('#dur-input'); i.value = el.dataset.min; i.dataset.manual = ''; refreshCallForm();
    },
    'dur-manual'() {
      const i = $('#dur-input'); i.dataset.manual = '1'; refreshCallForm(); i.focus();
    },
    'draw-signature'() { signatureForm(); },
    'welcome-next'() {
      if (welcomeStep === 0 && !(state.settings.name || '').trim()) { toast('Please enter your name'); $('[data-setting=name]')?.focus(); return; }
      welcomeStep += 1; render(); window.scrollTo(0, 0);
    },
    'welcome-back'() { welcomeStep = Math.max(0, welcomeStep - 1); render(); window.scrollTo(0, 0); },
    'pick-year'(el) { state.settings.year = el.dataset.year; save(); welcomeStep = 2; render(); window.scrollTo(0, 0); },
    'welcome-finish'() {
      if (!sigPad || !sigPad.drawn) { toast('Sign in the box, or tap Skip'); return; }
      state.settings.signature = sigPad.export(); sigPad = null; finishWelcome();
    },
    'welcome-skip-sign'() { sigPad = null; finishWelcome(); },
    'clear-pad'() { if (sigPad) sigPad.clear(); },
    'remove-signature'() {
      if (!confirm('Remove your saved signature?')) return;
      delete state.settings.signature; save(); render();
    },
    'go-payslip'() { route = { tab: 'payslip', prev: route }; render(); window.scrollTo(0, 0); },
    'toggle-claim-paid'(el) {
      const c = sentClaims().find((x) => x.sentAt === el.dataset.sent); if (!c) return;
      const paidAt = c.paidAt ? null : new Date().toISOString();
      c.shifts.forEach((s) => { s.paidAt = paidAt; });
      save(); render(); toast(paidAt ? 'Marked as paid' : 'Marked as not paid');
    },
    // The questions are in the Overtime app, which comes back to Settings here when they're done.
    'add-hospital'() {
      try {
        const all = JSON.parse(localStorage.getItem('overtime-log-v1')) || {};
        all.settings = { ...all.settings, addHospital: window.Hospitals.newRequest() };
        localStorage.setItem('overtime-log-v1', JSON.stringify(all));
        location.href = '../';
      } catch { toast('Could not save — phone storage is full'); }
    },
    'call-summary'(el) { route = { tab: 'summary', shiftId: el.dataset.id, prev: route }; render(); window.scrollTo(0, 0); $('#view').scrollTop = 0; },
    'copy-call'(el) { const c = state.calls.find((x) => x.id === el.dataset.id); if (c) copyCalls([c], 'Call copied'); },
    'copy-summary'(el) { copyCalls(shiftCalls(el.dataset.id), 'All calls copied', summaryDay(el.dataset.id)); },
    'open-shift'(el) { route = { tab: 'history', shiftId: el.dataset.id, from: route.from }; render(); window.scrollTo(0, 0); },
    'edit-shift'(el) { const s = state.shifts.find((x) => x.id === el.dataset.id); if (s) shiftForm(s); },
    'delete-shift'(el) {
      const n = shiftCalls(el.dataset.id).length;
      if (!confirm(`Delete this on-call period${n ? ` and its ${n} call(s)` : ''}? This cannot be undone.`)) return;
      state.shifts = state.shifts.filter((s) => s.id !== el.dataset.id);
      state.calls = state.calls.filter((c) => c.shiftId !== el.dataset.id);
      save(); route.shiftId = null; render();
    },
    'shift-pdf'(el) { const s = state.shifts.find((x) => x.id === el.dataset.id); if (s) makePdf([s]); },
    'range-pdf'() { rangeForm(); },
    back() {
      if (route.tab === 'payslip' || route.tab === 'summary') { route = route.prev || { tab: 'history' }; render(); window.scrollTo(0, 0); return; }
      // Back to the Main menu: from now on the app opens there again.
      if (EMBED && !route.shiftId && route.from === 'claims') { location.href = '../?claims'; return; }
      if (EMBED && !route.shiftId) { try { localStorage.setItem('ot-last-section', 'menu'); } catch {} location.href = '../?menu'; return; }
      route.shiftId = null; render();
    },
    'sheet-cancel'() { closeSheet(); },
    'hide-install'() { state.settings.hideInstall = true; save(); render(); },
    async install() {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => {});
      installPrompt = null; render();
    },
    async 'share-app'() {
      const data = EMBED
        ? { title: 'Vic Claims', text: 'Vic Claims — log overtime and on-call recalls and make the claim forms. Open in Safari, then Share → Add to Home Screen.', url: APP_URL }
        : { title: 'On-Call Log', text: 'On-Call Log — log on-call recalls and make the claim form. Open in Safari, then Share → Add to Home Screen.', url: APP_URL };
      if (navigator.share) {
        try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(APP_URL); toast('Link copied'); }
      catch { prompt('Copy this link', APP_URL); }
    },
    backup() {
      const blob = new Blob([JSON.stringify({ app: 'oncall-log', exported: new Date().toISOString(), ...state }, null, 2)], { type: 'application/json' });
      shareFile(blob, `OnCall-Log-backup_${toDateInput(new Date())}.json`, 'application/json');
    },
    restore() { $('#restore-file').click(); },
    wipe() {
      if (EMBED) { if (window.Hospitals.eraseEverything()) location.replace('../'); return; }
      if (!confirm('Erase ALL on-call periods, calls and details from this phone?')) return;
      if (!confirm('Are you sure? This cannot be undone.')) return;
      state = { settings: {}, shifts: [], calls: [] }; save(); welcomeStep = 0; render(); toast('All data erased');
    },
  };

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    // Inside Overtime there is one Settings page for everything, and it lives there.
    if (tab && tab.dataset.tab === 'settings' && EMBED && !isMonash()) { location.href = '../?settings'; return; }
    // Already on On call: tapping it again goes to the Main menu. Monash has no overtime, so no menu.
    if (tab && tab.dataset.tab === 'home' && route.tab === 'home' && EMBED && !isMonash() && state.settings.onboarded) {
      try { localStorage.setItem('ot-last-section', 'menu'); } catch {}
      location.href = '../?menu'; return;
    }
    if (tab) { if (!state.settings.onboarded) return; cw = null; route = { tab: tab.dataset.tab, shiftId: null }; render(); window.scrollTo(0, 0); return; }
    const el = e.target.closest('[data-act]');
    if (el && actions[el.dataset.act]) actions[el.dataset.act](el);
  });
  $('#sheet-form').addEventListener('input', refreshCallForm);
  $('#sheet-form').addEventListener('change', refreshCallForm);
  document.addEventListener('input', (e) => {
    const ck = e.target.dataset && e.target.dataset.cw;
    if (ck && cw) {
      cw[ck] = e.target.value;
      if (ck === 'kmTo' || ck === 'kmFrom') {
        const km = (parseFloat(cw.kmTo) || 0) + (parseFloat(cw.kmFrom) || 0), rate = KM_RATES[state.settings.engine] || KM_RATES.small;
        const n = $('#cw-km-note'); if (n) n.textContent = km ? `${km} km × ${money(rate)} = ${money(km * rate)} car allowance` : 'Used for the car allowance.';
      }
      return;
    }
    const key = e.target.dataset && e.target.dataset.setting;
    if (key) { state.settings[key] = e.target.value; save(); if (key === 'form' && state.settings.onboarded) render(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'restore-file' && e.target.files[0]) restore(e.target.files[0]);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.settings.onboarded && route.tab === 'home' && !cw && !$('#sheet').open) render();
  });

  // ---------- boot ----------
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  // Inside Overtime, its own service worker already covers these pages.
  if (!EMBED && 'serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // Coming back with a swipe can restore this page as it was; reload so changed settings aren't overwritten.
  if (EMBED) window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  // Inside Overtime: name, employee number, signature and registrar year come from its setup.
  if (EMBED) {
    try {
      const ot = (JSON.parse(localStorage.getItem('overtime-log-v1')) || {}).settings || {};
      const st = state.settings;
      ['name', 'employeeId', 'signature'].forEach((k) => { if (ot[k]) st[k] = ot[k]; });
      const yr = /^reg(\d)$/.exec(ot.level || '');
      if (yr) st.year = yr[1];
      st.form = ot.workplace || 'alfred';
      if (!st.position && yr) st.position = 'Registrar';
      if (ot.onboarded || st.name) st.onboarded = true;
      save();
    } catch {}
    // Back from asking for a hospital to be added.
    if (isMonash() && /[?&]settings\b/.test(location.search)) { route = { tab: 'settings', shiftId: null }; history.replaceState(null, '', location.pathname); }
    // "On-call claims" on the Overtime app's Claims tab.
    if (/[?&]history\b/.test(location.search) && state.settings.onboarded) { route = { tab: 'history', shiftId: null, from: 'claims' }; history.replaceState(null, '', location.pathname); }
    // "Start on-call shift" on the Main menu starts the period straight away.
    if (new URLSearchParams(location.search).get('start') === '1') {
      if (state.settings.onboarded && !activeShift()) {
        state.shifts.push({ id: uid(), start: new Date().toISOString(), end: null }); save();
        setTimeout(() => toast('On-call started'), 50);
      }
      history.replaceState(null, '', location.pathname);
    }
  }
  // People who already use the app skip the first-run setup.
  if (!state.settings.onboarded && ((state.settings.name || '').trim() || state.shifts.length)) { state.settings.onboarded = true; save(); }
  render();
})();
