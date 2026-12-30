/* Vic Claims — everything is stored on this device only (localStorage). */
(() => {
  'use strict';

  const KEY = 'overtime-log-v1';
  const formUrl = () => ({ grampians: 'form/grampians-claim.pdf', rmh: 'form/rmh-claim.pdf' }[state.settings.workplace] || 'form/unrostered-overtime-claim.pdf');
  const DEFAULT_TO = 'medicalrosters@alfred.org.au';
  const GRAMPIANS_TO = 'MedWorkBallarat@gh.org.au';
  const ROWS_PER_FORM = 6;
  const FIRST_HOURS = 2; // first 2 hours of each overtime occasion at 150%, the rest at 200%

  // Weekly rates, Victorian Doctors in Training Agreement 2022-2026 (AMA Victoria/ASMOF), as at the first
  // full pay period on or after 1 March 2025. Hourly rate = weekly rate / ordinary weekly hours.
  const RATES_FROM = '1 March 2025';
  // Plus the 6% increase for doctors in training under the October 2026 MOU.
  const MOU_UPLIFT = 1.06;
  // [id, name, weekly rate, ordinary weekly hours, pay code as shown on the payslip]
  const LEVELS = [
    ['intern', 'Intern', 1638.49, 38, 'HM11'],
    ['hmo2', 'HMO Year 2', 1742.45, 38, 'HM12'],
    ['hmo3', 'HMO Year 3', 1888.94, 38, 'HM13'],
    ['reg1', 'Registrar Year 1', 2481.70, 43, 'HM25'],
    ['reg2', 'Registrar Year 2', 2623.33, 43, 'HM26'],
    ['reg3', 'Registrar Year 3', 2723.30, 43, 'HM27'],
    ['reg4', 'Registrar Year 4', 2859.75, 43, 'HM28'],
    ['reg5', 'Registrar Year 5', 3253.02, 43, 'HM29'],
    ['reg6', 'Registrar Year 6 and above', 3415.81, 43, 'HM30'],
  ];
  const level = (id) => LEVELS.find((l) => l[0] === id);

  // Endorsed reasons, as numbered on the Alfred Health Unrostered Overtime Claim Form.
  const ALFRED_REASONS = {
    1: { short: 'Sick leave cover', desc: "Sick or unplanned absence", long: 'Covering JMS sick leave or another unscheduled absence', approval: false },
    2: { short: 'Deteriorating patient', desc: "MET, Code Blue, ICU transfer", long: 'Clinically deteriorating patient (MET, Code Blue, ICU transfer, urgent family meeting)', approval: true },
    3: { short: 'Ward round / theatre', desc: "Early or late, consultant asked", long: 'Early or late ward round, theatre list or clinic requested by the consultant', approval: true },
    4: { short: 'Unit activity', desc: "Audit, M&M, radiology meeting", long: 'Compulsory unit activity outside rostered hours (audit, M&M, radiology meeting)', approval: true },
    5: { short: 'Urgent admission', desc: "Or discharge, can’t hand over", long: 'Urgent admission or discharge that could not be handed over', approval: true },
    6: { short: 'Other', desc: "Authorised under the guideline", long: 'Other (must be authorised under the JMS unrostered overtime guideline)', approval: true },
  };

  // A day can have more than one reason; they are stored together as "1,2".
  const reasonsOf = (x) => String(x || '').split(',').map((r) => r.trim()).filter((r) => reasons()[r]).sort();
  const reasonText = (x) => reasonsOf(x).join(', ');
  const hasOther = (x) => reasonsOf(x).includes(otherNo());

  // Grampians Health: one form for overtime, phone calls and recalls (see grampians.js).
  const isGrampians = () => state.settings.workplace === 'grampians';
  // Royal Melbourne: one form too, with its own reasons (see rmh.js).
  const isRmh = () => state.settings.workplace === 'rmh';
  // Austin: one form for overtime and calls, another for the on-call periods, sent together (see austin.js).
  const isAustin = () => state.settings.workplace === 'austin';
  const isCombined = () => isGrampians() || isRmh() || isAustin();
  const asksUrn = () => isRmh() || isAustin();
  const reasons = () => (isRmh() ? window.Rmh.REASONS : ALFRED_REASONS);
  const otherNo = () => (isRmh() ? '5' : '6');

  // ---------- state ----------
  let state = load();
  let route = window.OT_OPEN_SETTINGS ? { tab: 'me', from: 'oncall' } : { tab: window.OT_OPEN_CLAIMS ? 'claims' : 'log' };
  let wiz = null; // the step-by-step log in progress
  let otScreen = false; // registrars: showing the Overtime screen rather than the Main menu

  function load() {
    const base = { settings: {}, entries: [] };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      return saved && typeof saved === 'object' ? { ...base, ...saved } : base;
    } catch {
      return base;
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch { toast('Could not save — phone storage is full'); }
  }

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const hhmm = (d) => { d = new Date(d); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const parseDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtDay = (s) => parseDate(s).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
  const ddmm = (s) => { const d = parseDate(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
  const money = (n) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtMins = (m) => {
    m = Math.max(0, Math.round(m));
    const h = Math.floor(m / 60), r = m % 60;
    return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
  };
  const hrs = (m) => { const h = m / 60; return (Math.round(h * 100) / 100).toString(); };

  // Minutes of overtime: from rostered finish to the time they left; a finish earlier than the
  // start means they left after midnight.
  function minutesOf(e) {
    if (!e || !e.date || !/^\d\d:\d\d$/.test(e.start || '') || !/^\d\d:\d\d$/.test(e.finish || '')) return 0;
    const [sh, sm] = e.start.split(':').map(Number);
    const [fh, fm] = e.finish.split(':').map(Number);
    let m = (fh * 60 + fm) - (sh * 60 + sm);
    if (m <= 0) m += 24 * 60;
    return m;
  }
  function hourlyRate() {
    const custom = parseFloat(state.settings.customRate);
    if (custom > 0) return custom;
    const l = level(state.settings.level);
    return l ? (l[2] * MOU_UPLIFT) / l[3] : 0;
  }
  function payOf(mins) {
    const first = Math.min(mins, FIRST_HOURS * 60), rest = Math.max(0, mins - FIRST_HOURS * 60);
    const rate = hourlyRate();
    return { first, rest, paidHours: (first * 1.5 + rest * 2) / 60, amount: Math.round(rate * (first * 1.5 + rest * 2) / 60 * 100) / 100 };
  }
  // Any day can be ticked or unticked as a public holiday when editing an entry, so the list only sets the default.
  const PUBLIC_HOLIDAYS = window.Hospitals.PUBLIC_HOLIDAYS;
  const isPublicHoliday = (e) => (typeof e.ph === 'boolean' ? e.ph : PUBLIC_HOLIDAYS.has(e.date));
  const isSunday = (e) => !!e.date && parseDate(e.date).getDay() === 0;
  // Pay for one entry. Overtime: weekdays and Saturdays 150% for the first 2 hours then 200%;
  // Sundays 200%; public holidays 250%. Teaching never provided: the ordinary rate (100%).
  function payFor(e) {
    const m = minutesOf(e), rate = hourlyRate();
    const flat = (mult, label) => ({ first: 0, rest: 0, plain: 0, paidHours: m * mult / 60,
      amount: Math.round(rate * m * mult / 60 * 100) / 100, label: `${label}${fmtMins(m)} at ${mult * 100}%` });
    if (e.kind === 'unprovided') return { ...flat(1, ''), plain: m };
    if (isPublicHoliday(e)) return flat(2.5, 'Public holiday · ');
    if (isSunday(e)) return flat(2, 'Sunday · ');
    const p = payOf(m);
    return { ...p, plain: 0, label: `${fmtMins(p.first)} at 150%${p.rest ? ` + ${fmtMins(p.rest)} at 200%` : ''}` };
  }

  // Pay periods are fortnights; one ran 16–29 Nov 2026. Claims are due by 9am on the Monday after
  // the period ends.
  const PAY_ANCHOR = '2026-11-16';
  function payPeriod(date) {
    const a = parseDate(PAY_ANCHOR);
    // Grampians and Royal Melbourne have their own fortnights; a date changed on the claim form takes over from the built-in one.
    if (isCombined()) { a.setTime(parseDate(state.settings.periodEnd || Hospitals.PERIOD_END[state.settings.workplace])); a.setDate(a.getDate() + 1); }
    const d = parseDate(date);
    const k = Math.floor(Math.round((d - a) / 864e5) / 14);
    const start = new Date(a); start.setDate(a.getDate() + k * 14);
    const end = new Date(start); end.setDate(start.getDate() + 13);
    const due = new Date(end); due.setDate(end.getDate() + 1); due.setHours(9, 0, 0, 0);
    return { start: isoDate(start), end: isoDate(end), due };
  }
  const shortDate = (d) => parseDate(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  const periodText = (p) => `${shortDate(p.start)} – ${shortDate(p.end)}`;
  const dueText = (p) => `${p.due.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}, 9am`;
  // Teaching-not-provided claims can only be made once their 4 weeks are up, so their deadline
  // follows the pay period they become claimable in, not the teaching date.
  const claimDate = (e) => (e.kind === 'unprovided' ? holdUntil(e) : e.date);
  const isLateDay = (date) => Date.now() > payPeriod(date).due.getTime();
  const isLate = (e) => isLateDay(claimDate(e));
  function sumOf(entries) {
    return entries.reduce((t, e) => {
      const m = minutesOf(e), p = payFor(e);
      t.mins += m; t.first += p.first; t.rest += p.rest; t.plain += p.plain; t.paidHours += p.paidHours; t.amount += p.amount; t.count += 1;
      return t;
    }, { mins: 0, first: 0, rest: 0, plain: 0, paidHours: 0, amount: 0, count: 0 });
  }
  const byWhen = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
  // Kinds of claim. Teaching claims always go on the form as reason 6 (Other).
  //  late       – stayed past rostered finish (overtime)
  //  early      – started before rostered start (overtime; start = actual start, finish = rostered start)
  //  cancelled  – clinical work done during cancelled teaching (overtime, claim now)
  //  missed     – clinical load kept them from teaching (overtime, claim now)
  //  unprovided – teaching not provided and not rescheduled (ordinary rate, after 4 weeks)
  const KINDS = { late: 'Late finish', early: 'Early start', cancelled: 'Clinical work in cancelled teaching', missed: 'Missed teaching (clinical load)', unprovided: 'Teaching not provided' };
  const isTeaching = (e) => e.kind === 'cancelled' || e.kind === 'missed' || e.kind === 'unprovided';
  // Teaching not provided may still be rescheduled, so it is held for 4 weeks from the teaching date
  // and only becomes claimable once the person confirms it was not rescheduled.
  const HOLD_DAYS = 28;
  const holdUntil = (e) => { const d = parseDate(e.date); d.setDate(d.getDate() + HOLD_DAYS); return isoDate(d); };
  const isHeld = (e) => e.kind === 'unprovided' && !e.confirmed && !e.sentAt;
  const heldDue = () => state.entries.filter((e) => isHeld(e) && isoDate(new Date()) >= holdUntil(e)).sort(byWhen);
  const heldWaiting = () => state.entries.filter((e) => isHeld(e) && isoDate(new Date()) < holdUntil(e)).sort(byWhen);
  const unsent = () => state.entries.filter((e) => !e.sentAt && !isHeld(e)).sort(byWhen);
  // One line describing an entry in lists.
  const entrySummary = (e) => (isTeaching(e)
    ? `${KINDS[e.kind]}${e.kind === 'unprovided' ? ' (100%)' : ''}${e.teaching ? `: ${e.teaching}` : ''}`
    : `${e.kind === 'early' ? 'Early start · ' : ''}${isCombined() ? reasonNames(e) : `reason ${reasonText(e.reason)}`}`);
  const reasonNames = (e) => reasonsOf(e.reason).map((n) => (n === otherNo() && e.details ? e.details : reasons()[n].short)).join(', ');

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  // ---------- install & share ----------
  const APP_URL = new URL('./', location.href).href;
  const SHARE_ICON = '<svg class="inline-ico" viewBox="0 0 24 24" aria-label="Share"><path d="M12 3v12M8 6.5 12 3l4 3.500M6 10.500H5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8.500a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const standalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const MORE_ICON = '<svg class="inline-ico" viewBox="0 0 24 24" aria-label="More"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>';
  const DOWN_ICON = '<svg class="inline-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m8 10.5 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ADD_ICON = '<svg class="inline-ico" viewBox="0 0 24 24" aria-label="Add to Home Screen"><rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  let installPrompt = null; // Android / desktop Chrome offer a one-tap install
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (!state.settings.onboarded) render(); });

  // Shown before setup when the app is opened in a browser: on iPhone the Home Screen app keeps its
  // own storage, so setting up in Safari first would mean doing it all again.
  function installGuideView() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const otherBrowser = ios && /CriOS|FxiOS|EdgiOS/.test(ua);
    let steps;
    if (installPrompt) {
      steps = `<button class="btn primary huge" data-act="install-app">Install the app</button>`;
    } else if (ios) {
      steps = `<ol class="install-steps">
          <li><span class="n">1</span><div>${otherBrowser ? `Tap ${SHARE_ICON} <b>Share</b> in the address bar at the top`
            : `Tap ${MORE_ICON}, then ${SHARE_ICON} <b>Share</b><small>${MORE_ICON} is at the bottom of Safari. If you can already see ${SHARE_ICON}, just tap that.</small>`}</div></li>
          <li><span class="n">2</span><div>Tap ${DOWN_ICON} <b>View More</b>
            <small>If you don’t see it, scroll down the list instead.</small></div></li>
          <li><span class="n">3</span><div>Tap ${ADD_ICON} <b>Add to Home Screen</b></div></li>
          <li><span class="n">4</span><div>Tap <b>Add</b> in the top right corner</div></li>
          <li><span class="n">5</span><div>Close this page and open <b>Vic Claims</b> from your Home Screen</div></li>
        </ol>`;
    } else {
      steps = `<p>Open this page on your iPhone in <b>Safari</b>, then tap ${SHARE_ICON} <b>Share</b> → <b>Add to Home Screen</b>.</p>`;
    }
    return `<div class="welcome install-guide">
      <img src="icons/vic-claims-180.png" alt="" class="welcome-icon">
      <h2>First, add Vic Claims to your Home Screen</h2>
      <p class="muted">It then opens like a normal app, works without signal, and keeps your details, overtime and on-calls saved.</p>
      ${steps}
      <button class="link small" data-act="skip-install-guide">Skip — keep using it in the browser</button>
    </div>`;
  }

  function installCard() {
    if (standalone() || state.settings.hideInstall) return '';
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const body = ios
      ? `<ol class="steps">
          <li>${/CriOS|FxiOS|EdgiOS/.test(ua) ? `Tap ${SHARE_ICON} <b>Share</b> at the top right, next to the address` : `Tap ${MORE_ICON} at the bottom of Safari, then ${SHARE_ICON} <b>Share</b>`}</li>
          <li>Tap ${DOWN_ICON} <b>View More</b></li>
          <li>Tap ${ADD_ICON} <b>Add to Home Screen</b></li>
          <li>Tap <b>Add</b>, then open it from the new icon</li>
        </ol>`
      : `<p>On an iPhone, open this page in Safari, tap ${SHARE_ICON} <b>Share</b>, then <b>Add to Home Screen</b>.</p>`;
    return `<div class="card tip"><b class="tip-title">Add Vic Claims to your Home Screen</b>${body}
      <button class="link small" data-act="hide-install" style="padding:8px 0 0">Not now</button></div>`;
  }
  function qrSvg(text) {
    if (!window.qrcode) return '';
    try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
    catch { return ''; }
  }

  // ---------- rendering ----------
  function render() {
    const view = $('#view');
    const welcoming = !state.settings.onboarded;
    // Already set up, and asking for another hospital to be added (from Settings).
    const adding = !welcoming && state.settings.addHospital;
    document.body.classList.toggle('welcoming', !!(welcoming || adding));
    $('#back').hidden = true;
    if (adding) {
      document.body.classList.remove('has-foot');
      $('#title').textContent = 'Add a hospital'; view.innerHTML = addHospitalView(adding); return;
    }
    document.querySelectorAll('.tabbar button').forEach((b) => {
      if (b.dataset.tab === route.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (welcoming && !standalone() && !state.settings.skipInstallGuide) {
      $('#title').textContent = 'Welcome';
      view.innerHTML = installGuideView();
      return;
    }
    if (welcoming) {
      $('#title').textContent = 'Set up';
      view.innerHTML = welcomeView();
      if (welcomeStep === 3) mountPad($('#sigpad'));
      return;
    }
    // Monash Health: on call only, so once set up the app lives in the on-call section.
    if (state.settings.workplace === 'monash') { view.innerHTML = ''; location.replace('oncall/'); return; }
    if (route.tab === 'log') {
      view.innerHTML = logView();
      const menu = wiz && wiz.step === 0 && isRegistrar() && !otScreen;
      $('#title').textContent = menu ? 'Main menu' : wiz && wiz.step === 0 ? 'Overtime' : 'Log overtime';
      // Registrars get back from the Overtime screen to the Main menu.
      if (wiz && wiz.step === 0 && isRegistrar() && otScreen) { $('#back').hidden = false; $('#back').textContent = '‹ Main menu'; }
    }
    else if (route.tab === 'payslip') { $('#title').textContent = 'Check my payslip'; $('#back').hidden = false; $('#back').textContent = '‹ Back'; view.innerHTML = payslipView(); }
    else if (route.tab === 'claims') { 
      $('#title').textContent = route.overtime ? 'Overtime claims' : 'Claims'; view.innerHTML = claimsView();
      if (route.overtime) { $('#back').hidden = false; $('#back').textContent = '‹ Claims'; }
    }
    else {
      $('#title').textContent = 'Settings'; view.innerHTML = meView();
      if (route.from === 'oncall') { $('#back').hidden = false; $('#back').textContent = '‹ On call'; }
    }
    document.body.classList.toggle('has-foot', !!view.querySelector('.wiz-foot'));
    measureTabbar();
  }

  // Entries logged before unit and role were dropped may still carry a unit.
  const unitOf = (e) => e.unit || '';
  // "17:00" -> "5pm", "17:45" -> "5:45pm"
  const t12 = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    if (isNaN(h)) return t;
    const hr = h % 12 || 12;
    return `${hr}${m ? ':' + pad(m) : ''}${h < 12 ? 'am' : 'pm'}`;
  };
  const recent = (key) => [...new Set([...state.entries].sort(byWhen).reverse().map((e) => e[key]).filter(Boolean))];

  function newWiz() {
    return {
      step: 0, hist: [], kind: '', teaching: '', whyNot: '',
      date: '', start: state.settings.lastStart || '17:00', finish: '', reason: '', details: '', urn: '', loggedId: null,
    };
  }

  // ---------- step-by-step log ----------
  const BASE_STARTS = ['08:30', '12:00', '13:00', '17:00', '17:30', '18:00', '21:30'];
  // Rostered start times offered for an early start.
  const EARLY_STARTS = ['07:00', '07:30', '08:00', '08:30', '09:00', '13:00', '21:30'];
  const addMins = (t, min) => {
    const [h, m] = t.split(':').map(Number);
    const x = ((h * 60 + m + min) % 1440 + 1440) % 1440;
    return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
  };

  const TEACHING_TYPES = ['Grand Rounds', 'Unit Teaching', 'Radiology Meeting'];
  // Position of each step in the progress dots: late finish has 4 steps, teaching 5 (adds "Which teaching?").
  const STEP_POS = { 1: 1, 2: 2, 3: 3, tname: 4, 'q-attend': 4, segments: 4, 4: 4 };

  function entryRow(e, extra = '') {
    const m = minutesOf(e), p = payFor(e);
    return `<button class="row" data-act="edit" data-id="${esc(e.id)}">
      <span class="body"><span class="line1">${esc(fmtDay(e.date))}</span>
      <span class="line2">${t12(e.start)} to ${t12(e.finish)} · ${fmtMins(m)} · ${esc(entrySummary(e))}${extra}</span></span>
      ${hourlyRate() ? `<span class="small" style="font-weight:600">${money(p.amount)}</span>` : ''}
      <span class="chev" aria-hidden="true">›</span></button>`;
  }

  // When days are waiting to send: when they're due, or that they're overdue.
  function deadlineNote(u) {
    if (!u.length) return '';
    // The claim due soonest decides the note.
    const first = [...u].sort((a, b) => claimDate(a).localeCompare(claimDate(b)))[0];
    const p = payPeriod(claimDate(first));
    if (u.some(isLate)) {
      return `<p class="deadline late">Overdue — days from ${esc(periodText(p))} were due ${esc(dueText(p))}. Send them now; ${isRmh() ? 'they’ll be paid the following fortnight' : 'you’ll be asked for a reason'}.</p>`;
    }
    const hoursLeft = (p.due - Date.now()) / 36e5;
    return `<p class="deadline ${hoursLeft < 72 ? 'soon' : ''}">Pay period ${esc(periodText(p))} · claims due <b>${esc(dueText(p))}</b></p>`;
  }

  // Cancelled teaching: a banner for each claim whose 4 weeks are up.
  function dueBanners() {
    return heldDue().map((e) => `<div class="card confirm-card">
        <p class="small muted">${esc(fmtDay(e.date))} · ${t12(e.start)} to ${t12(e.finish)}</p>
        <p style="font-weight:700;margin:2px 0 6px">${esc(e.teaching || 'Teaching')} — 4 weeks are up</p>
        <p style="margin-bottom:12px">Has the teaching been rescheduled? If not, you can claim the teaching time at your normal rate (100%).</p>
        <div class="btn-row"><button class="btn primary" data-act="held-ok" data-id="${esc(e.id)}">No — claim it</button>
          <button class="btn outline" data-act="held-no" data-id="${esc(e.id)}">Yes — remove</button></div>
      </div>`).join('');
  }
  const waitingSection = () => (heldWaiting().length
    ? `<h2 class="section-title">Waiting 4 weeks <span class="muted">· teaching not provided</span></h2>
      <div class="list">${heldWaiting().map((e) => entryRow(e, ` · claim from ${esc(fmtDay(holdUntil(e)))}`)).join('')}</div>`
    : '');

  function logView() {
    if (!wiz) wiz = newWiz();
    const w = wiz;
    const teaching = isTeaching(w);
    const early = w.kind === 'early';
    const total = teaching ? 5 : 4;
    const head = (step, q) => {
      const n = teaching && step === 4 ? 5 : STEP_POS[step];
      return `<div class="wiz-head">
        <button class="link" data-act="wiz-back">‹ Back</button>
        <span class="wiz-dots" aria-label="Step ${n} of ${total}">${Array.from({ length: total }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>
      </div>
      ${n > 1 ? `<p class="wiz-sofar">${esc(soFar())}</p>` : ''}
      ${step === 2 && !teaching && alreadyLogged(w.date) ? `<p class="note">You already have overtime logged for ${esc(fmtDay(w.date))}. Carry on only if this is a separate occasion.</p>` : ''}
      <h2 class="wiz-q">${q}</h2>`;
    };
    const plainHead = (q) => `<div class="wiz-head"><button class="link" data-act="wiz-back">‹ Back</button><span></span></div><h2 class="wiz-q">${q}</h2>`;
    const yesNo = (q, yes = 'Yes', no = 'No') => `<div class="choices">
        <button class="choice" data-act="wiz-answer" data-q="${q}" data-a="yes"><b>${yes}</b></button>
        <button class="choice" data-act="wiz-answer" data-q="${q}" data-a="no"><b>${no}</b></button></div>`;

    if (w.step === 0 && isRegistrar() && !otScreen) {
      // Main menu (registrars): Overtime or On call.
      const u = unsent(), late = u.some(isLate), due = heldDue().length;
      const otNote = late ? 'Overdue claims — send now' : due ? 'Cancelled teaching ready to claim' : u.length ? `${u.length} day${u.length === 1 ? '' : 's'} ready to send` : '';
      return `${installCard()}
        <div class="choices">
          <button class="choice home-choice main-choice" data-act="open-ot"><b>Overtime</b>${otNote ? `<span>${esc(otNote)}</span>` : ''}</button>
          <button class="choice home-choice main-choice ${onCallNow() ? 'oncall-now' : ''}" data-act="open-oncall"><b>On call</b>${onCallNow() ? '<span>On call now — log a call</span>' : ''}</button>
        </div>
        ${Hospitals.tag()}`;
    }
    if (w.step === 0) {
      // Overtime screen: log, or make the claim form from what's logged.
      const u = unsent();
      return `${isRegistrar() ? '' : installCard()}
        ${deadlineNote(u)}
        ${unpaidNote()}
        ${dueBanners()}
        <div class="choices">
          <button class="choice home-choice main-choice" data-act="wiz-begin"><b>Log overtime</b></button>
          <button class="choice home-choice main-choice" data-act="send-all"><b>Create claim form</b>${waitingText(u)}</button>
        </div>
        <button class="btn soft" data-act="go-payslip" style="margin-top:12px">Check my payslip</button>
        ${u.length ? `<h2 class="section-title">Ready to send <span class="muted">· tap to edit</span></h2>
          <div class="list">${u.map((e) => entryRow(e)).join('')}</div>` : ''}
        ${waitingSection()}
        ${isRegistrar() ? '' : Hospitals.tag()}`;
    }
    if (w.step === 'type') {
      return `${plainHead('What kind of overtime?')}
        <div class="choices">
          <button class="choice kind-choice" data-act="wiz-kind" data-kind="late"><b>Late finish</b><span>You stayed past your rostered finish</span></button>
          <button class="choice kind-choice" data-act="wiz-kind" data-kind="early"><b>Early start</b><span>You started before your rostered start</span></button>
          ${isRegistrar() ? `<button class="choice kind-choice" data-act="wiz-kind" data-kind="cancelled"><b>Teaching time cancelled</b><span>Your protected teaching didn’t go ahead</span></button>
          <button class="choice kind-choice" data-act="wiz-kind" data-kind="missed"><b>Couldn’t attend teaching</b><span>Clinical load kept you from teaching time</span></button>` : ''}
        </div>`;
    }
    if (w.step === 'q-clinwork') {
      return `${plainHead('Did you have to do clinical work during that teaching time instead?')}${yesNo('clinwork')}
        <p class="muted small" style="margin:12px 4px 0">If yes, that time is claimed as overtime in this pay cycle.</p>`;
    }
    if (w.step === 'q-resched') {
      return `${plainHead('Was the teaching rescheduled?')}${yesNo('resched', 'Yes', 'No / not yet')}
        <p class="muted small" style="margin:12px 4px 0">If it isn’t rescheduled within 4 weeks, the teaching time can be claimed at your normal rate (100%) in the next pay cycle. The app will remind you when the 4 weeks are up.</p>`;
    }
    if (w.step === 'not-eligible') {
      return `<div class="done">
          <div class="tick no" aria-hidden="true">✕</div>
          <h2 class="wiz-q" style="text-align:center">Not eligible to claim</h2>
          <p class="center muted">${esc(w.whyNot)}</p>
          ${foot('<button class="btn primary huge" data-act="wiz-home">Back to start</button>')}
        </div>`;
    }
    if (w.step === 1) {
      const q = teaching ? 'Which day was the teaching?' : 'Which day?';
      const today = isoDate(new Date());
      const day = (off) => isoDate(Date.now() + off * 864e5);
      if (w.manualDate) {
        // iPhone fills in today the moment the calendar opens, so wait for Next rather than moving on.
        return `${head(1, q)}
          <input type="date" class="big-time" data-wiz="date" value="${esc(w.date || today)}" max="${today}" aria-label="Date">
          <p class="center muted small" style="margin-top:10px">Tap the date to change it, then Next.</p>
          ${foot('<button class="btn primary huge" data-act="wiz-date-typed">Next</button>')}`;
      }
      return `${head(1, q)}
        <div class="choices">
          ${[['Today', 0], ['Yesterday', -1], ['Day before', -2]].map(([label, off]) => `<button class="choice" data-act="wiz-date" data-date="${day(off)}"><b>${label}</b><span>${esc(fmtDay(day(off)))}</span></button>`).join('')}
          <button class="choice manual" data-act="wiz-manual-date"><b>Pick a date</b><span>Opens the calendar</span></button>
        </div>`;
    }
    // Early start: step 2 is the rostered start (stored as the overtime's finish), step 3 the
    // actual start (stored as its start).
    if (w.step === 2 && early) {
      const q = 'Rostered start time?';
      if (w.manualStart) {
        return `${head(2, q)}
          <input type="time" class="big-time" data-wiz="finish" value="${esc(w.finish)}" aria-label="Rostered start">
          <p class="center muted small" style="margin-top:10px">Tap the time to change it, then Next. It will be added to your choices.</p>
          ${foot('<button class="btn primary huge" data-act="wiz-next">Next</button>')}`;
      }
      const times = [...new Set([...EARLY_STARTS, ...(state.settings.customEarly || [])])].sort();
      return `${head(2, q)}
        <div class="time-grid">
          ${times.map((t) => `<button class="choice" data-act="wiz-start" data-time="${t}"><b>${t12(t)}</b></button>`).join('')}
          <button class="choice manual wide" data-act="wiz-manual-start"><b>Manual</b><span>Enter a time</span></button>
        </div>`;
    }
    if (w.step === 3 && early) {
      const q = 'When did you actually start?';
      if (w.manualFinish) {
        return `${head(3, q)}
          <input type="time" class="big-time" data-wiz="start" value="${esc(w.start)}" aria-label="Actual start">
          <p class="center muted small" style="margin-top:10px">Tap the time to change it, then Next.</p>
          ${foot('<button class="btn primary huge" data-act="wiz-finish-typed">Next</button>')}`;
      }
      return `${head(3, q)}
        <div class="choices">
          ${[15, 30, 45, 60].map((min) => `<button class="choice row-choice" data-act="wiz-finish" data-time="${addMins(w.finish, -min)}"><b>${min} mins early</b><span>${t12(addMins(w.finish, -min))}</span></button>`).join('')}
          <button class="choice row-choice manual" data-act="wiz-manual-finish"><b>Manual</b><span>Enter a time</span></button>
        </div>`;
    }
    if (w.step === 2) {
      const q = teaching ? 'What time was teaching planned to start?' : 'Rostered finish time?';
      // Teaching times are always typed in; late finishes have quick choices with Manual as an option.
      if (w.manualStart || teaching) {
        return `${head(2, q)}
          <input type="time" class="big-time" data-wiz="start" value="${esc(w.start)}" aria-label="${teaching ? 'Teaching start' : 'Rostered finish'}">
          <p class="center muted small" style="margin-top:10px">${teaching ? 'Tap to enter the time, then Next.' : 'Tap the time to change it, then Next. It will be added to your choices.'}</p>
          ${foot('<button class="btn primary huge" data-act="wiz-next">Next</button>')}`;
      }
      const times = [...new Set([...BASE_STARTS, ...(state.settings.customStarts || [])])].sort();
      return `${head(2, q)}
        <div class="time-grid">
          ${times.map((t) => `<button class="choice" data-act="wiz-start" data-time="${t}"><b>${t12(t)}</b></button>`).join('')}
          <button class="choice manual wide" data-act="wiz-manual-start"><b>Manual</b><span>Enter a time</span></button>
        </div>`;
    }
    if (w.step === 3) {
      const q = teaching ? 'What time was teaching planned to finish?' : 'When did you actually finish?';
      if (w.manualFinish) {
        return `${head(3, q)}
          <input type="time" class="big-time" data-wiz="finish" value="${esc(w.finish)}" aria-label="${teaching ? 'Teaching finish' : 'Actual finish'}">
          <p class="center muted small" style="margin-top:10px">Tap the time to change it, then Next.</p>
          ${foot('<button class="btn primary huge" data-act="wiz-finish-typed">Next</button>')}`;
      }
      const opts = teaching
        ? [[30, '30 mins'], [60, '1 hour'], [120, '2 hours'], [180, '3 hours']]
        : [15, 30, 45, 60].map((min) => [min, `${min} mins late`]);
      return `${head(3, q)}
        <div class="choices">
          ${opts.map(([min, label]) => `<button class="choice row-choice" data-act="wiz-finish" data-time="${addMins(w.start, min)}"><b>${label}</b><span>${t12(addMins(w.start, min))}</span></button>`).join('')}
          <button class="choice row-choice manual" data-act="wiz-manual-finish"><b>Manual</b><span>Enter a time</span></button>
        </div>`;
    }
    if (w.step === 'tname') {
      if (w.otherTeaching) {
        return `${head('tname', 'Which teaching?')}
          <input class="big-input" data-wiz="teaching" value="${esc(w.teaching)}" maxlength="50" autocapitalize="words" autocomplete="off" placeholder="Type the teaching" aria-label="Which teaching">
          ${foot('<button class="btn primary huge" data-act="wiz-tname-next">Next</button>')}`;
      }
      return `${head('tname', 'Which teaching?')}
        <div class="choices">
          ${TEACHING_TYPES.map((x) => `<button class="choice row-choice" data-act="wiz-teach-pick" data-teaching="${esc(x)}"><b>${esc(x)}</b></button>`).join('')}
          <button class="choice row-choice manual" data-act="wiz-teach-other"><b>Other</b><span>Type it in</span></button>
        </div>`;
    }
    if (w.step === 'q-attend') {
      return `${head('q-attend', 'Could you attend any of the teaching?')}${yesNo('attend', 'Yes, some of it', 'No, none of it')}`;
    }
    if (w.step === 'segments') {
      const segs = w.segments || [];
      return `${head('segments', 'When were you working instead?')}
        <p class="muted small" style="margin:-8px 4px 12px">Teaching was ${t12(w.start)} to ${t12(w.finish)}. Only the time you were working is claimed.</p>
        <div class="seg-list">${segs.map(([s, f], i) => `<div class="seg-row">
            <input type="time" data-seg="${i}" data-end="0" value="${esc(s)}" min="${esc(w.start)}" max="${esc(w.finish)}" aria-label="Working from">
            <span>to</span>
            <input type="time" data-seg="${i}" data-end="1" value="${esc(f)}" min="${esc(w.start)}" max="${esc(w.finish)}" aria-label="Working until">
            ${segs.length > 1 ? `<button type="button" class="seg-del" data-act="seg-del" data-i="${i}" aria-label="Remove">✕</button>` : ''}
          </div>`).join('')}</div>
        ${segs.length < 4 ? '<button class="link" data-act="seg-add">+ Add another time</button>' : ''}
        ${foot('<button class="btn primary huge" data-act="seg-next">Next</button>')}`;
    }
    if (w.step === 4) {
      const picked = reasonsOf(w.reason);
      return `${head(4, teaching ? 'What were you doing clinically?' : 'Reason for overtime?')}
        <p class="muted small" style="margin:-8px 4px 10px">Tap all that apply.${teaching && !isGrampians() && !isAustin() ? ` The form lists teaching claims as reason ${otherNo()} (Other).` : ''}</p>
        <div class="choices">${Object.entries(reasons()).map(([n, r]) => `<button class="choice reason-choice ${picked.includes(n) ? 'on' : ''}" data-act="wiz-reason" data-reason="${n}" aria-pressed="${picked.includes(n)}">
          <b class="num">${picked.includes(n) ? '✓' : n}</b><span><b>${esc(r.short)}</b></span></button>`).join('')}</div>
        ${picked.includes(otherNo()) ? `<input class="big-input" data-wiz="details" value="${esc(w.details)}" maxlength="60" placeholder="Please specify “Other” (goes on the form)" aria-label="Please specify">` : ''}
        ${asksUrn() && picked.length ? `<input class="big-input urn" style="margin-top:10px" data-wiz="urn" value="${esc(w.urn)}" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Patient UR (optional)" aria-label="Patient UR number">
        <p class="muted small" style="margin:8px 4px 0">${isRmh() ? 'RMH asks for it with emergencies, transfers, admissions, discharges, clinics and theatre.' : 'Austin asks for patient details where they apply.'}</p>` : ''}
        ${picked.length ? foot(`<button class="btn primary huge" data-act="wiz-log">${teaching ? 'Log this teaching time' : `Log this day${picked.length > 1 ? ` · reasons ${picked.join(', ')}` : ''}`}</button>`) : ''}`;
    }
    // step 5: logged (a teaching log can create an overtime claim and a held "not provided" claim)
    const logged = (w.loggedIds || [w.loggedId]).map((id) => state.entries.find((x) => x.id === id)).filter(Boolean);
    const u = unsent(), t = sumOf(u);
    if (!logged.length) { wiz = newWiz(); return logView(); }
    const e = logged[0];
    const held = logged.every(isHeld);
    const box = (x) => {
      const m = minutesOf(x), p = payFor(x);
      const label = x.kind === 'unprovided'
        ? 'Teaching not provided · 100%'
        : `${isTeaching(x) ? 'Overtime now · ' : ''}${p.label}`;
      return `<div class="result ${isHeld(x) ? 'held' : ''}" style="margin:12px 0 0">
          <div><div class="hrs">${fmtMins(m)}</div><div class="split">${label}</div></div>
          <div class="amt">${hourlyRate() ? money(p.amount) : '—'}<small>${!hourlyRate() ? 'set your level in Settings' : isHeld(x) ? `from ${esc(fmtDay(holdUntil(x)))}` : 'expected pay, before tax'}</small></div>
        </div>`;
    };
    return `<div class="done">
        <div class="tick" aria-hidden="true">✓</div>
        <h2 class="wiz-q" style="text-align:center">${held ? 'Saved — check back in 4 weeks' : isTeaching(e) ? 'Teaching time logged' : 'Day logged'}</h2>
        <p class="center muted">${esc(fmtDay(e.date))} · ${t12(e.start)} to ${t12(e.finish)}${isTeaching(e) && e.teaching ? ` · ${esc(e.teaching)}` : ''}</p>
        ${logged.map(box).join('')}
        ${logged.some(isHeld) ? `<p class="note" style="margin:12px 0">On <b>${esc(fmtDay(holdUntil(logged.find(isHeld))))}</b> the app will ask if it was rescheduled. If not, the 100% claim goes on your next form.</p>` : '<div style="height:12px"></div>'}
        ${u.length > 1 || (held && u.length) ? `<p class="center small muted" style="margin-bottom:12px">${u.length} day${u.length === 1 ? '' : 's'} ready to send · ${fmtMins(t.mins)}${hourlyRate() ? ` · ${money(t.amount)}` : ''}</p>` : ''}
        <p class="center"><button class="link small" data-act="wiz-undo">Undo — remove this ${isTeaching(e) ? 'entry' : 'day'}</button></p>
        ${foot(held
          ? `${u.length ? '<button class="btn primary huge" data-act="send-all">Create &amp; send claim form</button>' : ''}
             <button class="btn ${u.length ? 'soft' : 'primary huge'}" data-act="wiz-more">Enter more overtime</button>
             <button class="btn outline" data-act="wiz-home">Done</button>`
          : `<button class="btn primary huge" data-act="send-all">Create &amp; send claim form</button>
             <button class="btn soft" data-act="wiz-more">Enter more overtime</button>`)}
      </div>`;
  }

  // Under "Create claim form": what will go on it.
  function waitingText(u) {
    const n = waitingOnCalls().length, s = (k) => (k === 1 ? '' : 's');
    if (!u.length && !n) return '';
    return `<span>From ${[u.length ? `${u.length} ${n ? 'overtime' : 'logged'} day${s(u.length)}` : '', n ? `${n} on-call${s(n)}` : ''].filter(Boolean).join(' and ')}</span>`;
  }

  // The on-call section (oncall/) keeps its periods and calls under its own key on this phone.
  function onCallNow() {
    try { return ((JSON.parse(localStorage.getItem('oncall-log-v1')) || {}).shifts || []).some((s) => !s.end || (new Date(s.end) > new Date() && new Date(s.start) <= new Date())); }
    catch { return false; }
  }

  // Action buttons pinned to the bottom of the screen, just above the tab bar.
  const foot = (html) => `<div class="wiz-foot">${html}</div>`;

  function soFar() {
    const w = wiz, bits = [], pos = STEP_POS[w.step] || 0;
    const teaching = isTeaching(w);
    if (teaching) bits.push(w.kind === 'cancelled' ? 'Teaching cancelled' : 'Missed teaching');
    if (teaching && w.rescheduled === false) bits.push('not rescheduled');
    if (w.step === 4 && w.kind === 'missed' && w.partial && (w.segments || []).length) {
      bits.push(`working ${w.segments.map(([s, f]) => `${t12(s)}–${t12(f)}`).join(', ')}`);
    }
    if (w.date) bits.push(fmtDay(w.date));
    if (w.kind === 'early') {
      bits.unshift('Early start');
      if (pos > 2 && w.finish) bits.push(`rostered ${t12(w.finish)}`);
      if (pos > 3 && w.start) bits.push(`started ${t12(w.start)}`);
      return bits.join(' · ');
    }
    if (pos > 2 && w.start) bits.push(teaching ? `from ${t12(w.start)}` : `rostered ${t12(w.start)}`);
    if (pos > 3 && w.finish) bits.push(teaching ? `to ${t12(w.finish)}` : `finished ${t12(w.finish)}`);
    if (w.step === 4 && teaching && w.teaching) bits.push(w.teaching);
    return bits.join(' · ');
  }

  const alreadyLogged = (date) => state.entries.some((e) => e.date === date);
  const scrollTop = () => { const v = $('#view'); if (v) v.scrollTop = 0; };
  // Steps are remembered so Back retraces whichever path was taken (late finish or teaching).
  function wizGo(step) {
    if (wiz.step !== step) wiz.hist.push(wiz.step);
    wiz.step = step; render(); scrollTop();
  }
  function wizFinish(time) {
    const early = wiz.kind === 'early';
    if (early) wiz.start = time; else wiz.finish = time;
    const m = minutesOf(wiz);
    if (!m || m > 16 * 60) { toast(`That ${early ? 'start' : 'finish'} time doesn’t look right — check it`); render(); return; }
    wiz.manualFinish = false;
    // New teaching times: any working periods entered earlier no longer apply.
    if (isTeaching(wiz)) { wiz.segments = null; wiz.partial = false; }
    wizGo(isTeaching(wiz) ? 'tname' : 4);
  }
  function wizNotEligible(why) { wiz.whyNot = why; wizGo('not-eligible'); }
  // Everyone chooses late finish or early start; teaching-time claims are offered to registrars only.
  const isRegistrar = () => String(state.settings.level || '').startsWith('reg');
  function startLog() {
    wiz = newWiz();
    wizGo('type');
  }
  // After "Which teaching?": missed teaching asks whether any of it was attended; the clinical
  // reason is asked only when there is clinical work to claim.
  function afterTeachingName() {
    if (wiz.kind === 'missed') wizGo('q-attend');
    else if (wiz.clinicalWork) wizGo(4);
    else wizLog();
  }
  // The parts of the teaching time spent working: the whole session, or the parts they entered.
  const workPeriods = () => (wiz.kind === 'missed' && wiz.partial ? wiz.segments : [[wiz.start, wiz.finish]]);
  function checkSegments() {
    const segs = wiz.segments || [];
    if (!segs.length) return 'Add when you were working';
    for (const [s, f] of segs) {
      if (!/^\d\d:\d\d$/.test(s || '') || !/^\d\d:\d\d$/.test(f || '')) return 'Enter both times for each part';
      if (f <= s) return 'Each part must finish after it starts';
      if (s < wiz.start || f > wiz.finish) return `Times must be within the teaching (${t12(wiz.start)} to ${t12(wiz.finish)})`;
    }
    const sorted = [...segs].sort((a, b) => a[0].localeCompare(b[0]));
    for (let i = 1; i < sorted.length; i++) if (sorted[i][0] < sorted[i - 1][1]) return 'The parts overlap — check the times';
    return '';
  }
  function wizLog() {
    const kind = KINDS[wiz.kind] && wiz.kind !== 'unprovided' ? wiz.kind : 'late';
    const teaching = isTeaching({ kind });
    const overtime = !teaching || wiz.clinicalWork;
    if (overtime) {
      if (!reasonsOf(wiz.reason).length) { toast('Choose a reason'); return; }
      if (hasOther(wiz.reason) && !wiz.details.trim()) { toast('Please specify “Other”'); $('[data-wiz=details]')?.focus(); return; }
    }
    // One claim per period worked (a whole session, or the parts of it entered for missed teaching).
    const periods = teaching ? workPeriods() : [[wiz.start, wiz.finish]];
    const made = [];
    for (const [start, finish] of periods) {
      const base = { date: wiz.date, start, finish, covid: 'No', sentAt: null };
      if (overtime) {
        const entry = { id: uid(), kind, ...base, reason: reasonsOf(wiz.reason).join(','), details: hasOther(wiz.reason) ? wiz.details.trim() : '' };
        if (teaching) entry.teaching = wiz.teaching.trim();
        if (asksUrn()) entry.urn = String(wiz.urn || '').trim().toUpperCase();
        made.push(entry);
      }
      // Teaching not rescheduled: a separate claim at the ordinary rate, held for 4 weeks.
      if (teaching && wiz.rescheduled === false) {
        made.push({ id: uid(), kind: 'unprovided', cause: kind, ...base, reason: '', details: '', teaching: wiz.teaching.trim(), confirmed: false });
      }
    }
    if (!made.length) { wizNotEligible('Teaching that was rescheduled, with no clinical work in its place, can’t be claimed.'); return; }
    state.entries.push(...made);
    if (kind === 'late') state.settings.lastStart = wiz.start;
    if (kind === 'early') state.settings.lastEarly = wiz.finish;
    save();
    wiz.loggedIds = made.map((x) => x.id);
    wiz.loggedId = made[0].id;
    wizGo(5);
  }

  // ---------- edit sheet fields ----------
  function entryFields(e) {
    return `
      <label class="ot-field"><span>Date</span><input type="date" name="date" value="${esc(e.date)}" required></label>
      <div class="ot-times">
        <label class="ot-field"><span>${isTeaching(e) ? 'Teaching start' : e.kind === 'early' ? 'Actual start' : 'Rostered finish'}</span><input type="time" name="start" value="${esc(e.start)}" required></label>
        <label class="ot-field"><span>${isTeaching(e) ? 'Teaching finish' : e.kind === 'early' ? 'Rostered start' : 'Actual finish'}</span><input type="time" name="finish" value="${esc(e.finish)}" required></label>
      </div>
      ${isTeaching(e) ? `<label class="ot-field"><span>${esc(KINDS[e.kind])} — which teaching?</span>
        <input name="teaching" value="${esc(e.teaching)}" maxlength="50" autocapitalize="words" autocomplete="off"></label>` : ''}
      <input type="hidden" name="kind" value="${esc(e.kind || 'late')}">
      <div class="result" id="result"></div>
      <div class="ot-field" ${e.kind === 'unprovided' ? 'hidden' : ''}><span>${isTeaching(e) ? 'Clinical work (tap all that apply)' : 'Reasons (tap all that apply)'}</span>
        <div class="reason-chips">${Object.entries(reasons()).map(([n, r]) => `<button type="button" class="chip ${reasonsOf(e.reason).includes(n) ? 'on' : ''}" data-act="edit-reason" data-reason="${n}">${n}. ${esc(r.short)}</button>`).join('')}</div>
        <input type="hidden" name="reason" value="${esc(reasonsOf(e.reason).join(','))}"></div>
      <input name="details" id="details-input" value="${esc(e.details)}" autocomplete="off" maxlength="60" placeholder="Please specify (for Other)" aria-label="Please specify">
      ${asksUrn() && e.kind !== 'unprovided' ? `<label class="ot-field"><span>Patient UR number (optional)</span><input name="urn" value="${esc(e.urn)}" inputmode="numeric" autocomplete="off" autocorrect="off" spellcheck="false"></label>` : ''}
      ${e.kind === 'unprovided' ? '' : `<label class="check"><input type="checkbox" name="ph" ${isPublicHoliday(e) ? 'checked' : ''}><span>Public holiday (paid at 250%)</span></label>`}
      <label class="ot-field" ${isCombined() ? 'hidden' : ''}><span>COVID related</span>
        <select name="covid"><option ${e.covid !== 'Yes' ? 'selected' : ''}>No</option><option ${e.covid === 'Yes' ? 'selected' : ''}>Yes</option></select></label>`;
  }

  // Keeps the live total, chip highlights and reason note in step with what has been entered.
  function refreshLog(form = $('#sheet-form')) {
    if (!form || !form.querySelector('#result')) return;
    const d = Object.fromEntries(new FormData(form).entries());
    const m = minutesOf(d);
    const r = form.querySelector('#result');
    if (!m || m > 16 * 60) {
      r.className = 'result none';
      r.innerHTML = `<div><div class="hrs">—</div><div class="split">${m ? 'Over 16 hours — check the times' : 'Enter both times'}</div></div>`;
    } else {
      const p = payFor({ ...d, ph: d.ph === 'on' }), rate = hourlyRate();
      const split = p.label;
      r.className = 'result';
      r.innerHTML = `<div><div class="hrs">${fmtMins(m)}</div><div class="split">${split}</div></div>
        <div class="amt">${rate ? money(p.amount) : '—'}<small>${rate ? 'before tax' : 'set your level'}</small></div>`;
    }
    form.querySelectorAll('.chip[data-target]').forEach((el) => el.classList.toggle('on', d[el.dataset.target] === el.dataset.value));
    form.querySelector('#details-input').hidden = !hasOther(d.reason);
  }

  function claimsView() {
    // Registrars choose which kind first; everyone else only has overtime.
    if (isRegistrar() && !route.overtime) {
      return `<div class="choices">
          <button class="choice home-choice main-choice" data-act="previous-overtime"><b>Overtime claims</b><span>View previous claims</span></button>
          <button class="choice home-choice main-choice" data-act="previous-oncall"><b>On-call claims</b><span>View previous claims</span></button>
        </div>`;
    }
    const now = payPeriod(isoDate(new Date()));
    const prev = payPeriod(isoDate(parseDate(now.start).getTime() - 864e5));
    const period = (title, p) => {
      const s = sumOf(state.entries.filter((e) => e.date >= p.start && e.date <= p.end));
      return `<div class="payline"><span><b>${title}</b><small>${periodText(p)} · ${s.count ? fmtMins(s.mins) : 'none logged'}</small></span><span>${hourlyRate() ? money(s.amount) : ''}</span></div>`;
    };
    const forms = sentForms();
    return `
      ${forms.length ? `<h2 class="section-title" style="margin-top:4px">Sent forms <span class="muted">· tap to view or save</span></h2>
        <div class="list">${forms.map((f, i) => {
          const s = sumOf(f.entries);
          const first = f.entries[0].date, last = f.entries[f.entries.length - 1].date;
          return `<button class="row" data-act="sent-form" data-i="${i}">
            <span class="body"><span class="line1">${first === last ? esc(fmtDay(first)) : `${esc(shortDate(first))} – ${esc(shortDate(last))}`}</span>
            <span class="line2">${f.entries.length} day${f.entries.length === 1 ? '' : 's'} · ${fmtMins(s.mins)} · sent ${esc(fmtDay(isoDate(f.sentAt)))}</span>
            <span class="pay-tag ${f.paidAt ? 'paid' : unpaidTooLong(f) ? 'overdue' : ''}">${f.paidAt ? '✓ Paid' : unpaidTooLong(f) ? 'Not paid yet?' : 'Awaiting payment'}</span></span>
            ${hourlyRate() ? `<span class="small" style="font-weight:600">${money(s.amount)}</span>` : ''}
            <span class="chev" aria-hidden="true">›</span></button>`;
        }).join('')}</div>` : '<div class="list"><div class="empty">No overtime claims sent yet.</div></div>'}
      <button class="btn soft" data-act="go-payslip">Check my payslip</button>
      <h2 class="section-title">Overtime earnings</h2>
      <section class="card">${period('This pay period', now)}${period('Last pay period', prev)}
        <p class="muted small" style="margin-top:8px">Estimates before tax.</p></section>`;
  }

  // Forms already sent (or saved and marked as claimed): the days marked at the same moment form one claim.
  function sentForms() {
    const groups = new Map();
    state.entries.filter((e) => e.sentAt).forEach((e) => {
      if (!groups.has(e.sentAt)) groups.set(e.sentAt, []);
      groups.get(e.sentAt).push(e);
    });
    return [...groups.entries()]
      .map(([sentAt, entries]) => ({ sentAt, entries: entries.sort(byWhen), paidAt: entries[0].paidAt || null }))
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  }
  // A sent form not marked as paid 3 weeks after sending should have been on a payslip by now.
  const PAY_CHECK_DAYS = 21;
  const unpaidTooLong = (f) => !f.paidAt && Date.now() - new Date(f.sentAt).getTime() > PAY_CHECK_DAYS * 864e5;
  const overdueUnpaid = () => sentForms().filter(unpaidTooLong);
  function unpaidNote() {
    const n = overdueUnpaid().length;
    return n ? `<button class="deadline late unpaid-note" data-act="go-payslip">${n} sent form${n === 1 ? ' hasn’t' : 's haven’t'} been marked as paid after 3 weeks — check your payslip ›</button>` : '';
  }
  // Each sent form with the hours and amounts to look for, split by rate as a payslip is.
  // The on-call section has the same page for recall claims.
  function payslipView() {
    const forms = sentForms(), u = unsent().length, rate = hourlyRate();
    const line = (label, detail, amount) => `<div class="payline"><span><b>${label}</b><small>${detail}</small></span><span>${money(amount)}</span></div>`;
    const lines = (entries) => {
      const mins = {};
      const add = (mult, m) => { if (m) mins[mult] = (mins[mult] || 0) + m; };
      entries.forEach((e) => {
        const m = minutesOf(e);
        if (e.kind === 'unprovided') add(1, m);
        else if (isPublicHoliday(e)) add(2.5, m);
        else if (isSunday(e)) add(2, m);
        else { const p = payOf(m); add(1.5, p.first); add(2, p.rest); }
      });
      return Object.keys(mins).map(Number).sort((a, b) => a - b).map((x) => line(
        x === 1 ? 'Teaching not provided (100%)' : `Overtime at ${x * 100}%${x === 2.5 ? ' (public holiday)' : ''}`, fmtMins(mins[x]), rate * x * mins[x] / 60)).join('');
    };
    return `<p class="muted" style="margin:0 4px 14px">Look for these amounts on your payslip, then mark each claim as paid.</p>
      ${u ? `<button class="btn soft" data-act="send-all" style="margin-bottom:16px">Create claim form · ${u} day${u === 1 ? '' : 's'} not sent</button>` : ''}
      ${forms.length ? forms.map((f) => {
        const late = unpaidTooLong(f);
        return `<section class="card">
          <p class="muted small">Sent ${esc(fmtDay(isoDate(f.sentAt)))}</p>
          <p style="font-weight:600;margin:2px 0">${f.entries.map((e) => esc(fmtDay(e.date))).join(' · ')}</p>
          ${rate ? `<div style="margin-top:8px">${lines(f.entries)}${line('Total', 'Estimate before tax', sumOf(f.entries).amount)}</div>`
            : '<p class="small muted" style="margin-top:8px">Add your level in Settings to see the amount to look for.</p>'}
          <div class="paid-box ${f.paidAt ? 'paid' : late ? 'overdue' : ''}">
            <span>${f.paidAt ? `✓ Paid · marked ${esc(fmtDay(isoDate(f.paidAt)))}` : late ? 'Not marked as paid after 3 weeks' : 'Waiting for payment'}</span>
            <button type="button" class="btn ${f.paidAt ? 'outline' : 'primary'}" data-act="payslip-paid" data-sent="${esc(f.sentAt)}">${f.paidAt ? 'Undo' : 'Mark as paid'}</button>
          </div>
          ${late ? '<p class="small muted" style="margin-top:8px">If it isn’t on your payslip, follow it up with whoever you sent the form to.</p>' : ''}
        </section>`;
      }).join('') : '<div class="list"><div class="empty">No claims sent yet. Once you mark a claim form as sent, it appears here so you can check it was paid.</div></div>'}`;
  }

  // A past form: rebuilt from its saved days, to view again or save as a PDF.
  async function openSentForm(f) {
    const unit = f.entries[0].sentUnit || '';
    const lateReason = f.entries[0].lateReason || '';
    openSheet('Sent form', `
      <p><b>${f.entries.length} day${f.entries.length === 1 ? '' : 's'}</b> · sent ${esc(fmtDay(isoDate(f.sentAt)))}${unit ? ` · ${esc(unit)}` : ''}</p>
      ${lateReason ? `<p class="muted small" style="margin-top:4px">Late submission reason: ${esc(lateReason)}</p>` : ''}
      <div class="paid-box ${f.paidAt ? 'paid' : unpaidTooLong(f) ? 'overdue' : ''}">
        <span>${f.paidAt ? `✓ Paid · marked ${esc(fmtDay(isoDate(f.paidAt)))}` : unpaidTooLong(f) ? 'Not marked as paid yet — check your payslip' : 'Waiting for payment'}</span>
        <button type="button" class="btn ${f.paidAt ? 'outline' : 'primary'}" data-act="toggle-paid" data-sent="${esc(f.sentAt)}">${f.paidAt ? 'Undo' : 'Mark as paid'}</button>
      </div>
      <div class="list" style="margin-top:12px">${f.entries.map((e) => entryRow(e)).join('')}</div>
      <div class="choices">
        <button type="button" class="choice home-choice" data-act="preview-claim" id="past-view" disabled><b>View form</b></button>
        <button type="button" class="choice home-choice save-later" data-act="save-past" disabled><b>Save / share PDF</b></button>
      </div>
      <p class="muted small center" style="margin-top:10px">Rebuilt from your saved days and current details.</p>`, null);
    const shifts = isCombined() ? onCallData().shifts.filter((s) => s.sentAt === f.sentAt) : [];
    const meta = claimMeta(f.entries, lateReason, shifts);
    pendingSend = { entries: f.entries, meta, file: null, view: 'past', unit, lateReason };
    try {
      const bytes = await (isCombined() ? buildCombinedPdf(f.entries, shifts, unit, isoDate(f.sentAt)) : buildPdf(f.entries, unit));
      if (!pendingSend || pendingSend.meta !== meta) return;
      pendingSend.file = new File([bytes], meta.filename, { type: 'application/pdf' });
      document.querySelectorAll('#past-view, [data-act=save-past]').forEach((b) => { b.disabled = false; });
    } catch (err) {
      console.error(err);
      toast('Could not build the form — check your signal and try again');
    }
  }

  // The on-call section's settings, kept under its own key, are edited here with everything else.
  const ONCALL_KEY = 'oncall-log-v1';
  function onCallData() {
    try { return { settings: {}, shifts: [], calls: [], ...JSON.parse(localStorage.getItem(ONCALL_KEY)) }; }
    catch { return { settings: {}, shifts: [], calls: [] }; }
  }
  function saveOnCallData(d) {
    try { localStorage.setItem(ONCALL_KEY, JSON.stringify(d)); } catch { toast('Could not save — phone storage is full'); }
  }
  function onCallSettings() {
    const st = onCallData().settings || {};
    const sel = (key, label, opts) => `<label class="field"><span>${label}</span>
      <select data-oncall="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(st[key] ?? opts[0][0]) === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    return `<h2 class="section-title">On call</h2>
      ${sel('include', 'Remote calls to put on the form', [['paid', 'Paid calls only (one per hour)'], ['all', 'All calls']])}
      ${sel('multiplier', 'Overtime rate for remote recall', [['1.5', 'Time and a half (1.5×)'], ['2', 'Double time (2×)']])}
      <label class="field"><span>Your own hourly rate for on call (optional, overrides level)</span>
        <input data-oncall="customRate" value="${esc(st.customRate)}" autocomplete="off" inputmode="decimal" placeholder="e.g. 63.33"></label>
      ${isCombined() ? '' : sel('cylinders', 'Car (for travel claims)', [['', 'Not set'], ['4', '4 cylinder'], ['6', '6 cylinder']])}
      ${sel('engine', 'Car engine size (for the km allowance)', [['small', 'Engine under 3800cc — $0.95/km'], ['large', 'Engine 3800cc and over — $1.16/km']])}
      ${isRmh() ? `<label class="field"><span>Are your on-call shifts in RosterOn?</span>
        <select data-setting="rosterOn"><option value="">Yes — leave them off the form</option><option value="no" ${state.settings.rosterOn === 'no' ? 'selected' : ''}>No — tick them on the form</option></select></label>` : ''}`;
  }

  function meView() {
    const st = state.settings;
    const f = (key, label, extra = '') => `<label class="field"><span>${label}</span>
      <input data-setting="${key}" value="${esc(st[key])}" autocomplete="off" ${extra}></label>`;
    return `<p class="muted small" style="margin:0 4px 14px">These details go on your claim form.</p>
      ${f('name', 'Full name', 'autocapitalize="words"')}
      ${f('employeeId', 'Employee number (optional)', 'inputmode="numeric"')}
      <h2 class="section-title">Pay</h2>
      <label class="field"><span>Level (top left corner of your payslip)</span>
        <select data-setting="level"><option value="">Choose…</option>${LEVELS.map(([id, name, , , code]) => `<option value="${id}" ${st.level === id ? 'selected' : ''}>${esc(name)} (${code})</option>`).join('')}</select></label>
      ${f('customRate', 'Your own hourly rate (optional, overrides level)', 'inputmode="decimal" placeholder="e.g. 63.33"')}
      <p class="muted small" style="margin:-6px 4px 0">Rates from the AMA Victoria Doctors in Training Agreement 2022–2026 (as at ${RATES_FROM}) plus the 6% MOU increase. Each day: first 2 hours at 150%, then 200%.</p>
      ${isRegistrar() ? onCallSettings() : ''}
      <h2 class="section-title">Email</h2>
      ${f('emailTo', 'Send claims to', `type="email" inputmode="email" autocapitalize="off" placeholder="${usualTo() || 'Where your claims go'}"`)}
      <h2 class="section-title">Signature</h2>
      <div class="card center">
        ${st.signature ? `<img class="sigpreview" src="${esc(st.signature)}" alt="Your signature">
        <div class="btn-row" style="margin-top:12px"><button class="btn soft" data-act="draw-signature">Redo</button><button class="btn danger" data-act="remove-signature">Remove</button></div>`
        : `<p class="small muted" style="margin-bottom:12px">Without one, your typed name goes in the signature box.</p>
        <button class="btn soft" data-act="draw-signature">Add my signature</button>`}
      </div>
      ${Hospitals.card()}
      <h2 class="section-title">Share with a colleague</h2>
      <div class="card center">
        <div class="qr">${qrSvg(APP_URL)}</div>
        <p class="small muted" style="margin:10px 0 12px">They scan this with their iPhone camera, or you send them the link.</p>
        <button class="btn soft" data-act="share-app">Send the link</button>
      </div>
      ${window.CONTACT.feedbackCard()}
      <h2 class="section-title">Backup</h2>
      <div class="card">
        <p class="small muted" style="margin-bottom:12px">${isRegistrar() || asksUrn() ? 'One file covers overtime and on call, including patient URNs, so keep it somewhere safe. Patient URNs and initials are cleared from this phone 4 weeks after you send the claim. ' : ''}${firstHospital() ? `It covers ${Hospitals.short(Hospitals.current())} only: change hospital to back up the other one. ` : ''}Your name, signature and claim details are stored only on this phone.</p>
        <button class="btn soft" data-act="backup">Save a backup file</button>
        <button class="btn outline" data-act="restore">Restore from a backup file</button>
        <input type="file" id="restore-file" accept="application/json,.json" hidden>
      </div>
      <button class="btn danger" data-act="wipe">Erase all data on this phone</button>
      <p class="muted small center" style="margin-top:18px">${window.Hospitals.DISCLAIMER}</p>`;
  }

  // ---------- first-run setup ----------
  // The hospitals, and switching between them, are in hospital.js.
  const Hospitals = window.Hospitals, WORKPLACES = Hospitals.LIST;
  const SUGGEST_EMAIL = window.CONTACT.email;
  // Asking for a hospital that isn't set up yet: a few questions, then an email with the answers written out.
  // The answers are kept in settings.addHospital, so coming back from the email app returns to the same step.
  const longDay = (s) => parseDate(s).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  // The address is left out on purpose: people copy it in the step before and paste it into "To".
  const addHospitalLink = (a) => `mailto:?subject=${encodeURIComponent(`Vic Claims app – add ${a.hospital}`)}`
    + `&body=${encodeURIComponent(`Hi,\n\nPlease add my hospital to the Vic Claims app. I've attached a blank PDF of our on-call (recall) form and our overtime form, or just the one if that's all we have.\n\nHospital: ${a.hospital}\nClaims are emailed to: ${a.claimsTo || 'not sure'}\nLast paid: ${a.lastPaid ? longDay(a.lastPaid) : 'not sure'}\nPay cycle: ${a.from ? `${longDay(a.from)} to ${longDay(a.to)}` : 'not sure'}\n\nThanks`)}`;
  function addHospitalView(a) {
    const head = (q) => `<div class="wiz-head"><button class="link" data-act="ah-back">‹ Back</button>
      <div class="dots" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= a.step ? 'on' : ''}"></i>`).join('')}</div></div><h2>${q}</h2>`;
    // Only the hospital is needed; every question after it can be skipped.
    const next = '<button class="btn primary huge" data-act="ah-next">Continue</button><button class="btn outline" data-act="ah-skip">Not sure – skip</button>';
    if (a.step === 1) {
      const row = (name, label = name) => `<button class="row" data-act="ah-pick" data-hospital="${esc(name)}">
        <span class="body"><span class="line1">${esc(label)}</span></span><span class="chev" aria-hidden="true">${name && a.hospital === name ? '✓' : '›'}</span></button>`;
      return `<div class="welcome">${head('Which hospital do you work at?')}
        <p class="muted">Scroll to find yours, then tap it.</p>
        <div class="list">${Hospitals.PENDING.map((n) => row(n)).join('')}${row('', 'My hospital isn’t listed')}</div></div>`;
    }
    if (a.step === 2) {
      return `<div class="welcome">${head('What email address do you usually send your claims to?')}
        <label class="field"><span>Claims email address</span>
          <input id="ah-to" type="email" inputmode="email" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(a.claimsTo)}"></label>${next}</div>`;
    }
    if (a.step === 3) {
      return `<div class="welcome">${head('When were you last paid?')}
        <label class="field"><span>Date of your last pay</span>
          <input id="ah-paid" type="date" max="${isoDate(new Date())}" value="${esc(a.lastPaid)}"></label>${next}</div>`;
    }
    if (a.step === 4) {
      return `<div class="welcome">${head('When does a pay cycle start and end?')}
        <p class="muted">Any recent pay cycle is fine. It’s usually shown on your payslip.</p>
        <label class="field"><span>First day of the pay cycle</span><input id="ah-from" type="date" value="${esc(a.from)}"></label>
        <label class="field"><span>Last day of the pay cycle</span><input id="ah-until" type="date" value="${esc(a.to)}"></label>
        ${next}</div>`;
    }
    return `<div class="welcome">${head('Send it by email')}
      <p class="muted">Your answers are already written in the email.</p>
      <ol class="send-steps">
        <li class="addr-step"><span class="n">1</span><div><b>Copy this address</b></div><button class="btn soft" data-act="ah-copy">Copy</button>
          <span class="addr">${esc(SUGGEST_EMAIL)}</span></li>
        <li><span class="n">2</span><div><b>Open your email</b></div><a class="btn soft" data-act="ah-open" href="${esc(addHospitalLink(a))}" style="text-decoration:none">Open</a></li>
        <li><span class="n">3</span><div><b>Paste the address into “To”</b></div></li>
        <li><span class="n">4</span><div><b>Attach your blank forms as PDFs</b>
          <small style="white-space:normal">Your <b>on-call (recall) form</b> and your <b>overtime form</b>. They’re often separate. If you only have one, that’s fine.</small></div></li>
        <li><span class="n">5</span><div><b>Send</b></div></li>
      </ol>
      <p class="note" style="margin-bottom:16px">⚠️ <b>Don’t forget to attach your forms.</b> Your hospital can’t be added without at least one.</p>
      <button class="btn outline" data-act="ah-done">Done</button></div>`;
  }

  // Setting up a second hospital: the first one is put away, and the hospital is already chosen.
  // With more than two, Cancel goes back to the one they came from.
  const firstHospital = () => [state.settings.cameFrom, ...Hospitals.others()].find((id) => id && Hospitals.saved(id));
  let welcomeStep = !state.settings.onboarded && firstHospital() ? 1 : 0;
  function welcomeView() {
    const st = state.settings;
    const first = firstHospital();
    const dots = `<div class="dots" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<i class="${i === welcomeStep ? 'on' : ''}"></i>`).join('')}</div>`;
    const back = welcomeStep ? '<button class="link" data-act="welcome-back">‹ Back</button>' : '';
    if (welcomeStep === 0 && st.addHospital) return addHospitalView(st.addHospital);
    if (welcomeStep === 0) {
      return `<div class="welcome">
        <img src="icons/vic-claims-180.png" alt="" class="welcome-icon">
        <h2>Vic Claims</h2>
        <p class="muted">This app aims to make claiming overtime and on call as quick and easy as possible.</p>
        ${dots}
        <h3 class="welcome-q">Where do you work?</h3>
        <div class="choices">${WORKPLACES.map(([id, name]) => `<button class="choice" data-act="pick-workplace" data-workplace="${id}"><b>${esc(name)}</b>${st.workplace === id ? '<span>✓</span>' : ''}</button>`).join('')}</div>
        <h3 class="welcome-q" style="margin-top:28px">Work somewhere else?</h3>
        <div class="choices"><button class="choice add-mine" data-act="add-hospital"><b>Add my hospital</b></button></div>
      </div>`;
    }
    if (welcomeStep === 1) {
      return `<div class="welcome">
        <h2>Your name</h2>
        ${first ? `<p class="muted">Setting up ${Hospitals.short(st.workplace)}.</p>` : ''}
        ${dots}
        <label class="field"><span>Your full name</span>
          <input data-setting="name" value="${esc(st.name)}" autocomplete="name" autocapitalize="words"></label>
        <label class="field"><span>${first ? `${Hospitals.short(st.workplace)} employee number (optional)` : 'Employee number (optional)'}</span>
          <input data-setting="employeeId" value="${esc(st.employeeId)}" inputmode="numeric" autocomplete="off" placeholder="Skip if you don’t have it handy"></label>
        <p class="muted small" style="margin:-6px 4px 16px">You’ll find it on your payslip. You can add it later in Settings.</p>
        <button class="btn primary huge" data-act="welcome-next">Continue</button>
        ${first ? `<button class="link" data-act="hospital-switch" data-to="${first}">Cancel and go back to ${Hospitals.short(first)}</button>` : back}
      </div>`;
    }
    if (welcomeStep === 2) {
      return `<div class="welcome">
        <h2>Your level</h2>
        <p class="muted">This can be found on your payslip in the top left corner.</p>
        ${dots}
        <div class="list">${LEVELS.map(([id, name, , , code]) => `<button class="row" data-act="pick-level" data-level="${id}">
          <span class="body"><span class="line1">${esc(name)}</span><span class="line2">${code}</span></span>
          <span class="chev" aria-hidden="true">${st.level === id ? '✓' : '›'}</span></button>`).join('')}</div>
        <button class="btn outline" data-act="welcome-next">Skip for now</button>
        ${back}
      </div>`;
    }
    if (welcomeStep === 3) {
      return `<div class="welcome">
        <h2>Your signature</h2>
        <p class="muted">Draw your signature with your finger. This will be automatically added to your ${{ monash: 'recall', grampians: 'claim', rmh: 'claim', austin: 'claim' }[st.workplace] || 'overtime'} form.</p>
        ${dots}
        <canvas id="sigpad" class="sigpad"></canvas>
        <button class="btn outline" data-act="clear-pad" style="margin-top:10px">Clear</button>
        <button class="btn primary huge" data-act="welcome-finish">Save signature</button>
        <button class="btn outline" data-act="welcome-skip-sign">${st.signature ? 'Keep my saved signature' : 'Skip for now'}</button>
        ${back}
      </div>`;
    }
    return `<div class="welcome done">
      <div class="tick" aria-hidden="true">✓</div>
      <h2 class="center" style="margin-bottom:24px">Setup complete</h2>
      <button class="btn primary huge" data-act="welcome-done">Get started</button>
    </div>`;
  }
  function finishWelcome() {
    // Someone setting up after 1 Feb has just chosen their level, so skip this year's welcome.
    state.settings.onboarded = true; state.settings.yearGreeted = clinicalYear(); save();
    if (window.Usage) window.Usage.registered();
    route = { tab: 'log' }; wiz = null; render(); scrollTop();
  }
  // Someone who already uses On-Call Log in this browser gets their details filled in for them.
  function borrowOnCallDetails() {
    if (state.settings.onboarded || state.settings.name) return;
    try {
      const o = JSON.parse(localStorage.getItem('oncall-log-v1'));
      const s = o && o.settings;
      if (!s) return;
      if (s.department && !state.settings.lastUnit) state.settings.lastUnit = s.department;
      ['name', 'employeeId', 'signature'].forEach((k) => { if (s[k] && !state.settings[k]) state.settings[k] = s[k]; });
      if (s.year && !state.settings.level) state.settings.level = 'reg' + s.year;
      if (parseFloat(s.customRate) > 0 && !state.settings.customRate) state.settings.customRate = s.customRate;
    } catch { /* nothing to borrow */ }
  }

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
      drawn: false,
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

  // ---------- bottom sheet ----------
  let sheetSubmit = null;
  function openSheet(title, html, onSubmit, saveLabel = 'Save') {
    $('#sheet-title').textContent = title;
    $('#sheet-body').innerHTML = html;
    $('#sheet-save').textContent = saveLabel;
    // Keep the header's space when there is no Save button, so the title stays centred.
    $('#sheet-save').style.visibility = onSubmit ? '' : 'hidden';
    sheetSubmit = onSubmit;
    const dlg = $('#sheet');
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    $('#sheet-body').scrollTop = 0;
  }
  function closeSheet() {
    const dlg = $('#sheet');
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
    sheetSubmit = null; pendingSend = null;
    if (claimFromOnCall) location.href = 'oncall/';
  }
  $('#sheet-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!sheetSubmit) return;
    const data = Object.fromEntries(new FormData(e.target).entries());
    if (sheetSubmit(data) !== false) { closeSheet(); render(); }
  });
  $('#sheet').addEventListener('cancel', () => { sheetSubmit = null; pendingSend = null; if (claimFromOnCall) location.href = 'oncall/'; });

  function editSheet(entry) {
    openSheet('Edit overtime', `<div class="ot">${entryFields(entry)}
        ${entry.sentAt ? `<button type="button" class="btn outline" data-act="unsend" data-id="${esc(entry.id)}">Mark as not sent</button>` : ''}
        <button type="button" class="btn danger" data-act="delete" data-id="${esc(entry.id)}">Delete</button></div>`, (d) => {
      const err = validate(d);
      if (err) { toast(err); return false; }
      Object.assign(entry, clean(d), { covid: d.covid === 'Yes' ? 'Yes' : 'No' });
      save(); toast('Updated');
    });
    refreshLog($('#sheet-form'));
  }

  function validate(d) {
    if (!d.date) return 'Choose the date';
    if (!d.start || !d.finish) return 'Enter both times';
    if (!minutesOf(d)) return 'Check the times';
    if (minutesOf(d) > 16 * 60) return 'That is over 16 hours — check the times';
    if (d.kind !== 'unprovided' && !reasonsOf(d.reason).length) return 'Choose at least one reason';
    if (hasOther(d.reason) && !String(d.details || '').trim()) return 'Please specify the reason for “Other”';
    if ('teaching' in d && !String(d.teaching || '').trim()) return 'Enter which teaching';
    return '';
  }
  const clean = (d) => ({ date: d.date, start: d.start, finish: d.finish, reason: reasonsOf(d.reason).join(','),
    details: hasOther(d.reason) ? String(d.details || '').trim() : '',
    ...('urn' in d ? { urn: String(d.urn || '').trim().toUpperCase() } : {}),
    ...('teaching' in d ? { teaching: String(d.teaching || '').trim() } : {}),
    // Only store a public holiday choice when it differs from the calendar, so the list stays in charge.
    ...(d.kind !== 'unprovided' ? { ph: (d.ph === 'on') === PUBLIC_HOLIDAYS.has(d.date) ? undefined : d.ph === 'on' } : {}) });

  // ---------- the claim form ----------
  let templateBytes = null;
  async function template() {
    if (!templateBytes) {
      const res = await fetch(formUrl());
      if (!res.ok) throw new Error('form');
      templateBytes = await res.arrayBuffer();
    }
    return templateBytes;
  }

  // Fills the Alfred Health form (6 rows per page) and returns the finished PDF bytes.
  async function buildPdf(entries, unit = '') {
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const st = state.settings;
    const sorted = [...entries].sort(byWhen);
    const out = await PDFDocument.create();
    out.setTitle('Unrostered Overtime Claim Form');
    for (let i = 0; i < sorted.length; i += ROWS_PER_FORM) {
      const doc = await PDFDocument.load(await template());
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const form = doc.getForm();
      // The form's fields carry no font of their own, so give each one Helvetica at the size we want.
      const sized = (f, size) => f.acroField.setDefaultAppearance(`/Helv ${size} Tf 0 g`);
      const text = (name, value, size = 10) => {
        const f = form.getTextField(name);
        sized(f, size);
        f.setText(String(value || ''));
      };
      const pick = (name, value) => {
        const f = form.getDropdown(name);
        sized(f, 11);
        // Several reasons ("1, 2") are not one of the form's options, so add that combination first.
        if (!f.getOptions().includes(value)) f.addOptions([value]);
        f.select(value);
      };
      const chunk = sorted.slice(i, i + ROWS_PER_FORM);
      const unused = [];
      for (let r = 1; r <= ROWS_PER_FORM; r++) {
        const e = chunk[r - 1];
        if (e) {
          text(`DateRow${r}`, ddmm(e.date), 11);
          // Teaching claims always go in as reason 6 (Other), explained in the "Please specify" box.
          pick(`Dropdown${r}`, isTeaching(e) ? '6' : (reasonText(e.reason) || '1'));
          text(`Patient UR NumberRow${r}`, ({ early: 'Early start', cancelled: 'Teaching cancelled', missed: 'Missed teaching', unprovided: 'Teaching not provided' })[e.kind] || '', 8);
          text(`Start timeRow${r}`, e.start, 11);
          text(`Finish timeRow${r}`, e.finish, 11);
          pick(`Dropdown${r + 6}`, e.covid === 'Yes' ? 'Yes' : 'No');
        } else {
          unused.push(`Dropdown${r}`, `Dropdown${r + 6}`);
        }
      }
      const clinical = (e) => reasonsOf(e.reason).map((n) => (n === otherNo() && e.details ? e.details : reasons()[n].short.toLowerCase())).join(', ');
      const other = chunk.map((e) => {
        if (e.kind === 'unprovided') return `${ddmm(e.date)}: ${e.teaching || 'Teaching'} – ${e.cause === 'missed' ? 'missed' : 'cancelled'}, not rescheduled within 4 weeks; teaching time at ordinary rate`;
        if (e.kind === 'cancelled') return `${ddmm(e.date)}: ${e.teaching || 'Teaching'} – teaching cancelled; clinical work instead (${clinical(e)})`;
        if (e.kind === 'missed') return `${ddmm(e.date)}: ${e.teaching || 'Teaching'} – missed due to clinical load (${clinical(e)})`;
        return hasOther(e.reason) && e.details ? `${ddmm(e.date)}: ${e.details}` : '';
      }).filter(Boolean);
      // One entry per line; the box holds about three lines at 8pt, more when smaller.
      const OTHER_FIELD = 'Other must be authorised as per the JMS unrostered overtime guideline Please specify';
      form.getTextField(OTHER_FIELD).enableMultiline();
      // The box is about 28pt tall: shrink the text so every line fits.
      text(OTHER_FIELD, other.join('\n'), other.length <= 3 ? 8 : Math.max(4, Math.floor(28 / (other.length * 1.2) * 10) / 10));
      text('Name', st.name, 11);
      text('Employee1', st.employeeId, 11);
      text('Department', unit || [...new Set(chunk.map(unitOf).filter(Boolean))].join(', '), 11);
      const page = doc.getPage(0);
      if (st.signature) {
        text('Employee2', '');
        try {
          const img = await doc.embedPng(st.signature);
          const box = { x: 348, y: 102, w: 205, h: 24 };
          const k = Math.min(box.w / img.width, box.h / img.height);
          page.drawImage(img, { x: box.x + 2, y: box.y + (box.h - img.height * k) / 2, width: img.width * k, height: img.height * k });
        } catch { text('Employee2', st.name, 11); }
      } else {
        text('Employee2', st.name, 11);
      }
      form.updateFieldAppearances(font);
      // Unused rows: drop the "*please select*" boxes so the row prints blank.
      unused.forEach((name) => form.removeField(form.getDropdown(name)));
      form.flatten();
      const [copy] = await out.copyPages(doc, [0]);
      out.addPage(copy);
    }
    return out.save();
  }

  // Gmail on iPhone squashes shared text into one paragraph and uses the file name as the subject,
  // so the message is written as sentences that read well either way, and the file is named like a subject.
  function claimMeta(entries, lateReason = '', shifts = []) {
    const st = state.settings;
    const sorted = [...entries].sort(byWhen);
    const days = claimDays(sorted, shifts, (e) => e.date);
    const first = days[0], last = days[days.length - 1];
    const range = first === last ? ddmm(first) : `${ddmm(first)}–${ddmm(last)}`;
    const t = sumOf(sorted);
    const who = (st.name || '').trim();
    const shortDay = (d) => parseDate(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
    const dates = first === last ? shortDay(first) : `${shortDay(first)} to ${shortDay(last)}`;
    const parts = [entries.length ? 'overtime' : '', callsOf(shifts).length ? 'recall' : '', shifts.length ? 'on-call' : ''].filter(Boolean);
    const kind = isAustin() ? parts.join(', ').replace(/, ([^,]*)$/, ' and $1') : !shifts.length ? 'overtime' : entries.length ? 'overtime and recall' : 'recall';
    const subject = `${isCombined() ? kind[0].toUpperCase() + kind.slice(1) : 'Unrostered overtime'} claim – ${who || 'Doctor'} – ${dates}`;
    // Gmail on iPhone joins these lines into one: "Hello MWU - please see the attached overtime form, Many thanks, Name"
    // Gmail joins the lines: "Hello MWU - please see the attached overtime form. Reason for late submission: … Many thanks, Name"
    const extra = isCombined() ? [isGrampians() ? travelText(shifts) : '', lateReason ? `Reason for late submission: ${lateReason.replace(/[.\s]+$/, '')}.` : ''].filter(Boolean).join('\n\n') : '';
    const body = isCombined()
      ? `Hello - please see the attached ${kind} claim form${isAustin() && parts.length > 1 ? 's' : ''}${extra ? `.\n\n${extra}\n\n` : ',\n\n'}Many thanks,\n${who}` : lateReason
      ? `Hello MWU - please see the attached overtime form.\n\nReason for late submission: ${lateReason.replace(/[.\s]+$/, '')}.\n\nMany thanks,\n${who}`
      : `Hello MWU - please see the attached overtime form,\n\nMany thanks,\n${who}`;
    const filename = `${subject.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;
    return { subject, body, filename, range, total: t };
  }

  // ---------- sending ----------
  let pendingSend = null;
  // Austin has no set address: each person types theirs in the first time.
  const usualTo = () => (isRmh() ? window.Rmh.PAY_TO : isAustin() ? '' : isGrampians() ? GRAMPIANS_TO : DEFAULT_TO);
  const several = () => /[,;]/.test(recipient()); // more than one address
  const recipient = () => (state.settings.emailTo || '').trim() || usualTo();

  // ---------- Grampians Health and Royal Melbourne: one claim for overtime and on call ----------
  const waitingOnCalls = () => {
    if (!isCombined() || !isRegistrar()) return [];
    const d = onCallData();
    return d.shifts.filter((s) => s.end && new Date(s.end) <= new Date() && !s.sentAt && (ticksOnCall() || d.calls.some((c) => c.shiftId === s.id)));
  };
  // RMH: on-calls that aren't in RosterOn are ticked on the form, one day for each 24 hours or part of them.
  // Austin: every on-call has its own row on the on-call form.
  const ticksOnCall = () => isAustin() || (isRmh() && state.settings.rosterOn === 'no');
  function onCallDays(shifts) {
    if (isAustin()) return shifts.map((s) => ({ date: isoDate(s.start), hours: (new Date(s.end) - new Date(s.start)) / 36e5 }));
    const days = new Map();
    if (ticksOnCall()) shifts.forEach((s) => {
      const end = new Date(s.end).getTime();
      for (let a = new Date(s.start).getTime(); a < end; a += 864e5) { const d = isoDate(a); days.set(d, (days.get(d) || 0) + Math.min(864e5, end - a) / 36e5); }
    });
    return [...days].map(([date, hours]) => ({ date, hours }));
  }
  // Every date a claim touches, first to last.
  const claimDays = (entries, shifts, of = claimDate) => [...entries.map(of), ...callsOf(shifts).map((c) => isoDate(c.time)), ...onCallDays(shifts).map((d) => d.date)].sort();
  // The calls that go on the form: recalls and paid phone calls, or every call if that's chosen in Settings.
  function callsOf(shifts) {
    const d = onCallData(), ids = new Set(shifts.map((s) => s.id)), paid = Hospitals.paidInfo(d.calls);
    return d.calls.filter((c) => ids.has(c.shiftId) && (c.type === 'recall' || d.settings.include === 'all' || paid.get(c.id).paid));
  }
  // The distance driven for each recall: in the email for Grampians (no box on its form), in the Comments box for RMH.
  function travelText(shifts) {
    const trips = callsOf(shifts).filter((c) => c.type === 'recall' && (Number(c.kmTo) || Number(c.kmFrom))).sort((a, b) => a.time.localeCompare(b.time))
      .map((c) => `${new Date(c.time).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })} – ${[Number(c.kmTo) ? `${c.kmTo} km there` : '', Number(c.kmFrom) ? `${c.kmFrom} km back` : ''].filter(Boolean).join(' and ')}`);
    return trips.length ? `Travel for physical recall${trips.length === 1 ? '' : 's'}: ${trips.join('; ')}.` : '';
  }
  function grampiansRow(e) {
    const why = reasonNames(e), t = e.teaching || 'Teaching';
    const what = e.kind === 'unprovided' ? `${t}: ${e.cause === 'missed' ? 'missed' : 'cancelled'}, not rescheduled within 4 weeks; teaching time at ordinary rate`
      : e.kind === 'cancelled' ? `${t}: teaching cancelled; clinical work instead (${why})`
        : e.kind === 'missed' ? `${t}: missed due to clinical load (${why})` : `${e.kind === 'early' ? 'Early start: ' : ''}${why}`;
    return { at: e.date + e.start, period: claimDate(e), date: e.date, urn: '', what, start: e.start, end: e.finish, tick: 'ot' };
  }
  function buildRmhPdf(entries, shifts, department, submitted) {
    const sheets = new Map(), short = (d) => ddmm(d);
    const sheet = (date) => {
      const p = payPeriod(date);
      if (!sheets.has(p.end)) sheets.set(p.end, { periodEnd: p.end, start: p.start, ot: [], recalls: [], onCall: [], trips: [] });
      return sheets.get(p.end);
    };
    [...entries].sort(byWhen).forEach((e) => {
      const t = e.teaching || 'Teaching', why = reasonNames(e);
      const what = e.kind === 'unprovided' ? `${t} ${e.cause === 'missed' ? 'missed' : 'cancelled'}, not rescheduled in 4 weeks; ordinary rate`
        : e.kind === 'cancelled' ? `${t} cancelled; clinical work (${why})` : e.kind === 'missed' ? `${t} missed, clinical load (${why})`
          : [e.kind === 'early' ? 'Early start' : '', e.details || ''].filter(Boolean).join(': ');
      sheet(claimDate(e)).ot.push({ date: short(e.date), start: e.start, end: e.finish, mins: minutesOf(e), code: isTeaching(e) ? otherNo() : reasonText(e.reason),
        text: [(e.urn || '').trim(), what].filter(Boolean).join(' – ') });
    });
    callsOf(shifts).sort((a, b) => a.time.localeCompare(b.time)).forEach((c) => {
      const mins = Number(c.duration) || 0, date = isoDate(c.time), s = sheet(date);
      s.recalls.push({ date: short(date), start: hhmm(c.time), end: mins ? hhmm(new Date(c.time).getTime() + mins * 60000) : '', mins,
        text: [(c.urn || '').trim(), (c.reason || '').trim()].filter(Boolean).join(' – '), code: window.Rmh.recallCode(c), type: c.type === 'recall' ? 'HR' : 'RR' });
      const km = [Number(c.kmTo) ? `${c.kmTo} km there` : '', Number(c.kmFrom) ? `${c.kmFrom} km back` : ''].filter(Boolean).join(', ');
      if (c.type === 'recall' && km) s.trips.push(`${short(date)}: ${km}`);
    });
    onCallDays(shifts).forEach(({ date, hours }) => {
      const s = sheet(date), n = Math.round((parseDate(date) - parseDate(s.start)) / 864e5);
      s.onCall.push({ week: n < 7 ? 0 : 1, day: parseDate(date).getDay(), hours });
    });
    const sorted = [...sheets.values()].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    sorted.forEach((s) => { s.comments = s.trips.length ? `Travel for hospital recall (own car): ${s.trips.join('; ')}` : ''; });
    return template().then((bytes) => window.Rmh.buildPdf(bytes, sorted, state.settings, department, submitted));
  }
  async function buildAustinPdf(entries, shifts, unit, submitted) {
    const sheets = new Map(), st = state.settings;
    const sheet = (date) => {
      const { end } = payPeriod(date);
      if (!sheets.has(end)) sheets.set(end, { periodEnd: end, rows: [], onCall: [], trips: [] });
      return sheets.get(end);
    };
    [...entries.map((e) => { const r = grampiansRow(e); return { ...r, type: 'O', urn: (e.urn || '').trim(), mins: minutesOf(e) }; }), ...callsOf(shifts).map((c) => {
      const mins = Number(c.duration) || 0, recall = c.type === 'recall', date = isoDate(c.time);
      const km = recall ? [Number(c.kmTo) ? `${c.kmTo} km there` : '', Number(c.kmFrom) ? `${c.kmFrom} km back` : ''].filter(Boolean).join(', ') : '';
      return { at: date + hhmm(c.time), period: date, date, urn: (c.urn || '').trim(), what: (c.reason || '').trim() || (recall ? 'Return to hospital' : 'Phone advice'), km,
        start: hhmm(c.time), end: mins ? hhmm(new Date(c.time).getTime() + mins * 60000) : '', mins, type: recall ? 'R' : 'T' };
    })].sort((a, b) => a.at.localeCompare(b.at)).forEach((r) => {
      const s = sheet(r.period);
      s.rows.push({ ...r, date: ddmm(r.date), what: [r.what, r.urn ? `UR ${r.urn}` : ''].filter(Boolean).join(' – ') });
      if (r.km) s.trips.push(`${ddmm(r.date)}: ${r.km}`);
    });
    const at = (t) => ({ date: ddmm(isoDate(t)), day: new Date(t).toLocaleDateString('en-AU', { weekday: 'long' }), time: hhmm(t) });
    [...shifts].sort((a, b) => a.start.localeCompare(b.start)).forEach((s) => sheet(isoDate(s.start)).onCall.push({ from: at(s.start), to: at(s.end), mins: Math.round((new Date(s.end) - new Date(s.start)) / 60000) }));
    const sorted = [...sheets.values()].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    sorted.forEach((s) => { s.comments = s.trips.length ? `Travel for recall (own car): ${s.trips.join('; ')}` : ''; });
    const forms = await Promise.all(window.Austin.FORMS.map(async (u) => { const res = await fetch(u); if (!res.ok) throw new Error('form'); return res.arrayBuffer(); }));
    const lv = level(st.level);
    return window.Austin.buildPdf(forms, sorted, st, { unit, costCentre: st.costCentre || '', classification: lv ? `${lv[1]} (${lv[4]})` : '' }, submitted);
  }
  function buildCombinedPdf(entries, shifts, unit, submitted) {
    if (isAustin()) return buildAustinPdf(entries, shifts, unit, submitted);
    if (isRmh()) return buildRmhPdf(entries, shifts, unit, submitted);
    const rows = [...entries.map(grampiansRow), ...callsOf(shifts).map((c) => {
      const mins = Number(c.duration) || 0, recall = c.type === 'recall', date = isoDate(c.time);
      return { at: date + hhmm(c.time), period: date, date, urn: (c.urn || '').trim(), what: (c.reason || '').trim() || (recall ? 'Return to hospital' : 'Phone advice'),
        start: hhmm(c.time), end: mins ? hhmm(new Date(c.time).getTime() + mins * 60000) : '', tick: recall ? 'recall' : 'phone' };
    })].sort((a, b) => a.at.localeCompare(b.at));
    // A sheet covers one pay period, so claims from different ones go on separate sheets.
    const sheets = new Map();
    rows.forEach((r) => {
      const end = payPeriod(r.period).end;
      if (!sheets.has(end)) sheets.set(end, { periodEnd: end, rows: [] });
      sheets.get(end).rows.push({ ...r, date: `${parseDate(r.date).toLocaleDateString('en-AU', { weekday: 'short' })} ${ddmm(r.date)}` });
    });
    const sorted = [...sheets.values()].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    return template().then((bytes) => window.Grampians.buildPdf(bytes, sorted, state.settings, unit, submitted));
  }
  function askCombined(entries, shifts) {
    const st = state.settings;
    const days = claimDays(entries, shifts), latest = days[days.length - 1];
    const late = days.filter(isLateDay);
    openSheet('Claim form', `
      ${isAustin() ? `<label class="field"><span>Unit</span>
        <input name="unit" value="${esc(st.claimUnit)}" autocapitalize="words" autocomplete="off" placeholder="e.g. Respiratory"></label>
      <label class="field"><span>Cost centre (optional)</span>
        <input name="costCentre" value="${esc(st.costCentre)}" autocomplete="off"></label>` : isRmh() ? `<label class="field"><span>Department</span>
        <input name="unit" value="${esc(st.claimUnit)}" autocapitalize="words" autocomplete="off" placeholder="e.g. Respiratory"></label>` : `<label class="field"><span>Unit (optional)</span>
        <select name="unit"><option value="">Leave blank</option>${window.Grampians.units(st.level).map((u) => `<option value="${esc(u.name)}" ${st.claimUnit === u.name ? 'selected' : ''}>${esc(u.name)} (${u.code})</option>`).join('')}</select></label>`}
      <label class="field"><span>Pay period ending</span>
        <input type="date" name="periodEnd" value="${payPeriod(latest).end}"></label>
      <p class="muted small" style="margin:-6px 4px 0">Worked out for you. Change it if your payslip says something different.</p>
      ${late.length ? `<p class="note" style="margin:14px 0 10px">${late.length === days.length ? 'This claim is' : 'Some of this claim is'} past the claim deadline (${esc(dueText(payPeriod(late[0])))})${isRmh() ? ', so expect it to be paid the following fortnight.</p>' : `.</p>
        <label class="field"><span>Reason for late submission</span>
          <textarea name="lateReason" rows="2" placeholder="e.g. On leave"></textarea></label>`}` : ''}
      <button type="submit" class="btn primary huge" style="margin-top:14px">Continue</button>`, (d) => {
      st.claimUnit = String(d.unit || '').trim(); if ('costCentre' in d) st.costCentre = d.costCentre.trim(); if (d.periodEnd && d.periodEnd !== payPeriod(latest).end) st.periodEnd = d.periodEnd; save();
      // Checked again, as changing the pay period moves the deadline.
      const lateNow = !isRmh() && days.some(isLateDay), lateReason = lateNow ? String(d.lateReason || '').trim() : '';
      if (lateNow && !lateReason) {
        if (!('lateReason' in d)) askCombined(entries, shifts);
        toast('Add a reason for late submission'); $('#sheet-form [name=lateReason]')?.focus(); return false;
      }
      openSend(entries, st.claimUnit, lateReason, shifts);
      return false;
    }, 'Next');
    $('#sheet-save').style.visibility = 'hidden';
  }
  function combinedSummary(p) {
    const calls = callsOf(p.shifts), recalls = calls.filter((c) => c.type === 'recall').length, phones = calls.length - recalls;
    const n = (k, word) => (k ? `${k} ${word}${k === 1 ? '' : 's'}` : '');
    const ticks = onCallDays(p.shifts).length;
    const ends = [...new Set(claimDays(p.entries, p.shifts).map((d) => payPeriod(d).end))].sort();
    return `<p><b>${[n(p.entries.length, 'overtime day'), n(phones, 'phone call'), n(recalls, 'recall'), n(ticks, isAustin() ? 'on-call' : 'on-call day')].filter(Boolean).join(' · ')}</b></p>
      <p class="muted small" style="margin-top:2px">Pay period ending ${ends.map((d) => esc(shortDate(d))).join(' and ')}${ends.length > 1 ? ' (a sheet for each)' : ''}</p>`;
  }
  // Opened from the on-call section: '?claim=all' or the on-calls picked there. Closing goes back.
  let claimFromOnCall = false;
  function openClaimFromOnCall(which) {
    if (!isCombined()) return;
    const all = which === 'all', ids = which.split(',');
    const shifts = all ? waitingOnCalls() : onCallData().shifts.filter((s) => ids.includes(s.id));
    if (!shifts.length) return;
    claimFromOnCall = true;
    askCombined(all ? unsent() : [], shifts);
  }

  // Before building the form: which unit goes in the form's Department box.
  function askUnit(entries) {
    const last = state.settings.lastUnit || '';
    // Days past their pay period's Monday 9am deadline need a reason for late submission.
    const late = entries.filter(isLate).sort(byWhen);
    const recentUnits = (state.settings.recentUnits || []).filter((x) => x !== last).slice(0, 3);
    openSheet('Claim form', `
      <label class="field"><span>What unit were you working in? (optional)</span>
        <input name="unit" value="${esc(last)}" autocapitalize="words" autocomplete="off" placeholder="e.g. Respiratory" enterkeyhint="go"></label>
      ${recentUnits.length ? `<div class="chips" style="margin-top:-4px">${recentUnits.map((x) => `<button type="button" class="chip" data-act="pick-unit" data-unit="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
      ${late.length ? `<p class="note" style="margin:6px 0 10px">${late.length === entries.length ? 'These days are' : `${late.length} of these days are`} past the claim deadline (${esc(dueText(payPeriod(claimDate(late[0]))))}).</p>
        <label class="field"><span>Reason for late submission</span>
          <textarea name="lateReason" rows="2" placeholder="e.g. On leave"></textarea></label>` : ''}
      <button type="submit" class="btn primary huge" style="margin-top:8px">Continue</button>`, (d) => {
      const unit = String(d.unit || '').trim();
      const lateReason = late.length ? String(d.lateReason || '').trim() : '';
      if (late.length && !lateReason) { toast('Add a reason for late submission'); $('#sheet-form [name=lateReason]')?.focus(); return false; }
      state.settings.lastUnit = unit;
      if (unit) state.settings.recentUnits = [unit, ...(state.settings.recentUnits || []).filter((x) => x !== unit)].slice(0, 4);
      save();
      openSend(entries, unit, lateReason);
      return false; // keep the sheet open: openSend has replaced its contents
    }, 'Next');
    $('#sheet-save').style.visibility = 'hidden'; // the big Continue button does the same job
    if (state.settings.lastUnit == null) setTimeout(() => $('#sheet-form [name=unit]')?.focus(), 80);
  }

  async function openSend(entries, unit = '', lateReason = '', shifts = []) {
    if (!entries.length && !shifts.length) { toast('Nothing to send'); return; }
    const meta = claimMeta(entries, lateReason, shifts);
    pendingSend = { entries, shifts, meta, file: null, view: 'choose', failed: false, unit, lateReason, typing: !recipient() };
    openSheet('Claim form', '', null);
    renderSend();
    try {
      const bytes = await (isCombined() ? buildCombinedPdf(entries, shifts, unit, isoDate(new Date())) : buildPdf(entries, unit));
      if (!pendingSend || pendingSend.meta !== meta) return;
      pendingSend.file = new File([bytes], meta.filename, { type: 'application/pdf' });
    } catch (e) {
      console.error(e);
      if (pendingSend) pendingSend.failed = true;
      toast('Could not build the form — check your signal and try again');
    }
    renderSend();
  }

  // The claim form sheet: first a choice (email now / save for later), then the email steps.
  function renderSend() {
    const p = pendingSend, body = $('#sheet-body');
    if (!p || !body) return;
    const ready = !!p.file;
    const wait = ready ? '' : 'disabled';
    const summary = isCombined() ? combinedSummary(p) : `<p><b>${p.entries.length} day${p.entries.length === 1 ? '' : 's'}</b> · ${fmtMins(p.meta.total.mins)}${hourlyRate() ? ` · ${money(p.meta.total.amount)}` : ''}</p>`;
    if (p.view === 'email') {
      body.innerHTML = `${summary}
        <button type="button" class="btn outline preview-btn" data-act="preview-claim" ${wait}>Preview the form</button>
        <ol class="send-steps">
          ${p.typing ? `<li><span class="n">1</span><label class="field" style="flex:1;margin:0"><span>Send it to (remembered)</span>
            <input type="email" inputmode="email" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" data-setting="emailTo" value="${esc(state.settings.emailTo)}" placeholder="Email address"></label></li>`
            : `<li class="addr-step"><span class="n">1</span><div><b>Copy the email address${several() ? 'es' : ''}</b></div>
            <button type="button" class="btn soft" data-act="copy-to" id="copy-btn">Copy</button>
            <span class="addr">${recipient().split(/[,;]\s*/).filter(Boolean).map(esc).join('<br>')}</span></li>`}
          ${isCombined() && (usualTo() || !p.typing) ? `<li class="addr-other"><button type="button" class="link small" data-act="${p.typing ? 'usual-address' : 'type-address'}">${p.typing ? (isRmh() ? 'Use the usual addresses' : `Use ${usualTo()}`) : 'Type a different address'}</button></li>` : ''}
          <li><span class="n">2</span><div><b>Open email</b></div>
            <button type="button" class="btn primary" data-act="share-claim" id="share-btn" ${wait}>${ready ? 'Open' : 'Wait…'}</button></li>
          <li><span class="n">3</span><div><b>Paste the address${several() ? 'es' : ''} into “To”</b></div></li>
          <li><span class="n">4</span><div><b>Send</b></div></li>
        </ol>
        <button type="button" class="link" data-act="send-view" data-view="choose">‹ Back</button>`;
      return;
    }
    body.innerHTML = `${summary}
      <div class="choices" style="margin-top:14px">
        <button type="button" class="choice home-choice" data-act="send-view" data-view="email" ${wait}><b>${isCombined() ? 'Email the form' : 'Email direct to MWU'}</b></button>
        <button type="button" class="choice home-choice save-later" data-act="save-pdf" id="save-pdf-btn" ${wait}><b>Save form to send later</b></button>
      </div>
      ${ready ? '' : `<p class="muted small center" style="margin-top:12px">${p.failed ? 'Could not build the form. Check your signal, then close and try again.' : 'Preparing your form…'}</p>`}
      <p class="muted small center" style="margin-top:14px">${window.Hospitals.DISCLAIMER}</p>`;
  }

  function askIfSent(saved = false) {
    if (!pendingSend) return;
    const count = pendingSend.entries.length + (pendingSend.shifts || []).length;
    const n = isCombined() ? (count === 1 ? 'this claim' : 'these claims') : count === 1 ? 'this day' : `these ${count} days`;
    openSheet(saved ? 'Form saved' : 'Did it send?', saved
      ? `<p style="margin-bottom:16px">Mark ${n} as claimed, so ${count === 1 ? 'it doesn’t' : 'they don’t'} go on your next form too?</p>
        <button type="button" class="btn primary huge" data-act="mark-sent">Yes, mark as claimed</button>
        <button type="button" class="btn outline" data-act="sheet-cancel">No, keep ${count === 1 ? 'it' : 'them'} for next time</button>`
      : `<p style="margin-bottom:16px">Mark ${n} as sent so ${count === 1 ? 'it moves' : 'they move'} out of “Not sent yet”?</p>
        <button type="button" class="btn primary huge" data-act="mark-sent">Yes, mark as sent</button>
        <button type="button" class="btn outline" data-act="sheet-cancel">Not yet</button>`, null);
  }

  function copyText(text) {
    try { navigator.clipboard.writeText(text).catch(() => {}); return true; } catch { return false; }
  }

  // Adds one to the anonymous total of claims made (see usage.js).
  const countClaim = (p) => {
    if (!window.Usage) return;
    if (p.entries.length && window.Usage.claim('overtime', p.entries)) save();
    if ((p.shifts || []).length) {
      const d = onCallData(), ids = p.shifts.map((s) => s.id);
      if (window.Usage.claim('on-call', d.shifts.filter((s) => ids.includes(s.id)))) saveOnCallData(d);
    }
  };
  // Called straight from the tap so iOS allows the share sheet.
  function shareClaim() {
    const p = pendingSend;
    if (!p || !p.file) return;
    const typed = (state.settings.emailTo || '').split(/[,;\s]+/).filter(Boolean);
    if (p.typing && !(typed.length && typed.every((x) => /^[^@]+@[^@]+\.[^@]+$/.test(x)))) { toast('Check the email address'); $('#sheet [data-setting=emailTo]')?.focus(); return; }
    copyText(recipient());
    countClaim(p);
    if (navigator.canShare && navigator.canShare({ files: [p.file] })) {
      navigator.share({ files: [p.file], title: p.meta.subject, text: p.meta.body })
        .then(() => askIfSent())
        .catch((e) => { if (e && e.name !== 'AbortError') fallbackEmail(p); });
    } else {
      fallbackEmail(p);
    }
  }
  // Computers and browsers that cannot attach: save the PDF and open a pre-addressed email.
  function fallbackEmail(p) {
    download(p.file, p.meta.filename);
    const url = `mailto:${recipient().split(/[,;\s]+/).filter(Boolean).map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(p.meta.subject)}&body=${encodeURIComponent(p.meta.body + '\n\n(The claim form PDF has been saved to your downloads — please attach it.)')}`;
    setTimeout(() => { location.href = url; }, 400);
    setTimeout(askIfSent, 1200);
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    // Some browsers reject long dashes in download names and fall back to "download".
    a.download = name.replace(/[–—]/g, '-');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // ---------- backup ----------
  function restore(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        // A backup holds overtime plus on-call; older ones hold just one, and leave the other alone.
        const hasOt = !!data && Array.isArray(data.entries);
        const oc = data && (hasOt ? data.oncall : data);
        const hasOc = !!oc && Array.isArray(oc.shifts) && Array.isArray(oc.calls);
        if (!hasOt && !hasOc) throw new Error('bad');
        const from = hasOt ? (data.settings || {}).workplace || 'alfred' : (oc.settings || {}).form || 'alfred';
        if (from !== Hospitals.current()) { toast(`That backup is for ${Hospitals.short(from)} — change hospital first`); return; }
        const what = [hasOt ? `${data.entries.length} overtime days` : '', hasOc ? `${oc.shifts.length} on-call periods, ${oc.calls.length} calls` : ''].filter(Boolean).join(', ');
        if (!confirm(`Replace ${hasOt && hasOc ? 'everything' : hasOt ? 'the overtime' : 'the on-call records'} on this phone with the backup (${what})?`)) return;
        if (hasOt) state = { settings: { ...(data.settings || {}), onboarded: true }, entries: data.entries };
        if (hasOc) saveOnCallData({ settings: { ...(oc.settings || {}), onboarded: true }, shifts: oc.shifts, calls: oc.calls });
        save(); wiz = null; render(); toast('Backup restored');
      } catch { toast('That file is not a Vic Claims backup'); }
    };
    reader.readAsText(file);
  }

  // ---------- actions ----------
  const formOf = (el) => el.closest('form');
  const actions = {
    'set-field'(el) { formOf(el).querySelector(`[name="${el.dataset.target}"]`).value = el.dataset.value; refreshLog(formOf(el)); },
    'wiz-date'(el) { wiz.date = el.dataset.date; wizGo(2); },
    'wiz-manual-date'() { wiz.manualDate = true; wiz.date = wiz.date || isoDate(new Date()); render(); },
    'wiz-date-typed'() {
      if (!wiz.date) { toast('Choose the date'); return; }
      if (wiz.date > isoDate(new Date())) { toast('That date is in the future'); return; }
      wiz.manualDate = false; wizGo(2);
    },
    'wiz-begin'() { startLog(); },
    'open-ot'() { otScreen = true; wiz = newWiz(); render(); scrollTop(); },
    // Header "‹ Main menu" on the Overtime screen.
    back() {
      if (route.tab === 'payslip') { route = route.prev || { tab: 'log' }; render(); scrollTop(); return; }
      if (route.overtime) { route = { tab: 'claims' }; render(); scrollTop(); return; }
      if (route.from === 'oncall') { location.href = 'oncall/'; return; }
      otScreen = false; wiz = newWiz(); render(); scrollTop(); },
    // The app reopens on the on-call screen until they come back to this menu.
    'open-oncall'() { try { localStorage.setItem('ot-last-section', 'oncall'); } catch {} location.href = 'oncall/'; },
    'wiz-kind'(el) {
      wiz.kind = el.dataset.kind;
      // Teaching times are separate from rostered finishes, so don't carry the last rostered finish over.
      wiz.start = wiz.kind === 'late' ? (state.settings.lastStart || '17:00') : '';
      wiz.finish = wiz.kind === 'early' ? (state.settings.lastEarly || '08:00') : '';
      // Missed teaching is always clinical work (overtime); cancelled teaching asks.
      wiz.clinicalWork = wiz.kind === 'missed';
      wiz.rescheduled = null;
      wizGo(wiz.kind === 'cancelled' ? 'q-clinwork' : wiz.kind === 'missed' ? 'q-resched' : 1);
    },
    'wiz-answer'(el) {
      const yes = el.dataset.a === 'yes';
      if (el.dataset.q === 'clinwork') { wiz.clinicalWork = yes; wizGo('q-resched'); return; }
      if (el.dataset.q === 'attend') {
        wiz.partial = yes;
        if (yes && !(wiz.segments || []).length) wiz.segments = [[wiz.start, wiz.finish]];
        wizGo(yes ? 'segments' : 4);
        return;
      }
      if (el.dataset.q === 'resched') {
        wiz.rescheduled = yes;
        if (yes && !wiz.clinicalWork) wizNotEligible('Teaching that was rescheduled, with no clinical work in its place, can’t be claimed.');
        else wizGo(1);
      }
    },
    'wiz-teach-pick'(el) { wiz.teaching = el.dataset.teaching; wiz.otherTeaching = false; afterTeachingName(); },
    'wiz-teach-other'() {
      wiz.otherTeaching = true;
      if (TEACHING_TYPES.includes(wiz.teaching)) wiz.teaching = '';
      render(); setTimeout(() => $('[data-wiz=teaching]')?.focus(), 50);
    },
    'wiz-tname-next'() {
      if (!(wiz.teaching || '').trim()) { toast('Enter which teaching'); $('[data-wiz=teaching]')?.focus(); return; }
      afterTeachingName();
    },
    'wiz-home'() { wiz = null; render(); scrollTop(); },
    'seg-add'() {
      const segs = wiz.segments || (wiz.segments = []);
      const from = segs.length ? segs[segs.length - 1][1] : wiz.start;
      segs.push([from, wiz.finish]);
      render();
    },
    'seg-del'(el) { wiz.segments.splice(Number(el.dataset.i), 1); render(); },
    'seg-next'() {
      const err = checkSegments();
      if (err) { toast(err); return; }
      wiz.segments.sort((a, b) => a[0].localeCompare(b[0]));
      wizGo(4);
    },
    'held-ok'(el) {
      const e = state.entries.find((x) => x.id === el.dataset.id);
      if (e) { e.confirmed = true; save(); render(); toast('Ready to claim'); }
    },
    'held-no'(el) {
      if (!confirm('Remove this claim? Teaching that has been rescheduled can’t be claimed.')) return;
      state.entries = state.entries.filter((x) => x.id !== el.dataset.id);
      save(); render(); toast('Removed');
    },
    'wiz-start'(el) {
      if (wiz.kind === 'early') { wiz.finish = el.dataset.time; wiz.start = ''; } else { wiz.start = el.dataset.time; wiz.finish = ''; }
      wiz.manualStart = false; wizGo(3);
    },
    'wiz-manual-start'() { wiz.manualStart = true; render(); },
    'wiz-manual-finish'() {
      wiz.manualFinish = true;
      if (wiz.kind === 'early') { if (!wiz.start) wiz.start = addMins(wiz.finish, -30); render(); return; }
      if (!wiz.finish) {
        wiz.finish = !isTeaching(wiz) && wiz.date === isoDate(new Date()) && hhmm(new Date()) > wiz.start ? hhmm(new Date()) : addMins(wiz.start, 60);
      }
      render();
    },
    'wiz-next'() {
      if (wiz.step !== 2) return;
      if (wiz.kind === 'early') {
        if (!/^\d\d:\d\d$/.test(wiz.finish || '')) { toast('Enter your rostered start'); return; }
        if (!EARLY_STARTS.includes(wiz.finish)) {
          state.settings.customEarly = [...new Set([...(state.settings.customEarly || []), wiz.finish])].slice(-6);
          save();
        }
        wiz.manualStart = false; wiz.start = '';
        wizGo(3);
        return;
      }
      if (!/^\d\d:\d\d$/.test(wiz.start || '')) { toast(isTeaching(wiz) ? 'Enter the teaching start time' : 'Enter your rostered finish'); return; }
      // A typed time becomes one of the choices next time.
      if (!isTeaching(wiz) && !BASE_STARTS.includes(wiz.start)) {
        state.settings.customStarts = [...new Set([...(state.settings.customStarts || []), wiz.start])].slice(-6);
        save();
      }
      wiz.manualStart = false; wiz.finish = '';
      wizGo(3);
    },
    'wiz-finish'(el) { wizFinish(el.dataset.time); },
    'wiz-finish-typed'() {
      if (wiz.kind === 'early') { if (!wiz.start) { toast('Enter when you started'); return; } wizFinish(wiz.start); return; }
      if (!wiz.finish) { toast('Enter when you finished'); return; } wizFinish(wiz.finish);
    },
    // Reasons stack: each tap turns one on or off, then "Log this day" saves.
    'wiz-reason'(el) {
      const set = new Set(reasonsOf(wiz.reason));
      const n = el.dataset.reason;
      if (set.has(n)) set.delete(n); else set.add(n);
      wiz.reason = [...set].sort().join(',');
      render();
      if (n === otherNo() && set.has(otherNo())) setTimeout(() => $('[data-wiz=details]')?.focus(), 50);
    },
    'edit-reason'(el) {
      const form = formOf(el), input = form.querySelector('[name=reason]');
      const set = new Set(reasonsOf(input.value));
      if (set.has(el.dataset.reason)) set.delete(el.dataset.reason); else set.add(el.dataset.reason);
      input.value = [...set].sort().join(',');
      el.classList.toggle('on', set.has(el.dataset.reason));
      refreshLog(form);
    },
    'wiz-log'() { wizLog(); },
    'wiz-back'() {
      // Back from a typed time returns to that step's quick choices first.
      if (wiz.step === 1 && wiz.manualDate) { wiz.manualDate = false; render(); return; }
      if (wiz.step === 2 && wiz.manualStart && !isTeaching(wiz)) { wiz.manualStart = false; render(); return; }
      if (wiz.step === 3 && wiz.manualFinish) { wiz.manualFinish = false; render(); return; }
      if (wiz.step === 'tname' && wiz.otherTeaching) { wiz.otherTeaching = false; render(); return; }
      const prev = wiz.hist.length ? wiz.hist.pop() : 0;
      // Going back past a yes/no question resets a changed kind (e.g. cancelled → missed).
      if (prev === 'type') wiz.kind = '';
      wiz.step = prev; render(); scrollTop();
    },
    'wiz-more'() { startLog(); },
    'pick-unit'(el) { const i = $('#sheet-form [name=unit]'); if (i) i.value = el.dataset.unit; },
    'wiz-undo'() {
      const ids = wiz.loggedIds || [wiz.loggedId];
      state.entries = state.entries.filter((x) => !ids.includes(x.id));
      save(); wiz = newWiz(); render(); scrollTop(); toast('Removed');
    },
    'send-all'() {
      const u = unsent(), oc = waitingOnCalls();
      if (isCombined() && (u.length || oc.length)) { askCombined(u, oc); return; }
      if (!u.length) { toast('Nothing logged yet — tap Log overtime first'); return; }
      askUnit(u);
    },
    'share-claim'() { shareClaim(); },
    // Just the PDF: iPhone's share sheet offers "Save to Files"; elsewhere it downloads.
    'save-pdf'() {
      const p = pendingSend;
      if (!p || !p.file) return;
      countClaim(p);
      if (navigator.canShare && navigator.canShare({ files: [p.file] })) {
        navigator.share({ files: [p.file], title: p.meta.filename })
          .then(() => askIfSent(true))
          .catch((e) => { if (e && e.name !== 'AbortError') { download(p.file, p.meta.filename); askIfSent(true); } });
      } else {
        download(p.file, p.meta.filename);
        toast('PDF saved');
        setTimeout(() => askIfSent(true), 800);
      }
    },
    // Grampians and RMH: another address can be typed in as the claim is sent.
    'type-address'() { if (pendingSend) { pendingSend.typing = true; renderSend(); $('#sheet [data-setting=emailTo]')?.focus(); } },
    'usual-address'() { if (pendingSend) { pendingSend.typing = false; state.settings.emailTo = ''; save(); renderSend(); } },
    'send-view'(el) { if (pendingSend) { pendingSend.view = el.dataset.view; renderSend(); } },
    'sent-form'(el) { const f = sentForms()[Number(el.dataset.i)]; if (f) openSentForm(f); },
    'toggle-paid'(el) {
      const f = sentForms().find((x) => x.sentAt === el.dataset.sent);
      if (!f) return;
      const paidAt = f.paidAt ? null : new Date().toISOString();
      f.entries.forEach((e) => { e.paidAt = paidAt; });
      save();
      toast(paidAt ? 'Marked as paid' : 'Marked as not paid');
      openSentForm({ ...f, paidAt });
      render();
    },
    'previous-overtime'() { route = { tab: 'claims', overtime: true }; render(); scrollTop(); },
    'previous-oncall'() { location.href = 'oncall/?history'; },
    'go-payslip'() { route = { tab: 'payslip', prev: route }; render(); scrollTop(); },
    'payslip-paid'(el) {
      const f = sentForms().find((x) => x.sentAt === el.dataset.sent);
      if (!f) return;
      const paidAt = f.paidAt ? null : new Date().toISOString();
      f.entries.forEach((e) => { e.paidAt = paidAt; });
      save(); render(); toast(paidAt ? 'Marked as paid' : 'Marked as not paid');
    },
    noop() {},
    // Save a past form again (share sheet on iPhone, download elsewhere) without asking about marking.
    'save-past'() {
      const p = pendingSend;
      if (!p || !p.file) return;
      if (navigator.canShare && navigator.canShare({ files: [p.file] })) {
        navigator.share({ files: [p.file], title: p.meta.filename }).catch((e) => { if (e && e.name !== 'AbortError') download(p.file, p.meta.filename); });
      } else { download(p.file, p.meta.filename); toast('PDF saved'); }
    },
    // Show the filled-in form before sending. iPhone opens it in its PDF viewer.
    'preview-claim'() {
      const p = pendingSend;
      if (!p || !p.file) return;
      const url = URL.createObjectURL(p.file);
      const win = window.open(url, '_blank');
      if (!win) download(p.file, p.meta.filename);
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    },
    'copy-to'() {
      const ok = copyText(recipient());
      const b = $('#copy-btn'); if (ok && b) { b.textContent = 'Copied ✓'; b.classList.add('copied'); }
      toast(ok ? `Address${several() ? 'es' : ''} copied` : recipient());
    },
    'mark-sent'() {
      if (!pendingSend) return;
      const now = new Date().toISOString();
      // Keep the unit and any late reason with the days, so the form can be rebuilt later from Sent forms.
      pendingSend.entries.forEach((e) => {
        const x = state.entries.find((y) => y.id === e.id);
        if (x) Object.assign(x, { sentAt: now, sentUnit: pendingSend.unit || '', lateReason: pendingSend.lateReason || '' });
      });
      if ((pendingSend.shifts || []).length) {
        const d = onCallData(), ids = pendingSend.shifts.map((s) => s.id);
        d.shifts.forEach((s) => { if (ids.includes(s.id)) Object.assign(s, { sentAt: now, paidAt: null, sentUnit: pendingSend.unit || '', lateReason: pendingSend.lateReason || '' }); });
        saveOnCallData(d);
      }
      if (wiz && wiz.step === 5) wiz = null;
      save(); closeSheet(); render(); toast('Marked as sent');
    },
    edit(el) { const e = state.entries.find((x) => x.id === el.dataset.id); if (e) editSheet(e); },
    unsend(el) {
      const e = state.entries.find((x) => x.id === el.dataset.id);
      if (e) { e.sentAt = null; save(); closeSheet(); render(); toast('Moved back to Not sent yet'); }
    },
    delete(el) {
      if (!confirm('Delete this overtime entry?')) return;
      state.entries = state.entries.filter((x) => x.id !== el.dataset.id);
      save(); closeSheet(); render(); toast('Deleted');
    },
    'sheet-cancel'() { closeSheet(); },
    'hide-install'() { state.settings.hideInstall = true; save(); render(); },
    'skip-install-guide'() {
      if (!confirm('Your details and claims are kept in this browser only. If you add the app to your Home Screen later, you will need to set it up again. Continue in the browser?')) return;
      state.settings.skipInstallGuide = true; state.settings.hideInstall = true; save(); render();
    },
    async 'install-app'() {
      if (!installPrompt) return;
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => {});
      installPrompt = null; render();
    },
    async 'share-app'() {
      const data = { title: 'Vic Claims', text: 'Vic Claims — log overtime and on-call recalls and make the claim forms. Open in Safari, then Share → Add to Home Screen.', url: APP_URL };
      if (navigator.share) { try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; } }
      toast(copyText(APP_URL) ? 'Link copied' : APP_URL);
    },
    'draw-signature'() {
      openSheet('Signature', `<p class="muted small" style="margin:0 4px 10px">Sign inside the box with your finger.</p>
        <canvas id="sigpad" class="sigpad"></canvas>
        <button type="button" class="btn outline" data-act="clear-pad" style="margin-top:10px">Clear</button>`, () => {
        if (!sigPad || !sigPad.drawn) { toast('Sign in the box first'); return false; }
        state.settings.signature = sigPad.export(); sigPad = null; save(); toast('Signature saved');
      });
      mountPad($('#sigpad'));
    },
    'clear-pad'() { if (sigPad) sigPad.clear(); },
    'remove-signature'() { if (confirm('Remove your saved signature?')) { delete state.settings.signature; save(); render(); } },
    'welcome-next'() {
      if (welcomeStep === 1 && !(state.settings.name || '').trim()) { toast('Please enter your name'); $('[data-setting=name]')?.focus(); return; }
      welcomeStep += 1; render(); scrollTop();
    },
    'welcome-back'() { welcomeStep = Math.max(0, welcomeStep - 1); render(); scrollTop(); },
    'pick-level'(el) { state.settings.level = el.dataset.level; save(); welcomeStep = 3; render(); scrollTop(); },
    // A hospital that isn't set up yet (see addHospitalView).
    'add-hospital'() { state.settings.addHospital = Hospitals.newRequest(); save(); render(); scrollTop(); },
    'ah-pick'(el) {
      const name = el.dataset.hospital;
      openSheet('Confirm your hospital', `${name
        ? `<p style="margin-bottom:12px;font-size:20px"><b>${esc(name)}</b></p>`
        : `<label class="field"><span>Name of your hospital</span><input id="ah-other" autocomplete="off" autocapitalize="words" value="${esc(Hospitals.PENDING.includes(state.settings.addHospital.hospital) ? '' : state.settings.addHospital.hospital)}"></label>`}
        <p class="note" style="margin-bottom:12px"><b>Please note:</b> we can only add your hospital if claiming there means filling out a form by hand.</p>
        <button type="button" class="btn primary huge" data-act="ah-confirm" data-hospital="${esc(name)}">Yes, we fill out a form</button>
        <button type="button" class="btn outline" data-act="sheet-cancel">Cancel</button>`, null);
    },
    'ah-confirm'(el) {
      const name = el.dataset.hospital || $('#ah-other').value.trim();
      if (!name) { toast('Type your hospital’s name'); $('#ah-other').focus(); return; }
      Object.assign(state.settings.addHospital, { hospital: name, step: 2 }); save(); closeSheet(); render(); scrollTop();
    },
    'ah-back'() {
      const a = state.settings.addHospital;
      if (a.step === 1) { actions['ah-done'](); return; }
      a.step -= 1; save(); render(); scrollTop();
    },
    'ah-next'() {
      const a = state.settings.addHospital;
      if (a.step === 2) {
        const to = $('#ah-to').value.trim();
        if (!/^\S+@\S+\.\S+$/.test(to)) { toast(to ? 'Check the email address' : 'Enter an email address, or tap skip'); return; }
        a.claimsTo = to;
      } else if (a.step === 3) {
        const d = $('#ah-paid').value;
        if (!d || d > isoDate(new Date())) { toast(d ? 'That date is in the future' : 'Choose a date, or tap skip'); return; }
        a.lastPaid = d;
      } else if (a.step === 4) {
        const from = $('#ah-from').value, to = $('#ah-until').value;
        if (!from !== !to) { toast('Choose both dates, or tap Skip'); return; }
        if (from && to <= from) { toast('The last day must be after the first day'); return; }
        a.from = from; a.to = to;
      }
      a.step += 1; save(); render(); scrollTop();
    },
    'ah-skip'() {
      const a = state.settings.addHospital;
      Object.assign(a, { 2: { claimsTo: '' }, 3: { lastPaid: '' }, 4: { from: '', to: '' } }[a.step], { step: a.step + 1 });
      save(); render(); scrollTop();
    },
    'ah-copy'(el) { if (copyText(SUGGEST_EMAIL)) { el.textContent = 'Copied'; el.classList.add('copied'); } else toast('Press and hold the address to copy it'); },
    // Copies the address too, so it's ready to paste even if Copy was missed.
    'ah-open'(el) { copyText(SUGGEST_EMAIL); location.href = el.getAttribute('href'); },
    'ah-done'() {
      delete state.settings.addHospital; save();
      // People already set up came from Settings, so go back there.
      if (state.settings.onboarded) {
        if (state.settings.workplace === 'monash') { location.replace('oncall/?settings'); return; }
        route = { ...route, tab: 'me' };
      }
      render(); scrollTop();
    },
    'change-hospital'() { openSheet('Change hospital', Hospitals.sheet(), null); $('#sheet-save').style.visibility = 'hidden'; },
    'hospital-switch'(el) {
      if (Hospitals.switchTo(el.dataset.to)) location.replace(location.pathname); else toast('Could not switch — phone storage may be full');
    },
    'pick-workplace'(el) { delete state.settings.addHospital; state.settings.workplace = el.dataset.workplace; save(); welcomeStep = 1; render(); scrollTop(); },
    'welcome-finish'() {
      if (!sigPad || !sigPad.drawn) { toast('Sign in the box, or tap Skip'); return; }
      state.settings.signature = sigPad.export(); sigPad = null; save(); welcomeStep = 4; render(); scrollTop();
    },
    'welcome-skip-sign'() { sigPad = null; welcomeStep = 4; render(); scrollTop(); },
    'welcome-done'() { finishWelcome(); },
    backup() {
      const blob = new Blob([JSON.stringify({ app: 'overtime-claims', exported: new Date().toISOString(), ...state, ...(localStorage.getItem(ONCALL_KEY) ? { oncall: onCallData() } : {}) }, null, 2)], { type: 'application/json' });
      const file = new File([blob], `Overtime-backup_${isoDate(new Date())}.json`, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
      else download(file, file.name);
    },
    restore() { $('#restore-file').click(); },
    wipe() {
      if (!Hospitals.eraseEverything()) return;
      route = { tab: 'log' };
      state = { settings: {}, entries: [] }; save(); welcomeStep = 0; wiz = null; render(); toast('All data erased');
    },
  };

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) {
      if (!state.settings.onboarded) return;
      // Already on Log: tapping it again goes to the Main menu (the start screen for people without on call).
      if (tab.dataset.tab === 'log' && route.tab === 'log') { otScreen = false; wiz = newWiz(); }
      if (tab.dataset.tab === 'log' && wiz && wiz.step === 5) wiz = null;
      route = { tab: tab.dataset.tab }; render(); scrollTop(); return;
    }
    const el = e.target.closest('[data-act]');
    if (el && actions[el.dataset.act]) { e.preventDefault(); actions[el.dataset.act](el); }
  });
  document.addEventListener('input', (e) => {
    const key = e.target.dataset && e.target.dataset.setting;
    if (key) { state.settings[key] = e.target.value; save(); return; }
    const ok = e.target.dataset && e.target.dataset.oncall;
    if (ok) { const d = onCallData(); d.settings = { ...d.settings, [ok]: e.target.value }; saveOnCallData(d); return; }
    const wk = e.target.dataset && e.target.dataset.wiz;
    if (wk && wiz) { wiz[wk] = e.target.value; return; }
    if (e.target.dataset && e.target.dataset.seg !== undefined && wiz && wiz.segments) {
      const seg = wiz.segments[Number(e.target.dataset.seg)];
      if (seg) seg[Number(e.target.dataset.end)] = e.target.value;
      return;
    }
    const form = e.target.closest('form');
    if (form && form.querySelector('#result')) refreshLog(form);
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'restore-file' && e.target.files[0]) restore(e.target.files[0]);
    const key = e.target.dataset && e.target.dataset.setting;
    if (key === 'level' && state.settings.onboarded) render();
    const form = e.target.closest('form');
    if (form && form.querySelector('#result')) refreshLog(form);
  });
  // Coming back to the app: refresh the "Now / 15 min ago" times, or start fresh after a logged day.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state.settings.onboarded || route.tab !== 'log' || $('#sheet').open || !wiz) return;
    if (wiz.step === 5) { wiz = null; render(); }
  });

  // Pinned step buttons sit exactly on top of the tab bar, whatever its height on this phone.
  function measureTabbar() {
    const bar = $('.tabbar');
    if (bar && bar.offsetHeight) document.documentElement.style.setProperty('--tabbar-h', bar.offsetHeight + 'px');
  }
  window.addEventListener('resize', measureTabbar);
  // A swipe back can restore this page as it was before a hospital change; reload so nothing is overwritten.
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  // ---------- new clinical year (1 February) ----------
  // Once a year, from 1 Feb, a welcome with fireworks asks people to update their classification.
  const clinicalYear = (d = new Date()) => (d.getMonth() >= 1 ? d.getFullYear() : d.getFullYear() - 1);
  const FIRST_GREETED_YEAR = 2027;
  function maybeNewYear() {
    const cy = clinicalYear();
    if (!state.settings.onboarded || cy < FIRST_GREETED_YEAR || (state.settings.yearGreeted || 0) >= cy || $('#newyear')) return;
    showNewYear(cy);
  }
  function showNewYear(cy) {
    const box = document.createElement('div');
    box.id = 'newyear'; box.className = 'newyear';
    box.innerHTML = '<canvas class="fireworks" aria-hidden="true"></canvas><div class="newyear-card" role="dialog" aria-modal="true" aria-labelledby="ny-title"></div>';
    document.body.appendChild(box);
    const card = box.querySelector('.newyear-card');
    let stop = () => {};
    const done = (msg) => {
      state.settings.yearGreeted = cy; save(); stop(); box.remove(); render();
      if (msg) toast(msg);
    };
    const welcome = () => {
      const cur = level(state.settings.level);
      card.innerHTML = `<div class="ny-emoji" aria-hidden="true">🎆</div>
        <h2 id="ny-title">Welcome to the ${cy} clinical year</h2>
        <p class="muted">New year, new classification? Update it so your pay estimates are right.</p>
        <button class="btn primary huge" data-ny="update">Update my classification</button>
        <button class="btn outline" data-ny="keep">${cur ? `Keep ${esc(cur[1])}` : 'Not now'}</button>`;
    };
    const pick = () => {
      card.innerHTML = `<h2 id="ny-title">Your classification for ${cy}</h2>
        <p class="muted small">This can be found on your payslip in the top left corner.</p>
        <div class="list">${LEVELS.map(([id, name, , , code]) => `<button class="row" data-ny="pick" data-level="${id}">
          <span class="body"><span class="line1">${esc(name)}</span><span class="line2">${code}</span></span>
          <span class="chev" aria-hidden="true">${state.settings.level === id ? '✓' : '›'}</span></button>`).join('')}</div>
        <button class="btn outline" data-ny="back">‹ Back</button>`;
      card.scrollTop = 0;
    };
    card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ny]');
      if (!b) return;
      if (b.dataset.ny === 'update') pick();
      else if (b.dataset.ny === 'back') welcome();
      else if (b.dataset.ny === 'keep') done();
      else if (b.dataset.ny === 'pick') { state.settings.level = b.dataset.level; done(`Classification updated: ${level(b.dataset.level)[1]}`); }
    });
    welcome();
    stop = fireworks(box.querySelector('canvas'));
  }
  // Rockets rise and burst until the welcome is closed. Skipped for people who turn off motion.
  function fireworks(canvas) {
    if (!canvas.getContext || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0, h = 0, raf = 0, last = -1e9;
    const size = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size(); window.addEventListener('resize', size);
    const COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f78c6b', '#c77dff'];
    const parts = [], rockets = [];
    const burst = (x, y) => {
      const col = COLORS[Math.floor(Math.random() * COLORS.length)];
      const n = 70 + Math.floor(Math.random() * 40);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 1.2 + Math.random() * 3.8;
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 0.009 + Math.random() * 0.008, col: Math.random() < 0.15 ? '#fff' : col });
      }
    };
    const frame = (t) => {
      if (t - last > 520) {
        rockets.push({ x: w * (0.12 + Math.random() * 0.76), y: h, vy: -(h * 0.012 + Math.random() * 2.5), ty: h * (0.08 + Math.random() * 0.32) });
        last = t;
      }
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy;
        ctx.globalAlpha = 1; ctx.fillStyle = '#ffe8a3'; ctx.fillRect(r.x - 1.5, r.y, 3, 9);
        if (r.y <= r.ty) { burst(r.x, r.y); rockets.splice(i, 1); }
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.045; p.life -= p.decay;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        ctx.globalAlpha = p.life; ctx.fillStyle = p.col;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', size); };
  }
  // An app left open overnight into 1 Feb shows it when next looked at.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) maybeNewYear(); });

  // ---------- boot ----------
  borrowOnCallDetails();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const sw = navigator.serviceWorker, updating = !!sw.controller;
    let newer = false;
    // A new version has arrived: reload to show it, but never in the middle of something.
    const refresh = () => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
      if (newer && state.settings.onboarded && !$('#sheet').open && !typing && !(wiz && wiz.step > 0) && !state.settings.addHospital) { newer = false; location.reload(); }
    };
    sw.addEventListener('controllerchange', () => { if (updating) { newer = true; refresh(); } });
    sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); reg.update().catch(() => {}); } });
    }).catch(() => {});
  }
  if (!state.settings.onboarded && state.entries.length) { state.settings.onboarded = true; save(); }
  // A hospital request left unfinished for over an hour shouldn't get in the way of logging.
  if (state.settings.onboarded && state.settings.addHospital && Date.now() - (state.settings.addHospital.at || 0) > 36e5) { delete state.settings.addHospital; save(); }
  render();
  maybeNewYear();
  if (window.OT_CLAIM && state.settings.onboarded) openClaimFromOnCall(window.OT_CLAIM);
})();
