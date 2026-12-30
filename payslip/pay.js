/* Gross pay for a fortnight, from the Doctors in Training (Victorian Public Health Sector) Enterprise Agreement 2022-2026.
   Clause numbers are in the comments. No page code here, so it can be tested on its own. */
(() => {
  'use strict';
  const RATES_FROM = '1 March 2025', MOU = 1.06; // 6% increase for doctors in training, October 2026 MOU
  // [id, name, weekly rate, full-time hours a week, pay code, group]. Table 1.1
  const LEVELS = [
    ['intern', 'Intern', 1638.49, 38, 'HM11', 'hmo'], ['hmo2', 'HMO Year 2', 1742.45, 38, 'HM12', 'hmo'], ['hmo3', 'HMO Year 3', 1888.94, 38, 'HM13', 'hmo'],
    ['reg1', 'Registrar Year 1', 2481.70, 43, 'HM25', 'reg'], ['reg2', 'Registrar Year 2', 2623.33, 43, 'HM26', 'reg'], ['reg3', 'Registrar Year 3', 2723.30, 43, 'HM27', 'reg'],
    ['reg4', 'Registrar Year 4', 2859.75, 43, 'HM28', 'reg'], ['reg5', 'Registrar Year 5', 3253.02, 43, 'HM29', 'reg'], ['reg6', 'Registrar Year 6 and above', 3415.81, 43, 'HM30', 'reg'],
    ['mo1', 'Medical Officer Year 1', 2305.31, 38, 'HM14', 'mo'], ['mo2', 'Medical Officer Year 2', 2450.07, 38, 'HM15', 'mo'], ['mo3', 'Medical Officer Year 3', 2593.86, 38, 'HM16', 'mo'],
    ['mo4', 'Medical Officer Year 4', 2738.20, 38, 'HM17', 'mo'], ['mo5', 'Medical Officer Year 5', 2882.42, 38, 'HM18', 'mo'], ['mo6', 'Medical Officer Year 6 and above', 3055.36, 38, 'HM20', 'mo'],
    ['smo1', 'Senior Medical Officer Year 1', 3239.63, 38, 'HM21', 'smo'], ['smo2', 'Senior Medical Officer Year 2', 3401.67, 38, 'HM22', 'smo'], ['smo3', 'Senior Medical Officer Year 3 and above', 3571.58, 38, 'HM23', 'smo'],
  ];
  const FIRST_YEAR = { hmo: 1638.49, reg: 2481.70, mo: 2305.31, smo: 3239.63 };
  const CME = { intern: 74.60, hmo: 90.90, mo: 90.90, smo: 90.90, reg: 118.90 }; // a week, fixed for the life of the agreement (Table 2.1)
  const KM = { small: 0.95, large: 1.16 }; // Table 2.3
  // Victorian public holidays (Business Victoria).
  const HOLIDAYS = {
    '2026-01-01': 'New Year’s Day', '2026-01-26': 'Australia Day', '2026-03-09': 'Labour Day', '2026-04-03': 'Good Friday', '2026-04-04': 'Easter Saturday', '2026-04-05': 'Easter Sunday',
    '2026-04-06': 'Easter Monday', '2026-04-25': 'Anzac Day', '2026-06-08': 'King’s Birthday', '2026-09-25': 'Grand Final Friday', '2026-11-03': 'Melbourne Cup', '2026-12-25': 'Christmas Day',
    '2026-12-26': 'Boxing Day', '2026-12-28': 'Boxing Day holiday', '2027-01-01': 'New Year’s Day', '2027-01-26': 'Australia Day', '2027-03-08': 'Labour Day', '2027-03-26': 'Good Friday',
    '2027-03-27': 'Easter Saturday', '2027-03-28': 'Easter Sunday', '2027-03-29': 'Easter Monday', '2027-04-25': 'Anzac Day', '2027-06-14': 'King’s Birthday', '2027-09-24': 'Grand Final Friday',
    '2027-11-02': 'Melbourne Cup', '2027-12-25': 'Christmas Day', '2027-12-26': 'Boxing Day', '2027-12-27': 'Christmas Day holiday', '2027-12-28': 'Boxing Day holiday',
  };
  // The weekday holiday given for one that fell on a weekend: only one of the two is paid when neither is worked (63.8).
  const STANDS_FOR = { '2026-12-28': '2026-12-26', '2027-12-27': '2027-12-25', '2027-12-28': '2027-12-26' };

  const p2 = (n) => String(n).padStart(2, '0');
  const day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
  const cents = (n) => Math.round((n + 1e-9) * 100) / 100;
  const mins = (t) => (/^\d\d:\d\d$/.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  const level = (id) => LEVELS.find((l) => l[0] === id);

  function rates(st) {
    const l = level(st.level); if (!l) return null;
    const up = st.mou === false ? 1 : MOU, own = parseFloat(st.customRate);
    const hourly = own > 0 ? own : l[2] * up / l[3];
    const full = l[3] * 2, part = parseFloat(st.partHours);
    const ordinary = st.partTime && part > 0 ? Math.min(part * 2, full) : full;
    // Evening shift: 2.5% of the first-year weekly rate for the group (37.3).
    return { level: l, hourly, weekly: hourly * l[3], full, ordinary, evening: cents(FIRST_YEAR[l[5]] * up * 0.025), cme: CME[l[0]] || CME[l[5]] };
  }

  // A shift's times in minutes from midnight on the day it starts.
  function shiftOf(e) {
    const s = mins(e.start), f = mins(e.finish);
    if (e.type !== 'work' || s === null || f === null) return null;
    const end = f > s ? f : f + 1440, gap = Math.min(Number(e.breakMins) || 0, end - s), mid = Math.round((s + end - gap) / 2);
    return { s, end, gapFrom: mid, gapTo: mid + gap, paid: end - s - gap, overnight: end > 1440, small: s < 390 }; // small: starts after midnight and before 6.30am
  }

  // days: { '2026-12-21': { type, start, finish, breakMins, early, late, ph, leave, leaveHours, oncall, calls, recalls: [hours], km } }
  function payslip(st, start, days) {
    const R = rates(st); if (!R) return null;
    const lines = [], notes = [], add = {}, list = Array.from({ length: 14 }, (_, i) => plus(start, i));
    const holiday = (d) => { const e = days[d]; return e && typeof e.ph === 'boolean' ? e.ph : !!HOLIDAYS[d]; };
    // Minutes of each kind, with the days they came from.
    const count = (kind, date, n) => { const a = add[kind] = add[kind] || { n: 0, days: {} }; a.n += n; a.days[date] = (a.days[date] || 0) + n; };

    const shifts = list.map((d) => ({ d, e: days[d] || {}, x: shiftOf(days[d] || {}) })).filter((x) => x.x);
    const leave = {}; let leaveMins = 0;
    list.forEach((d) => { const e = days[d] || {}; if (e.type !== 'leave') return; const n = Math.round((Number(e.leaveHours) || 0) * 60); leaveMins += n; const k = `leave-${e.leave || 'annual'}`; count(k, d, n); leave[k] = 1; });
    const worked = shifts.reduce((t, s) => t + s.x.paid, 0), ordinary = Math.round(R.ordinary * 60), full = R.full * 60;
    // Part-time: extra hours are at the ordinary rate up to full-time hours (36.4).
    const total = worked + leaveMins, over = Math.max(0, total - full), extra = Math.max(0, Math.min(total, full) - ordinary);
    let toOvertime = st.average ? 0 : Math.min(over, worked), firstOver = worked - toOvertime, seen = 0;

    shifts.forEach(({ d, e, x }) => {
      const dates = [plus(d, -1), d, plus(d, 1), plus(d, 2)], info = dates.map((k) => ({ ph: holiday(k), dow: day(k).getDay() }));
      const at = (m) => info[Math.floor(m / 1440) + 1];
      let first = 120; // overtime: the first 2 hours at 150%, then 200%; Sundays 200%; public holidays 250% (36.3)
      const overtime = (m) => { const i = at(m); let k = 'ot150'; if (i.ph) k = 'ot250'; else if (i.dow === 0 || first <= 0) k = 'ot200'; first--; count(k, d, 1); };
      for (let m = x.s - (Number(e.early) || 0); m < x.s; m++) overtime(m);
      for (let m = x.s; m < x.end; m++) {
        if (m >= x.gapFrom && m < x.gapTo) continue;
        if (seen++ >= firstOver) { overtime(m); continue; }
        // Only the highest penalty counts for any hour (42.7(d)): public holiday 150%, weekend 50%, night or Friday evening 25%.
        const i = at(m), friday = i.dow === 5 && m % 1440 >= 1080;
        if (i.ph) count('ph', d, 1);
        else if (i.dow === 6) count('sat', d, 1);
        else if (i.dow === 0) count('sun', d, 1);
        else if (x.overnight || x.small) count('night', d, 1);
        else if (friday) count('friday', d, 1);
      }
      for (let m = x.end; m < x.end + (Number(e.late) || 0); m++) overtime(m);
      // Evening shift allowance: a weekday shift finishing after 6pm the same day; on a Friday, the share worked before 6pm (37.3).
      const i = at(x.s);
      if (!x.overnight && !x.small && x.end > 1080 && !i.ph && i.dow !== 0 && i.dow !== 6) {
        const share = i.dow === 5 ? Math.max(0, 1080 - x.s) / (x.end - x.s) : 1;
        if (share) count('evening', d, share);
      }
    });

    list.forEach((d) => {
      const e = days[d] || {}, ph = holiday(d);
      // A public holiday on a day off: a day's ordinary pay, for full-time doctors (63.8).
      if (ph && !st.partTime && (e.type || 'off') === 'off' && !e.phRostered) {
        const twin = STANDS_FOR[d] || Object.keys(STANDS_FOR).find((k) => STANDS_FOR[k] === d), t = twin && list.includes(twin) && holiday(twin) ? days[twin] || {} : null;
        const twinWorked = t && t.type === 'work', twinPaid = t && twin < d && (t.type || 'off') === 'off' && !t.phRostered;
        if (!twinWorked && !twinPaid) count('phoff', d, R.level[3] / 5 * 60);
      }
      if (e.oncall) {
        count(ph ? 'oncallph' : 'oncall', d, 1);
        if (Number(e.calls) > 0) count('phone', d, Number(e.calls) * 60); // at least an hour each (39A)
        (e.recalls || []).forEach((h) => { const n = Math.max(3, Number(h) || 0) * 60; count('in150', d, 120); count('in200', d, n - 120); }); // at least 3 hours each (39.3)
        if (Number(e.km) > 0) count('km', d, Number(e.km));
      }
    });

    const r = R.hourly, sum = (k) => (add[k] || { n: 0 }).n;
    const line = (k, name, units, unit, rate, why, amount) => { if (units > 1e-9) lines.push({ key: k, name, units, unit, rate, amount: amount === undefined ? cents(units * rate) : amount, why, days: (add[k] || {}).days || null }); };
    const hours = (k, name, rate, why) => line(k, name, sum(k) / 60, 'h', rate, why);
    const base = Math.max(0, ordinary - leaveMins) / 60, training = R.level[5] === 'reg' ? base * 5 / 43 : 0;
    line('base', 'Ordinary hours', base - training, 'h', r, st.partTime ? 'Your contracted hours for the fortnight.' : 'Full-time doctors are paid the same ordinary hours every fortnight.');
    line('training', 'Training time', training, 'h', r, 'Registrars are paid 5 hours of training time a week, on top of 38.');
    const LEAVE = { annual: 'Annual leave', sick: 'Personal leave', study: 'Exam or conference leave', other: 'Other paid leave' };
    Object.keys(LEAVE).forEach((k) => hours(`leave-${k}`, LEAVE[k], r, 'Leave is paid at your ordinary rate, without penalties.'));
    line('extra', 'Extra hours at ordinary rate', extra / 60, 'h', r, 'Part-time doctors are paid the ordinary rate for extra hours, up to full-time hours.');
    hours('sat', 'Saturday penalty (extra 50%)', r * 0.5, 'Ordinary hours on a Saturday are paid at 150%. Your ordinary hours above cover the first 100%.');
    hours('sun', 'Sunday penalty (extra 50%)', r * 0.5, 'Ordinary hours on a Sunday are paid at 150%. Your ordinary hours above cover the first 100%.');
    hours('ph', 'Public holiday penalty (extra 150%)', r * 1.5, 'Hours worked on a public holiday are paid at 250%. Your ordinary hours above cover the first 100%.');
    hours('phoff', 'Public holiday on a day off', r, 'Full-time doctors get a day’s pay for a public holiday that falls on their day off.');
    hours('night', 'Night penalty (extra 25%)', r * 0.25, 'For every hour of a shift that finishes the next day, or starts between midnight and 6:30am. Weekend and public holiday hours get the higher penalty instead.');
    hours('friday', 'Friday evening penalty (extra 25%)', r * 0.25, 'For hours between 6pm and midnight on a Friday.');
    line('evening', 'Evening shift allowance', sum('evening'), 'shift', R.evening, 'For a weekday shift that finishes after 6pm. On a Friday it’s only the share of the shift before 6pm.');
    hours('ot150', 'Overtime at 150%', r * 1.5, 'The first 2 hours of overtime on a day.');
    hours('ot200', 'Overtime at 200%', r * 2, 'Overtime after the first 2 hours, and all overtime on a Sunday.');
    hours('ot250', 'Overtime at 250%', r * 2.5, 'Overtime on a public holiday.');
    line('oncall', 'On-call allowance', sum('oncall'), 'day', cents(R.weekly * 0.025), '2.5% of your weekly rate for each day on call.');
    line('oncallph', 'On-call allowance, public holiday', sum('oncallph'), 'day', cents(R.weekly * 0.035), '3.5% of your weekly rate for each public holiday on call.');
    hours('phone', 'Recall by phone at 150%', r * 1.5, 'Each paid call is at least 1 hour. More than one call within the hour is paid once.');
    hours('in150', 'Recall to hospital at 150%', r * 1.5, 'The first 2 hours of each time you went in. Each time is paid for at least 3 hours, travel included.');
    hours('in200', 'Recall to hospital at 200%', r * 2, 'After the first 2 hours of each time you went in.');
    line('cme', 'Education allowance (CME)', 2, 'week', cents(R.cme * R.ordinary / R.full), 'A set amount each week, less if you’re part-time.');
    line('km', 'Car allowance', sum('km'), 'km', KM[st.engine] || KM.small, 'For driving your own car when you’re called in.');

    if (over) notes.push({ key: 'over', hours: over / 60, full: R.full });
    if (!over && !st.partTime && total && total < full) notes.push({ key: 'under', hours: total / 60, full: R.full });
    if (Object.keys(leave).length && leaveMins > ordinary) notes.push({ key: 'leave' });
    return { start, end: plus(start, 13), rates: R, lines, notes, gross: cents(lines.reduce((t, l) => t + l.amount, 0)), worked: worked / 60, overtime: (sum('ot150') + sum('ot200') + sum('ot250')) / 60 };
  }
  const api = { LEVELS, HOLIDAYS, RATES_FROM, level, rates, payslip, shiftOf, plus, iso, day, cents };
  if (typeof window !== 'undefined') window.Pay = api; else globalThis.Pay = api;
})();
