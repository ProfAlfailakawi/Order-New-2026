---
name: Order-New-2026 — مطبخ التراث الكويتي
description: متجر طلبات طعام تراثي عربي RTL (React 19 + Tailwind v4)، هوية «النول» السدوية؛ نهار عاجيّ دافئ وليل صوف أخضر، مع منتقي مظهر ثلاثي.
colors:  # @theme في src/index.css:29-52 ثم --rf-* (refresh-2026.css:8) و--sd-* (identity.css:33)
  { brand: "#0d3a22", accent: "#b28a41", sadu-red: "#ab2b2c", cream: "#fff7e8", cream-edge: "#ead8b5", ink: "#14291f", brass-ink: "#765622", background: "#fafaf9",
    rf-green: "#1f4d2e", rf-red: "#c8402f", rf-saffron: "#e9b949", rf-ink: "#1f2a20", rf-muted: "#6f6044", rf-card: "#fffdf8", rf-seam: "#e4d7bb",
    sd-ink: "#12301f", sd-saffron: "#c8942f", sd-saffron-ink: "#7a5614", sd-wool: "#f7efde", sd-ivory: "#fffaf0" }
colors-dark:  # html[data-theme="dark"] — apple-pass.css:89 و design/signature.css:46
  { canvas: "#0f1813", surface: "#18241c", surface-2: "#223328", sd-wool: "#1d2b22", ink: "#f3ead6", body-text: "#efe6d2", muted: "#bfb39a",
    gold: "#e7bf5e", green: "#7fd3a8", seam: "rgba(231, 191, 94, .16)" }
typography:
  display: { family: "'Reem Kufi Loom', 'Tajawal', ui-sans-serif, system-ui, sans-serif", weight: 700, token: "--sd-display" }
  body: { family: '"Tajawal", ui-sans-serif, system-ui, sans-serif', weights: [300, 400, 500, 700, 800, 900], token: "--font-sans" }
  header-title: { size: "20px / 24px (sm)", weight: 900 }
  card-title: { size: "18px", weight: 700 }
  card-sub: { size: "13px", weight: 500 }
  price: { size: "28px", weight: 300 }
  category-pill: { size: "15px", weight: 600 }
  caption: { size: "12px", weight: "800–900" }
rounded: { radius-lg: "16px", radius-xl: "20px", radius-2xl: "24px", radius-3xl: "32px", dish-card: "26px", cart-bar: "28px", pill: "999px", dna-r-sm: "12px", dna-r: "18px", dna-r-lg: "24px" }
spacing: { scale: "Tailwind v4 default (4px)", header: "16px → 24px×20px (sm)", dish-card-padding: "16px", pill-gap: "10px" }
motion: { m-ease: "cubic-bezier(.2, .7, .2, 1)", m-fast: "120ms", m-med: "180ms", m-slow: "260ms", m-step: "40ms", sd-ease: "cubic-bezier(.22, .78, .24, 1)" }
---

# DESIGN.md — مطبخ التراث الكويتي (Order-New-2026)

> نظام التصميم البصري للمتجر، مكتوباً ليقرأه إنسانٌ ووكيلٌ ذكيّ معاً.
> **كل قيمةٍ هنا مقيسةٌ من الشيفرة نفسها** (`src/index.css` وطبقات `src/*.css` بترتيب
> `src/main.tsx:5-15`)، لا مقترحةً ولا مؤلَّفة. إن اختلف هذا الملف عن الشيفرة فالشيفرة هي الحق،
> ويُصحَّح هذا الملف — لا العكس.
>
> الصيغة على مواصفة `DESIGN.md` (Google Stitch).

---
## ١) الجوّ البصري والفلسفة

متجرُ مطبخٍ كويتيّ تراثيّ، لا تطبيقُ توصيلٍ عامّ. الهوية اسمها في الشيفرة **«النول»**
(`src/identity.css:1-14`): الواجهة قطعةُ سدوٍ منسوجة؛ السطوح صوفٌ غير مصبوغ، والحوافّ درزات،
والتمييز أشرطةٌ مصبوغة (أخضر النخل، أحمر الفوّة، زعفران) لا توهّجات.

