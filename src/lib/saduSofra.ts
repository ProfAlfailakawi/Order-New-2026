/**
 * «السفرة» — توقيع Order: ما في السلة يُرى أطباقاً على سفرة سدو، وكلّ طبقٍ يُضاف ينزل في مكانه.
 *
 * عرضٌ للقراءة فقط خارج مسار السلة والدفع: لا يكتب في السلة، ولا يحسب سعراً، ولا يفتح الدفع.
 * هذا الملف نقيّ (بلا React): يرتّب الأطباق على السفرة ويعرف أيّها وصل للتوّ.
 */
export interface SofraSource {
  id: string;
  productId?: string;
  name?: string;
  productName?: string;
  quantity?: number;
  image?: string;
  imageUrl?: string;
  photo?: string;
  product?: { image?: string; imageUrl?: string; photo?: string; images?: string[] } | null;
}

export interface SofraPlate {
  key: string;
  name: string;
  quantity: number;
  image: string;
  initial: string;
}

export const SOFRA_MAX_PLATES = 7;
/** الهاتف (420px فما دون): خمسة أطباق، فيبقى طبق «+N» كاملاً في عرض 375. */
export const SOFRA_MAX_PLATES_NARROW = 5;
export const SOFRA_NARROW_QUERY = "(max-width: 420px)";

/** الصورة كما يحفظها المنيو: imageUrl أولاً (منتجات المتجر)، ثم image ثم photo — من الطبق ثم من منتجه. */
const imageOf = (item: SofraSource): string => {
  const pick = (o: any) => [o?.imageUrl, o?.image, o?.photo].find((v) => typeof v === "string" && v) || "";
  const own = pick(item);
  if (own) return own;
  const p = item.product;
  return pick(p) || (Array.isArray(p?.images) && p!.images!.length ? String(p!.images![0] || "") : "");
};

/** الأطباق المعروضة (حتى سبعة، أو خمسة على الهاتف) وعدد ما بقي خارج السفرة. */
export function sofraPlates(
  items: readonly SofraSource[],
  max: number = SOFRA_MAX_PLATES,
): { plates: SofraPlate[]; more: number; dishes: number } {
  const cap = Math.max(1, Math.floor(max));
  const plates = (items || []).filter(Boolean).map((item) => {
    const name = String(item.name || item.productName || "طبق").trim() || "طبق";
    return {
      key: String(item.id || item.productId || name),
      name,
      quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
      image: imageOf(item),
      initial: name.replace(/^ال/, "").charAt(0) || "•",
    };
  });
  // مفتاحٌ فريد لكل طبق: سطران للمنتج نفسه (أو بلا معرّف) لا يتصادمان، ويبقى المفتاح ثابتاً لترتيب ظهوره.
  const seen = new Map<string, number>();
  for (const p of plates) {
    const n = (seen.get(p.key) || 0) + 1;
    seen.set(p.key, n);
    if (n > 1) p.key = `${p.key}#${n}`;
  }
  const dishes = plates.reduce((sum, p) => sum + p.quantity, 0);
  return { plates: plates.slice(0, cap), more: Math.max(0, plates.length - cap), dishes };
}

/** المفاتيح التي لم تكن على السفرة في القراءة السابقة: هي التي «تنزل» الآن. */
export function landedKeys(previous: ReadonlySet<string>, current: readonly SofraPlate[]): Set<string> {
  return new Set(current.map((p) => p.key).filter((k) => !previous.has(k)));
}

/** «طبق واحد»، «طبقان»، «3 أطباق»، «11 طبقاً» — بأرقام لاتينية. */
export function dishesLabel(n: number): string {
  if (n <= 0) return "السفرة فاضية";
  if (n === 1) return "طبق واحد";
  if (n === 2) return "طبقان";
  if (n <= 10) return `${n} أطباق`;
  return `${n} طبقاً`;
}
