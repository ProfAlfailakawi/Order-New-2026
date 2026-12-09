import { describe, expect, it } from "vitest";
import fs from "node:fs";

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
    expect(read(app + "NativeShell.swift")).toContain("location.assign('/track?tracked_order='+encodeURIComponent(");
  });

  it("أطباق Spotlight تُقرأ من النموذج لا من شاشة المنيو الأصلية", () => {
    expect(read(app + "Screens/OrderNative.swift")).toMatch(/if !OScreen\.menu\.isNativeContent \{ Task \{ await OrderData\.shared\.loadMenu\(\) \} \}/);
  });

  it("كبسولة شريط Duo تبقى في تبويبات الويب، والسلة الأصلية لا تُلفّ", () => {
    expect(read(app + "Screens/OrderUI.swift")).toContain(
      ".modifier(WebTabRail(active: placement == .tabs && OScreen.screen(for: id)?.isNativeContent != true) { ShellRailButtons() })",
    );
    const shell = read(app + "NativeShell.swift");
    expect(shell).toContain("@Published var tabsOnSide = false");
    expect(shell).toMatch(/\.toolbar\(shell\.tabsOnSide \? \.visible : \.hidden, for: \.navigationBar\)/);
  });
});
