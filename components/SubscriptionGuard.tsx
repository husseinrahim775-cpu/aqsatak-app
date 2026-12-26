"use client";

import { useEffect, useState, useMemo } from "react";
import { useAuth } from "./AuthProvider";
import { MessageSquare, Lock, LogOut } from "lucide-react";
import { signOut } from "firebase/auth";
import { auth, db } from "../services/firebase";
import { doc, getDoc, getDocFromCache } from "firebase/firestore";

const ADMIN_WHATSAPP_NUMBER = "9647838338499";
const SUBSCRIPTION_CACHE_TTL_MS = 5 * 60 * 1000; // 5 دقائق

// كاش بالذاكرة لاشتراك المالك حتى لا يتم حجب الواجهة أو إعادة قراءة Firestore عند كل تنقل
const subscriptionMemoryCache = new Map<
  string,
  { subscription: any; fetchedAt: number }
>();

export default function SubscriptionGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, userData, loading: authLoading } = useAuth() as any;

  // 1. تحديد معرّف المالك الرئيسي مرة واحدة بـ useMemo
  const ownerUid: string | null = useMemo(() => {
    if (userData?.role === "employee") {
      if (userData?.ownerUid) return userData.ownerUid;
      if (typeof window !== "undefined") {
        const activeSession = sessionStorage.getItem("active_session");
        if (activeSession) {
          try {
            const parsed = JSON.parse(activeSession);
            if (parsed.ownerUid) return parsed.ownerUid;
          } catch {}
        }
      }
      return null;
    }
    return user?.uid || null;
  }, [userData?.role, userData?.ownerUid, user?.uid]);

  const isSystemAdmin =
    userData?.role === "admin" || user?.email === "admin@aqsatak.com";

  // تهيئة أولية فورية من الكاش أو من userData دون وميض أو شاشة فارغة
  const [ownerSubscription, setOwnerSubscription] = useState<any>(() => {
    if (ownerUid) {
      const cached = subscriptionMemoryCache.get(ownerUid);
      if (cached) return cached.subscription;
    }
    return userData?.subscription || null;
  });

  // 🚪 دالة تسجيل الخروج المؤكدة والتحويل لصفحة تسجيل الدخول
  const handleLogout = async () => {
    try {
      subscriptionMemoryCache.clear();
      sessionStorage.clear();
      localStorage.clear();
      await signOut(auth);
      window.location.replace("/login");
    } catch {
      window.location.replace("/login");
    }
  };

  // 2. قراءة اشتراك المالك بالكاش أولاً وبصمت في الخلفية بدون تجميد الواجهة
  useEffect(() => {
    if (authLoading || isSystemAdmin || !ownerUid) return;

    // إذا كان المالك نفسه واشتراكه محمّل مسبقاً داخل AuthProvider، نحفظه بالكاش ولا نكرر الطلب
    if (userData?.role !== "employee" && userData?.subscription) {
      subscriptionMemoryCache.set(ownerUid, {
        subscription: userData.subscription,
        fetchedAt: Date.now(),
      });
      setOwnerSubscription(userData.subscription);
      return;
    }

    const cached = subscriptionMemoryCache.get(ownerUid);
    if (cached) {
      setOwnerSubscription(cached.subscription);
      if (Date.now() - cached.fetchedAt < SUBSCRIPTION_CACHE_TTL_MS) {
        return;
      }
    }

    let cancelled = false;

    const fetchSubscriptionData = async () => {
      const ownerDocRef = doc(db, "users", ownerUid);

      // محاولة القراءة من الكاش المحلي (<1ms) أولاً
      try {
        const cacheSnap = await getDocFromCache(ownerDocRef);
        if (!cancelled && cacheSnap.exists()) {
          const subData = cacheSnap.data()?.subscription || null;
          subscriptionMemoryCache.set(ownerUid, {
            subscription: subData,
            fetchedAt: Date.now(),
          });
          setOwnerSubscription(subData);
        }
      } catch {
        // المستند غير موجود في الكاش المحلي بعد
      }

      // تحديث من السيرفر بالخلفية لضمان دقة حالة الاشتراك
      try {
        const serverSnap = await getDoc(ownerDocRef);
        if (!cancelled && serverSnap.exists()) {
          const subData = serverSnap.data()?.subscription || null;
          subscriptionMemoryCache.set(ownerUid, {
            subscription: subData,
            fetchedAt: Date.now(),
          });
          setOwnerSubscription(subData);
        }
      } catch (e) {
        console.error("خطأ في قراءة اشتراك المالك الرئيسي:", e);
      }
    };

    void fetchSubscriptionData();
    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    isSystemAdmin,
    ownerUid,
    userData?.role,
    userData?.subscription,
  ]);

  // إذا كان صاحب الحساب هو الأدمن الرئيسي للسيستم، أو لم يسجل الدخول بعد (مثل صفحة الدخول)
  if (isSystemAdmin || (!user && !userData)) {
    return <>{children}</>;
  }

  // قراءة بيانات وتاريخ الاشتراك الخاص بالمالك الرئيسي
  const sub = ownerSubscription || userData?.subscription;
  const endDate = sub?.endDate ? new Date(sub.endDate) : null;
  const isExpired = endDate ? new Date() > endDate : false;
  const isDisabled =
    userData?.status === "disabled" ||
    userData?.status === "rejected" ||
    userData?.status === "suspended";

  // 3. 🚨 تفعيل الحظر الكامل إذا كان الحساب الرئيسي موقوفاً أو الاشتراك منتهياً
  if (isDisabled || isExpired || sub?.isActive === false) {
    const whatsappMessage = encodeURIComponent(
      `مرحباً عزيزي الأدمن، أود تجديد اشتراكي في نظام أقساطك الحسابي.\nالبريد الإلكتروني: ${
        userData?.email || user?.email || "غير محدد"
      }`
    );

    return (
      <div className="fixed inset-0 bg-black/80 backdrop-blur-xl z-[999] flex items-center justify-center p-4 font-sans dir-rtl select-none">
        <div className="bg-card border border-border max-w-md w-full p-6 md:p-8 rounded-3xl shadow-2xl text-center space-y-5 animate-in zoom-in-95">
          {/* أيقونة القفل المودرن المتجاوبة مع الثيم */}
          <div className="w-16 h-16 rounded-3xl bg-rose-500/10 text-rose-500 border border-rose-500/20 flex items-center justify-center mx-auto shadow-md">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-black text-foreground">
              انتهى اشتراك المنظومة!
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              لقد انتهت الفترة المحددة لاشتراك المنظومة الحسابية التابع لها. تم إيقاف
              إجراء التعديلات والإضافات، يرجى التواصل مع المالك للتجديد.
            </p>
          </div>

          <div className="p-3 bg-secondary/50 rounded-2xl border border-border text-xs font-bold text-muted-foreground">
            الحالة:{" "}
            <span className="text-rose-500 font-black">
              {isDisabled ? "حساب معطل" : "الاشتراك منتهي"}
            </span>
          </div>

          {/* أزرار الخروج والتواصل */}
          <div className="space-y-2.5 pt-2">
            <a
              href={`https://wa.me/${ADMIN_WHATSAPP_NUMBER}?text=${whatsappMessage}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-center gap-2 bg-theme-gradient hover:opacity-95 text-white font-black py-3.5 px-5 rounded-2xl text-xs md:text-sm transition-all shadow-lg shadow-primary/20 active:scale-95"
            >
              <MessageSquare className="w-4.5 h-4.5" />
              <span>تجديد الاشتراك عبر الواتساب</span>
            </a>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 bg-secondary hover:bg-border text-foreground font-bold py-3 px-5 rounded-2xl text-xs transition-all border border-border active:scale-95 cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-rose-500" />
              <span>تسجيل الخروج والانتقال لصفحة الدخول</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
