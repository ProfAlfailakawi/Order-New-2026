/* «المظهر» قبل أول رسم: تلقائي (يتبع الجهاز، وهو الأصل) أو نهاري أو ليلي.
   يضع html[data-theme="light"|"dark"] ويتابع تغيّر مظهر الجهاز حين يكون التفضيل تلقائيا.
   الواجهة تغيّر التفضيل عبر src/lib/themePref.ts. */
(function () {
  var KEY = 'alturath.theme';
  var root = document.documentElement;
  var mq = null;
  try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch (e) { /* قديم */ }
  function pref() {
    try { var v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark') return v; } catch (e) { /* */ }
    return 'auto';
  }
  function apply() {
    var p = pref();
    var dark = p === 'dark' || (p === 'auto' && !!(mq && mq.matches));
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-pref', p);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      if (!meta.getAttribute('data-light')) meta.setAttribute('data-light', meta.getAttribute('content') || '#183326');
      meta.setAttribute('content', dark ? '#0f1813' : meta.getAttribute('data-light'));
    }
  }
  window.__applyThemePref = apply;
  apply();
  if (mq) {
    var onChange = function () { if (pref() === 'auto') { apply(); try { window.dispatchEvent(new Event('theme-pref-changed')); } catch (e) { /* */ } } };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
})();
