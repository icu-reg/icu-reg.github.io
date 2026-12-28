/* Anonymous totals for the person who runs the app: phones it's been added to, and claims made with it.
   Only the bare event name is sent to the same visitor counter (GoatCounter) that counts app opens:
   never names, hospitals, patients, times or pay. */
(() => {
  'use strict';
  const QUEUE = 'ot-usage-queue', PHONE = 'ot-usage-phone';
  const TITLES = { 'added-to-home-screen': 'App added to a Home Screen', 'claim-overtime': 'Overtime claim form made', 'claim-on-call': 'On-call claim form made' };
  const read = () => { try { return JSON.parse(localStorage.getItem(QUEUE)) || []; } catch { return []; } };
  const write = (q) => { try { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q)); else localStorage.removeItem(QUEUE); } catch {} };
  // Counts wait on the phone until the counter has loaded, so ones made without signal aren't lost.
  function flush() {
    const g = window.goatcounter;
    if (!g || !g.count || !navigator.onLine) return;
    const q = read();
    write([]);
    // no_session: count every one, even two in a day or from phones sharing the hospital's wifi.
    q.forEach((path) => g.count({ path, title: TITLES[path] || path, event: true, no_session: true }));
  }
  function add(path) { write([...read(), path].slice(-50)); flush(); }
  // One count per claim: making the same form again doesn't add another. Returns true if the items changed.
  function claim(kind, items) {
    const fresh = items.filter((x) => !x.counted);
    if (!fresh.length) return false;
    fresh.forEach((x) => { x.counted = true; });
    add('claim-' + kind);
    return true;
  }
  window.Usage = { claim };

  // The first time it's opened from the Home Screen on this phone.
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  try { if (standalone && !localStorage.getItem(PHONE)) { localStorage.setItem(PHONE, '1'); add('added-to-home-screen'); } } catch {}
  let tries = 0;
  const t = setInterval(() => { if ((window.goatcounter && window.goatcounter.count) || ++tries > 60) { clearInterval(t); flush(); } }, 500);
  window.addEventListener('online', flush);
})();