- **الطبق أولاً.** القائمة تبدأ بالطعام؛ الترويسة سطرٌ واحد وشريطُ الأصناف تحته مباشرة.
- **شريط السدو توقيعٌ وحيد:** خطٌّ ثابت بارتفاع 6px أعلى الصفحة يتكرّر فيه
  `--rf-green` / `--rf-red` / `--rf-saffron` كل 14px (`src/refresh-2026.css:20-28`).
- **كوفيّ للصوت، تجوال للقراءة.** Reem Kufi للعناوين الكبيرة وحدها؛ ما دون 18px يبقى Tajawal.
- **طبقةٌ واحدة:** «لا بطاقة داخل بطاقة» مبدأٌ معلن في `src/apple-pass.css:1-8` و`src/design/signature.css:1-3`.
- **الطبقات عرضٌ فقط:** كل ملفات CSS بعد `index.css` تعلن أنها لا تمسّ سعراً ولا سلةً ولا دفعاً.

---
## ٢) لوحة الألوان وأدوارها

المصدر الأول `@theme` في `src/index.css:29-52` (يولّد أصناف Tailwind: `bg-brand`, `text-accent`…).
فوقه ثلاث مجموعات محلية: `--sd-*` (النول)، `--rf-*` (بطاقات 2026)، `--dna-*` (عُدّة DNA: التتبّع والأصناف).

### النهار (`:root` · `html[data-theme="light"]`)

| الرمز | القيمة | الدور |
|---|---|---|
| `--color-brand` | `#0d3a22` | أخضر النخل: نصّ الجسم (`text-brand`)، الزرّ الأساسي `bg-brand` |
| `--color-accent` | `#b28a41` | نحاس الدلّة: كلمة التمييز في الاسم، علامات صغيرة |
| `--color-sadu-red` | `#ab2b2c` | أحمر السدو: التنبيه والخطر (`--dna-danger`) |
| `--color-cream` | `#fff7e8` | سطح الرقّ الدافئ |
| `--color-cream-edge` | `#ead8b5` | حدّ الرقّ والمسارات |
| `--color-ink` | `#14291f` | نصّ أخضر-أسود عميق |
| `--color-brass-ink` | `#765622` | نصّ نحاسيّ على الكريم (AA) · زرّ «وهج» |
| `--color-background` | `#fafaf9` | أرضية الصفحة (`bg-background` على `body`) |
| `--rf-card` | `#fffdf8` | وجه بطاقة الطبق وأرضية شريط السلة الزجاجي |
| `--rf-green` | `#1f4d2e` | السعر، الصنف المختار، شارة عدد السلة |
| `--rf-red` | `#c8402f` | زرّ الإضافة `.rf-add` وزرّ «إتمام» في شريط السلة — الفعل الساخن الوحيد |
| `--rf-saffron` | `#e9b949` | حلقة التركيز على الأصناف، شريط السدو |
| `--rf-ink` / `--rf-muted` | `#1f2a20` / `#6f6044` | عنوان الطبق / وصفه |
| `--rf-seam` | `#e4d7bb` | درزة البطاقة |
| `--sd-ink` / `--sd-saffron-ink` | `#12301f` / `#7a5614` | حبر النول / زعفران مقروء على الصوف |
| `--dna-accent` | `#0d3a22` | تمييز عُدّة DNA (مربوط بالعلامة في `dna-theme.css:9`) |
| `--dna-line` | `rgba(20, 32, 27, 0.09)` | الحدّ الشعريّ في عُدّة DNA |

### الليل (`html[data-theme="dark"]`)

لا رموز `--color-*` ليلية: الليل يُفرض بقواعد `!important` على الأصناف نفسها في
`src/apple-pass.css:89-222` و`src/design/signature.css:22-121`. القيم الفعلية:

| الدور | القيمة | أين |
|---|---|---|
| أرضية الصفحة وورقة الإتمام | `#0f1813` | `html, body, #root` · `--dna-canvas` |
| السطح المرتفع (بطاقة، ترويسة، بطاقة دفع) | `#18241c` | `--sd-ivory` / `--rf-card` / `--dna-surface` |
| سطح ثانٍ (شرائح، خلفيات كهرمانية) | `#223328` | `--dna-surface-2` · (`--sd-wool` = `#1d2b22`) |
| النصّ الأساسي | `#f3ead6` (الجسم `#efe6d2`) | `.text-brand`, `.text-ink`, `--rf-ink`, `--dna-ink` |
| النصّ الثانوي | `#bfb39a` | `.text-stone-500…700`, `--dna-muted` |
| الذهبي | `#e7bf5e` | `.text-accent`, `.text-brass-ink`, الصنف المختار، `--dna-warn` |
| الأخضر المضيء | `#7fd3a8` | `--dna-accent`, حالة «مفتوح» في الترويسة |
| الحدّ | `rgba(231, 191, 94, .16)` | `--sd-seam`, `--dna-line`, كل `border-stone-*` |
| خطر / معلومة | `#f0958f` / `#8fc0e0` | `--dna-danger` / `--dna-info` |

