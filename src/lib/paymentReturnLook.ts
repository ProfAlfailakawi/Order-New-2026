/**
 * شكل صفحة العودة من بوابة الدفع (‎/api/payment-return في server.ts)، وهو شكلٌ فقط:
 * لا يقرأ حالة الدفع ولا رقم الطلب ولا يكتبهما. تذكرة المطبخ نفسها من public/updating.html
 * بألوان هوية «النول». كل ما هنا نصّ ثابت لا تدخله قيمة من الطلب.
 *
 * المظهر يتبع اختيار الزبون في الموقع (alturath.theme) وإلا الجهاز. السطر داخل الصفحة لا ملفاً
 * خارجياً، حتى لا تنتظر العودة من الدفع أي تحميل. و«only light» تمنع Safari (Adaptive Dark Mode)
 * من إعادة تلوين النهاري على جهاز ليلي.
 */
export const PAYMENT_RETURN_HEAD = `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<script>
(function () {
  var pref = "";
  try { pref = localStorage.getItem("alturath.theme") || ""; } catch (e) {}
  if (pref === "light" || pref === "dark") document.documentElement.setAttribute("data-theme", pref);
})();
</script>
<style>
@font-face{font-family:"Tajawal Local";font-weight:400;font-display:swap;src:local("Tajawal"),local("Tajawal-Regular"),url("/fonts/766bb6d148.woff2") format("woff2")}
@font-face{font-family:"Tajawal Local";font-weight:700;font-display:swap;src:local("Tajawal Bold"),local("Tajawal-Bold"),url("/fonts/219658d1f2.woff2") format("woff2")}
:root{
  --bg:#fff7e8;--paper:#fffaf0;--ink:#12301f;--muted:#5b564f;--seam:rgb(18 48 31 / .16);--dots:rgb(18 48 31 / .28);
  --saffron:#c8942f;--saffron-ink:#7a5614;--madder:#a9262b;--palm:#12301f;--steam:#b9a98a;
  --btn:#12301f;--btn-ink:#fff8e6;--ok:#1f4d2e;--bad:#a9262b;--shadow:0 24px 60px -28px rgba(63,45,20,.38),0 2px 0 rgba(63,45,20,.05);
  color-scheme:only light;
}
:root[data-theme="dark"]{
  --bg:#0c1a13;--paper:#13261c;--ink:#f7efde;--muted:#c2b9a3;--seam:rgb(247 239 222 / .12);--dots:rgb(247 239 222 / .26);
  --saffron:#e7bf5e;--saffron-ink:#e7bf5e;--madder:#c9454a;--palm:#2f6b4a;--steam:#8f9a86;
  --btn:#e7bf5e;--btn-ink:#12301f;--ok:#7fd3a8;--bad:#f0958f;--shadow:0 30px 70px -30px rgba(0,0,0,.8);
  color-scheme:dark;
}
@media (prefers-color-scheme:dark){
  :root:not([data-theme="light"]){
    --bg:#0c1a13;--paper:#13261c;--ink:#f7efde;--muted:#c2b9a3;--seam:rgb(247 239 222 / .12);--dots:rgb(247 239 222 / .26);
    --saffron:#e7bf5e;--saffron-ink:#e7bf5e;--madder:#c9454a;--palm:#2f6b4a;--steam:#8f9a86;
    --btn:#e7bf5e;--btn-ink:#12301f;--ok:#7fd3a8;--bad:#f0958f;--shadow:0 30px 70px -30px rgba(0,0,0,.8);
    color-scheme:dark;
  }
}
*{box-sizing:border-box}
html{background:var(--bg)}
body{
  margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;
  background:var(--bg);color:var(--ink);overflow-x:hidden;
  font-family:"Tajawal Local","Tajawal",-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans Arabic",Tahoma,sans-serif;
  -webkit-font-smoothing:antialiased;
}
.room{flex:1;display:flex;align-items:center;justify-content:center;padding:max(28px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) 36px max(16px,env(safe-area-inset-left))}
.card{position:relative;width:100%;max-width:400px;padding:30px 22px 28px;background:var(--paper);border-radius:6px;box-shadow:var(--shadow);text-align:center}
.card::before,.card::after{content:"";position:absolute;inset-inline:0;height:10px;background:radial-gradient(circle at 9px 50%,var(--bg) 4.2px,transparent 4.8px) 0 0/18px 10px repeat-x}
.card::before{top:-5px}
.card::after{bottom:-5px}
.kicker{display:flex;align-items:center;gap:8px;margin:0;font-size:12px;font-weight:700;color:var(--saffron-ink)}
.kicker::before,.kicker::after{content:"";flex:1;border-top:1px dashed var(--seam)}
.dallah{display:block;width:104px;height:121px;margin:20px auto 10px;color:var(--ink)}
.dallah .line{fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.dallah .belt{fill:none;stroke:var(--saffron);stroke-width:2.2;stroke-dasharray:3 4;stroke-linecap:round}
.dallah .ember{fill:var(--madder)}
.steam path{fill:none;stroke:var(--steam);stroke-width:2.2;stroke-linecap:round;opacity:.7;animation:rise 2.4s ease-in-out infinite}
.steam path:nth-child(2){animation-delay:.4s}
.steam path:nth-child(3){animation-delay:.8s}
h1{margin:0;font-size:22px;font-weight:700;line-height:1.5}
.card p.lead{margin:6px 0 0;font-size:15px;line-height:1.8;color:var(--muted)}
.icon{margin:18px 0 6px;font-size:48px;line-height:1.2}
.success{color:var(--ok)}
.error{color:var(--bad)}
.btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;margin-top:20px;padding:0 20px;border-radius:18px;background:var(--btn);color:var(--btn-ink);font-size:15px;font-weight:700;text-decoration:none}
.btn:focus-visible{outline:3px solid var(--saffron);outline-offset:3px}
.sadu{flex:none;padding:7px 0 calc(7px + env(safe-area-inset-bottom));background:var(--palm);display:flex;flex-direction:column;gap:3px}
.sadu i{display:block;height:2px;background:repeating-linear-gradient(90deg,var(--saffron) 0 6px,transparent 6px 10px)}
.sadu b{display:block;height:18px;background:linear-gradient(135deg,var(--palm) 25%,transparent 25%) 0 0/18px 18px,linear-gradient(225deg,var(--palm) 25%,transparent 25%) 0 0/18px 18px,linear-gradient(315deg,var(--palm) 25%,transparent 25%) 0 0/18px 18px,linear-gradient(45deg,var(--palm) 25%,transparent 25%) 0 0/18px 18px,linear-gradient(90deg,var(--madder) 50%,#e7bf5e 50%) 0 0/36px 18px}
@keyframes rise{0%,100%{opacity:.25;transform:translateY(3px)}50%{opacity:.95;transform:translateY(-3px)}}
@media (prefers-reduced-motion:reduce){.steam path{animation:none}}
@media (max-height:480px){.dallah{width:72px;height:84px;margin:12px auto 6px}.card{padding:20px 22px}}
</style>`;

