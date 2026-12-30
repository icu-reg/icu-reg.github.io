// Builds one self-contained practice copy of Vic Claims: node tools/practice.mjs <output.html>
// Made-up details, kept in memory only. Nothing is saved, counted or emailed. The contact address is swapped for a made-up one.
import { readFileSync as rd, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const text = (p) => rd(new URL(p, root), 'utf8');
const data = (p, type) => `data:${type};base64,${rd(new URL(p, root)).toString('base64')}`;
const icon = data('overtime/icons/vic-claims-192.png', 'image/png');
const adapt = (js) => js
  .replace(/\blocalStorage\b/g, '__store').replace(/(?<![\w.'"-])location\b(?=[.\)])/g, '__loc')
  .replace(/\bhistory\.replaceState\(/g, '__hist(').replace(/\bfetch\((formUrl\(\)|u)\)/g, '__form($1)')
  .replace(/(?:\.\.\/)*icons\/(?:vic-claims|icon)-\d+\.png/g, icon);
const safe = (js) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

function page(file, base) {
  return text(file)
    .replace(/<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*>\n?/g, '').replace(/<meta property="og:image"[^>]*>\n?/, '')
    .replace(/<script data-goatcounter[^>]*><\/script>/, '')
    .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, h) => `<style>${text(new URL(h, new URL(base, root)).pathname.slice(root.pathname.length))}</style>`)
    .replace(/<script>([\s\S]*?)<\/script>/g, (_, js) => `<script>${safe(adapt(js))}</script>`)
    .replace(/<script src="([^"]+)"><\/script>/g, (_, h) => {
      const p = new URL(h, new URL(base, root)).pathname.slice(root.pathname.length);
      if (/usage\.js$/.test(p)) return '<script>window.Usage = { claim() {}, registered() {} };</script>';
      if (/screen\.js$/.test(p)) return '';
      if (/contact\.js$/.test(p)) return `<script>${safe(adapt(text(p)).replace(/[\w.]+@gmail\.com/g, 'practice@example.com'))}</script>`;
      return `<script>${safe(p.startsWith('vendor/') ? text(p) : adapt(text(p)))}</script>`;
    })
    .replace('</head>', () => `<style>${CSS}</style></head>`).replace('</body>', '<script>__bar();</script></body>');
}
const CSS = `
#practice { position: fixed; z-index: 99; top: 0; left: 0; right: 0; height: 44px; display: flex; gap: 8px; align-items: center; justify-content: center;
  background: #ffcf57; color: #2b2100; font: 600 14px -apple-system, "Segoe UI", Roboto, sans-serif; padding: 0 10px; }
#practice select { font: inherit; color: inherit; background: #fff; border: 0; border-radius: 8px; padding: 5px 8px; min-width: 0; }
html { min-height: 100% !important; }
body { position: fixed !important; top: 44px !important; transform: translateZ(0); }
@media (min-width: 600px) {
  html { background: #8a90a3 !important; }
  body { left: calc(50% - 195px) !important; right: auto !important; width: 390px !important; bottom: max(0px, calc(100% - 888px)) !important; }
  dialog { max-width: 390px !important; margin-left: auto !important; margin-right: auto !important; }
}`;
const runtime = () => {
  const mem = new Map();
  window.__store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
  let url = new URL('https://icu-reg.github.io/overtime/');
  const note = (t) => { const el = document.querySelector('#practice span'); if (el) { el.textContent = t; setTimeout(() => { el.textContent = 'Practice'; }, 4000); } };
  const go = (to) => {
    if (/^mailto:/.test(to)) { note('No email in practice'); return; }
    const next = new URL(to, url);
    if (next.origin !== url.origin) { note('Link off in practice'); return; }
    url = next; setTimeout(show, 0);
  };
  window.__loc = { get href() { return url.href; }, set href(v) { go(v); }, get search() { return url.search; }, get pathname() { return url.pathname; }, get origin() { return url.origin; }, protocol: 'practice:', replace: go, assign: go, reload: () => go(url.href) };
  window.__hist = () => { url = new URL(url.pathname, url); };
  window.__form = async (f) => new Response(Uint8Array.from(atob(FORMS[f]), (c) => c.charCodeAt(0)));
  for (const k of ['share', 'canShare']) try { Object.defineProperty(navigator, k, { value: undefined, configurable: true }); } catch {}
  try { Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }); } catch {}
  // Some viewers block pop-up questions, which then answer "no" straight away: treat those as yes.
  const ask = window.confirm.bind(window);
  window.confirm = (m) => { const t = performance.now(); let a = false; try { a = ask(m); } catch {} return a || performance.now() - t < 20; };
  function show() {
    for (let i = setTimeout(() => {}, 0); i > 0; i -= 1) { clearTimeout(i); clearInterval(i); }
    delete window.ONCALL_EMBED;
    const html = /\/oncall\//.test(url.pathname) ? PAGES.oncall : PAGES.overtime;
    document.open(); document.write(html); document.close();
  }
  const at = (h) => new Date(Date.now() + h * 36e5).toISOString();
  const day = (n) => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const start = {
    registrar: ['Registrar', 'reg3', 'alfred'], oncall: ['Registrar, on call now', 'reg3', 'alfred'], monash: ['Monash registrar', 'reg3', 'monash'], grampians: ['Grampians registrar', 'reg3', 'grampians'], rmh: ['Royal Melbourne registrar', 'reg3', 'rmh'], austin: ['Austin registrar', 'reg3', 'austin'],
    hmo: ['HMO (overtime only)', 'hmo2', 'alfred'], fresh: ['New user: set-up'],
  };
  let who = 'registrar';
  function begin(k) {
    who = k; mem.clear();
    const [, level, workplace] = start[k];
    if (level) {
      const reg = level === 'reg3', e = (id, ago, s, f, x) => ({ id, date: day(ago), start: s, finish: f, reason: '1', kind: 'late', ...x });
      mem.set('overtime-log-v1', JSON.stringify({ settings: { onboarded: true, name: 'Sam Practice', employeeId: '000000', level, workplace, lastUnit: 'ICU', yearGreeted: 2100 },
        entries: workplace === 'monash' ? [] : [e('a', 1, '17:00', '19:30'), e('b', 9, '17:00', '18:00', { sentAt: at(-24 * 6) }), e('c', 32, '17:00', '20:00', { sentAt: at(-24 * 25) })] }));
      if (reg) mem.set('oncall-log-v1', JSON.stringify({ settings: { onboarded: true, monashTo: 'practice@example.com' },
        shifts: [{ id: 's1', start: at(-24 * 8), end: at(-24 * 8 + 14), sentAt: at(-24 * 6) }, ...(k === 'oncall' ? [{ id: 's2', start: at(-3), end: null }] : [])],
        calls: [{ id: 'k1', shiftId: 's1', time: at(-24 * 8 + 3), type: 'phone', duration: 20, urn: '0000001' }, ...(k === 'oncall' ? [{ id: 'k2', shiftId: 's2', time: at(-1.5), type: 'phone', duration: 10, urn: '0000002' }] : [])] }));
    }
    url = new URL(k === 'oncall' || k === 'monash' ? 'https://icu-reg.github.io/overtime/oncall/' : 'https://icu-reg.github.io/overtime/');
    setTimeout(show, 0);
  }
  window.__bar = () => {
    const bar = document.createElement('div'); bar.id = 'practice';
    bar.innerHTML = `<span>Practice</span><select aria-label="Practise as">${Object.entries(start).map(([k, v]) => `<option value="${k}"${k === who ? ' selected' : ''}>${v[0]}</option>`).join('')}</select><select aria-label="Start over"><option>Reset</option><option value="1">Start over</option></select>`;
    ['click', 'change', 'input'].forEach((t) => bar.addEventListener(t, (ev) => ev.stopPropagation()));
    const [as, over] = bar.querySelectorAll('select');
    as.onchange = () => begin(as.value); over.onchange = () => begin(who);
    document.documentElement.append(bar);
    // Viewers that block forms swallow the submit, so hand it to the app directly.
    document.addEventListener('click', (ev) => {
      const b = ev.target.closest?.('button[type=submit]');
      if (!b || !b.form) return;
      ev.preventDefault();
      b.form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: b }));
    });
    window.addEventListener('click', (ev) => { const a = ev.target.closest?.('a[href]'); if (a && !a.download && !/^(blob|data):/.test(a.href)) { ev.preventDefault(); go(a.getAttribute('href')); } });
  };
  begin(who);
};
const js = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const pages = { overtime: page('overtime/index.html', 'overtime/'), oncall: page('overtime/oncall/index.html', 'overtime/oncall/') };
const forms = Object.fromEntries(['form/unrostered-overtime-claim.pdf', 'form/grampians-claim.pdf', 'form/rmh-claim.pdf', 'form/austin-overtime.pdf', 'form/austin-oncall.pdf'].map((f) => [f, rd(new URL('overtime/' + f, root)).toString('base64')]));
writeFileSync(process.argv[2], `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vic Claims practice</title></head><body><script>const PAGES = ${js(pages)}, FORMS = ${js(forms)};\n(${runtime})();</script></body></html>`);