**قاعدة قاطعة:** الزرّ الأساسي `bg-brand` يبقى أخضر بنصّ أبيض في الوضعين (`apple-pass.css:168-170`).
لون المتصفّح `theme-color` نهاراً `#183326` وليلاً `#0f1813` (`index.html:8`، `public/theme-boot.js`).

---
## ٣) قواعد الطباعة

| الاستعمال | العائلة | الوزن | المقاس |
|---|---|---|---|
| عنوان الترويسة وعناوين المسرح | `'Reem Kufi Loom'` (`--sd-display`) | 700 | `text-xl` 20px / `sm:text-2xl` 24px |
| المتن والواجهة | `"Tajawal"` (`--font-sans`) | 300 · 400 · 500 · 700 · 800 · 900 | — |
| عنوان الطبق `.rf-title` | Tajawal | 700 | 18px / 1.35 |
| وصف الطبق `.rf-sub` | Tajawal | 500 | 13px |
| السعر `.rf-price` | Tajawal | 300 | 28px (العملة 14px/500) |
| حبّة الصنف `.dna-cat-name` | Tajawal | 600 | 15px |
| حرف الكوفي على البطاقة بلا صورة | `--rf-kufi` | 600 | 40px |
| التسميات والشارات | Tajawal | 800–900 | 12px (الأكثر تكراراً: 135 موضعاً) |

- الخطوط كلها مستضافة ذاتياً: `public/fonts/fonts.css` (Tajawal ‏+ Noto Sans Arabic) و`@font-face`
  لـ Reem Kufi المتغيّر 400–700 في `src/identity.css:16-31`.
- `"Noto Sans Arabic"` يُستعمل في موضع واحد: عناوين بطاقات المنيو القديمة حمايةً لنقاط «ش» على Safari
  (`src/index.css:3786-3790`، وزن 800).
- `body`: `leading-relaxed tracking-tight` و`font-variant-numeric: tabular-nums lining-nums`
  (`src/index.css:122-128`) — **أرقام لاتينية دائماً**.
- الكوفي لا ينزل تحت 18px (`src/identity.css:59`).

---
## ٤) تنسيق المكوّنات

**الترويسة** (`src/pages/CustomerSite.tsx:5468`): `sticky top-0 z-40`، صنف `r3-menu-header`، أرضية `#fbf9f4`،
حدّ سفلي `stone-200/70`، حشوة `px-4 py-4` ثم `sm:px-6 sm:py-5`. شعار 40px بزوايا `rounded-xl`، اسم المتجر،
ثم سطر الحالة: نقطة الحالة + زرّ «بيانات السجل» + **منتقي المظهر**. الأفعال `.ord-head-actions` (تتبّع الطلب) تُخفى
داخل تطبيق Apple (`html[data-native-shell]`) لأن التنقّل هناك في شريط التبويب الأصلي.

**منتقي المظهر** (`src/components/ThemePrefControl.tsx`): أيقونة 24px تفتح لوحة `w-40 rounded-2xl` فيها
`radiogroup` بثلاثة خيارات: **تلقائي / نهاري / ليلي**؛ المختار `bg-brand text-white`، ارتفاع الخيار `min-h-11`.
التخزين `localStorage["alturath.theme"]`، والتطبيق قبل أول رسم عبر `public/theme-boot.js`.

**حبّة الصنف** `.dna-cat-tile`: `border-radius: 999px`، ارتفاع أدنى 44px، حشوة `8px 18px 8px 14px`؛ المختارة
بخلفية `--rf-green` ونصّ أبيض (ليلاً `#e7bf5e` بنصّ `#12301f`). على الهاتف شريطٌ أفقيّ واحد يُمرَّر.

