"use client";

import Sidebar from "../components/Sidebar";
import AccountSwitcher from "../components/AccountSwitcher";
import { ThemeProvider } from "../components/ThemeProvider";
import { AuthProvider, useAuth } from "../components/AuthProvider";
import SubscriptionGuard from "../components/SubscriptionGuard";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { onSnapshot, doc } from "firebase/firestore";
import { auth, db } from "../services/firebase";
import { signOut } from "firebase/auth";
import InstallmentCalculatorModal from "../components/InstallmentCalculatorModal";
import OverdueAlertsModal from "../components/OverdueAlertsModal";
import BackupModal from "../components/BackupModal";
import { motion, AnimatePresence } from "framer-motion";
import NotificationsSetup from '@/components/NotificationsSetup';
import { 
  LayoutDashboard, 
  Users, 
  Wallet, 
  Settings, 
  Moon, 
  Sun,
  LogOut,
  ShieldCheck,
  Vault,
  Package,
  BookOpen,
  MoreHorizontal,
  X,
  Calculator,
  FileText,
  Bell,
  CloudUpload,
  LayoutGrid,
  ChevronDown
} from "lucide-react";

function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth() as any;
  const switcherRef = useRef<HTMLDivElement>(null);

  // 🎯 فحص شمول لكافة مسارات صفحة تسجيل الدخول وحالة الجلسة
  const isExplicitLogin = pathname === "/login" || pathname === "/login/";
  const isRootPage = pathname === "/";
  const isLoginPage = isExplicitLogin || (isRootPage && !user);

  const [isDarkMode, setIsDarkMode] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showQuickActions, setShowQuickActions] = useState(false); // 🎛️ لوحة الأدوات السريعة للموبايل
  const [isCalcOpen, setIsCalcOpen] = useState(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false); // 🔔 حالة فتح نافذة المتأخرات والتنبيهات
  const [isBackupOpen, setIsBackupOpen] = useState(false); // ☁️ حالة فتح نافذة النسخ الاحتياطي السحابي
  const [waveGlow, setWaveGlow] = useState(false);
  const [mobileLogo, setMobileLogo] = useState<string>("/logo.png");

  // إيميل الأدمن الرئيسي
  const ADMIN_EMAIL = "admin@aqsatak.com";

  // 🔄 فتح نافذة التبديل بين الحسابات عند الضغط على الشعار أو السهم
  const handleOpenAccountSwitcher = () => {
    const trigger = switcherRef.current?.querySelector(
      "button, [role='button']"
    ) as HTMLElement | null;
    trigger?.click();
  };

  // 🔄 1. الاستماع الحي للشعار المرفوع وتحديث الشعار، Favicon، وأيقونة الآيفون للشاشة الرئيسية
  useEffect(() => {
    const unsubLogo = onSnapshot(
      doc(db, "settings", "global"), 
      (docSnap) => {
        if (docSnap.exists() && docSnap.data().systemLogoUrl) {
          const newLogoUrl = docSnap.data().systemLogoUrl;
          setMobileLogo(newLogoUrl);

          let faviconLink: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
          if (!faviconLink) {
            faviconLink = document.createElement("link");
            faviconLink.rel = "shortcut icon";
            document.getElementsByTagName("head")[0].appendChild(faviconLink);
          }
          faviconLink.href = newLogoUrl;

          let appleIconLink: HTMLLinkElement | null = document.querySelector("link[rel='apple-touch-icon']");
          if (!appleIconLink) {
            appleIconLink = document.createElement("link");
            appleIconLink.rel = "apple-touch-icon";
            document.getElementsByTagName("head")[0].appendChild(appleIconLink);
          }
          appleIconLink.href = newLogoUrl;
        }
      },
      (error) => {
        if (error.code === "permission-denied") return;
      }
    );

    return () => unsubLogo();
  }, []);

  // 🔄 2. المراقبة الحية لحالة الحساب وتأكيد التفعيل
  useEffect(() => {
    if (!user || isLoginPage) return;

    let unsubscribeDoc = () => {};

    try {
      const userDocRef = doc(db, "users", user.uid);
      unsubscribeDoc = onSnapshot(userDocRef, { includeMetadataChanges: true }, async (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const now = new Date();
          
          const expiryDate = data.expiresAt?.toDate 
            ? data.expiresAt.toDate() 
            : (data.expiresAt ? new Date(data.expiresAt) : null);

          const status = data.status;

          if (status === "suspended" || status === "rejected" || (expiryDate && now > expiryDate)) {
            let message = "تم إيقاف حسابك. يرجى التواصل مع الإدارة للتجديد.";
            if (expiryDate && now > expiryDate) message = "انتهت مدة اشتراكك. يرجى تجديد الاشتراك للتمكن من الاستمرار.";
            if (status === "rejected") message = "تم رفض طلب انضمامك للنظام.";

            alert(message);
            if (logout) await logout();
            await signOut(auth);
            router.replace("/login");
          } 
          else if (status !== "active" && pathname !== "/pending") {
            router.replace("/pending");
          }
        } else {
          if (pathname !== "/pending" && navigator.onLine) {
            router.replace("/pending");
          }
        }
      }, (error) => {
        if (error.code === "permission-denied") return;
        console.warn("وضع الأوفلاين أو تعذر الاتصال المباشر بـ Firebase:", error);
      });
    } catch (e) {
      console.warn("خطأ في تشغيل استماع Firestore:", e);
    }

    return () => unsubscribeDoc();
  }, [user, pathname, router, logout, isLoginPage]);

  // 3. المراقبة الحية للوضع الليلي والنهاري وتزامن الشعار تلقائياً
  useEffect(() => {
    const syncThemeState = () => {
      const html = document.documentElement;
      const body = document.body;
      const darkActive =
        html.classList.contains("dark") ||
        body.classList.contains("dark") ||
        html.getAttribute("data-theme") === "dark";
      setIsDarkMode(darkActive);
    };

    syncThemeState();

    const observer = new MutationObserver(syncThemeState);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setWaveGlow(true);
    setShowQuickActions(false);
    const timer = setTimeout(() => setWaveGlow(false), 800);
    return () => clearTimeout(timer);
  }, [pathname]);

  const toggleTheme = () => {
    const nextState = !isDarkMode;
    setIsDarkMode(nextState);
    if (nextState) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
    }
  };

  const handleLogout = async () => {
    if (window.confirm("هل أنت متأكد من تسجيل الخروج؟")) {
      try {
        sessionStorage.clear();
        localStorage.clear();
        if (logout) await logout();
        await signOut(auth);
        window.location.replace("/login");
      } catch (e) {
        window.location.replace("/login");
      }
    }
  };

  const baseNavItems = [
    { name: "الرئيسية", href: "/dashboard", icon: LayoutDashboard },
    { name: "العملاء", href: "/customers", icon: Users },
    { name: "الحسابات", href: "/accounts", icon: Wallet },
  ];

  // 📱 الأقسام الشاملة التي تظهر عند الضغط على "المزيد" بأسفل الهاتف
  const extraNavItems = [
    { name: "التقارير المالية", href: "/reports", icon: FileText },
    { name: "الخزينة والصندوق", href: "/treasury", icon: Vault },
    { name: "المخزن والمبيعات", href: "/inventory", icon: Package },
    { name: "سجل الديون", href: "/debts", icon: BookOpen },
    { name: "الإعدادات", href: "/settings", icon: Settings },
  ];

  const isAdmin = user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
  if (isAdmin) {
    extraNavItems.push({ name: "لوحة الإدارة", href: "/admin", icon: ShieldCheck });
  }

  // 1. 🟢 إخفاء القائمة الجانبية والأشرطة العلوية/السفلية تماماً في صفحة تسجيل الدخول
  if (isLoginPage) {
    return (
      <main className="w-full min-h-screen bg-background flex items-center justify-center p-0 m-0 overflow-hidden font-sans">
        <NotificationsSetup />
        {children}
      </main>
    );
  }

  return (
    <>
      {/* 🔔 تفعيل معالج الإشعارات */}
      <NotificationsSetup />

      {/* 🧮 النافذة المنبثقة لحاسبة الأقساط */}
      <InstallmentCalculatorModal 
        isOpen={isCalcOpen} 
        onClose={() => setIsCalcOpen(false)} 
      />

      {/* 🔔 النافذة المنبثقة للتنبيهات والمتعثرين */}
      <OverdueAlertsModal 
        isOpen={isAlertsOpen}
        onClose={() => setIsAlertsOpen(false)}
      />

      {/* ☁️ النافذة المنبثقة للنسخ الاحتياطي السحابي */}
      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
      />

      {/* ✨ 1. الشريط العلوي للموبايل (الشعار في المنتصف تماماً + سهم التبديل) */}
      <header className="md:hidden sticky top-0 z-40 bg-background/80 backdrop-blur-2xl border-b border-border/50 px-3.5 h-14 relative flex items-center justify-end font-sans">
        {/* 🎯 لوكو AQSATAK في منتصف الشاشة (يتبدل تلقائياً بين الأسود للنهاري والأبيض لليلي) */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
          <button
            type="button"
            onClick={handleOpenAccountSwitcher}
            aria-label="التبديل بين الحسابات"
            className="flex items-center gap-1 py-1 px-2 rounded-xl hover:bg-secondary/60 active:scale-95 transition-all cursor-pointer group"
          >
            <div className="h-9 w-28 sm:w-32 overflow-hidden flex items-center justify-center">
              <img
                src={isDarkMode ? "/logos/wordmark-dark.png" : "/logos/wordmark-light.png"}
                alt="AQSATAK"
                className="w-28 sm:w-32 h-28 sm:h-32 max-w-none object-contain select-none"
              />
            </div>

            <ChevronDown
              className="w-4 h-4 text-foreground/80 group-hover:text-theme-primary transition-colors shrink-0"
              strokeWidth={2.4}
            />
          </button>

          {/* مكون التبديل مخفي بصرياً وتظهر قائمته في منتصف الشاشة أسفل الشعار مباشرة */}
          <div
            ref={switcherRef}
            className="relative [&>button]:sr-only [&>div>button:first-of-type]:sr-only [&>div[class*='absolute']]:!fixed [&>div[class*='absolute']]:!top-16 [&>div[class*='absolute']]:!left-0 [&>div[class*='absolute']]:!right-0 [&>div[class*='absolute']]:!mx-auto [&>div>div[class*='absolute']]:!fixed [&>div>div[class*='absolute']]:!top-16 [&>div>div[class*='absolute']]:!left-0 [&>div>div[class*='absolute']]:!right-0 [&>div>div[class*='absolute']]:!mx-auto"
          >
            <AccountSwitcher logoUrl={mobileLogo} variant="mobile" />
          </div>
        </div>

        {/* مجموعة التحكم المختصرة على اليسار */}
        <div className="relative z-10 flex items-center gap-2 shrink-0">
          {/* 🔔 زر التنبيهات */}
          <button
            type="button"
            onClick={() => {
              setShowQuickActions(false);
              setIsAlertsOpen(true);
            }}
            aria-label="التنبيهات والمتعثرين"
            className="relative w-9 h-9 rounded-full bg-secondary/60 hover:bg-primary/10 border border-border/60 text-foreground hover:text-theme-primary flex items-center justify-center transition-all active:scale-95 cursor-pointer"
          >
            <Bell className="w-4 h-4" strokeWidth={1.85} />
            <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-theme-gradient ring-2 ring-background" />
          </button>

          {/* 🎛️ زر مركز الأدوات السريعة */}
          <button
            type="button"
            onClick={() => setShowQuickActions((prev) => !prev)}
            aria-label="الأدوات السريعة"
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              showQuickActions
                ? "bg-theme-gradient text-white border-transparent shadow-md shadow-primary/25"
                : "bg-secondary/60 hover:bg-primary/10 border-border/60 text-foreground hover:text-theme-primary"
            }`}
          >
            {showQuickActions ? (
              <X className="w-4 h-4" strokeWidth={1.85} />
            ) : (
              <LayoutGrid className="w-4 h-4" strokeWidth={1.85} />
            )}
          </button>
        </div>
      </header>

      {/* 🎛️ قائمة مركز التحكم السريع للموبايل بألوان موحدة متناسقة مع الثيم */}
      <AnimatePresence>
        {showQuickActions && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowQuickActions(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs z-40 md:hidden"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: -8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: -8 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="md:hidden fixed left-3.5 top-16 w-72 bg-card/95 backdrop-blur-2xl border border-border/80 rounded-3xl p-3.5 shadow-2xl z-50 dir-rtl text-right space-y-3 font-sans"
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-black text-muted-foreground">
                  الأدوات السريعة
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-theme-primary" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {/* حاسبة الأقساط */}
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions(false);
                    setIsCalcOpen(true);
                  }}
                  className="flex flex-col items-start gap-2 p-3 rounded-2xl bg-secondary/45 hover:bg-secondary border border-border/50 transition-all active:scale-95 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-theme-primary flex items-center justify-center">
                    <Calculator className="w-4 h-4" strokeWidth={1.85} />
                  </div>
                  <span className="text-xs font-extrabold text-foreground">
                    حاسبة الأقساط
                  </span>
                </button>

                {/* النسخ الاحتياطي */}
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions(false);
                    setIsBackupOpen(true);
                  }}
                  className="flex flex-col items-start gap-2 p-3 rounded-2xl bg-secondary/45 hover:bg-secondary border border-border/50 transition-all active:scale-95 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-theme-primary flex items-center justify-center">
                    <CloudUpload className="w-4 h-4" strokeWidth={1.85} />
                  </div>
                  <span className="text-xs font-extrabold text-foreground">
                    النسخ الاحتياطي
                  </span>
                </button>

                {/* تبديل الوضع الليلي / النهاري */}
                <button
                  type="button"
                  onClick={() => {
                    toggleTheme();
                    setShowQuickActions(false);
                  }}
                  className="flex flex-col items-start gap-2 p-3 rounded-2xl bg-secondary/45 hover:bg-secondary border border-border/50 transition-all active:scale-95 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-xl bg-primary/10 text-theme-primary flex items-center justify-center">
                    {isDarkMode ? (
                      <Sun className="w-4 h-4" strokeWidth={1.85} />
                    ) : (
                      <Moon className="w-4 h-4" strokeWidth={1.85} />
                    )}
                  </div>
                  <span className="text-xs font-extrabold text-foreground">
                    {isDarkMode ? "الوضع النهاري" : "الوضع الليلي"}
                  </span>
                </button>

                {/* تسجيل الخروج */}
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions(false);
                    handleLogout();
                  }}
                  className="flex flex-col items-start gap-2 p-3 rounded-2xl bg-secondary/45 hover:bg-rose-500/10 border border-border/50 hover:border-rose-500/25 transition-all active:scale-95 cursor-pointer group"
                >
                  <div className="w-8 h-8 rounded-xl bg-secondary text-muted-foreground group-hover:bg-rose-500/15 group-hover:text-rose-500 flex items-center justify-center transition-colors">
                    <LogOut className="w-4 h-4" strokeWidth={1.85} />
                  </div>
                  <span className="text-xs font-extrabold text-foreground group-hover:text-rose-500 transition-colors">
                    تسجيل الخروج
                  </span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 2. القائمة الجانبية للشاشات الكبيرة */}
      <div className="hidden md:block sticky top-0 h-screen w-20 z-50 font-sans">
        <Sidebar />
      </div>

      {/* 3. المحتوى الرئيسي لجميع صفحات النظام */}
      <main className="flex-1 w-full overflow-y-auto p-4 pb-24 md:p-8 md:pb-8 transition-all duration-300 font-sans">
        <div className={`max-w-7xl mx-auto h-full space-y-4 rounded-3xl transition-all duration-500 ${waveGlow ? 'tab-wave-active' : ''}`}>
          
          <div className="hidden md:flex justify-between items-center mb-4 pb-3 border-b border-border/50">
            <div className="flex items-center gap-1.5 bg-card/80 backdrop-blur-md p-1.5 rounded-full border border-border shadow-sm">
              {[
                { name: "الرئيسية", href: "/dashboard" },
                { name: "العملاء", href: "/customers" },
                { name: "الحسابات", href: "/accounts" },
                { name: "التقارير", href: "/reports" },
                { name: "الخزينة", href: "/treasury" },
                { name: "المخزن", href: "/inventory" },
                { name: "الديون", href: "/debts" },
              ].map((tab) => {
                const isActive = pathname.startsWith(tab.href);
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all ${
                      isActive 
                        ? "bg-theme-gradient text-white shadow-sm shadow-primary/20" 
                        : "text-muted-foreground hover:text-foreground hover:text-theme-primary"
                    }`}
                  >
                    {tab.name}
                  </Link>
                );
              })}
            </div>

            {/* ✨ كبسولة الأدوات الموحدة (أيقونات فقط بلون متكيف مع الثيم + Tooltip عند التمرير) */}
            <div className="flex items-center gap-1 bg-card/80 backdrop-blur-md p-1.5 rounded-full border border-border shadow-sm">
              {/* 🔔 التنبيهات */}
              <div className="relative group">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setIsAlertsOpen(true)}
                  aria-label="التنبيهات والمتعثرين"
                  className="relative w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-theme-primary hover:bg-primary/10 transition-colors cursor-pointer"
                >
                  <Bell className="w-[18px] h-[18px]" strokeWidth={1.85} />
                  <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-theme-gradient ring-2 ring-card" />
                </motion.button>
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50">
                  التنبيهات
                </span>
              </div>

              {/* ☁️ النسخ الاحتياطي */}
              <div className="relative group">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setIsBackupOpen(true)}
                  aria-label="النسخ الاحتياطي السحابي"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-theme-primary hover:bg-primary/10 transition-colors cursor-pointer"
                >
                  <CloudUpload className="w-[18px] h-[18px]" strokeWidth={1.85} />
                </motion.button>
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50">
                  النسخ الاحتياطي
                </span>
              </div>

              <div className="w-px h-4 bg-border/70 mx-0.5" />

              {/* 🧮 حاسبة الأقساط */}
              <div className="relative group">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setIsCalcOpen(true)}
                  aria-label="حاسبة الأقساط"
                  className="w-9 h-9 rounded-full flex items-center justify-center bg-primary/10 text-theme-primary hover:bg-theme-gradient hover:text-white transition-all cursor-pointer"
                >
                  <Calculator className="w-[18px] h-[18px]" strokeWidth={1.85} />
                </motion.button>
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 absolute top-full mt-2 left-0 px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50">
                  حاسبة الأقساط
                </span>
              </div>
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
            >
              {/* 🛡️ تغليف الصفحات بحماية حارس الاشتراك */}
              <SubscriptionGuard>
                {children}
              </SubscriptionGuard>
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* 4. النافذة المنبثقة "المزيد" للهاتف */}
      <AnimatePresence>
        {showMoreMenu && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 md:hidden flex flex-col justify-end font-sans"
            onClick={() => setShowMoreMenu(false)}
          >
            <motion.div 
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="bg-card border-t border-border rounded-t-3xl p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-border pb-3">
                <h3 className="font-bold text-foreground text-sm">بقية أقسام المنظومة</h3>
                <button 
                  onClick={() => setShowMoreMenu(false)} 
                  className="p-1.5 rounded-full hover:bg-secondary text-gray-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                {extraNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setShowMoreMenu(false)}
                      className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all ${
                        isActive 
                          ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-bold" 
                          : "bg-secondary/40 border-border text-foreground hover:bg-secondary"
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span className="text-xs font-bold">{item.name}</span>
                    </Link>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5. الشريط السفلي للموبايل */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-card/95 backdrop-blur-xl border-t border-border shadow-2xl z-40 px-2 pb-safe font-sans">
        <nav className="flex items-center justify-around py-1.5">
          {baseNavItems.map((item) => {
            const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            
            return (
              <Link 
                key={item.href} 
                href={item.href}
                className="flex flex-col items-center justify-center gap-1 py-1 px-3 min-w-[64px] transition-all duration-200"
              >
                <div 
                  className={`p-2 rounded-2xl flex items-center justify-center transition-all duration-300 ${
                    isActive 
                      ? 'bg-theme-primary/15 border border-theme-primary/40 text-theme-primary shadow-sm scale-105' 
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                </div>
                
                <span 
                  className={`text-[11px] leading-none transition-all duration-200 ${
                    isActive 
                      ? "text-theme-primary font-extrabold" 
                      : "text-muted-foreground font-medium"
                  }`}
                >
                  {item.name}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMoreMenu(!showMoreMenu)}
            className="flex flex-col items-center justify-center gap-1 py-1 px-3 min-w-[64px] transition-all duration-200 cursor-pointer"
          >
            <div 
              className={`p-2 rounded-2xl flex items-center justify-center transition-all duration-300 ${
                extraNavItems.some(i => pathname === i.href || pathname.startsWith(`${i.href}/`)) || showMoreMenu
                  ? 'bg-theme-primary/15 border border-theme-primary/40 text-theme-primary shadow-sm scale-105' 
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <MoreHorizontal className="w-5 h-5 shrink-0" />
            </div>

            <span 
              className={`text-[11px] leading-none transition-all duration-200 ${
                extraNavItems.some(i => pathname === i.href || pathname.startsWith(`${i.href}/`)) || showMoreMenu
                  ? "text-theme-primary font-extrabold" 
                  : "text-muted-foreground font-medium"
              }`}
            >
              المزيد
            </span>
          </button>
        </nav>
      </div>
    </>
  );
}

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppLayout>{children}</AppLayout>
      </AuthProvider>
    </ThemeProvider>
  );
}