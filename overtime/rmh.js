/* Royal Melbourne Hospital: one claim form for unrostered overtime (left), recalls (right) and general on call (tick boxes).
   Fills in the blank form (form/rmh-claim.pdf). Positions are in points from the page's bottom left corner. */
(() => {
  'use strict';
  const PAY_TO = 'MHPayData@mh.org.au, rmh-mwu@mh.org.au'; // payroll and medical workforce: claims go to both
  // Overtime reasons as numbered on the form. "Other" (5) is spelled out in the comments.
  const REASONS = {
    1: { short: 'Clinical need', desc: '' }, 2: { short: 'Ward round / handover', desc: '' }, 3: { short: 'Theatre case', desc: '' },
    4: { short: 'Admin / paperwork', desc: '' }, 5: { short: 'Other', desc: '' },
  };
  const RECALL = { 1: 'Phone advice', 2: 'Clinical review request', 3: 'Return to theatre', 4: 'Other' };
  const recallCode = (c) => (RECALL[c.code] ? String(c.code) : c.type === 'recall' ? '2' : '1');
  const OT_ROWS = 14, RECALL_ROWS = 21;
  const otY = (n) => 505 - 17 * n;
  // The lower recall rows are not evenly spaced.
  const RECALL_Y = [...Array.from({ length: 14 }, (_, n) => 505 - 17 * n), 269.2, 256.2, 242.6, 227.1, 210.2, 193.3, 176.1];
  // Centre and width of each column.
  const OT = { date: [43, 38], start: [85, 38], end: [127.5, 38], hours: [163.5, 25], why: [336, 45] }, OT_TEXT = [181, 128];
  const RC = { date: [384.5, 36], start: [425.5, 38], end: [468, 38], hours: [503.5, 25], why: [659.5, 38], type: [701.5, 38] }, RC_TEXT = [521, 115];
  // Tick boxes: Monday to Friday, then Saturday and Sunday (up to 16 hours, over 16 hours).
  const DAY_X = { 1: 55.4, 2: 103.6, 3: 151.8, 4: 213.2, 5: 264.7 }, END_X = { 6: [26, 113], 0: [203.3, 286.9] };
  const DAY_Y = [227, 197.6], END_Y = [212, 182.7];
  const dmy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  const hrs = (mins) => String(Math.round(mins / 0.6) / 100);

  // sheets: [{ periodEnd, ot: [{ date, start, end, mins, text, code }], recalls: [{ ..., type }], onCall: [{ week, day, hours }], comments }]
  async function buildPdf(bytes, sheets, person, department, submitted) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const src = await PDFDocument.load(bytes), out = await PDFDocument.create();
    out.setTitle('Unrostered Overtime, General On Call and Recall Claim Form');
    const font = await out.embedFont(StandardFonts.Helvetica);
    let sig = null;
    if (person.signature) { try { sig = await out.embedPng(person.signature); } catch { /* the typed name is used instead */ } }
    const safe = (s) => [...String(s || '').replace(/\s+/g, ' ')].map((c) => {
      for (const x of [c, c.normalize('NFD')[0], { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', ı: 'i' }[c] || '?']) { try { font.encodeText(x); return x; } catch { /* next */ } }
      return '?';
    }).join('');
    for (const sheet of sheets) {
      const pages = Math.max(1, Math.ceil(sheet.ot.length / OT_ROWS), Math.ceil(sheet.recalls.length / RECALL_ROWS));
      for (let i = 0; i < pages; i += 1) {
        const [page] = await out.copyPages(src, [0]);
        out.addPage(page);
        const put = (text, x, y, max, size = 9, centre = false) => {
          const t = safe(text);
          let s = size;
          while (s > 4 && font.widthOfTextAtSize(t, s) > max) s -= 0.25;
          page.drawText(t, { x: centre ? x - font.widthOfTextAtSize(t, s) / 2 : x, y, size: s, font });
        };
        // Up to `most` lines around the middle (or down from the top), smaller if they need it.
        const wrap = (text, x, mid, max, height, size, top = false) => {
          let lines;
          for (; ; size -= 0.25) {
            lines = [''];
            safe(text).split(' ').forEach((w) => {
              const next = `${lines[lines.length - 1]} ${w}`.trim();
              if (font.widthOfTextAtSize(next, size) <= max) lines[lines.length - 1] = next; else lines.push(w);
            });
            if (lines.length * size * 1.1 <= height || size <= 4) break;
          }
          lines.forEach((l, k) => put(l, x, top ? mid - size - k * size * 1.15 : mid - size * 0.35 - (k - (lines.length - 1) / 2) * size * 1.1, max, size));
        };
        const tick = (x, y) => [[-3, 0, -0.8, -2.8], [-0.8, -2.8, 3.8, 3.6]].forEach(([a, b, c, d]) => page.drawLine({
          start: { x: x + a, y: y + b }, end: { x: x + c, y: y + d }, thickness: 1.5, color: rgb(0, 0, 0) }));
        const row = (r, y, cols, [tx, tw]) => {
          put(r.date, cols.date[0], y - 3, cols.date[1], 8.5, true);
          put(r.start, cols.start[0], y - 3, cols.start[1], 9, true);
          put(r.end, cols.end[0], y - 3, cols.end[1], 9, true);
          if (r.mins) put(hrs(r.mins), cols.hours[0], y - 3, cols.hours[1], 9, true);
          wrap(r.text, tx, y, tw, 14, 8.5);
          put(r.code, cols.why[0], y - 3, cols.why[1], 9, true);
          if (cols.type) put(r.type, cols.type[0], y - 3, cols.type[1], 9, true);
        };
        put(person.name, 110, 555, 163, 10);
        put(person.employeeId, 365, 555, 85, 10);
        put(department, 550, 555, 86, 10);
        put(dmy(sheet.periodEnd), 733, 555, 95, 10, true);
        const ot = sheet.ot.slice(i * OT_ROWS, (i + 1) * OT_ROWS);
        ot.forEach((r, n) => row(r, otY(n), OT, OT_TEXT));
        if (ot.length) put(hrs(ot.reduce((t, r) => t + r.mins, 0)), 163.5, 266, 25, 9, true);
        sheet.recalls.slice(i * RECALL_ROWS, (i + 1) * RECALL_ROWS).forEach((r, n) => row(r, RECALL_Y[n], RC, RC_TEXT));
        if (i === 0) {
          sheet.onCall.forEach(({ week, day, hours }) => (DAY_X[day] ? tick(DAY_X[day], DAY_Y[week]) : tick(END_X[day][hours > 16 ? 1 : 0], END_Y[week])));
          if (sheet.comments) wrap(sheet.comments, 408, 151, 372, 44, 9, true);
        }
        put(person.name, 332, 88, 125, 9.5);
        if (sig) {
          const k = Math.min(95 / sig.width, 17 / sig.height);
          page.drawImage(sig, { x: 502, y: 86, width: sig.width * k, height: sig.height * k });
        } else put(person.name, 502, 88, 95, 9.5);
        put(dmy(submitted), 627, 88, 80, 9.5);
      }
    }
    return out.save();
  }
  window.Rmh = { PAY_TO, REASONS, RECALL, recallCode, buildPdf };
})();