**بطاقة الطبق** `.menu-product-card.rf-card` (`src/refresh-2026.css:96-105`): خلفية `--rf-card`، حدّ
`1px solid rgba(228, 215, 187, .55)`، زوايا 26px، حشوة 16px؛ صورة بارتفاع 112px وزوايا 20px؛ زرّ الإضافة
`.rf-add` مربّع 42px بزوايا 14px ولون `--rf-red`.

**شريط السلة** `.al-cart-bar` (`CustomerSite.tsx:6529`): **العنصر العائم الوحيد المعتمد**؛ ثابت أسفل الوسط
`bottom: 18px`، عرض `min(680px, calc(100vw - 24px))`. مظهره الفعلي زجاجيّ:
`rgba(255, 253, 248, .72)` + `blur(22px) saturate(1.4)`، زوايا 28px؛ شارة العدد `--rf-green`، الأزرار الثانوية
`#f1e8d6`، وزرّ الإتمام `--rf-red`. **لا يوجد شريط تبويب سفلي في الويب.**

**الزرّ الأساسي:** `bg-brand text-white rounded-2xl font-black`، تمرير `#072414` أو `bg-brand/90`، ضغط `active:scale-95`.

**شاشة الإتمام والدفع (كما هي، للتوثيق فقط):** لوحة جانبية `.checkout-wow-panel` بارتفاع `100dvh` وعرض
`sm:max-w-[680px] lg:max-w-[820px]` وزاوية `sm:rounded-l-3xl`، أرضية `linear-gradient(180deg,#fffdf8,#fafaf9)`.
بطاقات الدفع `.payment-method-card`: `rounded-2xl p-4 sm:p-5 text-lg font-bold`؛ الكاملة `bg-brand text-white`،
«القطيّة» `bg-stone-100 text-brand`، «وهج» `bg-brass-ink text-white`؛ من 900px شبكة ثلاثة أعمدة بارتفاع أدنى 150px.
ليلاً: اللوحة `#0f1813` والبطاقات `#18241c`.

**عُدّة DNA** (`src/components/dna/`): بطاقات التتبّع والمسار بزوايا `--dna-r-lg` 24px / `--dna-r` 18px / `--dna-r-sm` 12px.

---
## ٥) مبادئ التخطيط

- لا عرض قشرة عامّ واحد: الأقسام تتمركز بعروضها (`min(860px,100%)`، `min(920px,100%)`، مراحل الدفع `max-width: 760px`).
- سلّم نصف القطر من `@theme`: `lg` 16px · `xl` 20px · `2xl` 24px · `3xl` 32px؛ الحبوب والشارات 999px.
- المسافات على سلّم Tailwind الافتراضي (4px)؛ لا رموز مسافات خاصة.
- `html, body, #root`: ‏`overflow-x: clip` (`src/index.css:113` و`2639-2642`) حفاظاً على `position: sticky`.
- المحتوى السفلي يحجز مكان شريط السلة: `.customer-wow-menu{padding-bottom:110px}` (`src/index.css:1009`).

---
## ٦) العمق والارتفاع

| الرمز | القيمة | الاستعمال |
|---|---|---|
| `--shadow-sm` | `0 4px 14px 0 rgba(0, 0, 0, 0.02)` | الشعار والعناصر الصغيرة |
| `--shadow-md` | `0 8px 30px rgba(0, 0, 0, 0.04)` | أزرار وبطاقات مرتفعة |
| `--shadow-lg` | `0 12px 40px rgba(0, 0, 0, 0.06)` | الزرّ الأساسي |
| `--shadow-xl` | `0 20px 50px rgba(0, 0, 0, 0.08)` | لوحة منتقي المظهر |
| `--shadow-2xl` | `0 30px 80px rgba(26, 46, 34, 0.08)` | لوحة الإتمام |
| `--shadow-glass` | `0 8px 32px 0 rgba(0, 0, 0, 0.04)` | `.glass-panel` |
| `--dna-shadow` | `0 1px 2px rgba(20, 32, 27, 0.04), 0 12px 30px -18px rgba(20, 32, 27, 0.2)` | بطاقات DNA |
| بطاقة الطبق | `0 18px 40px -26px rgba(60, 40, 10, .45)` | حرفية في `refresh-2026.css:101` |
| شريط السلة | `0 1px 0 rgba(255, 255, 255, .9) inset, 0 24px 60px -24px rgba(60, 40, 10, .45)` | `refresh-2026.css:228` |

