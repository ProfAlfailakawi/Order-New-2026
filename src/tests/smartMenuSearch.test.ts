import { describe, expect, it } from "vitest";
import rows from "./fixtures-smart-menu.json";
import { smartMenuSearch } from "../lib/smartMenuSearch";

const menu = (rows as any[]).map(([id, name, category, price, preparationInstructions]) => ({ id, name, category, price, preparationInstructions }));
const ask = (q: string) => {
  const r = smartMenuSearch(menu, q);
  return { ...r, items: r.matchingIds.map((id) => menu.find((p) => p.id === id)!) };
};
const names = (q: string) => ask(q).items.map((p) => p.name).join(" | ");

describe("smartMenuSearch", () => {
  it("«بدون عيش» لا يرجع أي طبق عيش", () => {
    for (const q of ["بدون عيش", "ابي شي بدون رز", "ما ابي عيش", "كيتو"]) {
      expect(ask(q).items.length).toBeGreaterThan(2);
      expect(names(q)).not.toMatch(/عيش|برياني|مجبوس|مطبق|مقلوبة|مربين|مموش|ورق عنب|محاشي|ذبيحة|قوزي/);
    }
  });
  it("يجمع الصنف مع القيد", () => {
    const n = names("دجاج بدون عيش");
    expect(n).toContain("بتر تشكن");
    expect(n).not.toMatch(/برياني|مجبوس|لحم/);
    expect(ask("مو دجاج ابي لحم").items.every((p) => !/دجاج/.test(p.name))).toBe(true);
  });
  it("المريض يحصل على الخفيف لا الولائم", () => {
    const n = names("ولدي مصخن");
    expect(n).toMatch(/هريس/);
    expect(n).not.toMatch(/ذبيحة|مجبوس|قوزي/);
  });
  it("الديوانية وعدد الضيوف يرجعان الولائم", () => {
    expect(names("عندي ديوانية")).toMatch(/ذبيحة/);
    expect(names("ابي اكل حق 15 شخص")).toMatch(/قوزي/);
  });
  it("السعر حد حقيقي، بالأرقام العربية والكلام", () => {
    for (const q of ["تحت ٥ دنانير", "اقل من خمسة دنانير", "دجاج تحت 5"]) {
      expect(ask(q).items.length).toBeGreaterThan(0);
      expect(ask(q).items.every((p) => p.price <= 5)).toBe(true);
    }
  });
  it("«اليوم» و«يوعان» يستبعدان ما يحتاج طلباً قبلها بيوم", () => {
    for (const q of ["ابيه اليوم", "يوعان الحين", "راجعين من السفر"]) {
      expect(ask(q).items.length).toBeGreaterThan(0);
      expect(ask(q).items.every((p) => !/قبلها بيوم/.test(p.preparationInstructions))).toBe(true);
    }
  });
  it("لا يدّعي حلويات غير موجودة", () => {
    expect(ask("ابي حلو")).toMatchObject({ understood: true, matchingIds: [] });
    expect(ask("ابي حلو").message).toContain("ما عندنا حلويات");
  });
  it("اسم الصنف يرجع الصنف نفسه لا المنيو كله", () => {
    expect(names("زبيدي")).toBe("مطبق زبيدي (وسط)");
    expect(names("مچبوس دجاج")).toBe("مجبوس دجاج");
    expect(names("ابي مكبوس").split(" | ")).toHaveLength(4);
    expect(names("ورق عنب")).not.toMatch(/سلطة|محاشي/);
    expect(names("ولدي مريض يبي هريس")).toBe("هريس");
    expect(names("لحم بس ما ابي مجبوس")).not.toMatch(/مجبوس/);
    expect(ask("سمك").items.every((p) => p.category === "البحري")).toBe(true);
  });
  it("الكلام غير المفهوم يترك للبحث النصي", () => {
    for (const q of ["", "   ", "asdf", "شلونكم"]) expect(smartMenuSearch(menu, q).understood).toBe(false);
  });
  it("لا يرجع الموقوف ولا النافد، ولا ينكسر بمدخلات ناقصة", () => {
    const some = [{ ...menu[1], isOutOfStock: true }, { ...menu[2], isActive: false }, null, {}];
    expect(smartMenuSearch(some as any[], "تحت 5").matchingIds).toEqual([]);
    expect(smartMenuSearch(undefined as any, "تحت 5").matchingIds).toEqual([]);
  });
});
