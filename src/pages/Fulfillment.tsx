import { useEffect, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { windowsGoogleSignIn } from '../lib/windowsGoogleSignIn';
import { fulfillmentLabels, nextFulfillmentStage, type FulfillmentStage } from '../lib/orderFulfillment';

type Entry = { id: string; stage: FulfillmentStage; deliverAt?: string };
export default function Fulfillment() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [manager, setManager] = useState(false);
  const [queue, setQueue] = useState<Entry[]>([]);
  const [message, setMessage] = useState('');
  const [uid, setUid] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => onAuthStateChanged(auth, u => {
    setUser(u); setReady(true); setManager(false); setQueue([]); setMessage('');
  }), []);
  async function api(path: string, body?: unknown) {
    if (!auth.currentUser) throw new Error('سجّل الدخول أولاً');
    const token = await auth.currentUser.getIdToken();
    const r = await fetch('/api/fulfillment/' + path, {
      method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store',
    });
    if (!r.ok) throw new Error(r.status === 403 ? 'هذا الحساب غير مفعّل للمطبخ أو الإدارة' : 'تعذّر الطلب. حدّث القائمة وحاول مجدداً.');
    return r.json();
  }
  async function refresh() {
    const data = await api('queue');
    setManager(data.manager === true); setQueue(Array.isArray(data.queue) ? data.queue : []);
  }
  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = () => { if (active) void refresh().catch(e => { if (active) { setQueue([]); setMessage(e.message); } }); };
    load(); const timer = window.setInterval(load, 30_000);
    return () => { active = false; window.clearInterval(timer); };
    // The authenticated account defines the request lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); } catch (e) { setMessage(e instanceof Error ? e.message : 'حدث خطأ'); }
    finally { setBusy(false); }
  }
  return <main dir="rtl" className="min-h-screen bg-stone-50 px-4 py-10 text-stone-900">
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="rounded-3xl bg-emerald-950 p-6 text-white">
        <a href="/" className="inline-flex min-h-11 items-center text-sm underline">العودة للمتجر</a>
        <h1 className="mt-3 text-3xl font-black">متابعة تجهيز الطلبات</h1>
        <p className="mt-2 text-sm text-emerald-100">تحديث مراحل التجهيز والتوصيل للمدير والمطبخ المفعّل.</p>
      </header>
      {ready && !user && <button className="rounded-xl bg-emerald-800 px-5 py-3 font-bold text-white"
        onClick={() => void run(async () => { await (windowsGoogleSignIn(auth) ?? signInWithPopup(auth, new GoogleAuthProvider())); })}>الدخول بحساب Google</button>}
      {user && <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">{user.email || user.uid}</span>
        <button onClick={() => void run(async () => { await signOut(auth); })} className="rounded-xl border px-4 py-2">تسجيل الخروج</button>
        <button onClick={() => void run(refresh)} disabled={busy} className="rounded-xl border px-4 py-2">تحديث</button>
      </div>}
      {message && <p role="status" className="rounded-xl bg-amber-100 p-4">{message}</p>}
      {manager && <section className="rounded-2xl border bg-white p-5">
        <h2 className="font-black">صلاحية المطبخ</h2>
        <p className="my-2 text-sm">أدخل معرّف Firebase UID للحساب المطلوب تفعيله أو إيقافه.</p>
        <input value={uid} onChange={e => setUid(e.target.value)} dir="ltr" aria-label="Firebase UID"
          className="w-full rounded-xl border p-3" />
        <div className="mt-3 flex gap-3">{[true, false].map(enabled =>
          <button key={String(enabled)} disabled={busy || !uid.trim()} className="rounded-xl border px-4 py-2"
            onClick={() => void run(async () => { await api('kitchen-access', { uid: uid.trim(), enabled }); setMessage(enabled ? 'تم تفعيل صلاحية المطبخ' : 'تم إيقاف صلاحية المطبخ'); setUid(''); })}>
            {enabled ? 'تفعيل' : 'إيقاف'}</button>)}</div>
      </section>}
      {user && queue.length > 0 && <section className="space-y-3" aria-label="قائمة الطلبات">
        {queue.map(entry => {
          const next = nextFulfillmentStage(entry.stage);
          return <article key={entry.id} className="rounded-2xl border bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="font-black">طلب <bdi>{entry.id}</bdi></h2><p className="mt-1 text-sm">{fulfillmentLabels[entry.stage]}</p>{entry.deliverAt && <p className="mt-1 text-sm font-black">التوصيل: {entry.deliverAt}</p>}</div>
              {next && <button disabled={busy} className="rounded-xl bg-emerald-800 px-4 py-3 font-bold text-white"
                onClick={() => void run(async () => { await api('advance', { id: entry.id, expected: entry.stage }); await refresh(); })}>
                تسجيل {fulfillmentLabels[next]}</button>}
            </div>
          </article>;
        })}
      </section>}
      {user && manager && queue.length === 0 && !busy && <p className="text-sm">لا توجد طلبات مدفوعة بانتظار التنفيذ.</p>}
    </div>
  </main>;
}