الظلال دافئة (بنّية) ومزاحة رأسياً بانتشار سالب. **الزجاج الحيّ اليوم:** شريط السلة، وترويسة `OrderPage.tsx:959`
(`bg-white/80 backdrop-blur-xl`)، وصنفا `.glass-panel` / `.glass-pill`. لا حارس `prefers-reduced-transparency` في الشيفرة.

---
## ٧) افعل ولا تفعل

**افعل**

- أضف العرض في طبقة CSS أخيرة بمحدِّد `html body …` — هكذا تُبنى كل الطبقات فوق `index.css`.
- استعمل `bg-brand` / `text-accent` / `--rf-*` / `--dna-*` بحسب المنطقة؛ ولكل لونٍ نهاريّ مقابله الليليّ في `apple-pass.css`.
- حرّك `transform` و`opacity` فقط، بمدد `--m-fast/--m-med/--m-slow` ومنحنى `--m-ease` (`src/motion.css:19-26`).
- أبقِ أهداف اللمس 44px (`min-h-11`، حبّة الصنف 44px).

**لا تفعل**

- ❌ **مسار الدفع لا يُمسّ بلا طلب صريح من المالك** — لا منطقاً ولا ترتيباً ولا مظهراً.
- ❌ لا تُضف رمز أخضر أو ذهبي سادساً؛ اللوحة فيها خمسةٌ من كلٍّ أصلاً (القسم ١١).
- ❌ لا لون نهاريّ حرفيّ (`text-[#7a5d28]`) بلا قاعدة ليلية مقابلة — يصير بنّياً لا يُقرأ على `#0f1813`.
- ❌ لا حركة تدور بلا توقّف؛ الحلقات القديمة أُوقفت عمداً (`src/motion.css:51-54`).
- ❌ لا خطوط قطرية ولا زخارف مكرّرة فوق البطاقات (`src/design/signature.css:5-8`).
- ❌ لا عنصر عائم جديد فوق المحتوى غير شريط السلة.
- ❌ لا Reem Kufi تحت 18px، ولا `overflow-x: hidden` وحدها بلا `clip`.
- ❌ لا تغيّر الشعار ولا أيقونات التطبيق.

---
## ٨) السلوك التجاوبيّ

- نقاط الانكسار الأكثر عملاً في CSS: **640px** (34 قاعدة)، 520px، 420px، 360px نزولاً؛ **900px** و**1024px** صعوداً؛
  وطبقة Apple تقطع عند 767px (`src/apple-pass.css:10`).
- ≤ 640px: شريط السلة `width: calc(100vw - 20px)`، و`bottom: calc(env(safe-area-inset-bottom,0px) + 10px)`.
- ≤ 767px: الأصناف شريط أفقيّ بـ`scroll-snap`، وبانر الجوّ ينخفض إلى 128px.
- ≥ 900px: شريط السلة `min(720px, calc(100vw - 42px))`، وطرق الدفع ثلاثة أعمدة.
- iPhone Duo: `src/duo.css` و`src/duo-stacked.css` عبر `html[data-device='duo']`.
- `touch-action: manipulation` و`overscroll-behavior-x: none` على الجسم.

---
## ٩) دليل الوكيل الذكيّ

انسخ الكتلة التالية إلى أيّ وكيلٍ يولّد واجهةً لهذا المتجر:

```
الهوية: متجر مطبخ كويتي تراثي، عربي RTL، هوية «النول» السدوية. React 19 + Tailwind v4.
النهار: أرضية #fafaf9 · علامة #0d3a22 · نحاس #b28a41 · كريم #fff7e8 · حدّ الكريم #ead8b5
بطاقة الطبق #fffdf8 · سعر/مختار #1f4d2e · فعل ساخن #c8402f · زعفران #e9b949 · عنوان #1f2a20 · وصف #6f6044
الليل: أرضية #0f1813 · سطح #18241c · سطح ثانٍ #223328 · نص #f3ead6 · ثانوي #bfb39a
ذهبي #e7bf5e · أخضر مضيء #7fd3a8 · حدّ rgba(231,191,94,.16)
العناوين 'Reem Kufi Loom' 700 (لا تحت 18px) · المتن "Tajawal" 300–900 · أرقام لاتينية
نصف القطر 16/20/24/32px · بطاقة الطبق 26px · شريط السلة 28px · الحبوب 999px
الحركة 120/180/260ms بمنحنى cubic-bezier(.2,.7,.2,1) · transform وopacity فقط
المظهر: html[data-theme] من theme-boot.js · منتقٍ تلقائي/نهاري/ليلي (ThemePrefControl.tsx)
لا شريط تبويب سفلي في الويب · العائم الوحيد شريط السلة .al-cart-bar
مسار الدفع لا يُمسّ بلا طلب صريح من المالك
```

