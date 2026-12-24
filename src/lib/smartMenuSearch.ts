/**
 * البحث الذكي في المنيو بقواعد محلية: يفهم طلب الزبون بالكويتي ويختار من المنيو الفعلي.
 *
 * كان هذا الجزء ينادي Gemini من الخادم، والخادم بلا مفتاح، فكان يرجع 500 دائماً.
 * القواعد هنا مجانية وفورية، ولا يخرج كلام الزبون من جهازه. ما لا تفهمه ترجعه
 * `understood: false` فيبقى البحث النصي المعتاد هو الحكم.
 */

export type SmartMenuResult = { understood: boolean; matchingIds: string[]; message: string };

type Tag =
  | "rice" | "stuffed" | "wheat" | "meat" | "chicken" | "fish" | "shrimp"
  | "bread" | "salad" | "yogurt" | "grilled" | "broth" | "feast" | "big" | "saver" | "sweet";

export const normalizeMenuText = (value: unknown): string =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/٫/g, ".")
    .replace(/[^\u0621-\u064Aa-z0-9.]+/g, " ")
    .trim();

const TAG_RULES: Array<[Tag, RegExp]> = [
  ["rice", /برياني|بريه|مجبوس|مطبق|مربين|مموش|مقلوب|عيش|قوزي|مفطح|مندي/],
  ["stuffed", /ورق عنب|محاشي|محشي/],
  ["wheat", /جريش|هريس/],
  ["bread", /تبول|فتوش/],
  ["meat", /لحم|ذبيح|موزات|قوزي|مفطح|نعيمي|قيمه/],
  ["chicken", /دجاج|تشكن/],
  ["fish", /بحري|سيباس|هامور|زبيدي|شعوم|نويبي|سمك|سمج/],
  ["shrimp", /ربيان|روبيان|مربين/],
  ["salad", /سلط|فتوش|تبول/],
  ["yogurt", /روب|لبن/],
  ["grilled", /مشوي|مشاوي/],
  ["broth", /مرق|شورب|تشريب/],
  ["feast", /ولائم|ذبيح|قوزي|مفطح/],
  ["big", /حجم كبير/],
  ["saver", /توفير|ميكروويف/],
  ["sweet", /حلويات|كيك|لقيمات|كنافه|بقلاوه|رهش|عقيلي/],
];

const productTags = (product: any): Set<Tag> => {
  const text = normalizeMenuText(`${product?.name || product?.productName || ""} ${product?.category || ""}`);
  return new Set(TAG_RULES.filter(([, rule]) => rule.test(text)).map(([tag]) => tag));
};

/** أسماء الأصناف كما يكتبها الزبون. */
const FOODS: Array<{ terms: string[]; tags: Tag[]; label: string }> = [
  { terms: ["عيش", "رز", "ارز"], tags: ["rice", "stuffed"], label: "عيش" },
  { terms: ["لحم", "لحوم"], tags: ["meat"], label: "لحم" },
  { terms: ["دجاج", "دياي"], tags: ["chicken"], label: "دجاج" },
  { terms: ["سمك", "سمج", "بحري"], tags: ["fish", "shrimp"], label: "بحري" },
  { terms: ["ربيان", "روبيان"], tags: ["shrimp"], label: "ربيان" },
  { terms: ["سلطه", "سلطات"], tags: ["salad"], label: "سلطة" },
  { terms: ["مشوي", "مشاوي"], tags: ["grilled"], label: "مشوي" },
];

type Mood = {
  terms: string[];
  want: Tag[];
  avoid?: Tag[];
  soon?: boolean;
  cheapest?: boolean;
  message: string;
};

