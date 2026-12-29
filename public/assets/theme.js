/* KUWEZESHANA – Day / Night view. Loaded in <head> so the chosen view applies before the page is drawn.
   Nothing chosen = follow the phone's or computer's own setting. The choice is remembered on this device. */
'use strict';
(() => {
  const KEY = 'kw_theme', root = document.documentElement;
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false, addEventListener() {} };
  try { const t = localStorage.getItem(KEY); if (t === 'light' || t === 'dark') root.dataset.theme = t; } catch (e) { /* storage blocked: follow the device */ }
  const current = () => root.dataset.theme || (mq.matches ? 'dark' : 'light');
  // eslint-disable-next-line no-undef
  const sw = () => !String((typeof K !== 'undefined' && K.lang) || root.lang || 'sw').toLowerCase().startsWith('en');
  function paint() {
    const dark = current() === 'dark';
    const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = dark ? '#0a1a2c' : '#0b3d6b';
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      const text = dark ? (sw() ? '☀ Mchana' : '☀ Day') : (sw() ? '☾ Usiku' : '☾ Night');
      if (b.textContent !== text) b.textContent = text;
      b.setAttribute('aria-pressed', String(dark));
      b.title = dark ? (sw() ? 'Badilisha kuwa mwonekano wa mchana' : 'Switch to day view') : (sw() ? 'Badilisha kuwa mwonekano wa usiku' : 'Switch to night view');
    });
  }
  function set(t) { root.dataset.theme = t; try { localStorage.setItem(KEY, t); } catch (e) { /* not remembered */ } paint(); }
  window.KWTheme = { get: current, set, toggle: () => set(current() === 'dark' ? 'light' : 'dark'), paint };
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-theme-toggle]'); if (b) { e.preventDefault(); window.KWTheme.toggle(); } });
  mq.addEventListener && mq.addEventListener('change', paint);
  // pages redraw often: label any new Day / Night buttons (and follow language changes) on the next frame
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } };
  new MutationObserver(later).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['lang'] });
  paint();
})();
