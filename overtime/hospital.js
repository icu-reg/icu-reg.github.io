/* Working at more than one hospital: each keeps its own details and records on this phone, and one is in use at a time.
   The hospital in use lives under the usual storage keys; the others are kept whole under 'ot-hospital-<id>'. */
(() => {
  'use strict';
  const OT = 'overtime-log-v1', OC = 'oncall-log-v1', SECTION = 'ot-last-section', SAVED = 'ot-hospital-';
  // Workplaces the app has a claim form for. More hospitals can be added here as their forms arrive.
  // Monash Health has only its recall form, so Monash doctors get the on-call section alone.
  const LIST = [['alfred', 'Bayside Health - Alfred'], ['monash', 'Monash Health'], ['grampians', 'Grampians Health'],
    ['rmh', 'Royal Melbourne Hospital']];
  // The other health services covered by the EBA (Doctors in Training agreement 2022-2026, Appendix 1). Not set up yet:
  // each needs its recall claim form and pay cycle.
  const PENDING = ['Albury Wodonga Health (Wodonga)', 'Austin Health', 'Bairnsdale Regional Health Service', 'Barwon Health',
    'Bass Coast Health', 'Bendigo Health', 'Calvary Health Care Bethlehem', 'Central Gippsland Health', 'East Grampians Health Service',
    'Eastern Health', 'Echuca Regional Health', 'Forensicare', 'Gippsland Southern Health Service', 'Goulburn Valley Health',
    'Latrobe Regional Hospital', 'Mercy Hospitals Victoria',
    'Mildura Base Public Hospital', 'NCN Health', 'Northeast Health Wangaratta', 'Northern Health', 'Peninsula Health',
    'Peter MacCallum Cancer Institute', 'Portland District Health', 'Royal Children’s Hospital', 'Royal Victorian Eye and Ear Hospital',
    'Royal Women’s Hospital', 'South West Healthcare', 'St Vincent’s Hospital Melbourne', 'Swan Hill District Health',
    'West Gippsland Healthcare Group', 'Western District Health Service', 'Western Health'];
  const DISCLAIMER = 'Pay amounts are estimates. Please check your claims before submitting.';
  // Victorian public holidays (Business Victoria), 2026-2027.
  const PUBLIC_HOLIDAYS = new Set([
    '2026-01-01', '2026-01-26', '2026-03-09', '2026-04-03', '2026-04-04', '2026-04-05', '2026-04-06', '2026-04-25',
    '2026-06-08', '2026-09-25', '2026-11-03', '2026-12-25', '2026-12-26', '2026-12-28',
    '2027-01-01', '2027-01-26', '2027-03-08', '2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29', '2027-04-25',
    '2027-06-14', '2027-09-24', '2027-11-02', '2027-12-25', '2027-12-26', '2027-12-27', '2027-12-28',
  ]);
  // Grampians Health pay fortnights: one ran 4-17 August 2025 (a week out from the Alfred's).
  const GRAMPIANS_PERIOD_END = '2025-08-17';
  // Royal Melbourne Hospital: pay fortnights are the same as the Alfred's (paid 16 December 2026 for 30 November-13 December).
  const RMH_PERIOD_END = '2026-12-13';
  // Austin Health: the last day of any pay fortnight, and where claims go. Not offered until both are filled in.
  const AUSTIN_PERIOD_END = '', AUSTIN_TO = '';
  if (AUSTIN_PERIOD_END && AUSTIN_TO) { LIST.push(['austin', 'Austin Health']); PENDING.splice(PENDING.indexOf('Austin Health'), 1); }
  // These have one claim for overtime and on call, and their own pay fortnights.
  const PERIOD_END = { grampians: GRAMPIANS_PERIOD_END, rmh: RMH_PERIOD_END, austin: AUSTIN_PERIOD_END };
  const SHORT = { alfred: 'Alfred', monash: 'Monash Health', grampians: 'Grampians Health', rmh: 'Royal Melbourne', austin: 'Austin Health' };
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const settings = () => (read(OT) || {}).settings || {};
  // People who set up before the app asked where they work are all at the Alfred.
  const current = () => settings().workplace || 'alfred';
  const saved = (id) => !!read(SAVED + id);
  const others = () => LIST.map(([id]) => id).filter((id) => id !== current());
  const short = (id) => SHORT[id] || id;

  // Puts the hospital in use away and brings the other one out (or starts its setup). True if it worked.
  function switchTo(id) {
    const from = current();
    if (id === from || !LIST.some(([x]) => x === id)) return false;
    const before = [OT, OC, SECTION, SAVED + from, SAVED + id].map((k) => [k, localStorage.getItem(k)]);
    const put = (k, v) => { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); };
    try {
      const ot = read(OT) || { settings: {}, entries: [] }, oc = read(OC), st = ot.settings || {};
      // A setup that was never finished has nothing worth keeping.
      if (st.onboarded) put(SAVED + from, JSON.stringify({ overtime: { ...ot, settings: { ...st, workplace: from } }, oncall: oc }));
      const next = read(SAVED + id);
      if (next) {
        put(OC, next.oncall ? JSON.stringify(next.oncall) : null);
        put(OT, JSON.stringify(next.overtime));
      } else {
        // New hospital: keep what belongs to the person, ask again for what belongs to the job.
        const fresh = { workplace: id, cameFrom: from };
        ['name', 'level', 'signature', 'skipInstallGuide', 'hideInstall', 'yearGreeted'].forEach((k) => { if (st[k] != null) fresh[k] = st[k]; });
        const car = {}, ocs = (oc && oc.settings) || {};
        ['cylinders', 'engine'].forEach((k) => { if (ocs[k]) car[k] = ocs[k]; });
        put(OC, JSON.stringify({ settings: car, shifts: [], calls: [] }));
        put(OT, JSON.stringify({ settings: fresh, entries: [] }));
      }
      put(SECTION, null);
      put(SAVED + id, null);
      return true;
    } catch {
      before.forEach(([k]) => { try { localStorage.removeItem(k); } catch {} });
      before.forEach(([k, v]) => { try { if (v != null) localStorage.setItem(k, v); } catch {} });
      return false;
    }
  }

  // Which calls are paid. Clause 39A: remote recall is paid a minimum of 1 hour, and further calls within the hour of a paid
  // call attract no extra payment. Each paid call covers a block: from its start for 1 hour, or for as
  // long as it ran if longer. A call starting at or after the block's end is paid. A call that starts
  // inside the block but is still going when it ends is paid too, from the block's end (e.g. paid
  // block ends 6:30, call 6:10 for 30 min: paid from 6:30). Physical recalls are always claimable.
  function paidInfo(calls) {
    const HOUR = 36e5, info = new Map();
    let until = -Infinity;
    [...calls].sort((a, b) => a.time.localeCompare(b.time)).forEach((c) => {
      if (c.type === 'recall') { info.set(c.id, { paid: true, hours: 0 }); return; }
      const t = Math.floor(new Date(c.time).getTime() / 60000) * 60000;
      const end = t + (Number(c.duration) || 0) * 60000;
      const from = t >= until ? t : end > until ? until : null;
      if (from == null) { info.set(c.id, { paid: false, until }); return; }
      const hours = Math.max(1, (end - from) / HOUR);
      until = from + hours * HOUR;
      info.set(c.id, { paid: true, hours, from, carried: from !== t, until });
    });
    return info;
  }

  // The Settings card, the same in both sections.
  const card = () => `<h2 class="section-title">Hospital</h2>
    <div class="card">
      <p style="margin-bottom:12px">You’re using the app for <b>${short(current())}</b>.</p>
      <button class="btn soft" data-act="change-hospital">Change hospital</button>
      <p class="small muted" style="margin:16px 0 12px">Work somewhere else? Ask for it to be added to the app.</p>
      <button class="btn soft" data-act="add-hospital">Add a new hospital</button>
    </div>`;
  // For people set up at two hospitals: which one is showing.
  const tag = () => (others().some(saved)
    ? `<p class="center muted small" style="margin:14px 0 0">${short(current())} · <button class="link small" data-act="change-hospital" style="padding:6px 0">Change hospital</button></p>` : '');
  function sheet() {
    const here = short(current());
    const onNow = ((read(OC) || {}).shifts || []).some((s) => !s.end || (new Date(s.end) > new Date() && new Date(s.start) <= new Date()));
    return `<div class="choices" style="margin-bottom:14px">${others().map((id) => `<button type="button" class="choice" data-act="hospital-switch" data-to="${id}"><b>${short(id)}</b>
        <span>${saved(id) ? 'Already set up' : 'Needs setting up'}</span></button>`).join('')}</div>
      <p class="muted small" style="margin-bottom:12px">Your ${here} details and records are kept for when you switch back. Setting up a new hospital includes your employee number there.</p>
      ${onNow ? `<p class="note" style="margin-bottom:12px">You’re on call at ${here}. That on-call keeps running, but you’ll need to switch back to log its calls.</p>` : ''}
      <button type="button" class="btn outline" data-act="sheet-cancel">Cancel</button>`;
  }
  // The questions for adding a hospital are in the Overtime app; an unfinished one is picked up again for an hour.
  const newRequest = () => ({ step: 1, hospital: '', claimsTo: '', lastPaid: '', from: '', to: '', at: Date.now() });
  function eraseEverything() {
    const other = others().filter(saved).map(short).join(' and ');
    if (!confirm(`Erase ALL overtime, on-call periods, calls and details from this phone${other ? `, including everything saved for ${other}` : ''}?`)) return false;
    if (!confirm('Are you sure? This cannot be undone.')) return false;
    eraseSaved();
    [OT, OC, SECTION].forEach((k) => { try { localStorage.removeItem(k); } catch {} });
    return true;
  }
  const eraseSaved = () => LIST.forEach(([id]) => { try { localStorage.removeItem(SAVED + id); } catch {} });

  // Patient URNs and initials are only needed for the claim form: cleared 4 weeks after the claim is sent, for every
  // hospital on this phone. Everything else about the call stays. Claims not sent yet keep theirs.
  function clearOldPatients(oc) {
    const old = new Set(((oc && oc.shifts) || []).filter((s) => s.sentAt && Date.now() - new Date(s.sentAt) > 28 * 864e5).map((s) => s.id));
    const calls = ((oc && oc.calls) || []).filter((c) => old.has(c.shiftId) && (c.urn || c.patient));
    calls.forEach((c) => { c.urn = ''; c.patient = ''; c.cleared = true; });
    return calls.length > 0;
  }
  // RMH and Austin overtime can have a URN too.
  function clearOldOvertime(ot) {
    const list = ((ot && ot.entries) || []).filter((e) => e.urn && e.sentAt && Date.now() - new Date(e.sentAt) > 28 * 864e5);
    list.forEach((e) => { e.urn = ''; });
    return list.length > 0;
  }
  try {
    const oc = read(OC);
    if (clearOldPatients(oc)) localStorage.setItem(OC, JSON.stringify(oc));
    const ot = read(OT);
    if (clearOldOvertime(ot)) localStorage.setItem(OT, JSON.stringify(ot));
    LIST.forEach(([id]) => { const kept = read(SAVED + id); if (kept && [clearOldPatients(kept.oncall), clearOldOvertime(kept.overtime)].some(Boolean)) localStorage.setItem(SAVED + id, JSON.stringify(kept)); });
  } catch {}

  window.Hospitals = { DISCLAIMER, PERIOD_END, AUSTIN_TO, PUBLIC_HOLIDAYS, LIST, PENDING, paidInfo, current, saved, others, short, switchTo, card, tag, sheet, eraseSaved, eraseEverything, newRequest };
})();