/** ما يراه الزبون لحظة العودة، في كل الحالات: لا يدّعي نجاح الدفع ولا فشله. */
export const PAYMENT_RETURN_WAITING = `<svg class="dallah" viewBox="0 0 120 140" aria-hidden="true" focusable="false">
  <g class="steam"><path d="M14 34c-5-6 5-9 0-16s4-9 1-14"/><path d="M24 38c-4-6 4-9 0-15s3-8 1-12"/><path d="M60 14c-4-5 4-8 0-13"/></g>
  <path class="line" d="M60 18v4"/><path class="line" d="M51 33l9-11 9 11z"/><path class="line" d="M47 34h26"/>
  <path class="line" d="M51 34c0 8 4 12 4 18c-14 7-21 22-19 42c2 14 10 20 24 20s22-6 24-20c2-20-5-35-19-42c0-6 4-10 4-18"/>
  <path class="line" d="M55 52h10"/><path class="belt" d="M39 90h42"/><path class="line" d="M44 114l-3 9h38l-3-9"/>
  <path class="line" d="M38 80c-12-6-18-22-24-38l-6-3"/><path class="line" d="M41 72c-9-6-15-18-20-30"/>
  <path class="line" d="M8 39l6 3h7"/><path class="line" d="M84 62c17 1 20 32 0 40"/><path class="ember" d="M60 128l4 4-4 4-4-4z"/>
</svg>
<h1>جاري تحديث حالة الدفع</h1>
<p class="lead">لحظة، ونعود بك إلى طلبك.</p>`;

export const PAYMENT_RETURN_KICKER = `<p class="kicker">مطبخ التراث الكويتي</p>`;

export const PAYMENT_RETURN_SADU = `<div class="sadu" aria-hidden="true"><i></i><b></b><i></i></div>`;

/** الصفحة العابرة حين يتعثّر المعالج: الشكل نفسه قبل سكربت التحويل. */
export const PAYMENT_RETURN_SHELL = `<!DOCTYPE html><html dir="rtl" lang="ar"><head>${PAYMENT_RETURN_HEAD}<title>جاري التحويل</title></head><body><div class="room"><main class="card" role="status">${PAYMENT_RETURN_KICKER}${PAYMENT_RETURN_WAITING}</main></div>${PAYMENT_RETURN_SADU}`;
