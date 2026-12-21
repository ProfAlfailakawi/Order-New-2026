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
    // «only»: بلا هذه الكلمة يعيد Safari (Adaptive Dark Mode) تلوين النهاري على جهاز ليلي.
    root.style.colorScheme = dark ? 'dark' : 'only light';
    // Both tags (light and dark media) carry the chosen colour, so a «نهاري» or «ليلي» choice wins over the device.
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', dark ? '#0f1813' : '#183326');
  }
  window.__applyThemePref = apply;
  apply();
  if (mq) {
    var onChange = function () { if (pref() === 'auto') { apply(); try { window.dispatchEvent(new Event('theme-pref-changed')); } catch (e) { /* */ } } };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
})();
