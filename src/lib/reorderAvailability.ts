/**
 * «جهز نفس الطلب»: نفس شرط الموقع في بقية الصفحة — أي قيمة truthy في
 * `isOutOfStock` تعني «نفذت الكمية» ولا يرجع الصنف للسلة.
 */
export const isSoldOut = (p: any): boolean => !!p?.isOutOfStock;

/** صنف ظاهر ومفعّل ومتوفر يمكن إرجاعه للسلة عند إعادة الطلب. */
export const isReorderable = (p: any): boolean =>
  !!p &&
  p.isActive !== false &&
  p.isHidden !== true &&
  p.visible !== false &&
  !isSoldOut(p);

/** نص التنبيه عند تخطي أصناف «نفذت الكمية» من إعادة الطلب. */
export const soldOutSkippedDesc = (names: string[]): string => {
  const unique = Array.from(new Set(names.map((n) => String(n || '').trim()).filter(Boolean)));
  const list = unique.length > 0 ? `«${unique.join('»، «')}»` : 'بعض الأصناف';
  return `نفذت الكمية من ${list} وشلناها من السلة لك، تقدر تكمل الطلب أو تضيف أشياء جديدة.`;
};
