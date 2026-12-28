/* Grampians Health: one "Medical Officer Overtime/Recall Claim Sheet" for overtime, phone calls and recalls.
   Fills in the blank form (form/grampians-claim.pdf). Positions are in points from the page's top left corner. */
(() => {
  'use strict';
  // The form's tick boxes, column by column, as printed.
  const COLUMNS = [
    [42.5, [['Anaes HMO/Int', 'A4155'], ['Anaes Reg', 'A4154'], ['Cardio HMO/Int', 'A4354'], ['Cardio Reg', 'A4353'], ['ED Reg/HMO/Int', 'B0007'], ['ENT HMO/Int', 'A5360'], ['ENT Reg', 'A5359'], ['Gastro HMO/Int', 'A5104']]],
    [201.5, [['Gastro Reg', 'A5103'], ['Gen Surg HMO/Int', 'A5357'], ['Gen Surg Reg', 'A5356'], ['Haem Reg/HMO/Int', 'A6104'], ['HITH HMO/Int', 'A5207'], ['HITH Reg', 'A5206'], ['ICU HMO/Int', 'A5207'], ['ICU Reg', 'A5652']]],
    [365.5, [['ID HMO/Int', 'A5604'], ['ID Reg', 'A5603'], ['Medical HMO/Int', 'A5207'], ['Medical Reg', 'A5206'], ['MH Reg/HMO/Int', 'H0260'], ['Neuro HMO/Int', 'A5854'], ['Neuro Reg', 'A5853'], ['O&G HMO/Int', 'A6005']]],
    [523.5, [['O&G Reg', 'A6004'], ['Onc Reg/HMO/Int', 'A6104'], ['Ortho HMO/Int', 'A6204'], ['Ortho Reg', 'A6203'], ['Paeds HMO/Int', 'A6404'], ['Paeds Reg', 'A6403'], ['Relief Reg/HMO', 'A5209'], ['Renal HMO/Int', 'A5207']]],
    [682.5, [['Renal Reg', 'A5206'], ['Resp HMO/Int', 'A5207'], ['Resp Reg', 'A5206'], ['Sub-Acute HMO/Int', 'F0254'], ['Sub-Acute Reg', 'F0253'], ['Urol HMO/Int', 'A7204'], ['Urol Reg', 'A7203']]],
  ];
  const BOXES = COLUMNS.flatMap(([x, list]) => list.map(([name, code], i) => ({ name, code, x, y: 101.8 + i * 11.75 })));
  // Only the boxes for the person's own level; everyone's if they haven't chosen one.
  const units = (level) => {
    const l = String(level || '');
    return BOXES.filter((b) => !l || (l.startsWith('reg') ? /Reg/ : /HMO/).test(b.name)).map(({ name, code }) => ({ name, code }));
  };
  const ROWS = 9, ROW_TOP = 236.8, ROW_H = 29.45;
  const TICK = { ot: 654.5, phone: 714.5, recall: 774.5 };
  const dmy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };

  // sheets: [{ periodEnd: 'YYYY-MM-DD' or '', rows: [{ date, urn, what, start, end, tick }] }]; person: { name, employeeId, signature }
  async function buildPdf(bytes, sheets, person, unit, submitted) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const src = await PDFDocument.load(bytes), out = await PDFDocument.create();
    out.setTitle('Medical Officer Overtime/Recall Claim Sheet');
    const font = await out.embedFont(StandardFonts.Helvetica);
    let sig = null;
    if (person.signature) { try { sig = await out.embedPng(person.signature); } catch { /* the typed name is used instead */ } }
    // The font has no emoji or unusual letters: swap those rather than fail to make the form.
    const safe = (s) => [...String(s || '').replace(/\s+/g, ' ')].map((c) => {
      for (const x of [c, c.normalize('NFD')[0], { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', ı: 'i' }[c] || '?']) { try { font.encodeText(x); return x; } catch { /* next */ } }
      return '?';
    }).join('');
    const box = BOXES.find((b) => b.name === unit);
    for (const sheet of sheets) {
      for (let i = 0; i < sheet.rows.length; i += ROWS) {
        const [page] = await out.copyPages(src, [0]);
        out.addPage(page);
        const H = page.getHeight();
        // Text that shrinks to fit its space; y is the baseline.
        const put = (text, x, y, max, size = 11, centre = false) => {
          const t = safe(text);
          let s = size;
          while (s > 5 && font.widthOfTextAtSize(t, s) > max) s -= 0.5;
          page.drawText(t, { x: centre ? x - font.widthOfTextAtSize(t, s) / 2 : x, y: H - y, size: s, font });
        };
        const tick = (x, y, k = 1) => [[-4, 0, -1, 3.5], [-1, 3.5, 4.5, -4]].forEach(([a, b, c, d]) => page.drawLine({
          start: { x: x + a * k, y: H - (y + b * k) }, end: { x: x + c * k, y: H - (y + d * k) }, thickness: 1.6, color: rgb(0, 0, 0) }));
        if (sheet.periodEnd) put(dmy(sheet.periodEnd), 112, 77.5, 98);
        put(person.name, 305, 77.5, 158);
        put(person.employeeId, 565, 77.5, 90);
        if (box) tick(box.x, box.y);
        sheet.rows.slice(i, i + ROWS).forEach((r, n) => {
          const mid = ROW_TOP + ROW_H * (n + 0.5);
          put(r.date, 71.2, mid + 3.2, 66, 9.5, true);
          put(r.urn, 166.5, mid + 3.5, 112, 11, true);
          // Up to three lines, smaller if it needs them.
          let size = 10, lines;
          for (; ; size -= 0.5) {
            lines = [''];
            safe(r.what).split(' ').forEach((w) => {
              const next = `${lines[lines.length - 1]} ${w}`.trim();
              if (font.widthOfTextAtSize(next, size) <= 253) lines[lines.length - 1] = next; else lines.push(w);
            });
            if (lines.length * size * 1.15 <= ROW_H - 3 || size <= 5) break;
          }
          lines.forEach((l, k) => put(l, 231, mid + size * 0.35 + (k - (lines.length - 1) / 2) * size * 1.15, 253, size));
          put(r.start, 525, mid + 3.7, 62, 11, true);
          put(r.end, 592.5, mid + 3.7, 58, 11, true);
          tick(TICK[r.tick], mid, 1.3);
        });
        if (sig) {
          const k = Math.min(150 / sig.width, 20 / sig.height);
          page.drawImage(sig, { x: 150, y: H - 526, width: sig.width * k, height: sig.height * k });
        } else put(person.name, 150, 524.5, 170);
        const [y, m, d] = submitted.split('-');
        put(d, 164, 538, 28, 10, true); put(m, 199, 538, 28, 10, true); put(y, 238, 538, 40, 10, true);
      }
    }
    return out.save();
  }
  window.Grampians = { units, buildPdf };
})();
