import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { trackedOrderPath } from "../native/orderNav";

const read = (p: string) => fs.readFileSync(p, "utf8");
const app = "apple/ios/App/App/";

describe("تطبيق Apple: المنيو والتتبّع من الويب، وما كان يصل إلى الشاشة الأصلية يصل إلى الصفحة", () => {
  it("بحث Siri/Spotlight يصل إلى حقل بحث المنيو في الصفحة مرةً واحدة", () => {
    const site = read("src/pages/CustomerSite.tsx");
    expect(site).toMatch(/window\.addEventListener\("order-search-seed", take\)/);
    expect(site).toMatch(/w\.__orderSearchSeed = undefined;/);
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain("window.__orderSearchSeed=");
    expect(shell).toContain("dispatchEvent(new Event('order-search-seed'))");
  });

  it("طلبٌ من ودجت أو Siri يُفتح برابط التتبّع نفسه حين تكون «طلباتي» صفحة ويب", () => {
    const companion = read(app + "Screens/OrderCompanion.swift");
    expect(companion).toMatch(/if OScreen\.track\.isNativeContent \{ OrderNative\.shared\.trackOrderSeed = safe \}\s*else \{ ShellModel\.shared\.openTrackedOrder\(safe\); return \}/);
    expect(companion).toMatch(/if OScreen\.menu\.isNativeContent \{ OrderNative\.shared\.searchSeed/);
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain('self.run("window.__nativeShell && window.__nativeShell.track(');
    // لا تنقّل من الغلاف إلى أي صفحة: ولا location.assign في أي سطرٍ يحقنه.
    expect(shell).not.toMatch(/run\("location\./);
  });

  it("طلبٌ من الخارج لا يقطع دفعاً: أصل المتجر وحده، ولا صفحة دفع، ولا سلة أو إتمام مفتوح", () => {
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain("if (!APP_ORIGIN || location.origin !== APP_ORIGIN) return;");
    expect(shell).toContain("if (/^\\/split\\//.test(location.pathname) || /[?&]payment=/.test(location.search)) return;");
    expect(shell).toContain('.replacingOccurrences(of: "__APP_ORIGIN__", with: jsString(appOrigin))');

    const menu = { pathname: "/", search: "" };
    expect(trackedOrderPath("ORD-12_a", menu)).toBe("/track?tracked_order=ORD-12_a");
    expect(trackedOrderPath("ORD-1", { ...menu, inCheckout: true })).toBeNull();
    expect(trackedOrderPath("ORD-1", { pathname: "/track", search: "?payment=success&order_id=9" })).toBeNull();
    expect(trackedOrderPath("ORD-1", { pathname: "/split/abc", search: "" })).toBeNull();
    expect(trackedOrderPath("x');alert(1)//", menu)).toBeNull();
    expect(trackedOrderPath("a".repeat(65), menu)).toBeNull();
    expect(trackedOrderPath(42, menu)).toBeNull();

    const site = read("src/pages/CustomerSite.tsx");
    expect(site).toMatch(/trackedOrderPath\(id, \{ pathname: window\.location\.pathname, search: window\.location\.search, inCheckout: isCheckout \}\)/);
    expect(read("src/pages/OrderPage.tsx")).toMatch(/trackedOrderPath\(id, \{ pathname: window\.location\.pathname, search: window\.location\.search \}\)/);
  });

  it("بحث Siri/Spotlight يصفّي المنيو محلياً ولا يطلب البحث الذكي", () => {
    const site = read("src/pages/CustomerSite.tsx");
    const seed = site.slice(site.indexOf("const take = () =>"), site.indexOf('window.addEventListener("order-search-seed", take)'));
    expect(seed).toContain("setQuickProductSearch(normalizeDigits(seed))");
    expect(seed).not.toContain("setMoodQuery");
  });

  it("أطباق Spotlight تُقرأ من النموذج لا من شاشة المنيو الأصلية", () => {
    expect(read(app + "Screens/OrderNative.swift")).toMatch(/if !OScreen\.menu\.isNativeContent \{ Task \{ await OrderData\.shared\.loadMenu\(\) \} \}/);
  });

  it("كبسولة شريط Duo تبقى في تبويبات الويب، والسلة الأصلية لا تُلفّ", () => {
    expect(read(app + "Screens/OrderUI.swift")).toMatch(
      /\.modifier\(WebTabRail\(active: placement == \.tabs && OScreen\.screen\(for: id\)\?\.isNativeContent != true,\s*hasButtons: \{ ShellRailButtons\.drawsAny\(\) \}\) \{ ShellRailButtons\(\) \}\)/,
    );
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain("@Published var tabsOnSide = false");
    // الشريط الجانبي بدليلٍ إيجابي فقط، والكبسولة لا تُرسم فارغة.
    expect(shell).toContain("side = TabsSide.onSide(visible: !bar.isHidden && bar.alpha > 0.01, inWindow: bar.window != nil,");
    expect(shell).not.toContain("let side = !bottom");
    expect(shell).toContain("let show = shell.tabsOnSide && hasButtons()");
    expect(shell).toMatch(/\.toolbar\(show \? \.visible : \.hidden, for: \.navigationBar\)/);
    // والكبسولة ظاهرة: الصفحة تحتها لا تحتها لمساً، وتُعلَّم فتسقط حجزها العلوي.
    expect(read(app + "Screens/OrderUI.swift")).toContain(".modifier(WebSlotEdges(edges: ignoredEdges))");
    expect(shell).toContain(".onChange(of: show) { on in shell.setDuoRail(on) }");
    expect(read("src/duo.css")).toContain("html[data-device='duo'][data-duo-rail='1'] { --duo-cutout-h: 0px; }");
  });
});
