import OrderMicroLoader from "../components/OrderMicroLoader";
import React, { useState, useEffect, useRef, useMemo } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  Copy,
  Check,
  ArrowRight,
  Users,
  Share2,
  Sparkles,
  AlertCircle,
  CreditCard,
  PieChart,
  Coins,
  PartyPopper,
  Zap,
  MessageSquare,
  MapPin,
  Crown,
  Flame,
  Eye,
} from "lucide-react";
import { Order } from "../types";
import { cn, normalizePhone, normalizeDigits, getSaduAvatar, formatKuwaitiDate } from "../utils";
import confetti from "canvas-confetti";
import { RouletteSplit } from "../components/RouletteSplit";
import { DnaCountUp, DnaRing, DnaStepper, DnaTimeline, dnaSingleCurrent } from "../components/dna";
import { MessageWithIcons } from "../components/MessageWithIcons";
import { isDevToolsEnabled } from "../lib/devTools";
import { useOrderNavNoActive } from "../native/useOrderNav";

// Brand confetti: one burst in green + brass (set the flag to false to restore the two side bursts).
const QATYA_CONFETTI_COLORS = ["#0d3a22", "#b28a41"];
const QATYA_CONFETTI_SINGLE_BURST = true;

const getSafeSplitPayments = (order: any): any[] => {
  if (!order) return [];
  const splits = order.splitPayments;
  const participants = order.splitParticipants;
  const source = Array.isArray(splits) && splits.length ? splits : participants;
  if (!source) return [];
  if (Array.isArray(source)) return source;
  if (typeof source === "object") return Object.values(source);
  return [];
};

const isDiwaniyaQatyaOrder = (order: any): boolean => {
  if (!order) return false;
  const qatiaType = String(order.qatiaType || order.qatyaType || "").toLowerCase();
  const splitOrigin = String(order.splitOrigin || order.qatiaOrigin || "").toLowerCase();
  if (qatiaType === "diwaniya" || splitOrigin.startsWith("diwaniya")) return true;

  return getSafeSplitPayments(order).some((person: any) =>
    String(person?.source || "").toLowerCase().includes("diwaniya")
  );
};

/** The phone this device joined or paid with, sent so the page can show its own share. Others see names and amounts only. */
const viewerPhoneHeaders = (orderId: string): Record<string, string> => {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("phone");
    const phone = normalizeDigits(
      fromUrl || localStorage.getItem(`roulette_phone_${orderId}`) || localStorage.getItem("split_phone") || localStorage.getItem("customer_phone_track") || "",
    ).replace(/[^0-9]/g, "").slice(-8);
    return phone.length === 8 ? { "X-Viewer-Phone": phone } : {};
  } catch {
    return {};
  }
};

