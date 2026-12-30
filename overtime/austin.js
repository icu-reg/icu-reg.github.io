/* Austin Health has two claim forms: overtime, recalls and phone calls go on one (form/austin-overtime.pdf) and the on-call
   periods on the other (form/austin-oncall.pdf). Both go in one PDF. Positions are in points from the page's top left corner. */
(() => {
  'use strict';
  const FORMS = ['form/austin-overtime.pdf', 'form/austin-oncall.pdf'];
  const OT_Y = [208.8, 232.2, 255.5, 280, 303.8, 328.5, 352.8, 376.8];
  const OC_Y = [232.2, 252.2, 272.8, 293.2, 313.5, 334.8, 355, 375.2, 395.2, 415.8, 436, 456.2];
  // The boxes across the top and the signature line: left edge of each column, and each row's top and bottom.
  const TOP = [{ x: [206, 572], w: [240, 214], y: [[77.5, 99.8], [99.8, 121], [121, 142.5]], sign: [206, 414.8, 437.8, 526] },
    { x: [190, 565], w: [258, 238], y: [[60.2, 84], [84, 107.2], [107.2, 130.8]], sign: [205, 477.2, 500.8, 559] }];
  const dmy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  const hrs = (mins) => String(Math.round(mins / 0.6) / 100);

  // sheets: [{ periodEnd, rows: [{ date, type, what, start, end, mins }], onCall: [{ from, to: { date, day, time }, mins }], comments }]
  async function buildPdf([otBytes, ocBytes], sheets, person, extra, submitted) {
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const src = [await PDFDocument.load(otBytes), await PDFDocument.load(ocBytes)], out = await PDFDocument.create();
    out.setTitle('Doctors in Training claim forms');
    const font = await out.embedFont(StandardFonts.Helvetica);
    let sig = null;
    if (person.signature) { try { sig = await out.embedPng(person.signature); } catch { /* the typed name is used instead */ } }
    const safe = (s) => [...String(s || '').replace(/\s+/g, ' ')].map((c) => {
      for (const x of [c, c.normalize('NFD')[0], { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', ı: 'i' }[c] || '?']) { try { font.encodeText(x); return x; } catch { /* next */ } }
      return '?';
    }).join('');
    // A page of one of the forms, with the details every page has.
    async function page(kind, periodEnd) {
      const [pg] = await out.copyPages(src[kind], [0]);
      out.addPage(pg);
      const H = pg.getHeight(), t = TOP[kind];
      const put = (text, x, y, max, size = 10.5, centre = false) => {
        const s0 = safe(text);
        let s = size;
        while (s > 4.5 && font.widthOfTextAtSize(s0, s) > max) s -= 0.25;
        pg.drawText(s0, { x: centre ? x - font.widthOfTextAtSize(s0, s) / 2 : x, y: H - y, size: s, font });
      };
      const wrap = (text, x, mid, max, height, size) => {
        let lines;
        for (; ; size -= 0.25) {
          lines = [''];
          safe(text).split(' ').forEach((w) => {
            const next = `${lines[lines.length - 1]} ${w}`.trim();
            if (font.widthOfTextAtSize(next, size) <= max) lines[lines.length - 1] = next; else lines.push(w);
          });
          if (lines.length * size * 1.12 <= height || size <= 4.5) break;
        }
        lines.forEach((l, k) => put(l, x, mid + size * 0.35 + (k - (lines.length - 1) / 2) * size * 1.12, max, size));
      };
      [[person.name, person.employeeId], [extra.unit, extra.costCentre], [dmy(periodEnd), extra.classification]].forEach((pair, r) => pair.forEach((v, c) =>
        put(v, t.x[c], (t.y[r][0] + t.y[r][1]) / 2 + 4, t.w[c], 11)));
      const [sx, y0, y1, dx] = t.sign;
      if (sig) {
        const k = Math.min(180 / sig.width, (y1 - y0 - 3) / sig.height);
        pg.drawImage(sig, { x: sx, y: H - y1 + 1.5, width: sig.width * k, height: sig.height * k });
      } else put(person.name, sx, (y0 + y1) / 2 + 4, 230, 11);
      put(dmy(submitted), dx, (y0 + y1) / 2 + 4, 200, 11);
      return { put, wrap };
    }
    for (const sheet of sheets) {
      const nOt = OT_Y.length - 1, nOc = OC_Y.length - 1;
      for (let i = 0; i < sheet.rows.length; i += nOt) {
        const { put, wrap } = await page(0, sheet.periodEnd), rows = sheet.rows.slice(i, i + nOt);
        rows.forEach((r, n) => {
          const mid = (OT_Y[n] + OT_Y[n + 1]) / 2, y = mid + 3.6;
          put(r.date, 91.5, y, 76, 10.5, true); put(r.type, 166.2, y, 60, 11, true);
          wrap(r.what, 206, mid, 307, OT_Y[n + 1] - OT_Y[n] - 3, 10);
          put(r.start, 542.8, y, 40, 10.5, true); put(r.end, 587, y, 36, 10.5, true);
          if (r.mins) put(hrs(r.mins), 630.2, y, 40, 10.5, true);
        });
        const total = hrs(rows.reduce((t, r) => t + r.mins, 0));
        wrap([`${total} hour${total === '1' ? '' : 's'}`, i === 0 ? sheet.comments : ''].filter(Boolean).join('. '), 192, 386, 455, 16, 10);
      }
      for (let i = 0; i < sheet.onCall.length; i += nOc) {
        const { put } = await page(1, sheet.periodEnd);
        sheet.onCall.slice(i, i + nOc).forEach((r, n) => {
          const y = (OC_Y[n] + OC_Y[n + 1]) / 2 + 3.6, c = (v, x, w) => put(v, x, y, w, 10.5, true);
          c(r.from.date, 59.5, 60); c(r.from.day, 130, 70); c(r.from.time, 205, 70);
          c(r.to.date, 279, 64); c(r.to.day, 349.5, 66); c(r.to.time, 420.3, 64);
          c(hrs(r.mins), 491, 66); c('GOC', 564, 68);
        });
      }
    }
    return out.save();
  }
  window.Austin = { FORMS, buildPdf };
})();
