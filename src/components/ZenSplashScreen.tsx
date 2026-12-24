import React, { useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const SPLASH_LINES = [
  "حياكم… نجهز لكم الطلب الطيب",
  "ريحة التراث وصلت… والمنيو بعد لحظات",
  "اختار اللي بخاطرك… والباقي علينا",
  "من مطبخنا إلى بابكم… بالهنا والعافية",
  "الربع، القطيّة، ووهق غيرك… كلهم حاضرین",
  "طعم كويتي دافئ… وتجربة طلب أسهل",
  "افتح النفس… الطلب يبدأ الحين",
  "مطبخ التراث… طلب مرتب على أصوله",
];

/* النقشة نفسها المضمّنة في index.html (‎.boot): مرسومة هنا لا صورةً تُطلب، كي لا ترمش لحظة الاستلام. */
const MARK: ReadonlyArray<readonly [string, string]> = [
  ["M189 11.5L389.5 165L389 200L189 345Z", "#d60e2a"],
  ["M588 11.5L388.5 165L389 200L588 345Z", "#d60e2a"],
  ["M189 958.5L394 806L389 770L189 630Z", "#d60e2a"],
  ["M588 958.5L394 806L389 770L588 630Z", "#d60e2a"],
  ["M24 213L189 335L189 400L24 480Z", "#d60e2a"],
  ["M753 213L588 335L588 400L753 480Z", "#d60e2a"],
  ["M24 763L189 642L189 580L24 492Z", "#d60e2a"],
  ["M753 763L588 642L588 580L753 492Z", "#d60e2a"],
  ["M4 486L389 164.5L774 486L394 807Z", "#244f2b"],
  ["M195.500 486L389 319L583 486L391 651Z", "#f8ce5b"],
];

/* الافتتاحية مشهد واحد: index.html يرسم النقشة وشريط السدو على أرض الصفحة قبل أي ملف (‎.boot)، وهذه الشاشة تستلمها
   في المكان نفسه بالقياس نفسه، ثم تطلع الجملة واسم المطبخ تحتها. كانت بطاقةً مستقلة: شاشتان متتاليتان، وبيضاء ليلًا. */
export const ZenSplashScreen: React.FC = () => {
  const reduce = useReducedMotion();
  const [line] = useState(() => SPLASH_LINES[Math.floor(Math.random() * SPLASH_LINES.length)]);
  const rise = (delay: number) => ({
    initial: reduce ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: reduce ? 0 : delay, duration: 0.55, ease: [0.16, 1, 0.3, 1] as const },
  });

  return (
    <motion.div
      role="region"
      aria-label="مطبخ التراث الكويتي"
      className="zen-splash"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.42, ease: "easeInOut" } }}
      dir="rtl"
    >
      <svg className="zen-splash-mark" viewBox="0 0 789 973" width="92" height="113" aria-hidden="true">
        {MARK.map(([d, fill]) => <path key={d} d={d} fill={fill} />)}
      </svg>
      <span className="zen-splash-sadu" aria-hidden="true"><i /></span>
      <div className="zen-splash-words">
        <motion.h1 {...rise(0.25)}>{line}</motion.h1>
        <motion.p {...rise(0.5)}>شركة مطبخ التراث الكويتي</motion.p>
      </div>
    </motion.div>
  );
};
