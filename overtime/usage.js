/* Anonymous totals for the person who runs the app: links opened, phones it's been added to, people registered,
   people who have made a claim, and claims made. Registrations and claims are counted by hospital, by year level, and by the two together.
   Nothing else is sent: never names, patients, dates, times or pay. The counter is GoatCounter, which also counts app opens. */
(() => {
  'use strict';
  const QUEUE = 'ot-usage-queue', PHONE = 'ot-usage-phone', LINK = 'ot-usage-link', REGISTERED = 'ot-usage-registered', TOGETHER = 'ot-usage-together', CLAIMED = 'ot-usage-claimed';
  const TITLES = { 'opened-link': 'Opened the link (once per browser)', 'added-to-home-screen': 'Added to Home Screen (once per phone)',
    registered: 'Registered', 'first-claim': 'Made a first claim (once per phone)',
    'first-claim-overtime': 'Made a first overtime claim (once per phone)', 'first-claim-on-call': 'Made a first on-call claim (once per phone)', 'claim-overtime': 'Overtime claims', 'claim-on-call': 'On-call claims' };
  const YEARS = { intern: 'Intern', hmo2: 'HMO Year 2', hmo3: 'HMO Year 3', reg1: 'Registrar Year 1', reg2: 'Registrar Year 2',
    reg3: 'Registrar Year 3', reg4: 'Registrar Year 4', reg5: 'Registrar Year 5', reg6: 'Registrar Year 6+' };
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const read = () => get(QUEUE) || [];
  const write = (q) => { try { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q)); else localStorage.removeItem(QUEUE); } catch {} };
  const hospitalName = (id) => (window.Hospitals ? window.Hospitals.short(id) : id);
  // registered-at-alfred -> "Registered: Alfred"; claim-overtime-year-reg3 -> "Overtime claims: Registrar Year 3"
  // registered-for-alfred-intern -> "Registered: Alfred, Intern"
  function titleOf(path) {
    const both = path.match(/^(.+)-for-([a-z0-9]+)-([a-z0-9]+)$/);
    if (both) return `${TITLES[both[1]]}: ${hospitalName(both[2])}, ${YEARS[both[3]] || both[3]}`;
    const m = path.match(/^(.+)-(at|year)-([a-z0-9]+)$/);
    return m ? `${TITLES[m[1]]}: ${m[2] === 'at' ? hospitalName(m[3]) : YEARS[m[3]] || m[3]}` : TITLES[path] || path;
  }
  // Counts wait on the phone until the counter has loaded, so ones made without signal aren't lost.
  // Sent one at a time because the counter ignores more than a few a second.
  let sending = false;
  function flush() {
    const g = window.goatcounter, q = read();
    if (sending || !q.length || !g || !g.count || !navigator.onLine) return;
    sending = true;
    const path = q.shift();
    write(q);
    // no_session: count every one, even two in a day or from phones sharing the hospital's wifi.
    g.count({ path, title: titleOf(path), event: true, no_session: true });
    setTimeout(() => { sending = false; flush(); }, 400);
  }
  // The person who runs the app can leave their own phone out: tap the title at the top seven times.
  // 'skipgc' is GoatCounter's own setting, so it stops counting app visits too.
  const SKIP = 'skipgc', skipped = () => { try { return localStorage.getItem(SKIP) === 't'; } catch { return false; } };
  function add(...paths) { if (skipped()) return; write([...read(), ...paths].slice(-90)); flush(); }
  const together = (path, s) => (YEARS[s.level] ? [`${path}-for-${s.workplace || 'alfred'}-${s.level}`] : []);
  const split = (path, s) => [path, `${path}-at-${s.workplace || 'alfred'}`, ...(YEARS[s.level] ? [`${path}-year-${s.level}`] : []), ...together(path, s)];
  const settings = () => (get('overtime-log-v1') || {}).settings || {};

  // One count per claim: making the same form again doesn't add another. Returns true if the items changed.
  function claim(kind, items) {
    const fresh = items.filter((x) => !x.counted);
    if (!fresh.length) return false;
    fresh.forEach((x) => { x.counted = true; });
    add(...split('claim-' + kind, settings()));
    firstClaim(kind);
    return true;
  }
  // Someone who has made at least one claim, and at least one of that kind: once each per phone.
  function firstClaim(kind) {
    [[CLAIMED, 'first-claim'], [`${CLAIMED}-${kind}`, `first-claim-${kind}`]].forEach(([k, path]) => {
      if (get(k)) return;
      try { localStorage.setItem(k, '1'); } catch { return; }
      add(...split(path, settings()));
    });
  }
  // People who claimed before this was counted are added when they next open the app.
  function claimedBefore() {
    const made = (list) => (list || []).some((x) => x.counted || x.sentAt);
    let logs = [{ overtime: get('overtime-log-v1'), oncall: get('oncall-log-v1') }];
    try { logs = logs.concat(Object.keys(localStorage).filter((k) => k.startsWith('ot-hospital-')).map(get)); } catch {}
    if (logs.some((l) => l && l.overtime && made(l.overtime.entries))) firstClaim('overtime');
    if (logs.some((l) => l && l.oncall && made(l.oncall.shifts))) firstClaim('on-call');
  }
  // Finished setting up: once per phone, plus once for each further hospital they set up.
  function registered() {
    const s = settings(), at = s.workplace || 'alfred', done = get(REGISTERED) || [];
    if (!s.onboarded) return;
    // People who registered before the two were counted together are added to that count once, when they next open the app.
    const both = get(TOGETHER) || [], owed = !both.includes(at) && YEARS[s.level];
    if (owed) { try { localStorage.setItem(TOGETHER, JSON.stringify([...both, at])); } catch { return; } }
    if (done.includes(at)) { if (owed) add(...together('registered', s)); return; }
    try { localStorage.setItem(REGISTERED, JSON.stringify([...done, at])); } catch { return; }
    if (done.length) add(`registered-at-${at}`, ...(owed ? together('registered', s) : [])); else add(...split('registered', s));
  }
  window.Usage = { claim, registered };

  // The Home Screen app and the browser are counted separately, once each.
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  try {
    const key = standalone ? PHONE : LINK;
    if (!localStorage.getItem(key)) { localStorage.setItem(key, '1'); add(standalone ? 'added-to-home-screen' : 'opened-link'); }
  } catch {}
  registered();
  if (settings().onboarded) claimedBefore();
  let tries = 0;
  const t = setInterval(() => { if ((window.goatcounter && window.goatcounter.count) || ++tries > 60) { clearInterval(t); flush(); } }, 500);
  window.addEventListener('online', flush);
  let taps = [];
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#title')) { taps = []; return; }
    taps = [...taps, Date.now()].filter((x) => Date.now() - x < 5000);
    if (taps.length < 7) return;
    taps = [];
    if (!confirm(skipped() ? 'This phone is being left out of the usage counts. Start counting it again?'
      : 'Leave this phone out of the usage counts? Everything else works as normal.')) return;
    try { if (skipped()) localStorage.removeItem(SKIP); else { localStorage.setItem(SKIP, 't'); write([]); } } catch {}
  });
})();
