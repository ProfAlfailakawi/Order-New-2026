/**
 * اختيار المنتج (الكمية، الخيار، الإضافات، الإضافات المحسوبة) للشاشة الأصلية.
 *
 * هذه نفس قواعد `ProductModal` في CustomerSite.tsx حرفًا بحرف، ومبنية على نفس دوال `priceCalculation.ts`:
 * الصفحة هي المرجع الوحيد للحساب، والشاشة الأصلية تعرض فقط ما يرجع من هنا ولا تحسب سعرًا بنفسها.
 */
import type { OrderItem } from '../types';
import {
  calculateItemTotalWithAddons,
  getQuantityRuleLimits,
  isAddonRequired,
  isCoverageRangeAddon,
  normalizeAddons,
} from '../utils/priceCalculation';

export type Selection = {
  quantity: number;
  option: string;
  /** أسماء الإضافات الحصرية المختارة (selectedExtras). */
  extras: string[];
  addonIds: string[];
  addonQty: Record<string, number>;
  note: string;
};

export type SelectionAction =
  | { type: 'quantity'; value: number }
  | { type: 'option'; value: string }
  | { type: 'extra'; name: string }
  | { type: 'addon'; id: string }
  | { type: 'addonQty'; id: string; delta: number }
  | { type: 'note'; value: string };

export const addonKey = (addon: any) => String(addon?.id || addon?.addonId || addon?.name || '');

const forced = (a: any) => isAddonRequired(a) || a?.quantityRule?.mode === 'auto' || a?.quantityRule?.mode === 'required';

/** الحالة الابتدائية كما في ProductModal. */
export function initialSelection(product: any): Selection {
  const addons = normalizeAddons(product?.addons);
  const addonIds: string[] = [];
  const addonQty: Record<string, number> = {};
  addons.forEach((a: any) => {
    const limits = getQuantityRuleLimits(a, 1);
    const key = addonKey(a);
    if (limits.available && forced(a)) {
      addonIds.push(key);
      addonQty[key] = Math.max(limits.min, a.quantityRule?.mode === 'auto' ? limits.suggested : 1);
    }
  });
  return {
    quantity: 1,
    option: Array.isArray(product?.options) && product.options.length > 0 ? String(product.options[0]) : '',
    extras: [],
    addonIds,
    addonQty,
    note: '',
  };
}

/** يُعاد الضبط عند تغيّر الكمية (الـ useEffect الأول في ProductModal). */
function reconcile(product: any, s: Selection): Selection {
  const addons = normalizeAddons(product?.addons);
  const mustIds = addons
    .filter((a: any) => { const l = getQuantityRuleLimits(a, s.quantity); return l.available && forced(a); })
    .map(addonKey);
  const available = new Set(addons.filter((a: any) => getQuantityRuleLimits(a, s.quantity).available).map(addonKey));
  const addonIds = Array.from(new Set([...s.addonIds.filter((id) => available.has(id)), ...mustIds]));
  const next = { ...s.addonQty };
  addons.forEach((a: any) => {
    const limits = getQuantityRuleLimits(a, s.quantity);
    const key = addonKey(a);
    if (!limits.available) { delete next[key]; return; }
    if (forced(a)) {
      const desired = a.quantityRule?.mode === 'auto' ? limits.suggested : Math.max(limits.min, next[key] ?? 1);
      next[key] = Math.max(limits.min, Math.min(limits.max, desired));
    } else if (next[key] !== undefined) {
      next[key] = Math.max(limits.min, Math.min(limits.max, next[key]));
    }
  });
  return { ...s, addonIds, addonQty: next };
}

export function applyAction(product: any, state: Selection, action: SelectionAction): Selection {
  const addons = normalizeAddons(product?.addons);
  let s = { ...state, extras: [...state.extras], addonIds: [...state.addonIds], addonQty: { ...state.addonQty } };
  switch (action.type) {
    case 'quantity':
      s.quantity = Math.max(1, Math.floor(Number(action.value) || 1));
      return reconcile(product, s);
    case 'option':
      if (Array.isArray(product?.options) && product.options.includes(action.value)) s.option = action.value;
      return s;
    case 'note':
      s.note = String(action.value || '').slice(0, 500);
      return s;
    case 'extra': {
      const known = (Array.isArray(product?.extras) ? product.extras : []).some((e: any) => e?.name === action.name);
      if (!known) return s;
      s.extras = s.extras.includes(action.name) ? s.extras.filter((n) => n !== action.name) : [...s.extras, action.name];
      return s;
    }
    case 'addon': {
      const addon = addons.find((a: any) => addonKey(a) === action.id);
      if (!addon) return s;
      const limits = getQuantityRuleLimits(addon, s.quantity);
      if (!limits.available) return s;
      if (s.addonIds.includes(action.id)) {
        if (isAddonRequired(addon) || addon.quantityRule?.mode === 'auto') return s;
        s.addonIds = s.addonIds.filter((id) => id !== action.id);
        delete s.addonQty[action.id];
      } else {
        s.addonIds.push(action.id);
        const initial = isCoverageRangeAddon(addon) || addon.quantityRule?.mode === 'auto' ? limits.suggested : 1;
        s.addonQty[action.id] = Math.max(limits.min, initial);
      }
      return s;
    }
    case 'addonQty': {
      const addon = addons.find((a: any) => addonKey(a) === action.id);
      if (!addon) return s;
      const limits = getQuantityRuleLimits(addon, s.quantity);
      if (!limits.available) return s;
      const isForced = forced(addon);
      const current = s.addonQty[action.id] ?? Math.max(limits.min, 1);
      let next = Math.max(limits.min, Math.min(limits.max, current + action.delta));
      if (!isForced && action.delta < 0 && current <= limits.min) next = 0;
      if (!isForced && next <= 0) {
        s.addonIds = s.addonIds.filter((id) => id !== action.id);
        delete s.addonQty[action.id];
        return s;
      }
      s.addonQty[action.id] = next;
      return s;
    }
  }
  return s;
}