/** الأولوية بالترتيب: القيد الصحي قبل المناسبة، والمناسبة قبل الجوع. */
const MOODS: Mood[] = [
  {
    terms: ["كيتو", "لو كارب", "قليل كارب"],
    want: ["grilled", "salad", "chicken", "fish"], avoid: ["rice", "stuffed", "wheat", "bread", "saver", "feast"],
    message: "اخترت لك الأقرب للكيتو: بدون عيش ولا محاشي ولا قمح.",
  },
  {
    terms: ["نباتي", "نباتيه", "فيجن"],
    want: ["salad", "yogurt"], avoid: ["meat", "chicken", "fish", "shrimp", "rice", "stuffed", "saver"],
    message: "هذي الأصناف اللي ما في اسمها لحم ولا دجاج ولا سمك.",
  },
  {
    terms: ["مريض", "مريضه", "مصخن", "مصخنه", "منشول", "منشوله", "زكام", "كحه", "معدتي"],
    want: ["broth", "wheat", "yogurt"], avoid: ["feast", "saver", "chicken", "meat"],
    message: "ما تشوف شر، أجر وعافية. اخترت لك أخف وأدفى اللي عندنا.",
  },
  {
    terms: ["دايت", "رجيم", "صحي", "خفيف", "خفيفه"],
    want: ["salad", "grilled", "yogurt", "wheat"], avoid: ["feast", "saver", "rice"],
    message: "هذي الأصناف الخفيفة عندنا، ما تثقل عليك.",
  },
  {
    terms: ["بروتين"],
    want: ["grilled", "chicken", "meat", "fish"], avoid: ["feast", "saver", "stuffed"],
    message: "هذي أصناف اللحم والدجاج والسمك، عشان البروتين.",
  },
  {
    terms: ["ديوانيه", "عزيمه", "عزايم", "زواره", "يمعه", "ضيوف", "وليمه", "خطار"],
    want: ["feast", "big"],
    message: "حياهم الله. هذي الأصناف الكبيرة اللي تكفي الجماعة وتبيض الوجه.",
  },
  {
    terms: ["سفر", "المطار", "واصلين", "راجعين"],
    want: ["saver", "chicken", "meat", "rice"], avoid: ["feast"], soon: true,
    message: "الحمد لله على السلامة. هذي وجبات تشبع وما تحتاج طلب قبلها بيوم.",
  },
  {
    terms: ["رخيص", "ارخص", "اقتصادي", "توفير", "ميزانيه", "طفران"],
    want: ["saver"], cheapest: true,
    message: "هذي وجبات التوفير، مرتبة من الأرخص.",
  },
  {
    terms: ["دوام", "مكتب", "موظفين"],
    want: ["saver"], soon: true,
    message: "هذي وجبات جاهزة بعلبتها، تناسب الدوام.",
  },
  {
    terms: ["يوعان", "يوعانه", "يوعانين", "جوعان", "جوعانه", "ميت يوع", "سهران", "سهرانين", "مشتهي"],
    want: ["rice"], avoid: ["feast"], soon: true,
    message: "أبشر، هذي الأصناف المشبعة اللي ما تحتاج طلب قبلها بيوم.",
  },
  {
    terms: ["حلو", "حلا", "حلويات", "تحليه", "كيك"],
    want: ["sweet"],
    message: "هذي الحلويات الموجودة عندنا.",
  },
];

const NEGATIONS = ["بدون", "بلا", "ما ابي", "مابي", "ماابي", "من غير", "ما احب", "ما اكل", "مو"];
const SOON = ["اليوم", "الحين", "هالحزه", "بسرعه", "مستعجل", "مستعجله"];
const NUMBER_WORDS: Record<string, number> = {
  دينارين: 2, ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7,
  ثمان: 8, ثمانيه: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10, عشرين: 20,
};

const wordForms = (word: string): string[] => {
  const forms = [word];
  for (const prefix of ["وال", "بال", "لل", "ال", "و", "ب", "ل", "ه"]) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 2) forms.push(word.slice(prefix.length));
  }
  return forms;
};

const mentions = (words: string[], term: string): boolean => {
  const parts = normalizeMenuText(term).split(" ");
  return words.some((_, start) =>
    parts.every((part, offset) => {
      const word = words[start + offset];
      return word !== undefined && (offset === 0 ? wordForms(word).includes(part) : word === part);
    }),
  );
};

const negatedAt = (words: string[], index: number): boolean => {
  const before = words.slice(Math.max(0, index - 2), index).join(" ");
  return NEGATIONS.some((negation) => before === negation || before.endsWith(` ${negation}`));
};

const readNumber = (word: string | undefined): number => (word ? Number(word) || NUMBER_WORDS[word] || 0 : 0);

const readMaxPrice = (words: string[]): number => {
  for (let i = 0; i < words.length; i++) {
    if (words[i] === "تحت") { const n = readNumber(words[i + 1]); if (n) return n; }
    if (words[i] === "اقل" && words[i + 1] === "من") { const n = readNumber(words[i + 2]); if (n) return n; }
  }
  return 0;
};

const readPeople = (words: string[]): number => {
  for (let i = 1; i < words.length; i++) {
    if (["اشخاص", "شخص", "نفر", "انفار", "ضيوف", "ضيف"].includes(words[i])) {
      const n = readNumber(words[i - 1]);
      if (n) return n;
    }
  }
  return 0;
};

