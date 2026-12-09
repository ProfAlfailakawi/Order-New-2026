import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { SOFRA_MAX_PLATES, SOFRA_MAX_PLATES_NARROW, dishesLabel, landedKeys, sofraPlates } from "../lib/saduSofra";

describe("السفرة: الأطباق على سفرة السدو", () => {
  it("يرتّب الأطباق، ويعدّ الكمية، ويأخذ الصورة من الطبق أو من المنتج", () => {
    const { plates, dishes, more } = sofraPlates([
      { id: "a", name: "مجبوس دجاج", quantity: 2, image: "/a.jpg" },
      { id: "b", productName: "هريس", quantity: 1, product: { image: "/b.jpg" } },
      { id: "c", name: "", quantity: 0 },
      { id: "d", name: "ورق عنب", product: { imageUrl: "data:image/jpeg;base64,x" } },
    ]);
    expect(plates.map((p) => p.key)).toEqual(["a", "b", "c", "d"]);
    expect(plates[0]).toMatchObject({ name: "مجبوس دجاج", quantity: 2, image: "/a.jpg", initial: "م" });
    expect(plates[1]).toMatchObject({ name: "هريس", image: "/b.jpg" });
    expect(plates[2]).toMatchObject({ name: "طبق", quantity: 1, image: "" });
    expect(plates[3].image).toBe("data:image/jpeg;base64,x");
    expect(dishes).toBe(5);
    expect(more).toBe(0);
  });

  it("لا تتجاوز السفرة سبعة أطباق، وما زاد يُعدّ", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: `طبق ${i}`, quantity: 1 }));
    const { plates, more } = sofraPlates(many);
    expect(plates).toHaveLength(SOFRA_MAX_PLATES);
    expect(more).toBe(3);
  });

  it("مفاتيح الأطباق لا تتصادم: المنتج نفسه مرتين أو بلا معرّف", () => {
    const { plates } = sofraPlates([
      { id: "x", name: "هريس" },
      { id: "x", name: "هريس" },
      { id: "", name: "طبق" },
      { id: "", name: "طبق" },
    ]);
    expect(new Set(plates.map((p) => p.key)).size).toBe(4);
    expect(plates.map((p) => p.key)).toEqual(["x", "x#2", "طبق", "طبق#2"]);
  });

  it("على الهاتف خمسة أطباق و«+N» كاملة، والسفرة لا تُقصّ", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: `طبق ${i}`, quantity: 1 }));
    const { plates, more } = sofraPlates(many, SOFRA_MAX_PLATES_NARROW);
    expect(plates).toHaveLength(5);
    expect(more).toBe(5);
    expect(fs.readFileSync("src/components/SaduSofra.tsx", "utf8")).toMatch(/narrow \? SOFRA_MAX_PLATES_NARROW : SOFRA_MAX_PLATES/);
    expect(fs.readFileSync("src/identity.css", "utf8")).toMatch(/@media \(max-width: 420px\) \{[^}]*\.sadu-sofra-rug \{ padding-inline: 10px; \}\s*\.sadu-sofra-plates \{ flex-wrap: wrap;/);
  });

  it("الطبق الجديد وحده ينزل", () => {
    const { plates } = sofraPlates([{ id: "a", name: "أ" }, { id: "b", name: "ب" }]);
    expect([...landedKeys(new Set(["a"]), plates)]).toEqual(["b"]);
    expect(landedKeys(new Set(["a", "b"]), plates).size).toBe(0);
  });

  it("العدد بالعربية وبأرقام لاتينية", () => {
    expect([0, 1, 2, 3, 11].map(dishesLabel)).toEqual(["السفرة فاضية", "طبق واحد", "طبقان", "3 أطباق", "11 طبقاً"]);
  });

  it("خارج مسار السلة والدفع: لا تكتب في السلة ولا تفتح الدفع ولا تعرض سعراً", () => {
    const comp = fs.readFileSync("src/components/SaduSofra.tsx", "utf8");
    expect(comp).not.toMatch(/setCart|setIsCheckout|price|formatKwd|onClick|<button/);
    const site = fs.readFileSync("src/pages/CustomerSite.tsx", "utf8");
    expect(site).toContain("{cart.length > 0 && !isCheckout && <SaduSofra items={cart as any} />}");
    const css = fs.readFileSync("src/identity.css", "utf8");
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.sadu-plate\.is-landing/);
  });
});