**أسئلة يجب أن يجيب عنها الوكيل بنعم قبل التسليم:**

1. هل بقي مسار الإتمام والدفع كما هو تماماً؟
2. هل لكل لونٍ أضفته قاعدةٌ ليلية في `html[data-theme="dark"]`؟
3. هل استعملت رمزاً قائماً بدل أخضر أو ذهبي جديد؟
4. هل جسم الصفحة خالٍ من التمرير الأفقي على 375px وشريط السلة فوق المنطقة الآمنة؟
5. هل الحركة تتوقّف مع `prefers-reduced-motion`؟
6. هل بقي الشعار وجماليات المتجر القائمة كما هي؟

---
## ١٠) قواعد العائلة (مشتركة بين كل تطبيقات المالك)

هذا القسم واحد حرفياً في كل مستودع. يتغيّر بين التطبيقات اللون والخط والتوقيع البصري فقط؛ هذه القواعد لا تتغيّر.

**الطبقات**

- طبقة واحدة: لا بطاقة داخل بطاقة، ولا خلفيات مسطّرة أو شبكية خلف المحتوى.
- فعل رئيسي واحد في كل شاشة بلون التطبيق؛ بقية الأفعال محايدة.
- لا عناصر عائمة فوق المحتوى. ما يحتاج أن يبقى ظاهراً مكانه شريط التنقل أو الترويسة.
- المحتوى يبدأ في النصف الأعلى من الشاشة الأولى على الجوال؛ الترويسة سطر واحد.

**الزجاج**

- الزجاج لطبقة التنقل وحدها: الشريط السفلي، الترويسة، الورقة السفلية، القوائم. لا زجاج على بطاقات المحتوى ولا فوق نص يُقرأ.
- وصفة واحدة: حيث تُستعمل مكتبة `glisse` فهي المصدر (متغيّراتها `--lg-*`)، وحيث لا تُستعمل يُعاد استعمال وصفة شريط التنقل القائمة. لا وصفات `backdrop-filter` جديدة مكتوبة باليد.
- يصير معتماً مع `prefers-reduced-transparency` و`prefers-contrast: more`.
- مع `glisse` على Android يُطفأ الانكسار (`data-glisse-refraction="off"`) ويبقى الغباش واللون.
- مع `glisse` في صفحة عربية: الشريط يُرسم `dir="ltr"` وتُعكس عناصره، لأن الإصدار 1.0.2 يضع عدسة التحديد من اليسار دائماً.

**المظهر**

- الافتراضي يتبع الجهاز، ومعه منتقٍ بثلاثة خيارات: تلقائي / نهاري / ليلي.
- الوضعان مواطنان متساويان: كل شاشة تُفحص فيهما قبل التسليم.
- لا لون حرفي في مكوّن. كل لون يأتي من رمز دلالي.
- ألوان الحالات بأدوار ثابتة: نجاح، تحذير، معلومة، خطأ، محايد. اللون للحالة لا للزينة.

**الطباعة**

- سلّم خط من ست إلى سبع درجات. لا مقاسات عشوائية خارج السلّم.
- أصغر نص 12px، والنص الثانوي يحقق تباين AA.
- لا تغليظ مزيّف: لا يُطلب وزن غير محمّل فعلاً.

**الحركة**

- ثلاث مدد: 120ms و180ms و260ms، ومنحنى واحد `cubic-bezier(.2,.7,.2,1)`.
- `prefers-reduced-motion` يوقف الانتقالات والحركات معاً.

**اللمس والتجاوب**

- أهداف اللمس 44px فأكثر.
- المناطق الآمنة محترمة في الأعلى والأسفل، ولا تمرير أفقي لجسم الصفحة على 375px.
- RTL أصل: خصائص منطقية (`inset-inline`, `margin-inline`) لا `left`/`right`.
- عربية كاملة: لا عناصر متصفح خام بالإنجليزية (منتقي تاريخ، قوائم، رسائل تحقق).

**الحالات**