const NEEDS_A_DAY = /قبلها بيوم|قبل بيوم/;
const priceOf = (product: any): number => Number(product?.price || product?.basePrice || 0);
const idOf = (product: any): string => String(product?.id || product?.productId || "");
const NOT_UNDERSTOOD: SmartMenuResult = { understood: false, matchingIds: [], message: "" };

export function smartMenuSearch(products: any[] = [], query: unknown): SmartMenuResult {
  const words = normalizeMenuText(query).slice(0, 300).split(" ").filter(Boolean);
  if (!words.length) return NOT_UNDERSTOOD;

  const avoided = new Set<Tag>();
  const avoidedLabels: string[] = [];
  const foodTags = new Set<Tag>();
  const foodLabels: string[] = [];
  for (const food of FOODS) {
    const positions = words.map((word, i) => (food.terms.some((t) => wordForms(word).includes(t)) ? i : -1)).filter((i) => i >= 0);
    if (!positions.length) continue;
    if (positions.some((i) => negatedAt(words, i))) {
      food.tags.forEach((tag) => avoided.add(tag));
      avoidedLabels.push(food.label);
    } else {
      food.tags.forEach((tag) => foodTags.add(tag));
      foodLabels.push(food.label);
    }
  }

  const mood = MOODS.find((candidate) => candidate.terms.some((term) => mentions(words, term)));
  const maxPrice = readMaxPrice(words);
  const people = readPeople(words);
  const soonAsked = SOON.some((term) => mentions(words, term));
  // اسم صنف وحده («مجبوس دجاج») شغل البحث النصي؛ القواعد تتدخل حين يكون في الطلب معنى فوق الاسم.
  if (!mood && !avoided.size && !maxPrice && !soonAsked && people < 4) return NOT_UNDERSTOOD;

  const forCrowd = people >= 8;
  const wanted = new Set<Tag>(foodTags.size ? foodTags : mood ? mood.want : forCrowd ? (["feast", "big"] as Tag[]) : []);
  (mood?.avoid || []).forEach((tag) => { if (!foodTags.has(tag)) avoided.add(tag); });
  // «بدون عيش» لا يكفيه اسم الصنف: ذبائح الولائم ووجبات التوفير تنزل على عيش.
  if (avoided.has("rice")) { avoided.add("saver"); avoided.add("feast"); }
  const soon = soonAsked || Boolean(mood?.soon);

  const order = Array.from(wanted);
  const matches = (Array.isArray(products) ? products : [])
    .filter((product) => product && product.isActive !== false && !product.isOutOfStock && idOf(product))
    .map((product, index) => ({ product, index, tags: productTags(product) }))
    .filter(({ product, tags }) => {
      if (wanted.size && !order.some((tag) => tags.has(tag))) return false;
      if (Array.from(avoided).some((tag) => tags.has(tag))) return false;
      if (maxPrice && !(priceOf(product) > 0 && priceOf(product) <= maxPrice)) return false;
      return !(soon && NEEDS_A_DAY.test(normalizeMenuText(product.preparationInstructions)));
    })
    .sort((a, b) => {
      if (mood?.cheapest || maxPrice) return priceOf(a.product) - priceOf(b.product) || a.index - b.index;
      const rank = (tags: Set<Tag>) => order.findIndex((tag) => tags.has(tag));
      return rank(a.tags) - rank(b.tags) || a.index - b.index;
    });

  const parts: string[] = [];
  if (!matches.length) {
    parts.push(
      mood?.want[0] === "sweet"
        ? "ما عندنا حلويات بالمنيو الحين، بس شوف باقي الأصناف."
        : "ما لقيت صنف يطابق طلبك بالضبط، وهذي أقرب الأصناف.",
    );
    return { understood: true, matchingIds: [], message: parts[0] };
  }
  if (mood) parts.push(mood.message);
  else if (forCrowd) parts.push("هذي الأصناف الكبيرة اللي تناسب عددكم.");
  else parts.push(foodLabels.length ? `أبشر، هذي أصناف ال${foodLabels.join(" وال")} اللي تناسب طلبك.` : "أبشر، هذي الأصناف اللي تناسب طلبك.");
  if (avoidedLabels.length) parts.push(`شلت اللي فيه ${avoidedLabels.join(" أو ")} حسب اسم الصنف، وإذا عندك حساسية تأكد من المطبخ قبل الطلب.`);
  if (maxPrice) parts.push(`وكلها ${maxPrice} د.ك أو أقل.`);
  if (soonAsked) parts.push("وما تحتاج طلب قبلها بيوم.");
  return { understood: true, matchingIds: matches.map(({ product }) => idOf(product)), message: parts.join(" ") };
}