const formatToDisplayOrderId = (orderId: string | undefined | null) => {
  const clean = String(orderId || "").trim().toUpperCase();
  if (!clean) return "ORD-0000";
  const stripped = clean.replace(/^(ORD|INV|REF)[-\s#]*/ig, "").replace(/[^A-Z0-9]/ig, "");
  const last4 = stripped.slice(-4);
  return last4 ? `ORD-${last4}` : `ORD-${clean.slice(-4) || "0000"}`;
};

export default function SplitPayment() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  useOrderNavNoActive();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawUrlName = searchParams.get("name");
  const urlName = rawUrlName ? rawUrlName.split('?')[0].split('&')[0] : "";
  const urlPhone = normalizeDigits(searchParams.get("phone") || "").replace(/[^0-9]/g, "").slice(-8);

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localSuccess, setLocalSuccess] = useState(false);
  const [qatyaTab, setQatyaTab] = useState<"overview" | "payment" | "people">("overview");
  const prevPaidCountRef = useRef(0);

  const [contributorName, setContributorName] = useState(() => localStorage.getItem("split_name") || "");
  const [contributorPhone, setContributorPhone] = useState(() => urlPhone || localStorage.getItem("split_phone") || "");
  const [contributorAmount, setContributorAmount] = useState<string>(() => localStorage.getItem("split_amount") || "");
  // زر المحاكاة لبناء التطوير فقط: لا يظهر في الإنتاج ولا داخل التطبيق ولو أُضيف ?dev=true.
  const isDev = isDevToolsEnabled(searchParams.toString(), import.meta.env.DEV);

  // Digital Token Dropping physical coin/finjan simulation engine
  const [tokenDrops, setTokenDrops] = useState<Array<{ id: number; x: number; delay: number; emoji: string; rot: number; size: number }>>([]);
  const dropCounter = useRef(0);

  const triggerCoinsDroppingAndRing = () => {
    // Web Audio Synthesizer: Metallic copper resonance & bubble coffee pour
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        
        // 1. Pouring bubble hiss
        const dryDuration = 0.5;
        const bufferSize = audioCtx.sampleRate * dryDuration;
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const whiteNoise = audioCtx.createBufferSource();
        whiteNoise.buffer = buffer;
        const filter = audioCtx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(1000, audioCtx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(1600, audioCtx.currentTime + 0.4);
        
        const noiseGain = audioCtx.createGain();
        noiseGain.gain.setValueAtTime(0.04, audioCtx.currentTime);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.4);
        
        whiteNoise.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(audioCtx.destination);
        whiteNoise.start();

        // 2. High metallic ring clinks (Simulating gold coins colliding with copper bowl)
        const clinksCount = 5;
        for (let c = 0; c < clinksCount; c++) {
          const startTime = audioCtx.currentTime + c * 0.12;
          const osc1 = audioCtx.createOscillator();
          const osc2 = audioCtx.createOscillator();
          const gainNode = audioCtx.createGain();

          osc1.type = "sine";
          osc1.frequency.setValueAtTime(1800 + c * 100 + Math.random() * 200, startTime);
          
          osc2.type = "triangle";
          osc2.frequency.setValueAtTime(2850 - c * 50, startTime);

          gainNode.gain.setValueAtTime(0.12, startTime);
          gainNode.gain.exponentialRampToValueAtTime(0.001, startTime + 0.35);

          osc1.connect(gainNode);
          osc2.connect(gainNode);
          gainNode.connect(audioCtx.destination);

          osc1.start(startTime);
          osc2.start(startTime);
          osc1.stop(startTime + 0.38);
          osc2.stop(startTime + 0.38);
        }
      }
    } catch (e) {
      console.log("Audio simulation error in Web Audio API:", e);
    }

    // Add drops to state
    const newDrops: any[] = [];
    const emojis = ["🪙", "☕", "🪙", "🏆", "✨", "🪙"];
    for (let i = 0; i < 12; i++) {
      dropCounter.current += 1;
      newDrops.push({
        id: dropCounter.current,
        x: 10 + Math.random() * 80, // percentage horizontal placement
        delay: i * 0.1,
        emoji: emojis[i % emojis.length],
        rot: Math.random() * 360,
        size: 24 + Math.random() * 16
      });
    }

    setTokenDrops((prev) => [...prev, ...newDrops]);

    // Clear old drops after a while
    setTimeout(() => {
      setTokenDrops((prev) => prev.slice(12));
    }, 4000);
  };

  // Calculate generic paid amount
  const calculatePaid = () => {
    return getSafeSplitPayments(order)
      .filter((p: any) => String(p.status || "").toLowerCase() === "paid")
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  };

  // Dynamically determine payment status to resist buggy Upayments Apple Pay redirection cancel URLs
  const rawPaymentStatus = searchParams.get("payment");
  const mySplitPhone = (urlPhone || contributorPhone).replace(/\D/g, "").slice(-8);
  const mySplitRecord = getSafeSplitPayments(order).find(
     (s: any) => s.phone && String(s.phone).replace(/\D/g, "").slice(-8) === mySplitPhone
  );
  const isKnownDiwaniyaMember = Boolean(isDiwaniyaQatyaOrder(order) && mySplitRecord && mySplitPhone.length === 8);
  
  const isFullyPaid =
    localSuccess ||
    (order && order.total && calculatePaid() >= order.total - 0.005) ||
    (order && order.status && (order.status.startsWith("تم الدفع") || order.status.includes("بانتظار التحضير") || order.status.includes("جاري التوصيل"))) ||
    (order && String(order.paymentStatus || "").toLowerCase() === "paid");
    
  const isMySplitPaid = String(mySplitRecord?.status || "").toLowerCase() === "paid" || localSuccess;
  
  // Real override for the payment status
  const paymentStatus = isMySplitPaid || isFullyPaid ? "success" : rawPaymentStatus;

  const errorMsg = useMemo(() => {
    const errorMsgs = [
      "ما انخصم شيء من حسابك، شكلها عين! جرب تدفع مرة ثانية 😂",
      "الرصيد زعلان ولا شسالفة؟ جرب مرة ثانية 💳",
      "البنك يقول لا.. بس إحنا نقول ماكو فكة، حاول مرة ثانية! 🏦",
      "شكلها الشبكة فصلت عليك، جرب مرة ثانية 📡",
      "فلوسك عزيزة عليك؟ ادفع مرة ثانية وخلصنا! 💸😆",
      "عمليتك ما مشت، لا تحاتي ما راح شيء.. طق مرة ثانية 🔄"
    ];
    return errorMsgs[Math.floor(Math.random() * errorMsgs.length)];
  }, []);

  const celebrationTriggered = useRef(false);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "payment") setQatyaTab("payment");
  }, [searchParams]);

  useEffect(() => {
    if (!mySplitRecord) return;
    const nextName = String(mySplitRecord.name || "").trim();
    const nextPhone = String(mySplitRecord.phone || "").replace(/\D/g, "").slice(-8);
    const nextAmount = Number(mySplitRecord.amount || 0) > 0 ? Number(mySplitRecord.amount || 0).toFixed(3) : "";
    if (nextName && nextName !== contributorName) setContributorName(nextName);
    if (nextPhone && nextPhone !== contributorPhone) setContributorPhone(nextPhone);
    if (isDiwaniyaQatyaOrder(order) && nextAmount && contributorAmount !== nextAmount) setContributorAmount(nextAmount);
  }, [mySplitRecord, contributorName, contributorPhone, contributorAmount, order]);

  useEffect(() => {
    if (paymentStatus === "success" && isFullyPaid) {
      setLocalSuccess(true);

      // لا ننقل المستخدم من صفحة القطيّة إلى /track تلقائياً.
      // صفحة القطيّة نفسها تستمع لتحديثات Firestore وتعرض النجاح/الفشل/الانتظار بدون لمس منطق الدفع أو التراك.
      if (searchParams.get("payment")) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("payment");
        setSearchParams(nextParams, { replace: true });
      }
    }
  }, [paymentStatus, isFullyPaid, searchParams, setSearchParams]);

  useEffect(() => {
    if (!id) return;

    // The split page used to subscribe to appData/shared_company_data directly,
    // which meant every visitor's browser downloaded every customer's orders.
    // It now polls the server for this one order only (Admin SDK, no PII of
    // other customers leaves the server) and keeps the same paid/celebration UX.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    let searchId = String(id).trim().toUpperCase();
    if (searchId.startsWith("#")) searchId = searchId.substring(1);
    if (searchId.includes("-S-")) searchId = searchId.split("-S-")[0];

    const applyOrder = (foundOrder: any) => {
      setOrder(foundOrder);
      setError(null);

      const paidCount = getSafeSplitPayments(foundOrder).filter(
        (p: any) => p.status === "paid",
      ).length;
      if (paidCount > prevPaidCountRef.current && prevPaidCountRef.current !== 0) {
        triggerFeedback();
        triggerCoinsDroppingAndRing();
      }
      prevPaidCountRef.current = paidCount;

      const totalPaid = getSafeSplitPayments(foundOrder)
        .filter((p: any) => p.status === "paid")
        .reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);
      const isFinished = Number(foundOrder.total) - totalPaid <= 0.005;
      if (isFinished && !celebrationTriggered.current) {
        celebrationTriggered.current = true;
        triggerConfetti();
      }
    };

    const poll = async (first: boolean) => {
      try {
        const res = await fetch(`/api/track-orders?order_id=${encodeURIComponent(searchId)}`, { cache: "no-store", headers: viewerPhoneHeaders(searchId) });
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) applyOrder(data[0]);
          else if (first) setError("الطلب غير موجود");
        } else if (!cancelled && first) {
          setError("الطلب غير موجود");
        }
      } catch {
        // network blip: keep the last known state and try again on the next tick
      } finally {
        if (!cancelled) {
          if (first) setLoading(false);
          timer = setTimeout(() => poll(false), 5000);
        }
      }
    };
    poll(true);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id]);

  const triggerFeedback = () => {
    // Haptic feedback
    if ("vibrate" in navigator) {
      // vibration disabled: keep visual notification stable
    }

    // Water drop sound "بْلِب 💧" via Web Audio API
    try {
      const AudioContext =
        window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContext) {
        const audioCtx = new AudioContext();
        const oscillator = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();

        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(400, audioCtx.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(
          800,
          audioCtx.currentTime + 0.1,
        );

        gainNode.gain.setValueAtTime(0.5, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(
          0.01,
          audioCtx.currentTime + 0.1,
        );

        oscillator.start();
        oscillator.stop(audioCtx.currentTime + 0.1);
      }
    } catch (err) {
      console.log("Audio feedback not supported or blocked");
    }
  };

  const triggerConfetti = () => {
    confetti({
      particleCount: 90,
      spread: 70,
      origin: { y: 0.6 },
      colors: QATYA_CONFETTI_COLORS,
    });

    // Single calm burst by default; the side bursts stay available behind the flag.
    if (!QATYA_CONFETTI_SINGLE_BURST) setTimeout(() => {
      confetti({
        particleCount: 100,
        angle: 60,
        spread: 55,
        origin: { x: 0 },
        colors: QATYA_CONFETTI_COLORS,
      });
      confetti({
        particleCount: 100,
        angle: 120,
        spread: 55,
        origin: { x: 1 },
        colors: QATYA_CONFETTI_COLORS,
      });
    }, 500);
  };

  const fetchOrder = async (isSilent = false) => {
    if (!id) return;
    try {
      const res = await fetch(
        `/api/track-orders?order_id=${encodeURIComponent(id)}`,
        { headers: viewerPhoneHeaders(id) },
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          setOrder(data[0]);
          setError(null);
        } else {
          if (!order && !isSilent) setError("الطلب غير موجود");
        }
      } else {
         if (!order && !isSilent) setError("الطلب غير موجود");
      }
    } catch (e: any) {
      if (e && e.message && (e.message.includes("Failed to fetch") || e.message.includes("Load failed"))) {
        // ignore silently
      } else {
        console.error("SplitPayment: Fetch Exception", e);
        if (!order) setError("ما قدرنا نحمّل الطلب");
      }
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  const handleCopyLink = async () => {
    const shareUrl = window.location.href;
    const shareText = `عشانا اليوم من مطبخ التراث! الفاتورة ${order?.total.toFixed(3)} د.ك.. دش وادفع قطيتك: ${shareUrl}`;
    const shareData: ShareData = {
      title: "قطية مطبخ التراث",
      text: shareText,
      url: shareUrl,
    };

    try {
      // افتح قائمة المشاركة الأصلية في الجوال حتى تظهر AirDrop / Copy / Share وباقي الخيارات.
      if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
        await navigator.share(shareData);
        return;
      }

      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error: any) {
      // إلغاء المستخدم لنافذة المشاركة ليس خطأ؛ لا نغيّر حالة الزر حتى لا يظهر أنه تم النسخ.
      if (error?.name === "AbortError") return;

      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        window.prompt("انسخ رابط القطيّة", shareUrl);
      }
    }
  };

  const handlePay = async (
    overrideName?: string | React.MouseEvent,
    overridePhone?: string,
    overrideAmount?: string,
  ) => {
    const isEvent = typeof overrideName === "object" && overrideName !== null;
    const actualName = isEvent ? undefined : (overrideName as string);
    
    const firstFilled = (...values: any[]) => values.find((value) => String(value ?? "").trim().length > 0) ?? "";
    const amountVal = String(firstFilled(overrideAmount, contributorAmount)).trim();
    const finalName = String(firstFilled(actualName, contributorName, mySplitRecord?.name)).trim();
    const finalPhone = normalizePhone(String(firstFilled(overridePhone, contributorPhone, mySplitRecord?.phone)));

    if (!finalName) {
      alert("اكتب اسمك يالغالي");
      return;
    }
    if (!finalPhone) {
      alert("اكتب رقم تلفونك");
      return;
    }
    if (finalPhone.length < 8) {
      alert("رقم التلفون مو مضبوط");
      return;
    }
    if (!amountVal || isNaN(Number(amountVal)) || Number(amountVal) <= 0) {
      alert("مبلغ القطيّة مو مضبوط");
      return;
    }
    if (!order) return;

    const paid = calculatePaid();
    const remaining = order.total - paid;
    const amountNum = Number(amountVal);

    if (amountNum > Number(remaining.toFixed(3)) + 0.005) {
      alert(`المبلغ المدخل يتجاوز المتبقي (${remaining.toFixed(3)} د.ك)`);
      return;
    }

    localStorage.setItem("split_name", finalName);
    localStorage.setItem("split_phone", finalPhone);
    localStorage.setItem("split_amount", amountVal);

    setIsSubmitting(true);
    console.log("[DEBUG] Submitting payment. Order object:", order);
    try {
      const res = await fetch("/api/create-split-payment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          orderId: order.id,
          name: finalName,
          amount: amountNum,
          customerMobile: String(finalPhone || order.customerPhone || ""),
          baseUrl: window.location.origin
        }),
      });
      console.log("[DEBUG] Fetch response status:", res.status);
      console.log(
        "[DEBUG] Fetch response content-type:",
        res.headers.get("content-type"),
      );

      const contentType = res.headers.get("content-type");
      let data;

      const resText = await res.text();
      console.log("[DEBUG] Raw response text:", resText);

      if (contentType && contentType.includes("application/json")) {
        data = JSON.parse(resText);
      } else {
        console.error("SplitPayment: Non-JSON response", resText);
        throw new Error(
          `ما قدرنا نفهم رد السيرفر (${res.status}) - ${resText.substring(0, 50)}`,
        );
      }

      if (res.ok && data.paymentLink) {
        window.location.href = data.paymentLink;
      } else {
        alert(data.error || "ما قدرنا نجهز رابط الدفع، جرب مرة ثانية");
        setIsSubmitting(false);
      }
    } catch (e: any) {
      console.error("SplitPayment handlePay error:", e);
      if (
        e &&
        e.message &&
        (e.message.includes("Load failed") ||
          e.message.includes("Failed to fetch"))
      ) {
        alert(
          "السيرفر قاعد يتحدث، نطر شوي وجرب مرة ثانية.",
        );
      } else {
        alert("ما قدرنا نوصل للسيرفر: " + (e.message || "صار خلل غير متوقع"));
      }
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="min-h-dvh flex flex-col items-center justify-center bg-stone-50 gap-4">
        <OrderMicroLoader size={48} tone="brand" label="جاري تحميل صفحة القطية" />
        <h1 className="text-stone-500 font-bold">نحمّل صفحة القطيّة...</h1>
        <p className="text-stone-500 text-xs">رقم الطلب: {id ? formatToDisplayOrderId(id) : "غير متوفر"}</p>
      </main>
    );
  }

  if (error) {
    return (
      // Was a bare icon + sentence with no way out: a guest opening a stale or mistyped
      // qatya link had to edit the address bar. Same card as the 404 page, with two exits.
      <main dir="rtl" className="split-error-screen min-h-dvh flex items-center justify-center bg-cream p-6 text-center">
        <div className="max-w-md w-full bg-white border border-cream-edge rounded-[32px] p-8 text-center shadow-[0_24px_80px_rgba(120,53,15,0.10)]">
          <AlertCircle className="w-14 h-14 text-red-500 mx-auto mb-4" strokeWidth={1.6} aria-hidden="true" />
          <h1 className="text-2xl font-extrabold text-ink mb-2">المعذرة</h1>
          <p className="text-stone-600 font-medium mb-6">{error}</p>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => navigate("/track")}
              className="inline-flex items-center justify-center gap-2 min-h-12 rounded-2xl bg-brand text-white font-bold px-6 shadow-lg"
            >
              تتبع طلباتك
            </button>
            <button
              type="button"
              onClick={() => navigate("/")}
              className="inline-flex items-center justify-center gap-2 min-h-12 rounded-2xl bg-white text-brand border border-cream-edge font-bold px-6"
            >
              الرجوع للمنيو
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="min-h-dvh flex flex-col items-center justify-center bg-stone-50 gap-4 text-center p-6">
        <OrderMicroLoader size={48} tone="brand" label="جاري تجهيز صفحة القطية" />
        <h1 className="text-stone-500 font-bold">نجهز صفحة القطيّة...</h1>
      </main>
    );
  }

  const paidAmount = calculatePaid();
  const remainingAmount = Math.max(0, Number(order.total || 0) - paidAmount);
  const isQatyaStillOpen =
    String(order.paymentStatus || "").toLowerCase() === "partial" ||
    order.status === "بانتظار اكتمال القطية" ||
    remainingAmount > 0.001;
  let progressPercent = 0;
  if (order.total > 0) {
    progressPercent = Math.min(100, (paidAmount / order.total) * 100);
  }
  if (isNaN(progressPercent)) progressPercent = 0;
  const splitPeople = getSafeSplitPayments(order);
  // Same cancelled test the tracking page uses (OrderPage getStatusDisplay): presentation only.
  const cancelledStatus = String(order.status || "").toLowerCase();
  const isCancelledQatya = cancelledStatus.includes("ملغي") || cancelledStatus.includes("cancel");
  const isDiwaniyaQatya = isDiwaniyaQatyaOrder(order);
  const paidPeople = splitPeople.filter((p: any) => String(p.status || "").toLowerCase() === "paid");
  const waitingPeople = splitPeople.filter((p: any) => String(p.status || "").toLowerCase() !== "paid");
  const shareAmount = splitPeople.length > 0 ? Number(order.total || 0) / splitPeople.length : Number(order.total || 0);
  const visiblePaidPeople = isDiwaniyaQatya ? paidPeople : paidPeople;
  const visibleWaitingPeople = isDiwaniyaQatya ? waitingPeople : [];
  const currentPersonRole = isKnownDiwaniyaMember ? "عضو ديوانية" : urlPhone ? "ضيف مدعو" : "مشارك";
  const currentPersonTone = isKnownDiwaniyaMember
    ? "bg-emerald-50 text-emerald-700 border-emerald-100"
    : "bg-sky-50 text-sky-700 border-sky-100";

  if ((order as any).splitType === "roulette") {
    return <RouletteSplit order={order} handlePay={handlePay} paymentStatus={paymentStatus} urlName={urlName} urlPhone={urlPhone} />;
  }

  return (
    <main
      className="min-h-dvh qatya-ultra-shell qatya-wow-shell pb-24 font-sans text-stone-800 selection:bg-brand/20"
      dir="rtl"
    >
      <button
        type="button"
        onClick={() => navigate("/?checkout=payment")}
        className="payment-back-floating qatya-back-to-payment"
        aria-label="الرجوع إلى طريقة الدفع"
      >
        <ArrowRight className="w-6 h-6" />
        <span>طريقة الدفع</span>
      </button>
      {/* Header */}
      <header className="qatya-ultra-header qatya-wow-header qatya-duplicate-top bg-white border-b border-stone-100 p-5 sm:p-6 sticky top-0 z-20 shadow-sm flex flex-col items-center justify-center gap-2 relative">
        <button aria-label="رجوع" 
          onClick={() => navigate("/?checkout=payment")}
          className="absolute left-4 top-4 p-2 text-stone-500 hover:text-brand"
        ><ArrowRight className="w-6 h-6" /></button>
        <PieChart className="w-8 h-8 text-brand" />
        <h1 className="font-extrabold text-xl tracking-tight text-center">
          قطيّة الربع
        </h1>
        <p className="text-xs text-stone-500 font-medium">
          طلب من {order.customerName}
        </p>

        {typeof order.address === "object" && order.address !== null && (
          <div className="text-xs text-stone-500 bg-stone-100 px-3 py-1 mt-2 rounded-full font-bold">
            <MapPin className="w-3 h-3 inline -mt-0.5 me-1" strokeWidth={1.6} aria-hidden="true" />{order.address.region}, ق {order.address.block}, ش{" "}
            {order.address.street}, م {order.address.building}
          </div>
        )}
        {typeof order.address === "string" && order.address && (
          <div className="text-xs text-stone-500 bg-stone-100 px-3 py-1 mt-2 rounded-full font-bold">
            <MapPin className="w-3 h-3 inline -mt-0.5 me-1" strokeWidth={1.6} aria-hidden="true" />{order.address}
          </div>
        )}
      </header>

      <div className="max-w-md lg:max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        <AnimatePresence>
          {paymentStatus === "success" && isQatyaStillOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white p-8 justify-center items-center rounded-[32px] flex flex-col gap-4 shadow-xl shadow-[#25D366]/20 border border-white/20 relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -mr-16 -mt-16" />
              <div className="absolute bottom-0 left-0 w-24 h-24 bg-black/10 rounded-full blur-xl -ml-12 -mb-12" />
              <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-inner relative z-10">
                <Check className="w-8 h-8 text-[#25D366]" strokeWidth={3} />
              </div>
              <div className="text-center relative z-10 w-full">
                <h3 className="text-2xl font-extrabold mb-1">تسلم الأيادي{urlName ? ` يا ${urlName}` : ""}!</h3>
                <p className="text-white/90 font-medium">وصل الدفع وتم تسجيل الدفعة بنجاح</p>
                <div className="mt-4 flex items-center justify-center gap-2 text-xs text-green-100/90 bg-black/10 py-1.5 px-3 rounded-full w-fit mx-auto font-bold">
                  <OrderMicroLoader size={16} tone="onDark" delay={0} label="جاري تحديث الطلب" /> نحدّث الطلب...
                </div>
              </div>
            </motion.div>
          )}

          {paymentStatus === "failed" && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-gradient-to-br from-red-500 to-rose-600 text-white p-8 justify-center items-center rounded-[32px] flex flex-col gap-4 shadow-xl shadow-red-500/20 border border-white/20 relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -mr-16 -mt-16" />
              <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-inner relative z-10">
                <AlertCircle className="w-8 h-8 text-red-500" strokeWidth={3} />
              </div>
              <div className="text-center relative z-10 w-full">
                <h3 className="text-2xl font-extrabold mb-1">فشلت العملية{urlName ? ` يا ${urlName}` : ""}</h3>
                <p className="text-white/90 font-medium mb-4">{errorMsg}</p>
                <button 
                  onClick={() => {
                    handlePay();
                  }}
                  disabled={isSubmitting}
                  className="bg-white/20 hover:bg-white/30 disabled:opacity-50 text-white w-full py-3 rounded-xl font-bold transition-colors border border-white/30"
                >
                  {isSubmitting ? "نحوّلك..." : "جرب مرة ثانية"}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="qatya-tabs" dir="rtl">
          {[
            ["overview", "نظرة عامة"],
            ["payment", "قطيّتك"],
            ["people", "المشاركون"],
          ].map(([id,label]) => (
            <button key={id} type="button" onClick={() => setQatyaTab(id as any)} className={qatyaTab === id ? "active" : ""}>{label}</button>
          ))}
        </div>

        {qatyaTab === "overview" && <div className="qatya-signature-stage qatya-v14-stage">
          <div className="qatya-hero-card qatya-v14-hero bg-white p-5 sm:p-6 rounded-[28px] shadow-sm border border-stone-100">
            <div className="grid grid-cols-2 gap-2 mb-5" dir="rtl">
              <div className="rounded-2xl bg-stone-50 border border-stone-100 p-3 text-right">
                <div className="text-xs font-black text-stone-500">دورك</div>
                <div className="text-xs font-black text-brand mt-1">{currentPersonRole}</div>
              </div>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-3 text-right">
                <div className="text-xs font-black text-emerald-700">دفعوا</div>
                <div className="text-xs font-black text-emerald-800 mt-1"><DnaCountUp value={paidPeople.length} playKey={`split:${id}:paid`} /> / {isDiwaniyaQatya ? (splitPeople.length || 1) : Math.max(paidPeople.length, 1)}</div>
              </div>
            </div>
            <div className="qatya-v14-topline relative z-10">
              <span className="qatya-v14-live-dot">مباشر</span>
              <span>قطيّة الربع</span>
              <span>{paidPeople.length} مساهم</span>
            </div>

            <div className="dna-qatya-main" dir="rtl">
              <DnaRing
                value={paidAmount}
                max={Number(order.total || 0)}
                segments={getSafeSplitPayments(order)
                  .filter((p: any) => String(p.status || "").toLowerCase() === "paid")
                  .map((p: any) => Number(p.amount) || 0)}
                size={168}
                stroke={10}
                draw
                playKey={`split:${id}`}
                label={<DnaCountUp value={remainingAmount} format={(n) => n.toFixed(3)} intro={false} tweenChanges flashOnChange />}
                sublabel="الباقي · د.ك"
                ariaLabel={`المندفع ${paidAmount.toFixed(3)} من ${Number(order.total || 0).toFixed(3)} د.ك، الباقي ${remainingAmount.toFixed(3)} د.ك`}
              />
              <div className="min-w-0 flex-1">
                <h1 className="text-lg sm:text-2xl font-black text-stone-950 tracking-tight leading-tight" title="الصفحة تعرض قطيتكم أول بأول، والباقي واضح. ادفع قطيتك أو انسخ الرابط للربع.">
                  شدو حيلكم يا الربع ولا تبخلون علينا
                </h1>
                <div className="dna-qatya-facts">
                  <span><small>الإجمالي</small><strong>{order.total.toFixed(3)}</strong></span>
                  <span><small>المندفع</small><strong>{paidAmount.toFixed(3)}</strong></span>
                </div>
              </div>
            </div>

            <div className="mt-5" aria-label="مجلس القطيّة">
              {/* Journey mode: first view plays the intro only while the qatya is still open; a fully paid order
                  renders complete. Live payments animate only the step that changed (no replay). */}
              <DnaStepper
                size="sm"
                ariaLabel="مجلس القطيّة"
                reveal
                intro={!isFullyPaid && !isCancelledQatya}
                playKey={`split:${String(order.id)}`}
                steps={dnaSingleCurrent([
                  { key: "share", label: "شارك الرابط", state: splitPeople.length > 0 || paidPeople.length > 0 || isFullyPaid ? "done" : "current" },
                  {
                    key: "pay",
                    label: "الربع يدفعون",
                    state: isFullyPaid ? "done" : isCancelledQatya ? "returned" : "current",
                    badge: !isFullyPaid && splitPeople.length > 0 ? `${paidPeople.length}/${splitPeople.length}` : undefined,
                  },
                  { key: "track", label: "تابع من دفع", state: isFullyPaid ? "done" : "pending" },
                ])}
              />
            </div>

            <div className="mt-5 rounded-[24px] bg-stone-50 border border-stone-100 p-4" dir="rtl">
              <div className="flex items-center justify-between gap-3 mb-3">
                <span className={cn("rounded-full border px-3 py-1 text-xs font-black", currentPersonTone)}>{currentPersonRole}</span>
                <div className="text-right">
                  <div className="text-sm font-black text-brand">مجلس القطيّة الحي</div>
                  <div className="text-xs font-bold text-stone-500">واضح من دفع ومن ناطرين عليه</div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {visiblePaidPeople.slice(0, 4).map((person: any, idx: number) => {
                  const avatar = getSaduAvatar(person.name || person.phone || "مشارك", person.phone);
                  return (
                    <div key={`paid-${person.phone || idx}`} className="rounded-2xl bg-white border border-emerald-100 p-2.5 flex items-center justify-between gap-2 shadow-sm">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className={cn("w-8 h-8 rounded-full bg-gradient-to-tr shrink-0 flex items-center justify-center border text-xs shadow-inner shadow-black/5 relative overflow-hidden", avatar.gradient)}>
                          <span className="text-xs select-none">{avatar.emoji}</span>
                        </div>
                        <div className="text-right min-w-0 flex-1">
                          <div className="text-xs font-black text-brand truncate max-lg:whitespace-normal max-lg:break-words max-lg:leading-snug" title={person.name || person.phone || "مشارك"}>{person.name || person.phone || "مشارك"}</div>
                          <div className="text-xs font-bold text-stone-500">{Number(person.amount || 0).toFixed(3)} د.ك</div>
                        </div>
                      </div>
                      <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100/50 shrink-0">دفع</span>
                    </div>
                  );
                })}
                {visibleWaitingPeople.slice(0, Math.max(0, 4 - visiblePaidPeople.slice(0, 4).length)).map((person: any, idx: number) => {
                  const avatar = getSaduAvatar(person.name || person.phone || "مشارك", person.phone);
                  return (
                    <div key={`wait-${person.phone || idx}`} className="rounded-2xl bg-white border border-stone-100 p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className={cn("w-8 h-8 rounded-full bg-gradient-to-tr shrink-0 flex items-center justify-center border text-xs shadow-inner shadow-black/5 relative overflow-hidden", avatar.gradient)}>
                          <span className="text-xs select-none">{avatar.emoji}</span>
                        </div>
                        <div className="text-right min-w-0 flex-1">
                          <div className="text-xs font-black text-brand truncate max-lg:whitespace-normal max-lg:break-words max-lg:leading-snug" title={person.name || person.phone || "مشارك"}>{person.name || person.phone || "مشارك"}</div>
                          <div className="text-xs font-bold text-stone-500">لم يدفع بعد</div>
                        </div>
                      </div>
                      <span className="text-xs font-black text-stone-550 bg-stone-50 px-2 py-0.5 rounded-full border border-stone-100/50 shrink-0">ينتظر</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              onClick={handleCopyLink}
              className="qatya-overview-share w-full mt-5 bg-white border-2 border-stone-100 text-stone-700 p-4 rounded-[24px] font-black shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 hover:bg-stone-50"
            >
              {copied ? <Check className="w-5 h-5 text-green-500" /> : <Share2 className="w-5 h-5 text-stone-500" />}
              {copied ? "تم النسخ!" : "انسخ الرابط وقطه في قروبكم"}
            </button>
          </div>
        </div>}

        {qatyaTab === "people" && (
          <div className="qatya-pay-card bg-white p-5 sm:p-6 rounded-[24px] shadow-sm border border-stone-100 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-stone-50 border border-stone-100 px-3 py-1 text-xs font-black text-stone-500">{isDiwaniyaQatya ? `${paidPeople.length} دفعوا · ${waitingPeople.length} بانتظار · نصيب الفرد ${Number(shareAmount || 0).toFixed(3)} د.ك` : `${paidPeople.length} دفعوا · ${waitingPeople.length} بانتظار`}</span>
              <h3 className="font-black text-brand text-lg">المشاركون</h3>
            </div>
            {(isDiwaniyaQatya ? splitPeople : paidPeople).length ? (isDiwaniyaQatya ? splitPeople : paidPeople).map((person:any, idx:number) => {
              const paid = String(person.status || '').toLowerCase() === 'paid';
              const isMe = mySplitPhone && String(person.phone || "").replace(/\D/g, "").slice(-8) === mySplitPhone;
              const avatar = getSaduAvatar(person.name || person.phone || `مشارك ${idx+1}`, person.phone);
              return (
              <div key={idx} className={cn("flex items-center justify-between rounded-2xl border p-3.5 gap-4", paid ? "bg-emerald-50/75 border-emerald-100/80 shadow-sm" : isMe ? "bg-amber-50/75 border-amber-100/80 shadow-sm" : "bg-stone-50/75 border-stone-100/80")}>
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className={cn("w-12 h-12 rounded-full bg-gradient-to-tr shrink-0 flex flex-col items-center justify-center border-2 shadow-inner shadow-black/10 relative overflow-hidden", avatar.gradient)}>
                    <span className="text-xl filter drop-shadow-sm select-none">{avatar.emoji}</span>
                  </div>
                  
                  <div className="text-right min-w-0">
                    <span className="block font-black text-brand text-sm sm:text-base truncate max-lg:whitespace-normal max-lg:break-words max-lg:leading-snug" title={person.name || person.phone || `مشارك ${idx+1}`}>{person.name || person.phone || `مشارك ${idx+1}`}</span>
                    <div className="flex items-center gap-2 mt-0.5">
                      {person.phone && <span className="text-xs font-bold text-stone-500 font-mono tracking-wider" dir="ltr">{String(person.phone).replace(/\D/g, '').slice(-8)}</span>}
                      {isMe && <span className="text-xs font-black bg-amber-500 text-white px-1.5 py-0.5 rounded-full scale-90">أنت</span>}
                    </div>
                  </div>
                </div>
                
                <div className="text-left shrink-0 pl-1">
                  <span className={cn("text-xs font-black px-2.5 py-1 rounded-full border shadow-sm block text-center", paid ? "bg-emerald-500 text-white border-emerald-400" : "bg-white text-stone-500 border-stone-200")}>
                    {paid ? 'تم الدفع' : 'بانتظار'}
                  </span>
                  {person.amount && <span className="block text-xs font-extrabold text-stone-500 text-center mt-1">{Number(person.amount).toFixed(3)} د.ك</span>}
                </div>
              </div>
            )}) : <p className="text-sm font-bold text-stone-500">{isDiwaniyaQatya ? "أعضاء الديوانية يظهرون هنا حسب القطيّة." : "المساهمون يظهرون هنا بعد الدفع فقط."}</p>}
          </div>
        )}

        {isFullyPaid ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.8, y: 50 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{
              type: "spring",
              stiffness: 260,
              damping: 20
            }}
            className="relative bg-gradient-to-br from-[#0d3a22] via-[#14502f] to-[#0d3a22] ring-1 ring-[#b28a41]/40 text-white p-8 mt-6 rounded-[32px] shadow-2xl overflow-hidden text-center flex flex-col items-center gap-6"
          >
            {/* Animated background elements */}
            
            <motion.div
              initial={{ scale: 0, rotate: -180 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ delay: 0.2, type: "spring", stiffness: 200, damping: 13 }}
              className="relative z-10 w-24 h-24 bg-white/20 backdrop-blur-md rounded-full flex items-center justify-center border-4 border-white/30 shadow-inner"
            >
              <PartyPopper className="w-12 h-12 text-white drop-shadow-lg" />
            </motion.div>

            <div className="relative z-10 space-y-3">
              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="text-3xl font-black tracking-tight drop-shadow-md"
              >
                كفو يا الربع! <Crown className="inline w-7 h-7 -mt-1" aria-hidden="true" />
              </motion.h2>
              {paymentStatus === "success" && !isQatyaStillOpen && urlName && (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.35 }}
                  className="bg-black/10 text-white/90 text-sm font-bold px-4 py-1.5 rounded-full inline-block mb-2"
                >
                  تم تسجيل دفعة {urlName} <Check className="inline w-4 h-4 -mt-0.5" aria-hidden="true" />
                </motion.p>
              )}
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 }}
                className="text-emerald-50 text-base font-bold px-2 leading-relaxed"
              >
                القطة اكتملت والطلب الحين بالمطبخ وقاعد يتجهز على نار هادية <Flame className="inline w-4 h-4 -mt-0.5" aria-hidden="true" />
              </motion.p>
            </div>

            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
              onClick={() => navigate(`/track?order_id=${id}`)}
              className="relative z-10 mt-2 bg-white text-[#0d3a22] shadow-xl shadow-black/10 font-black text-lg py-4 px-8 rounded-2xl w-full transition-all border-b-4 border-[#b28a41]/40 hover:border-[#b28a41]/60"
            >
              <span className="inline-flex items-center justify-center gap-2"><Eye className="w-5 h-5" aria-hidden="true" />تابع طلبك من هني</span>
            </motion.button>
          </motion.div>
        ) : localSuccess ? (
          <div className="bg-green-500 text-white p-8 rounded-[24px] shadow-md shadow-green-500/20 text-center flex flex-col items-center gap-4 mt-4">
             <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center">
                <Check className="w-8 h-8 text-white" strokeWidth={3} />
             </div>
             <h2 className="text-xl font-extrabold mb-1">تمت المساهمة بنجاح!</h2>
             <p className="font-medium text-green-100 text-sm mt-2">يعطيك العافية، بنحوّلك خلال ثواني...</p>
          </div>
        ) : qatyaTab === "payment" ? (
          <div className="qatya-action-grid qatya-v14-action-grid qatya-wow-action-grid space-y-4">
            <div className="qatya-pay-card qatya-v14-pay-card bg-white p-5 sm:p-6 rounded-[24px] shadow-sm border border-stone-100">
              <div className="qatya-form-heading mb-5">
                <div className="qatya-form-icon"><CreditCard className="w-5 h-5" /></div>
                <div>
                  <h3 className="font-black text-brand leading-tight">قطيتك</h3>
                  <p className="text-xs text-stone-500 font-bold mt-1">بيانات بسيطة وتحويل مباشر</p>
                </div>
              </div>
              {!paymentStatus && (
                <div className="bg-brand/5 border border-brand/10 p-3 rounded-xl text-brand font-bold text-sm mb-4">
                  {isKnownDiwaniyaMember
                    ? `حيّاك ${mySplitRecord?.name || contributorName || "يا الغالي"}، اسمك ورقمك جاهزين من الديوانية. قطيتك متقسمة بالتساوي، ادفعها مباشرة.`
                    : (urlName ? <MessageWithIcons text={`ترا ناطرين تحويلك يا ${urlName} 💸😎`} /> : <MessageWithIcons text={"اذا ما دفعت قطيتك، ادفعها الحين ولا تصير البخيل باللمة! 💸😂"} />)}
                </div>
              )}
              <div className="space-y-4">
                {isKnownDiwaniyaMember ? (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4 text-right">
                    <div className="text-xs font-black text-emerald-700 mb-1"><MessageWithIcons text={"تم التعرف عليك من أعضاء الديوانية ✅"} /></div>
                    <div className="font-black text-brand">{mySplitRecord?.name || contributorName}</div>
                    <div className="text-xs font-bold text-stone-500 font-mono mt-1" dir="ltr">{mySplitPhone}</div>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="text-xs font-bold text-stone-500 mb-1 block">
                        اسمك الكريم
                      </label>
                      <input
                        type="text"
                        value={contributorName}
                        onChange={(e) => setContributorName(e.target.value)}
                        placeholder="مثال: محمد"
                        className="w-full bg-stone-50 border border-stone-100 rounded-xl px-4 py-3 font-semibold focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-stone-500 mb-1 block">
                        رقم تلفونك *
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={contributorPhone}
                        onChange={(e) =>
                          setContributorPhone(normalizePhone(e.target.value))
                        }
                        placeholder="90000000"
                        className="w-full bg-stone-50 border border-stone-100 rounded-xl px-4 py-3 font-semibold focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
                        dir="ltr"
                      />
                      {contributorPhone.length > 0 && contributorPhone.length < 8 && (
                        <p className="text-rose-500 text-xs font-bold text-right mt-1.5">
                          الرقم يجب أن يتكون من 8 أرقام
                        </p>
                      )}
                    </div>
                  </>
                )}
                <div>
                  <label className="text-xs font-bold text-stone-500 mb-1 block">
                    قطيتك (د.ك) *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={contributorAmount}
                    onChange={(e) => {
                      const val = normalizeDigits(e.target.value).replace(
                        /[^0-9.]/g,
                        "",
                      );
                      setContributorAmount(val === "" ? "" : val);
                    }}
                    placeholder="مثال: 5.000"
                    className="w-full bg-stone-50 border border-stone-100 rounded-xl px-4 py-3 font-bold text-xl text-center focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
                  />
                </div>

                <div className="grid grid-cols-2 max-[359px]:grid-cols-1 gap-2">
                  <div className="bg-stone-100 rounded-xl px-2 py-1 flex flex-col items-center justify-center border border-stone-100/50">
                    <span className="text-xs font-bold text-stone-500 mb-0.5">
                      قسمة سريعة
                    </span>
                    <div className="flex gap-1">
                      {[2, 3, 4].map((n) => (
                        <button
                          key={n}
                          onClick={() => {
                            const val = (remainingAmount / n).toFixed(3);
                            setContributorAmount(val);
                          }}
                          aria-label={`قسمة على ${n}`}
                          className="w-6 h-6 max-lg:w-11 max-lg:h-11 max-lg:rounded-lg max-lg:text-sm rounded bg-brand/10 text-brand text-xs font-extrabold hover:bg-brand hover:text-white transition-all border border-brand/20"
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setContributorAmount(remainingAmount.toFixed(3))
                    }
                    className="bg-stone-100 text-stone-600 font-bold text-xs py-2 rounded-xl hover:bg-stone-200 transition-colors flex flex-col items-center justify-center gap-0.5 border border-stone-100/50"
                  >
                    <Zap className="w-3.5 h-3.5 text-accent" />
                    كامل علي تستاهلون
                  </button>
                </div>

                <button
                  onClick={handlePay}
                  disabled={
                    isSubmitting ||
                    (!isKnownDiwaniyaMember && !contributorName.trim()) ||
                    !contributorAmount
                  }
                  className="w-full bg-brand text-white p-4 rounded-2xl font-extrabold disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-brand/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 mt-2 qatya-pay-button"
                >
                  {isSubmitting ? (
                    <span className="animate-pulse">نحوّلك...</span>
                  ) : (
                    <>
                      ادفع قطيتك <Sparkles className="w-4 h-4 text-accent" />
                    </>
                  )}
                </button>

                {isDev && (
                  <button
                    onClick={() => {
                      alert("Simulating payment (this would call the webhook)");
                      // In a real simulation, we'd need a way to hit the webhook endpoint
                    }}
                    className="w-full bg-brass-ink text-white p-3 rounded-xl font-bold mt-2 hover:bg-brass-ink transition-all flex items-center justify-center gap-2"
                  >
                    Simulate Payment (Dev Mode)
                  </button>
                )}
              </div>
            </div>

            <button
              onClick={handleCopyLink}
              className="qatya-v14-share-button w-full bg-white border-2 border-stone-100 text-stone-600 p-4 rounded-[24px] font-bold shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 hover:bg-stone-50"
            >
              {copied ? (
                <Check className="w-5 h-5 text-green-500" />
              ) : (
                <Share2 className="w-5 h-5 text-stone-500" />
              )}
              {copied ? "تم النسخ!" : "انسخ الرابط وقطه في قروبكم"}
            </button>
          </div>
        ) : (
          <div className="qatya-pay-card bg-white p-5 sm:p-6 rounded-[24px] shadow-sm border border-stone-100 text-center">
            <p className="font-bold text-stone-500 mb-3">اختر تبويب "قطيّتك" للدفع، أو "المشاركون" لمتابعة من دفع.</p>
            <button type="button" onClick={() => setQatyaTab("payment")} className="bg-brand text-white rounded-2xl px-5 py-3 font-black">ادفع قطيتك</button>
          </div>
        )}

        {getSafeSplitPayments(order).filter((p) => String(p.status || "").toLowerCase() === "paid").length >
          0 && (
          <div className="qatya-honor-card qatya-v14-honor qatya-wow-honor bg-white p-5 sm:p-6 rounded-[24px] shadow-sm border border-stone-100 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-brand/5 rounded-full -mr-12 -mt-12 blur-2xl" />
            <h3 className="font-extrabold text-stone-500 text-sm mb-4 flex items-center gap-2 relative z-10">
              <Users className="w-4 h-4 text-brand" />
              حائط الشرف
            </h3>
            <DnaTimeline
              className="relative z-10"
              reveal
              highlightNew
              playKey={`split:${id}:honor`}
              ariaLabel="حائط الشرف"
              items={getSafeSplitPayments(order)
                .filter((p) => String(p.status || "").toLowerCase() === "paid")
                .reverse()
                .map((p, i) => ({
                  key: String(p.id || i),
                  icon: <span className="dna-letter">{Array.from(String(p.name || "").trim())[0] || "•"}</span>,
                  title: p.name,
                  date: p.date ? formatKuwaitiDate(p.date).time : "الآن",
                  meta: (
                    <>
                      <strong className="text-brand">{Number(p.amount || 0).toFixed(3)} د.ك</strong>
                      {p.phone && (
                        <span className="font-mono" dir="ltr"> · {p.phone.slice(0, 3)}****{p.phone.slice(-3)}</span>
                      )}
                    </>
                  ),
                }))}
            />
          </div>)}
      </div>
    </main>
  );
}