- لكل شاشة حالة فراغ وخطأ وتحميل مرسومة: أيقونة وجملة وزر واحد.

**حدود ثابتة**

- الشعار والأيقونة والـ favicon وعلامة شاشة الإطلاق مجمّدة. لا تُغيَّر.
- كل تغيير في الموقع يُستكمل في Apple وGoogle وعلى iPhone Duo (انظر `AGENTS.md`).
- لا تغيّر جماليات قائمة بلا طلب صريح من المالك.
- إن اختلف هذا الملف عن الشيفرة فالشيفرة هي الحق، ويُصحَّح الملف.

---

## ١١) انجراف معروف

| الموضوع | القيمة (أ) | القيمة (ب) | المعتمد للتوحيد |
|---|---|---|---|
| أخضر العلامة | `--color-brand: #0d3a22` — `src/index.css:31` | `--al-brand: #183326` — `src/index.css:1030` و`1037`؛ `--sd-ink: #12301f` — `src/identity.css:34`؛ `--rf-green: #1f4d2e` — `src/refresh-2026.css:9`؛ `--dna-accent: #1f6b5c` — `src/components/dna/dna.css:17`؛ `theme-color #183326` — `index.html:8` | `#0d3a22` لأصناف Tailwind و`--dna-accent` (`dna-theme.css:9` يغلب بـ`:root:root`)؛ `--rf-green` لبطاقات المنيو وشريط السلة |
| الذهبي | `--color-accent: #b28a41` — `src/index.css:32` | `--al-gold: #d4af37` — `src/index.css:1030`؛ `--al-accent` و`--sd-saffron: #c8942f` — `src/index.css:1037`، `src/identity.css:37`؛ `--rf-saffron: #e9b949` — `src/refresh-2026.css:11`؛ ليلاً `#e7bf5e` — `src/design/signature.css:26` | `#b28a41` نهاراً و`#e7bf5e` ليلاً؛ قيم `rgba(212,175,55,…)` الحرفية في `index.css` إرثٌ |
| مظهر شريط السلة | أخضر داكن معتم `var(--sd-ink)` + `backdrop-filter: none` — `src/identity.css:215-222` | زجاج عاجيّ `rgba(255, 253, 248, .72)` + `blur(22px)` — `src/refresh-2026.css:223-231` | (ب): المحدِّد نفسه و`!important` والملف يُحمَّل لاحقاً (`main.tsx:13` بعد `:7`) — بحسب ترتيب التحميل، غير مفحوص في المتصفح |
| زوايا شريط السلة | 22px — `src/identity.css:218` | 28px — `src/refresh-2026.css:229` | 28px — بحسب ترتيب التحميل، غير مفحوص في المتصفح |
| رموز DNA النهارية | `--dna-canvas: #f6f4ee`، `--dna-ink: #14201b` — `src/components/dna/dna.css:10-13` | `#fafaf9`، `#1c1917` — `src/components/dna/dna-theme.css:4-7` | (ب) `dna-theme.css` (نوعية `:root:root`) |
| منحنى الحركة | `--m-ease: cubic-bezier(.2, .7, .2, 1)` — `src/motion.css:20` | `--sd-ease` / `--dna-ease: cubic-bezier(.22, .78, .24, 1)` — `src/identity.css:45`؛ `cubic-bezier(.2,.8,.2,1)` — `src/index.css:1039`؛ `duration-300` لكل زرّ — `src/index.css:141` | `--m-ease` بمدد 120/180/260ms |
| صنف ميت | `.theme-evening` يعيد تعريف `--color-brand: #183326` و`--color-accent: #b07d35` — `src/index.css:184-198` | لا مرجع له في `src/` ولا `public/` | يُتجاهل؛ سلّم `stone` المُدفَّأ داخله (`:190-197`) لا يعمل إلا إن وُضع الصنف؛ فأصناف `stone-*` الفعلية هي قيم Tailwind الافتراضية |
| أصغر نص | 12px هو الغالب | `7.5px` و`11px` في مواضع منفردة من CSS | 12px |
| زجاج خارج التنقّل | قاعدة العائلة: الزجاج للتنقّل وحده | `backdrop-filter` في 27 موضعاً من `src/index.css` (`.frosty-amber-glass-card`، `.glass-panel`…) | يبقى كما هو حتى يطلب المالك؛ لا يُضاف جديد |
