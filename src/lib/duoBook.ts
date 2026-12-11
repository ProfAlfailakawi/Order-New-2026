/* iPhone Duo مفتوحاً بالعرض داخل التطبيق («كتاب مفتوح»، قواعد الدوو ق7): للعرض وحده.
   1) --duo-fold-x: موضع المفصل بإحداثيات الصفحة (من المنطقة التي يبلغها الغلاف، وإلا من منتصف الشاشة).
   2) «ما يضيع مكانك»: الفتح والطي يعيدان ترتيب الصفحة، فيبقى الطبق الذي كان أمامك أمامك.
   لا يعيد تركيب أي مكوّن، فالمختار والنص المكتوب يبقيان. */
export const DUO_BOOK_QUERY = '(orientation: landscape) and (min-width: 860px) and (max-width: 1000px) and (min-height: 500px) and (max-height: 760px)';

export function duoFoldX(input: {width: number; screenLong: number; widgetSide?: string; geometry?: any}): number {
  const {width, screenLong, widgetSide, geometry} = input;
  const hinge = geometry?.divisions?.find((r: any) => r.width > 0 && r.height > r.width);
  let x = hinge && geometry.width > 0
    ? (hinge.x + hinge.width / 2) * (width / geometry.width)
    // عمود الساعة على اليمين: الصفحة تبدأ من حافة الشاشة. على اليسار: قد تكون الصفحة تبدأ بعده.
    : widgetSide === 'left' ? width - screenLong / 2 : screenLong / 2;
  if (!(x > width * 0.38 && x < width * 0.62)) x = width / 2;
  return Math.round(x);
}

export function installDuoBook() {
  const root = document.documentElement;
  const query = window.matchMedia(DUO_BOOK_QUERY);
  const isDuoApp = () => root.dataset.device === 'duo' && root.dataset.shell === 'app';
  const setFold = () => {
    if (!isDuoApp()) return;
    root.style.setProperty('--duo-fold-x', `${duoFoldX({
      width: window.innerWidth,
      screenLong: Math.max(window.screen.width, window.screen.height),
      widgetSide: root.dataset.widgetSide,
      geometry: (window as any).__DUO_NATIVE_GEOMETRY__,
    })}px`);
  };
  let anchor = '', pending = false, restoring = false;
  window.addEventListener('scroll', () => {
    if (pending || restoring || !isDuoApp()) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (restoring) return;
      anchor = window.scrollY < 200 ? '' : [...document.querySelectorAll<HTMLElement>('[data-pid]')]
        .find((el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= 0; })?.dataset.pid || '';
    });
  }, {passive: true});
  query.addEventListener?.('change', () => {
    if (!isDuoApp() || !anchor) return;
    restoring = true;
    const id = anchor;
    window.setTimeout(() => {
      [...document.querySelectorAll<HTMLElement>('[data-pid]')].find((el) => el.dataset.pid === id)?.scrollIntoView({block: 'center'});
      window.setTimeout(() => { restoring = false; }, 100);
    }, 350);
  });
  window.addEventListener('resize', () => requestAnimationFrame(setFold));
  setFold();
  window.setTimeout(setFold, 600);
}
