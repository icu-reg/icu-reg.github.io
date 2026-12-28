/* iPhone Home Screen apps can be told the screen is a status bar shorter than it is, leaving a gap under the
   bottom menu. overtime.css makes the page full height, which normally makes iOS hand over the whole screen a
   moment after opening. If it doesn't, 'short-screen' goes back to the reported height so the menu isn't cut off. */
(() => {
  'use strict';
  if (navigator.standalone !== true) return;
  const root = document.documentElement;
  let t;
  const check = () => {
    const portraitPhone = innerWidth === screen.width && innerHeight > innerWidth;
    root.classList.toggle('short-screen', portraitPhone && innerHeight < screen.height - 5);
  };
  const later = (ms) => { clearTimeout(t); t = setTimeout(check, ms); };
  later(1500);
  window.addEventListener('resize', () => later(300));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later(1500); });
})();
