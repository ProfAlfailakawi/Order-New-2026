import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { guardedSitePath, trackedOrderPath } from "../native/orderNav";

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
    expect(shell).toContain('self.ask("window.__nativeShell && window.__nativeShell.track(');
    // لا تنقّل من الغلاف إلى أي صفحة: ولا location.assign في أي سطرٍ يحقنه.
    expect(shell).not.toMatch(/run\("location\./);
  });

  it("طلبٌ من الخارج لا يقطع دفعاً: أصل المتجر وحده، ولا صفحة دفع، ولا سلة أو إتمام مفتوح", () => {
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain("if (!APP_ORIGIN || location.origin !== APP_ORIGIN) return false;");
    expect(shell).toContain("if (/^\\/split\\//.test(location.pathname) || /[?&]payment=/.test(location.search)) return false;");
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
    expect(site).toMatch(/trackedOrderPath\(id, \{ pathname: window\.location\.pathname, search: window\.location\.search, inCheckout: busy \}\)/);
    expect(read("src/pages/OrderPage.tsx")).toMatch(/trackedOrderPath\(safe, \{ pathname: window\.location\.pathname, search: window\.location\.search \}\)/);
  });

  it("في «طلباتي» لا يقطع طلبٌ من الغلاف دفعاً جارياً ولا يعيد تحميل الصفحة", () => {
    const page = read("src/pages/OrderPage.tsx");
    expect(page).toContain("nativeBusyRef.current = processingPayment || (!!newPaymentLink && !!selectedOrder);");
    expect(page).toMatch(/window\.addEventListener\("beforeunload", leaving\)/);
    expect(page).toMatch(/if \(busy\(\)\) return false;\s*const safe = safeOrderId\(id\);/);
    expect(page).toContain("openTrackedRef.current(safe);");
    expect(page).not.toMatch(/if \(path\) window\.location\.assign\(path\)/);
    // لم يُمسّ الدفع نفسه.
    expect(page).toContain("redirectToPayment(newPaymentLink);");
  });

  it("«طلباتي» لا تعلق في الرفض: الرجوع من البوابة أو بقاء الصفحة يعيدها، والرابط الجاهز يُحسب والورقة مفتوحة فقط", () => {
    const page = read("src/pages/OrderPage.tsx");
    expect(page).toMatch(/window\.addEventListener\("pageshow", back\)/);
    expect(page).toMatch(/const back = \(\) => \{ window\.clearTimeout\(timer\); leavingRef\.current = false; \};/);
    expect(page).toMatch(/timer = window\.setTimeout\(\(\) => \{ leavingRef\.current = false; \}, 4000\);/);
    expect(page).not.toContain("!!urlPayment;");
  });

  it("طلبٌ قبلته الصفحة يُظهر تبويبه أصلياً ولو كان «المزيد» مختاراً", () => {
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain("var r = a[name](arg); schedule(); return r === true;");
    expect(shell).toContain("guard OrderReveal.accepted(result), let tab else { return }");
    expect(shell).toMatch(/\.onReceive\(model\.\$reveal\) \{ r in[\s\S]*?if selection == ShellScript\.moreID \{ morePath = \[\] \}[\s\S]*?if selection != r\.id \{ selection = r\.id \}/);
    expect(shell).toContain('thenShow: "track")');
    // اختصارات الشاشة الرئيسية لتبويبات الويب تمرّ بالصفحة أيضاً.
    expect(shell).toContain("if OScreen.screen(for: id)?.isNativeContent == false { shared.openFromIntent(id) } else { shared.open(id) }");
  });

  it("الروابط العامة وHandoff تمرّ بالإجراء المحروس لا بتنقّلٍ خام", () => {
    const continuity = read(app + "ShellContinuity.swift");
    expect(continuity).toContain("ShellModel.shared.openSitePath(url)");
    expect(continuity).not.toContain("window.location.assign");
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain('self.ask("window.__nativeShell && window.__nativeShell.go(');
    expect(shell).toMatch(/go: function \(path\) \{[\s\S]*?if \(!APP_ORIGIN \|\| location\.origin !== APP_ORIGIN\) return false;[\s\S]*?return act\('go'/);

    const menu = { pathname: "/", search: "" };
    expect(guardedSitePath("/track?order_id=ORD-1", menu)).toBe("/track?order_id=ORD-1");
    expect(guardedSitePath("/?code=AB12", menu)).toBe("/?code=AB12");
    expect(guardedSitePath("/track", { ...menu, busy: true })).toBeNull();
    expect(guardedSitePath("/track", { pathname: "/split/abc", search: "" })).toBeNull();
    expect(guardedSitePath("/track", { pathname: "/track", search: "?payment=success" })).toBeNull();
    expect(guardedSitePath("/track?payment=success", menu)).toBeNull();
    expect(guardedSitePath("/api/payment/callback", menu)).toBeNull();
    expect(guardedSitePath("//evil.example/track", menu)).toBeNull();
    expect(guardedSitePath("https://evil.example/", menu)).toBeNull();
  });

  it("وجهةٌ من Siri أو Spotlight أو ودجت لا تُغلق إتماماً مفتوحاً", () => {
    const companion = read(app + "Screens/OrderCompanion.swift");
    expect(companion).toMatch(/if OScreen\.screen\(for: destination\)\?\.isNativeContent == true \{ ShellModel\.shared\.open\(destination\) \}\s*else \{ ShellModel\.shared\.openFromIntent\(destination\) \}/);
    expect(read(app + "NativeShell.swift")).toContain('self.ask("window.__nativeShell && window.__nativeShell.intent(');
    const site = read("src/pages/CustomerSite.tsx");
    expect(site).toMatch(/intent: \(id\) => \{\s*if \(isCheckout \|\| submitBusyRef\.current\) return false;\s*openTab\(id\);/);
    // ما بين الإرسال والتحويل إلى الدفع لا يقطعه رابط.
    expect(site).toContain("submitBusyRef.current = isSubmitting || orderSuccess;");
    expect(site).toMatch(/go: \(path\) => \{\s*const busy = isCheckout \|\| submitBusyRef\.current;/);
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
      /\.modifier\(WebTabRail\(active: placement == \.tabs && OScreen\.screen\(for: id\)\?\.isNativeContent != true,[\s\S]*?hasButtons: \{ ShellRailButtons\.drawsAny\(\) \}\) \{ DuoRailMenu\(destination: id\); ShellRailButtons\(\) \}\)/,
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