/** `canAddProduct` في ProductModal. */
export function canAdd(product: any, s: Selection): boolean {
  for (const addon of normalizeAddons(product?.addons)) {
    const key = addonKey(addon);
    const limits = getQuantityRuleLimits(addon, s.quantity);
    const selected = s.addonIds.includes(key);
    const qty = Number(s.addonQty[key] || 0);
    if (!limits.available && selected) return false;
    if (limits.available && selected && (qty < limits.min || qty > limits.max)) return false;
    if (limits.available && (isAddonRequired(addon) || addon.quantityRule?.mode === 'required') && qty < limits.min) return false;
  }
  return true;
}

const normalizedProduct = (product: any) => ({ ...product, addons: normalizeAddons(product?.addons) });

/** العنصر الذي يُحسب سعره (mockItem في ProductModal). */
export function selectionItem(product: any, s: Selection): OrderItem {
  const extras = (Array.isArray(product?.extras) ? product.extras : []).filter((e: any) => s.extras.includes(e?.name));
  return {
    id: '',
    productId: product.id,
    name: product.name,
    quantity: s.quantity,
    price: product.price,
    selectedOption: s.option,
    selectedExtras: extras.map((e: any) => ({ name: e.name, price: Number(e.price) || 0 })),
    selectedAddonsIds: s.addonIds,
    addonQuantities: s.addonQty,
    note: s.note,
    preparationInstructions: product.preparationInstructions,
    product: normalizedProduct(product),
  } as any;
}

export type AddonView = {
  key: string;
  name: string;
  price: number;
  hiddenPrice: boolean;
  freeQuantity: number;
  available: boolean;
  message: string;
  minProductQty: number;
  required: boolean;
  selected: boolean;
  qty: number;
  min: number;
  max: number;
};

export type SelectionView = {
  state: Selection;
  /** مجموع السطر بالدينار (يشمل الكمية). */
  total: number;
  unit: number;
  canAdd: boolean;
  addons: AddonView[];
};

export function selectionView(product: any, s: Selection, cleanLabel: (v: any) => string = (v) => String(v ?? '')): SelectionView {
  const item = selectionItem(product, s);
  const total = calculateItemTotalWithAddons(item);
  const addons: AddonView[] = normalizeAddons(product?.addons).map((a: any) => {
    const key = addonKey(a);
    const limits = getQuantityRuleLimits(a, s.quantity);
    const mandatory = isAddonRequired(a) || a?.quantityRule?.mode === 'auto';
    return {
      key,
      name: cleanLabel(a.name),
      price: Number(a.price) || 0,
      hiddenPrice: !!a.isHiddenPrice,
      freeQuantity: Number(a.freeQuantity) || 0,
      available: limits.available,
      message: limits.available ? '' : limits.message,
      minProductQty: limits.minProductQty,
      required: mandatory,
      selected: limits.available && (s.addonIds.includes(key) || mandatory),
      qty: s.addonQty[key] ?? Math.max(limits.min, 1),
      min: limits.min,
      max: limits.max,
    };
  });
  return { state: s, total, unit: s.quantity > 0 ? total / s.quantity : total, canAdd: canAdd(product, s), addons };
}

/** صيغة الحالة القادمة من الشاشة الأصلية (لا يُوثَق بها: تُنقّى هنا قبل أي حساب). */
export function sanitizeSelection(raw: any, product: any): Selection {
  const base = initialSelection(product);
  if (!raw || typeof raw !== 'object') return base;
  const qty = Math.max(1, Math.min(999, Math.floor(Number(raw.quantity) || 1)));
  const options: string[] = Array.isArray(product?.options) ? product.options.map(String) : [];
  const extraNames = new Set((Array.isArray(product?.extras) ? product.extras : []).map((e: any) => String(e?.name)));
  const addonKeys = new Set(normalizeAddons(product?.addons).map(addonKey));
  const addonQty: Record<string, number> = {};
  if (raw.addonQty && typeof raw.addonQty === 'object') {
    Object.entries(raw.addonQty).forEach(([k, v]) => { if (addonKeys.has(k) && Number.isFinite(Number(v))) addonQty[k] = Math.max(0, Math.floor(Number(v))); });
  }
  const out: Selection = {
    quantity: qty,
    option: options.includes(String(raw.option)) ? String(raw.option) : base.option,
    extras: (Array.isArray(raw.extras) ? raw.extras.map(String) : []).filter((n: string) => extraNames.has(n)),
    addonIds: (Array.isArray(raw.addonIds) ? raw.addonIds.map(String) : []).filter((k: string) => addonKeys.has(k)),
    addonQty,
    note: String(raw.note || '').slice(0, 500),
  };
  return reconcile(product, out);
}
