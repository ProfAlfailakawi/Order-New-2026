import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// كل حالة يراها الزبون داخل تطبيق Apple يجب أن تنشر وجهات القشرة الأصلية (منيو/سلة/طلباتي)،
// لا أن تُعرَض الصفحة عارية أو بوجهات قديمة من الصفحة السابقة.
describe('تغطية القشرة الأصلية لكل حالات الزبون', () => {
  it('الصفحات الثلاث + 404 + شاشة التحميل تنشر الوجهات', () => {
    expect(read('pages/CustomerSite.tsx')).toContain('publishOrderNav(');
    expect(read('pages/OrderPage.tsx')).toContain('publishOrderNav(');
    expect(read('pages/SplitPayment.tsx')).toContain('useOrderNavNoActive()');
    const app = read('App.tsx');
    const fallback = app.slice(app.indexOf('function BrandedFallback'), app.indexOf('function NotFoundFoodPage'));
    const notFound = app.slice(app.indexOf('function NotFoundFoodPage'), app.indexOf('export default function App'));
    expect(fallback).toContain('useOrderNavNoActive()');
    expect(notFound).toContain('useOrderNavNoActive()');
  });

  it('صفّ «الحساب والإعدادات» له فعل (ورقة المظهر) في كل صفحة', () => {
    expect(read('native/orderNav.ts')).toMatch(/account:\s*\(\)\s*=>/);
    expect(read('App.tsx')).toContain('<NativeAccountSheet />');
    expect(read('components/NativeAccountSheet.tsx')).toContain('NATIVE_ACCOUNT_EVENT');
  });

  it('الوجهات ثلاث فقط ولا صلاحيات جديدة: منيو، سلة، طلباتي', () => {
    const src = read('native/orderNav.ts');
    const ids = [...src.matchAll(/id:\s*"(\w+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['menu', 'cart', 'track']);
  });
});
