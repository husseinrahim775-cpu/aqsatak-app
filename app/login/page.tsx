"use client";

import { useState, useEffect } from "react";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { auth, db } from "../../services/firebase";
import {
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  LogOut,
  KeyRound,
  UserCheck,
  Shield,
  Crown,
  CalendarClock,
  Landmark,
  Building2,
  Eye,
  EyeOff,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Check,
  Store,
  TrendingUp,
  Sparkles,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { SystemUser } from "../../services/firestore";
import {
  SavedAccount,
  getSavedAccounts,
  saveAccountToVault,
  fetchBranchMetadata,
  encodeCred,
  switchToSavedAccount,
} from "../../services/accountSwitcher";

// 🎞️ بيانات الشرائح التعريفية الثلاث (تظهر أولاً للمستخدم للتعريف بالمزايا)
const ONBOARDING_SLIDES = [
  {
    id: 0,
    badge: "01 / 03 • إدارة العقود",
    title: "جدولة وتحصيل ذكي للأقساط",
    desc: "احسب الأقساط الشهرية والفوائد تلقائياً مع تنبيهات فورية لمواعيد الاستحقاق والدفعات المتأخرة.",
  },
  {
    id: 1,
    badge: "02 / 03 • الرقابة المالية",
    title: "متابعة دقيقة للخزينة والأرباح",
    desc: "رؤية لحظية لصافي الأرباح، رأس المال، وحركة الصندوق والمخزون بوضوح وسهولة تامة.",
  },
  {
    id: 2,
    badge: "03 / 03 • الأمان والسحابة",
    title: "تعدد الفروع والنسخ السحابي التلقائي",
    desc: "صلاحيات مستقلة لكل موظف برمز PIN وحفظ احتياطي مشفّر يومياً على حسابك في Google Drive.",
  },
];

// 🎨 مكون الرسومات التوضيحية التفاعلية للشرائح الثلاث
function SlideIllustration({
  slideIndex,
  isDarkMode,
}: {
  slideIndex: number;
  isDarkMode: boolean;
}) {
  const cardBg = isDarkMode
    ? "bg-[#0B0D12] border-white/10 shadow-black/80"
    : "bg-white border-slate-200/90 shadow-slate-200/70";
  const subCardBg = isDarkMode
    ? "bg-white/[0.04] border-white/10"
    : "bg-slate-50 border-slate-200/70";

  if (slideIndex === 0) {
    return (
      <div className="relative w-full max-w-[310px] sm:max-w-[340px] mx-auto py-4 select-none">
        <div className="absolute inset-4 rounded-full bg-theme-primary/25 blur-3xl pointer-events-none" />

        <motion.div
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.4 }}
          className={`relative rounded-3xl border p-5 shadow-2xl space-y-4 ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-theme-primary/15 border border-theme-primary/30 text-theme-primary flex items-center justify-center">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div className="text-right">
                <p className="text-xs font-black">عقد تقسيط #1048</p>
                <p className="text-[10px] opacity-60 font-bold">
                  جدولة تلقائية • 12 شهر
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-500 border border-emerald-500/25">
              منتظم
            </span>
          </div>

          <div className={`p-3.5 rounded-2xl border space-y-2 ${subCardBg}`}>
            <div className="flex justify-between items-center text-[11px] font-black">
              <span className="opacity-70">نسبة التسديد المكتملة</span>
              <span className="text-theme-primary font-mono">75%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-theme-primary/15 overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: "75%" }}
                transition={{ duration: 0.8, delay: 0.15 }}
                className="h-full rounded-full bg-theme-gradient"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className={`p-3 rounded-2xl border text-right ${subCardBg}`}>
              <span className="text-[10px] opacity-60 font-bold block">
                القسط الشهري
              </span>
              <span className="text-xs font-black font-mono mt-0.5 block">
                150,000 د.ع
              </span>
            </div>
            <div className={`p-3 rounded-2xl border text-right ${subCardBg}`}>
              <span className="text-[10px] opacity-60 font-bold block">
                موعد الاستحقاق
              </span>
              <span className="text-xs font-black text-emerald-500 mt-0.5 block">
                تم التذكير ✓
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  if (slideIndex === 1) {
    return (
      <div className="relative w-full max-w-[310px] sm:max-w-[340px] mx-auto py-4 select-none">
        <div className="absolute inset-4 rounded-full bg-emerald-500/20 blur-3xl pointer-events-none" />

        <motion.div
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.4 }}
          className={`relative rounded-3xl border p-5 shadow-2xl space-y-4 ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center">
                <Landmark className="w-5 h-5" />
              </div>
              <div className="text-right">
                <p className="text-xs font-black">الخزينة وصافي الأرباح</p>
                <p className="text-[10px] opacity-60 font-bold">
                  تحديث لحظي للتدفقات
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-500">
              <TrendingUp className="w-3 h-3" /> +38%
            </span>
          </div>

          <div className={`p-3.5 rounded-2xl border ${subCardBg}`}>
            <svg viewBox="0 0 260 85" className="w-full h-20 overflow-visible">
              <defs>
                <linearGradient id="profitFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M 5 72 Q 55 64, 85 48 T 165 32 T 255 10 L 255 80 L 5 80 Z"
                fill="url(#profitFill)"
              />
              <motion.path
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.9 }}
                d="M 5 72 Q 55 64, 85 48 T 165 32 T 255 10"
                fill="none"
                stroke="#10b981"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <circle cx="255" cy="10" r="5" fill="#10b981" />
            </svg>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className={`p-3 rounded-2xl border text-right ${subCardBg}`}>
              <span className="text-[10px] opacity-60 font-bold block">
                رصيد الصندوق
              </span>
              <span className="text-xs font-black font-mono text-emerald-500 mt-0.5 block">
                24,850,000
              </span>
            </div>
            <div className={`p-3 rounded-2xl border text-right ${subCardBg}`}>
              <span className="text-[10px] opacity-60 font-bold block">
                الأرباح المحققة
              </span>
              <span className="text-xs font-black font-mono text-theme-primary mt-0.5 block">
                +6,420,000
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="relative w-full max-w-[310px] sm:max-w-[340px] mx-auto py-4 select-none">
      <div className="absolute inset-4 rounded-full bg-blue-500/20 blur-3xl pointer-events-none" />

      <motion.div
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4 }}
        className={`relative rounded-3xl border p-5 shadow-2xl space-y-4 ${cardBg}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-500 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="text-right">
              <p className="text-xs font-black">الفروع والمزامنة السحابية</p>
              <p className="text-[10px] opacity-60 font-bold">
                حماية PIN + Google Drive
              </p>
            </div>
          </div>
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
        </div>

        <div className="space-y-2.5">
          <div
            className={`p-3 rounded-2xl border flex items-center justify-between ${subCardBg}`}
          >
            <div className="flex items-center gap-2.5">
              <UserCheck className="w-4 h-4 text-theme-primary" />
              <span className="text-xs font-black">صلاحيات الموظفين</span>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-lg bg-theme-primary/15 text-theme-primary font-black">
              PIN مؤمّن
            </span>
          </div>

          <div
            className={`p-3 rounded-2xl border flex items-center justify-between ${subCardBg}`}
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-500" />
              <span className="text-xs font-black">نسخ Google Drive</span>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-500 font-black">
              تلقائي يومياً
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

export default function LoginPage() {
  // 📱 للهواتف: يبدأ دائماً بشاشة الشرائح الـ 3 أولاً ثم ينتقل للدخول/إنشاء حساب
  const [mobileView, setMobileView] = useState<"onboarding" | "auth">(
    "onboarding"
  );
  const [currentSlide, setCurrentSlide] = useState<number>(0);

  // التبويب النشط داخل نموذج المصادقة (تسجيل الدخول | حساب جديد)
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [isCompanyAuthenticated, setIsCompanyAuthenticated] = useState(false);

  // ✨ شاشة الترحيب الافتتاحية + اكتشاف الوضع الليلي/النهاري
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [showRestOfWordmark, setShowRestOfWordmark] = useState<boolean>(false);
  const [skipInitialPop, setSkipInitialPop] = useState<boolean>(false);
  const [skipWordmarkAnim, setSkipWordmarkAnim] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);

  // 🎨 حالة الثيم المخصص المطبق على الواجهة
  const [colorTheme, setColorTheme] = useState<string>("orange");

  // 1. بيانات دخول الشركة
  const [companyNameInput, setCompanyNameInput] = useState("");
  const [companyEmail, setCompanyEmail] = useState("");
  const [companyPassword, setCompanyPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(true);

  // 2. اختيار الموظف والرمز
  const [employees, setEmployees] = useState<SystemUser[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>("admin_owner");
  const [empPinCode, setEmpPinCode] = useState("");
  const [showPinCode, setShowPinCode] = useState(false);

  // 🔒 رمز PIN الخاص بمدير الشركة يجلب من Firestore
  const [companyAdminPin, setCompanyAdminPin] = useState<string>("1234");

  // 🗂️ الحسابات المحفوظة للتبديل السريع من شاشة الدخول
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [quickPinAccount, setQuickPinAccount] = useState<SavedAccount | null>(
    null
  );
  const [quickPinValue, setQuickPinValue] = useState("");

  const [loading, setLoading] = useState(false);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [error, setError] = useState("");

  // حساب قوة كلمة المرور لإنشاء حساب جديد
  const getPasswordStrength = (pwd: string) => {
    if (!pwd) return 0;
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 8) score++;
    if (/[A-Z0-9]/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd)) score++;
    return Math.max(1, score);
  };
  const passwordStrength = getPasswordStrength(companyPassword);

  // تبديل الوضع الليلي (أسود نقي) / النهاري
  const handleToggleDarkMode = () => {
    const nextDark = !isDarkMode;
    setIsDarkMode(nextDark);
    if (typeof window !== "undefined") {
      document.documentElement.classList.toggle("dark", nextDark);
      document.body.classList.toggle("dark", nextDark);
      localStorage.setItem("theme", nextDark ? "dark" : "light");
    }
  };

  // ✨ التحكم بمراحل حركة شاشة البداية (Splash Screen)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const checkDarkMode = () => {
      const htmlEl = document.documentElement;
      const savedMode =
        localStorage.getItem("theme") || localStorage.getItem("app_mode");
      const hasDarkClass =
        htmlEl.classList.contains("dark") ||
        document.body.classList.contains("dark");
      const systemDark =
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      setIsDarkMode(
        hasDarkClass || savedMode === "dark" || (!savedMode && systemDark)
      );
    };

    checkDarkMode();

    const observer = new MutationObserver(checkDarkMode);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaQuery.addEventListener("change", checkDarkMode);

    const win = window as any;
    const now = Date.now();
    const existingStart: number = win.__aqsatakSplashStart || 0;
    const elapsed = existingStart ? now - existingStart : 0;

    if (existingStart && elapsed >= 2500) {
      setShowSplash(false);
      return () => {
        observer.disconnect();
        mediaQuery.removeEventListener("change", checkDarkMode);
      };
    }

    if (!existingStart) {
      win.__aqsatakSplashStart = now;
    } else {
      if (elapsed > 80) setSkipInitialPop(true);
      if (elapsed >= 650) {
        setSkipWordmarkAnim(true);
        setShowRestOfWordmark(true);
      }
    }

    const revealDelay = Math.max(0, 650 - elapsed);
    const splashDelay = Math.max(0, 2500 - elapsed);

    const revealTimer = setTimeout(() => {
      setShowRestOfWordmark(true);
    }, revealDelay);

    const splashTimer = setTimeout(() => {
      setShowSplash(false);
    }, splashDelay);

    return () => {
      observer.disconnect();
      mediaQuery.removeEventListener("change", checkDarkMode);
      clearTimeout(revealTimer);
      clearTimeout(splashTimer);
    };
  }, []);

  // 🎨 استرجاع وتطبيق ثيم الألوان المخصص والحسابات المحفوظة (مع الإبقاء على شرائح المزايا أولاً)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedTheme = localStorage.getItem("app_color_theme") || "orange";
      setColorTheme(savedTheme);
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.body.setAttribute("data-theme", savedTheme);
      setSavedAccounts(getSavedAccounts());
    }
  }, []);

  // 🎨 تحديث الثيم ديناميكياً عند تغيير اختيار الموظف
  const handleEmployeeSelectionChange = (empId: string) => {
    setSelectedEmpId(empId);
    setEmpPinCode("");
    setError("");

    if (typeof window !== "undefined") {
      let targetTheme = "orange";

      if (empId === "admin_owner") {
        targetTheme = localStorage.getItem("app_color_theme") || "orange";
      } else {
        const emp = employees.find((e) => e.id === empId);
        const empKey = emp?.id || emp?.username;
        targetTheme =
          (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) ||
          localStorage.getItem("app_color_theme") ||
          "orange";
      }

      setColorTheme(targetTheme);
      document.documentElement.setAttribute("data-theme", targetTheme);
      document.body.setAttribute("data-theme", targetTheme);
    }
  };

  // جلب بيانات الشركة وضمان وجود رمز PIN للأدمن
  const loadCompanyData = async (
    ownerUid: string,
    rawPassword?: string,
    authMethod: "password" | "google" = "password"
  ) => {
    try {
      setLoadingEmployees(true);
      setError("");

      const userDocRef = doc(db, "users", ownerUid);
      const userDocSnap = await getDoc(userDocRef);

      if (userDocSnap.exists()) {
        const data = userDocSnap.data();
        if (data.adminPin) {
          setCompanyAdminPin(String(data.adminPin));
        } else {
          await updateDoc(userDocRef, { adminPin: "1234" });
          setCompanyAdminPin("1234");
        }
      } else {
        await setDoc(
          userDocRef,
          {
            email: auth.currentUser?.email || "",
            adminPin: "1234",
            status: "pending",
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
        setCompanyAdminPin("1234");
      }

      const meta = await fetchBranchMetadata(
        ownerUid,
        auth.currentUser?.email || companyEmail
      );
      saveAccountToVault({
        id: `owner_${ownerUid}`,
        type: "owner",
        ownerUid,
        email: auth.currentUser?.email || companyEmail.trim().toLowerCase(),
        companyName: meta.companyName,
        displayName: "مدير النظام (المالك)",
        logoUrl: meta.logoUrl,
        authMethod,
        ...(rawPassword ? { encodedCred: encodeCred(rawPassword) } : {}),
        lastUsedAt: Date.now(),
      });
      setSavedAccounts(getSavedAccounts());

      const q = query(
        collection(db, "system_users"),
        where("ownerUid", "==", ownerUid)
      );
      const snap = await getDocs(q);

      const list: SystemUser[] = [];
      snap.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as SystemUser);
      });

      setEmployees(list);

      if (list.length === 0) {
        const sessionData = JSON.stringify({
          role: "admin",
          name: "مدير النظام",
        });
        sessionStorage.setItem("active_session", sessionData);
        localStorage.setItem("active_session", sessionData);

        window.location.href = "/dashboard";
        return;
      }
    } catch (err: any) {
      console.error("خطأ في جلب البيانات:", err);
      setError("حدث خطأ أثناء تحميل بيانات الشركة والموظفين.");
    } finally {
      setLoadingEmployees(false);
    }
  };

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (sessionStorage.getItem("switching_account") === "true") return;

      if (user) {
        const userDocSnap = await getDoc(doc(db, "users", user.uid));
        if (userDocSnap.exists()) {
          const status = userDocSnap.data()?.status;
          if (
            status === "pending" ||
            status === "suspended" ||
            status === "rejected"
          ) {
            setIsCompanyAuthenticated(false);
            return;
          }
        }
        setIsCompanyAuthenticated(true);
        setMobileView("auth");
        const providerId = user.providerData?.[0]?.providerId;
        await loadCompanyData(
          user.uid,
          undefined,
          providerId === "google.com" ? "google" : "password"
        );
      } else {
        setIsCompanyAuthenticated(false);
        sessionStorage.removeItem("active_session");
        localStorage.removeItem("current_employee");
      }
    });

    return () => unsubscribe();
  }, []);

  // 🌐 تسجيل الدخول / إنشاء حساب عن طريق Google
  const handleGoogleLogin = async () => {
    setLoading(true);
    setError("");

    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");

    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const user = result.user;

      const userDocRef = doc(db, "users", user.uid);
      const userDocSnap = await getDoc(userDocRef);

      if (!userDocSnap.exists()) {
        await setDoc(userDocRef, {
          email: user.email,
          name: user.displayName || "",
          status: "pending",
          role: "user",
          adminPin: "1234",
          createdAt: serverTimestamp(),
        });

        window.location.href = "/pending";
        return;
      }

      const userData = userDocSnap.data();
      if (
        userData?.status === "pending" ||
        userData?.status === "suspended" ||
        userData?.status === "rejected"
      ) {
        await signOut(auth);
        if (userData.status === "pending") {
          window.location.href = "/pending";
        } else {
          setError("حساب الشركة موقوف أو معطل، يرجى التواصل مع الدعم.");
        }
        return;
      }

      setIsCompanyAuthenticated(true);
      handleEmployeeSelectionChange("admin_owner");
      await loadCompanyData(user.uid, undefined, "google");
    } catch (err: any) {
      console.error("خطأ تسجيل غوغل:", err);
      setError("حدث خطأ أثناء الاتصال بحساب Google.");
    } finally {
      setLoading(false);
    }
  };

  // تسجيل دخول حساب الشركة العادي
  const handleCompanyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (isNewAccount && !acceptedTerms) {
      setError("يرجى الموافقة على شروط الاستخدام وسياسة الخصوصية للمتابعة.");
      return;
    }

    setLoading(true);
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");

    try {
      const cleanEmail = companyEmail.trim().toLowerCase();

      if (isNewAccount) {
        const userCredential = await createUserWithEmailAndPassword(
          auth,
          cleanEmail,
          companyPassword
        );
        const user = userCredential.user;

        await setDoc(doc(db, "users", user.uid), {
          email: user.email,
          name: companyNameInput.trim() || "",
          companyName: companyNameInput.trim() || "",
          status: "pending",
          role: "user",
          adminPin: "1234",
          createdAt: serverTimestamp(),
        });

        window.location.href = "/pending";
      } else {
        const userCredential = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          companyPassword
        );
        const user = userCredential.user;

        const userDocRef = doc(db, "users", user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap.exists()) {
          const userData = userDocSnap.data();
          if (
            userData.status === "suspended" ||
            userData.status === "rejected" ||
            userData.status === "pending"
          ) {
            await signOut(auth);
            setError(
              userData.status === "pending"
                ? "حساب الشركة قيد الانتظار ولم يتم تفعيله بعد."
                : "حساب الشركة موقوف أو معطل."
            );
            return;
          }
        }

        setIsCompanyAuthenticated(true);
        handleEmployeeSelectionChange("admin_owner");
        await loadCompanyData(user.uid, companyPassword, "password");
      }
    } catch (err: any) {
      console.error(err);
      setError(
        isNewAccount
          ? "تعذر إنشاء الحساب، تأكد من صحة البريد أو أن كلمة المرور 6 أحرف على الأقل."
          : "البريد الإلكتروني أو كلمة المرور الخاصة بالشركة غير صحيحة."
      );
    } finally {
      setLoading(false);
    }
  };

  // دخول المستخدم (في حال وجود موظفين)
  const handleEmployeeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!empPinCode.trim()) {
      setError("يرجى إدخال الرمز السرّي أولاً.");
      return;
    }

    const currentUid = auth.currentUser?.uid;

    if (selectedEmpId === "admin_owner") {
      const validPin = companyAdminPin || "1234";
      if (empPinCode.trim() !== validPin) {
        setError("الرمز السرّي الخاص بالمالك غير صحيح! (الرمز الافتراضي: 1234)");
        return;
      }

      if (currentUid) {
        const meta = await fetchBranchMetadata(
          currentUid,
          auth.currentUser?.email || undefined
        );
        saveAccountToVault({
          id: `owner_${currentUid}`,
          type: "owner",
          ownerUid: currentUid,
          email: auth.currentUser?.email || "",
          companyName: meta.companyName,
          displayName: "مدير النظام (المالك)",
          logoUrl: meta.logoUrl,
          authMethod:
            auth.currentUser?.providerData?.[0]?.providerId === "google.com"
              ? "google"
              : "password",
          lastUsedAt: Date.now(),
        });
      }

      const sessionData = JSON.stringify({
        role: "admin",
        name: "مدير النظام",
      });
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);

      window.location.href = "/dashboard";
      return;
    }

    const matchedEmp = employees.find((emp) => emp.id === selectedEmpId);

    if (!matchedEmp) {
      setError("يرجى اختيار الموظف من القائمة.");
      return;
    }

    if (matchedEmp.password?.trim() !== empPinCode.trim()) {
      setError("الرمز السرّي الخاص بالموظف غير صحيح!");
      return;
    }

    const empKey = matchedEmp.id || matchedEmp.username;
    const empTheme =
      (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) ||
      localStorage.getItem("app_color_theme") ||
      "orange";
    localStorage.setItem("app_color_theme", empTheme);

    if (currentUid) {
      const meta = await fetchBranchMetadata(
        currentUid,
        auth.currentUser?.email || undefined
      );
      saveAccountToVault({
        id: `emp_${currentUid}_${empKey}`,
        type: "employee",
        ownerUid: currentUid,
        email: auth.currentUser?.email || "",
        companyName: meta.companyName,
        displayName: matchedEmp.name,
        logoUrl: meta.logoUrl,
        authMethod:
          auth.currentUser?.providerData?.[0]?.providerId === "google.com"
            ? "google"
            : "password",
        employeeData: { ...matchedEmp, role: "employee" },
        lastUsedAt: Date.now(),
      });
    }

    const empData = JSON.stringify(matchedEmp);
    sessionStorage.setItem("active_session", empData);
    localStorage.setItem("active_session", empData);

    const perms = matchedEmp.permissions || {};
    let targetRoute = "/customers";

    if (perms.canViewDashboard) targetRoute = "/dashboard";
    else if (perms.canManageStore) targetRoute = "/inventory";
    else if (perms.canManageCustomers) targetRoute = "/customers";
    else if (perms.canViewTreasury) targetRoute = "/treasury";

    window.location.href = targetRoute;
  };

  // ⚡ الدخول السريع من قائمة الحسابات المحفوظة
  const handleQuickAccountClick = async (acc: SavedAccount) => {
    setError("");
    if (acc.type === "owner") {
      setQuickPinAccount(acc);
      setQuickPinValue("");
      return;
    }

    try {
      setLoading(true);
      await switchToSavedAccount(acc);
    } catch (err: any) {
      setError(err.message || "تعذر الدخول إلى الحساب المحفوظ.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmQuickPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPinAccount) return;
    try {
      setLoading(true);
      setError("");
      await switchToSavedAccount(quickPinAccount, quickPinValue.trim());
    } catch (err: any) {
      setError(err.message || "رمز PIN غير صحيح!");
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchCompany = async () => {
    await signOut(auth);
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");
    setIsCompanyAuthenticated(false);
    handleEmployeeSelectionChange("admin_owner");
  };

  // كتل نموذج الدخول المشتركة بين الهاتف والشاشة الكبيرة
  const renderAuthForms = () => (
    <div className="space-y-4 w-full">
      <AnimatePresence mode="wait">
        {error && (
          <motion.div
            key="auth-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="bg-rose-500/10 border border-rose-500/25 text-rose-500 px-4 py-3 rounded-2xl text-xs text-center font-bold"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      {/* شريط التبويبات الدائري (دخول / حساب جديد) */}
      {!isCompanyAuthenticated && (
        <div
          className={`p-1 rounded-full border grid grid-cols-2 gap-1 ${
            isDarkMode
              ? "bg-[#0C0E14] border-white/10"
              : "bg-slate-200/75 border-slate-300/70"
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setIsNewAccount(false);
              setError("");
            }}
            className={`py-2.5 rounded-full text-xs font-black transition-all cursor-pointer ${
              !isNewAccount
                ? isDarkMode
                  ? "bg-white text-black shadow-sm"
                  : "bg-slate-950 text-white shadow-sm"
                : isDarkMode
                ? "text-zinc-400 hover:text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            تسجيل الدخول
          </button>

          <button
            type="button"
            onClick={() => {
              setIsNewAccount(true);
              setError("");
            }}
            className={`py-2.5 rounded-full text-xs font-black transition-all cursor-pointer ${
              isNewAccount
                ? isDarkMode
                  ? "bg-white text-black shadow-sm"
                  : "bg-slate-950 text-white shadow-sm"
                : isDarkMode
                ? "text-zinc-400 hover:text-white"
                : "text-slate-600 hover:text-slate-950"
            }`}
          >
            إنشاء حساب جديد
          </button>
        </div>
      )}

      {/* ⚡ الحسابات المحفوظة للدخول السريع */}
      {!isCompanyAuthenticated && !isNewAccount && savedAccounts.length > 0 && (
        <div
          className={`space-y-2 p-3 rounded-3xl border ${
            isDarkMode
              ? "bg-[#0A0C10] border-white/10"
              : "bg-slate-100/80 border-slate-200"
          }`}
        >
          <p className="text-[10px] font-black opacity-65 px-1">
            الحسابات المحفوظة على هذا الجهاز:
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {savedAccounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => handleQuickAccountClick(acc)}
                className={`flex items-center gap-2 px-3 py-2 rounded-full border transition-all shrink-0 cursor-pointer ${
                  isDarkMode
                    ? "bg-[#000000] hover:bg-white/5 border-white/10 text-white"
                    : "bg-white hover:bg-slate-50 border-slate-200 text-slate-900"
                }`}
              >
                <img
                  src={acc.logoUrl || "/logo.png"}
                  alt={acc.companyName}
                  className="w-5 h-5 rounded-full object-contain bg-white border border-border"
                />
                <span className="text-[11px] font-black max-w-[115px] truncate">
                  {acc.companyName}
                </span>
                {acc.type === "owner" && (
                  <Crown className="w-3 h-3 text-amber-500 shrink-0" />
                )}
              </button>
            ))}
          </div>

          {quickPinAccount && (
            <form
              onSubmit={handleConfirmQuickPin}
              className="pt-1.5 flex items-center gap-1.5"
            >
              <input
                type="password"
                autoFocus
                required
                dir="ltr"
                value={quickPinValue}
                onChange={(e) => setQuickPinValue(e.target.value)}
                placeholder={`PIN لـ ${quickPinAccount.companyName}`}
                className={`flex-1 px-3.5 py-2 rounded-full border text-xs font-mono font-bold text-center outline-none focus:ring-2 focus:ring-primary ${
                  isDarkMode
                    ? "bg-[#000000] border-white/15 text-white"
                    : "bg-white border-slate-300 text-slate-900"
                }`}
              />
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 bg-theme-gradient text-white rounded-full text-xs font-black cursor-pointer disabled:opacity-50"
              >
                دخول
              </button>
            </form>
          )}
        </div>
      )}

      {!isCompanyAuthenticated ? (
        <div className="space-y-3.5">
          <form onSubmit={handleCompanyLogin} className="space-y-3">
            {isNewAccount && (
              <div className="relative">
                <Store className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 opacity-50" />
                <input
                  type="text"
                  required
                  placeholder="اسم المكتب أو الشركة"
                  className={`w-full pr-11 pl-4 py-3.5 rounded-full border text-xs font-bold outline-none focus:ring-2 focus:ring-primary/40 transition-all ${
                    isDarkMode
                      ? "bg-[#0A0C10] border-white/12 text-white placeholder:text-zinc-500"
                      : "bg-white border-slate-200/90 text-slate-900 placeholder:text-slate-400"
                  }`}
                  value={companyNameInput}
                  onChange={(e) => setCompanyNameInput(e.target.value)}
                />
              </div>
            )}

            <div className="relative">
              <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 opacity-50" />
              <input
                type="email"
                required
                placeholder="البريد الإلكتروني (info@gmail.com)"
                className={`w-full pr-11 pl-4 py-3.5 rounded-full border text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-primary/40 transition-all ${
                  isDarkMode
                    ? "bg-[#0A0C10] border-white/12 text-white placeholder:text-zinc-500"
                    : "bg-white border-slate-200/90 text-slate-900 placeholder:text-slate-400"
                }`}
                value={companyEmail}
                onChange={(e) => setCompanyEmail(e.target.value)}
                dir="ltr"
              />
            </div>

            <div className="relative">
              <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 opacity-50" />
              <input
                type={showPassword ? "text" : "password"}
                required
                placeholder="كلمة المرور"
                className={`w-full pr-11 pl-11 py-3.5 rounded-full border text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-primary/40 transition-all ${
                  isDarkMode
                    ? "bg-[#0A0C10] border-white/12 text-white placeholder:text-zinc-500"
                    : "bg-white border-slate-200/90 text-slate-900 placeholder:text-slate-400"
                }`}
                value={companyPassword}
                onChange={(e) => setCompanyPassword(e.target.value)}
                dir="ltr"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute left-4 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label="إظهار أو إخفاء كلمة المرور"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* مؤشر قوة كلمة المرور والموافقة على الشروط عند إنشاء حساب */}
            {isNewAccount && (
              <div className="space-y-2.5 px-2">
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4].map((level) => (
                    <div
                      key={level}
                      className={`h-1 flex-1 rounded-full transition-all ${
                        companyPassword.length > 0 && passwordStrength >= level
                          ? passwordStrength <= 1
                            ? "bg-rose-500"
                            : passwordStrength <= 2
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                          : isDarkMode
                          ? "bg-white/10"
                          : "bg-slate-200"
                      }`}
                    />
                  ))}
                  <span className="text-[10px] font-bold opacity-60 mr-1">
                    {companyPassword.length === 0
                      ? "قوة الرمز"
                      : passwordStrength <= 1
                      ? "ضعيفة"
                      : passwordStrength <= 2
                      ? "متوسطة"
                      : "قوية"}
                  </span>
                </div>

                <label className="flex items-center gap-2 text-[11px] font-bold opacity-75 cursor-pointer">
                  <button
                    type="button"
                    onClick={() => setAcceptedTerms(!acceptedTerms)}
                    className={`w-4 h-4 rounded-full flex items-center justify-center border transition-colors ${
                      acceptedTerms
                        ? isDarkMode
                          ? "bg-white text-black border-white"
                          : "bg-slate-950 text-white border-slate-950"
                        : isDarkMode
                        ? "border-white/25 bg-black"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {acceptedTerms && <Check className="w-2.5 h-2.5" />}
                  </button>
                  <span>أوافق على شروط الاستخدام وسياسة الخصوصية</span>
                </label>
              </div>
            )}

            <motion.button
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.985 }}
              type="submit"
              disabled={loading}
              className={`w-full py-3.5 rounded-full font-black text-xs transition-all shadow-lg flex justify-center items-center gap-2 disabled:opacity-50 cursor-pointer ${
                isDarkMode
                  ? "bg-white text-black hover:bg-zinc-200 shadow-white/5"
                  : "bg-slate-950 text-white hover:bg-slate-900 shadow-slate-950/20"
              }`}
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>
                    {isNewAccount ? "إنشاء الحساب" : "تسجيل الدخول"}
                  </span>
                  <ArrowLeft className="w-4 h-4" />
                </>
              )}
            </motion.button>
          </form>

          {/* فاصل المتابعة عبر Google */}
          <div className="relative flex py-0.5 items-center">
            <div
              className={`flex-grow border-t ${
                isDarkMode ? "border-white/10" : "border-slate-200"
              }`}
            />
            <span className="flex-shrink mx-3 text-[11px] opacity-60 font-bold">
              أو المتابعة عبر
            </span>
            <div
              className={`flex-grow border-t ${
                isDarkMode ? "border-white/10" : "border-slate-200"
              }`}
            />
          </div>

          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.985 }}
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className={`w-full border py-3 rounded-full font-black text-xs transition-all flex justify-center items-center gap-2.5 cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? "bg-[#0A0C10] hover:bg-white/5 border-white/12 text-white"
                : "bg-white hover:bg-slate-50 border-slate-200/90 text-slate-900 shadow-xs"
            }`}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>Google</span>
          </motion.button>
        </div>
      ) : (
        /* بوابة الموظفين والمدير بعد تحقق الشركة */
        <form onSubmit={handleEmployeeLogin} className="space-y-3.5">
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-full flex items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-bold text-emerald-500">
                الشركة متصلة بنجاح
              </span>
            </div>
            <button
              type="button"
              onClick={handleSwitchCompany}
              className="text-[11px] text-rose-500 hover:text-rose-400 font-bold flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تغيير الشركة</span>
            </button>
          </div>

          {loadingEmployees ? (
            <div className="py-8 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-theme-primary" />
              <p className="text-xs opacity-65 font-bold">
                جاري جلب بيانات الموظفين...
              </p>
            </div>
          ) : (
            <>
              <div className="relative">
                <UserCheck className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 opacity-50 pointer-events-none" />
                <select
                  value={selectedEmpId}
                  onChange={(e) =>
                    handleEmployeeSelectionChange(e.target.value)
                  }
                  className={`w-full pr-11 pl-4 py-3.5 rounded-full border text-xs font-black outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer ${
                    isDarkMode
                      ? "bg-[#0A0C10] border-white/12 text-white"
                      : "bg-white border-slate-200/90 text-slate-900"
                  }`}
                >
                  <option value="admin_owner">مدير النظام (المالك)</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.username || emp.email?.split("@")[0]})
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative">
                <KeyRound className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 opacity-50" />
                <input
                  type={showPinCode ? "text" : "password"}
                  required
                  placeholder={
                    selectedEmpId === "admin_owner"
                      ? "رمز PIN الخاص بالمالك"
                      : "الرمز السرّي الخاص بالموظف"
                  }
                  className={`w-full pr-11 pl-11 py-3.5 rounded-full border text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-primary/40 transition-all ${
                    isDarkMode
                      ? "bg-[#0A0C10] border-white/12 text-white placeholder:text-zinc-500"
                      : "bg-white border-slate-200/90 text-slate-900 placeholder:text-slate-400"
                  }`}
                  value={empPinCode}
                  onChange={(e) => setEmpPinCode(e.target.value)}
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => setShowPinCode(!showPinCode)}
                  className="absolute left-4 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  {showPinCode ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>

              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={loading}
                className={`w-full py-3.5 rounded-full font-black text-xs transition-all shadow-lg flex justify-center items-center gap-2 disabled:opacity-50 cursor-pointer ${
                  isDarkMode
                    ? "bg-white text-black hover:bg-zinc-200"
                    : "bg-slate-950 text-white hover:bg-slate-900"
                }`}
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>تأكيد ودخول المنظومة</span>
                    <ArrowLeft className="w-4 h-4" />
                  </>
                )}
              </motion.button>
            </>
          )}
        </form>
      )}
    </div>
  );

  const activeSlide = ONBOARDING_SLIDES[currentSlide];

  return (
    <div
      dir="rtl"
      className={`min-h-[100dvh] w-full relative overflow-hidden select-none font-sans transition-colors duration-300 ${
        isDarkMode ? "bg-[#000000] text-white" : "bg-[#F6F7FB] text-slate-900"
      }`}
    >
      {/* ✨ شاشة الترحيب الافتتاحية الاحترافية */}
      <AnimatePresence>
        {showSplash && (
          <motion.div
            key="brand-splash-screen"
            dir="ltr"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.04 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] as const }}
            onClick={() => setShowSplash(false)}
            className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden cursor-pointer ${
              isDarkMode ? "bg-[#000000]" : "bg-[#FFFFFF]"
            }`}
          >
            <motion.div
              initial={{
                opacity: skipInitialPop ? 0.22 : 0,
                scale: skipInitialPop ? 1.1 : 0.5,
              }}
              animate={{
                opacity: isDarkMode ? [0, 0.35, 0.18] : [0, 0.18, 0.1],
                scale: [0.5, 1.1, 1.25],
              }}
              transition={{ duration: 1.8, ease: "easeOut" }}
              className="absolute w-[340px] h-[340px] rounded-full bg-theme-primary blur-[120px] pointer-events-none"
            />

            <div className="relative flex flex-col items-center justify-center scale-100 sm:scale-125">
              <motion.div
                layout
                transition={{ type: "spring", stiffness: 220, damping: 24 }}
                className="flex items-center justify-center gap-1"
              >
                <motion.div
                  layout
                  initial={
                    skipInitialPop
                      ? { scale: 1, opacity: 1 }
                      : { scale: 0.55, opacity: 0 }
                  }
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{
                    scale: { type: "spring", stiffness: 280, damping: 20 },
                    opacity: { duration: 0.45, ease: "easeOut" },
                    layout: { type: "spring", stiffness: 210, damping: 24 },
                  }}
                  className="w-[54px] h-[54px] shrink-0 flex items-center justify-center"
                >
                  <img
                    src={
                      isDarkMode
                        ? "/logos/mark-dark.png"
                        : "/logos/mark-light.png"
                    }
                    alt="A"
                    className={`w-full h-full object-contain select-none ${
                      isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                    }`}
                  />
                </motion.div>

                <AnimatePresence>
                  {showRestOfWordmark && (
                    <motion.div
                      key="qs-wordmark-reveal"
                      initial={
                        skipWordmarkAnim
                          ? { width: 172, opacity: 1 }
                          : { width: 0, opacity: 0 }
                      }
                      animate={{ width: 172, opacity: 1 }}
                      transition={{
                        width: { type: "spring", stiffness: 210, damping: 24 },
                        opacity: {
                          duration: 0.45,
                          delay: 0.08,
                          ease: "easeOut",
                        },
                      }}
                      className="h-[54px] overflow-hidden relative shrink-0"
                    >
                      <motion.img
                        initial={skipWordmarkAnim ? { x: 0 } : { x: -24 }}
                        animate={{ x: 0 }}
                        transition={{
                          type: "spring",
                          stiffness: 210,
                          damping: 24,
                        }}
                        src={
                          isDarkMode
                            ? "/logos/wordmark-dark.png"
                            : "/logos/wordmark-light.png"
                        }
                        alt="QSATAK"
                        className={`max-w-none w-[238px] h-[238px] object-contain -ml-[57px] -mt-[92px] select-none ${
                          isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                        }`}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>

              <motion.p
                dir="rtl"
                initial={
                  skipWordmarkAnim
                    ? { opacity: 0.65, y: 0 }
                    : { opacity: 0, y: 10 }
                }
                animate={{
                  opacity: showRestOfWordmark ? 0.65 : 0,
                  y: showRestOfWordmark ? 0 : 10,
                }}
                transition={{ delay: 0.35, duration: 0.55, ease: "easeOut" }}
                className={`mt-4 text-xs font-bold tracking-wide ${
                  isDarkMode ? "text-white" : "text-black"
                }`}
              >
                نظام إدارة الأقساط والمبيعات الذكي
              </motion.p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* 📱 1. واجهة الهواتف (تبدأ بشرائح المزايا الـ 3 أولاً ثم شاشة الدخول) */}
      {/* ===================================================================== */}
      <div className="lg:hidden min-h-[100dvh] w-full flex flex-col justify-between relative overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[240px] rounded-full bg-theme-primary/20 blur-[110px] pointer-events-none" />
        <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-[360px] h-[240px] rounded-full bg-theme-primary/15 blur-[110px] pointer-events-none" />

        <AnimatePresence mode="wait">
          {mobileView === "onboarding" && !isCompanyAuthenticated ? (
            /* المرحلة الأولى: عرض الشرائح الـ 3 للتعريف بمميزات النظام */
            <motion.div
              key="mobile-onboarding"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3 }}
              className="relative z-10 flex-1 flex flex-col justify-between px-5 pt-6 pb-8"
            >
              {/* الشريط العلوي للهاتف */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center p-1.5 ${
                      isDarkMode
                        ? "bg-[#000000]"
                        : "bg-white border border-slate-200/80"
                    }`}
                  >
                    <img
                      src={
                        isDarkMode
                          ? "/logos/mark-dark.png"
                          : "/logos/mark-light.png"
                      }
                      alt="AQSATAK"
                      className={`w-full h-full object-contain ${
                        isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                      }`}
                    />
                  </div>
                  <div className="h-5 overflow-hidden flex items-center">
                    <img
                      src={
                        isDarkMode
                          ? "/logos/wordmark-dark.png"
                          : "/logos/wordmark-light.png"
                      }
                      alt="AQSATAK"
                      className={`h-20 w-auto object-contain ${
                        isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleDarkMode}
                    className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                      isDarkMode
                        ? "bg-[#0A0C10] border-white/12 text-amber-400"
                        : "bg-white border-slate-200 text-slate-700"
                    }`}
                    aria-label="تبديل الوضع"
                  >
                    {isDarkMode ? (
                      <Sun className="w-4 h-4" />
                    ) : (
                      <Moon className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMobileView("auth")}
                    className={`px-3.5 py-2 rounded-full text-xs font-black border cursor-pointer ${
                      isDarkMode
                        ? "bg-[#0A0C10] border-white/12 text-zinc-300 hover:text-white"
                        : "bg-white border-slate-200 text-slate-700"
                    }`}
                  >
                    تخطي
                  </button>
                </div>
              </div>

              {/* منطقة السحب والعرض للـ 3 صفحات */}
              <motion.div
                key={currentSlide}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.18}
                onDragEnd={(_, info) => {
                  if (info.offset.x > 45) {
                    setCurrentSlide((prev) =>
                      prev < ONBOARDING_SLIDES.length - 1 ? prev + 1 : prev
                    );
                  } else if (info.offset.x < -45) {
                    setCurrentSlide((prev) => (prev > 0 ? prev - 1 : prev));
                  }
                }}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.32, ease: "easeOut" }}
                className="my-auto py-4 flex flex-col items-center text-center space-y-5 touch-pan-y"
              >
                <SlideIllustration
                  slideIndex={currentSlide}
                  isDarkMode={isDarkMode}
                />

                <div className="space-y-2.5 max-w-sm px-2">
                  <span className="inline-block px-3 py-1 rounded-full text-[11px] font-black bg-theme-primary/15 text-theme-primary border border-theme-primary/25">
                    {activeSlide.badge}
                  </span>
                  <h2 className="text-2xl font-black tracking-tight leading-snug">
                    {activeSlide.title}
                  </h2>
                  <p className="text-xs sm:text-sm opacity-70 font-medium leading-relaxed">
                    {activeSlide.desc}
                  </p>
                </div>
              </motion.div>

              {/* المؤشرات السفلية وأزرار التالي / الدخول */}
              <div className="space-y-4">
                <div className="flex items-center justify-center gap-2">
                  {ONBOARDING_SLIDES.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setCurrentSlide(idx)}
                      aria-label={`الشريحة ${idx + 1}`}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        idx === currentSlide
                          ? "w-7 bg-theme-primary"
                          : isDarkMode
                          ? "w-2 bg-white/20"
                          : "w-2 bg-slate-300"
                      }`}
                    />
                  ))}
                </div>

                {currentSlide < ONBOARDING_SLIDES.length - 1 ? (
                  <div className="flex items-center gap-2.5">
                    {currentSlide > 0 && (
                      <button
                        type="button"
                        onClick={() => setCurrentSlide((prev) => prev - 1)}
                        className={`w-12 h-12 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                          isDarkMode
                            ? "bg-[#0A0C10] border-white/15 text-white"
                            : "bg-white border-slate-200 text-slate-800"
                        }`}
                        aria-label="السابق"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setCurrentSlide((prev) => prev + 1)}
                      className={`flex-1 py-3.5 rounded-full font-black text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
                        isDarkMode
                          ? "bg-white text-black"
                          : "bg-slate-950 text-white"
                      }`}
                    >
                      <span>التالي</span>
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewAccount(false);
                        setMobileView("auth");
                      }}
                      className={`w-full py-3.5 rounded-full font-black text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
                        isDarkMode
                          ? "bg-white text-black"
                          : "bg-slate-950 text-white"
                      }`}
                    >
                      <span>تسجيل الدخول إلى حسابك</span>
                      <ArrowLeft className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsNewAccount(true);
                        setMobileView("auth");
                      }}
                      className={`w-full py-3 rounded-full font-black text-xs border cursor-pointer ${
                        isDarkMode
                          ? "bg-[#0A0C10] border-white/15 text-white"
                          : "bg-white border-slate-200 text-slate-900"
                      }`}
                    >
                      إنشاء حساب شركة جديد
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          ) : (
            /* المرحلة الثانية: شاشة تسجيل الدخول / إنشاء الحساب على الهاتف */
            <motion.div
              key="mobile-auth"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="relative z-10 flex-1 flex flex-col justify-between px-5 pt-6 pb-8"
            >
              <div className="flex items-center justify-between">
                {!isCompanyAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentSlide(0);
                      setMobileView("onboarding");
                    }}
                    className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                      isDarkMode
                        ? "bg-[#0A0C10] border-white/12 text-zinc-300"
                        : "bg-white border-slate-200 text-slate-700"
                    }`}
                    aria-label="العودة للشرائح"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <div className="w-9 h-9" />
                )}

                <span className="text-xs font-black opacity-80">
                  {isCompanyAuthenticated
                    ? "بوابة الموظفين"
                    : isNewAccount
                    ? "حساب جديد"
                    : "تسجيل الدخول"}
                </span>

                <button
                  type="button"
                  onClick={handleToggleDarkMode}
                  className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                    isDarkMode
                      ? "bg-[#0A0C10] border-white/12 text-amber-400"
                      : "bg-white border-slate-200 text-slate-700"
                  }`}
                  aria-label="تبديل الوضع"
                >
                  {isDarkMode ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>
              </div>

              <div className="my-auto py-5 space-y-5 w-full max-w-md mx-auto">
                <div className="flex flex-col items-center text-center space-y-2">
                  <div className="relative">
                    <div className="absolute inset-0 rounded-full bg-theme-primary/35 blur-xl scale-125 pointer-events-none" />
                    <div
                      className={`relative w-16 h-16 rounded-3xl flex items-center justify-center p-2.5 ${
                        isDarkMode
                          ? "bg-[#000000]"
                          : "bg-white border border-slate-200/80 shadow-md"
                      }`}
                    >
                      <img
                        src={
                          isDarkMode
                            ? "/logos/mark-dark.png"
                            : "/logos/mark-light.png"
                        }
                        alt="AQSATAK"
                        className={`w-full h-full object-contain ${
                          isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                        }`}
                      />
                    </div>
                  </div>

                  <h1 className="text-2xl font-black tracking-tight pt-1">
                    {isCompanyAuthenticated
                      ? "تأكيد هوية المستخدم"
                      : isNewAccount
                      ? "إنشاء حساب شركة"
                      : "مرحباً بعودتك!"}
                  </h1>
                  <p className="text-xs opacity-65 font-bold">
                    {isCompanyAuthenticated
                      ? "اختر حسابك وأدخل الرمز السرّي للمتابعة"
                      : isNewAccount
                      ? "سجّل بيانات مكتبك للبدء بإدارة الأقساط"
                      : "سجّل الدخول للوصول إلى لوحة تحكم مكتبك"}
                  </p>
                </div>

                {renderAuthForms()}
              </div>

              <div className="text-center text-[11px] opacity-60 font-bold flex items-center justify-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-theme-primary" />
                <span>اتصال سحابي مشفّر ومؤمّن — AQSATAK</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ===================================================================== */}
      {/* 🖥️ 2. واجهة الشاشات الكبيرة والكمبيوتر (حجم كامل ومنسق بالكامل)       */}
      {/* ===================================================================== */}
      <div className="hidden lg:grid lg:grid-cols-12 min-h-screen w-full relative z-10">
        {/* القسم الأيمن: نموذج تسجيل الدخول بملء الارتفاع */}
        <div
          className={`lg:col-span-5 xl:col-span-5 flex flex-col justify-between p-8 xl:p-12 border-l ${
            isDarkMode
              ? "bg-[#000000] border-white/10"
              : "bg-white border-slate-200/80"
          }`}
        >
          <div className="flex items-center justify-between w-full max-w-md mx-auto">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center p-1.5 ${
                  isDarkMode
                    ? "bg-[#000000]"
                    : "bg-slate-50 border border-slate-200/80"
                }`}
              >
                <img
                  src={
                    isDarkMode
                      ? "/logos/mark-dark.png"
                      : "/logos/mark-light.png"
                  }
                  alt="AQSATAK"
                  className={`w-full h-full object-contain ${
                    isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                  }`}
                />
              </div>
              <div className="h-6 overflow-hidden flex items-center">
                <img
                  src={
                    isDarkMode
                      ? "/logos/wordmark-dark.png"
                      : "/logos/wordmark-light.png"
                  }
                  alt="AQSATAK Wordmark"
                  className={`h-24 w-auto object-contain ${
                    isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                  }`}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleDarkMode}
              title={isDarkMode ? "الوضع النهاري" : "الوضع الأسود الداكن"}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                isDarkMode
                  ? "bg-[#0A0C10] border-white/12 text-amber-400 hover:bg-white/5"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {isDarkMode ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="w-full max-w-md mx-auto my-auto py-8 space-y-6">
            <div className="space-y-2 text-right">
              <h1 className="text-3xl font-black tracking-tight">
                {isCompanyAuthenticated
                  ? "تأكيد هوية المستخدم"
                  : isNewAccount
                  ? "إنشاء حساب شركة جديد"
                  : "مرحباً بك في أقساطك"}
              </h1>
              <p className="text-sm opacity-65 font-medium leading-relaxed">
                {isCompanyAuthenticated
                  ? "اختر حسابك من القائمة وأدخل رمز الأمان السري للمتابعة"
                  : isNewAccount
                  ? "سجّل بيانات شركتك للبدء بإدارة الأقساط والمبيعات باحترافية"
                  : "سجّل الدخول للوصول إلى لوحة التحكم، العقود، والخزينة"}
              </p>
            </div>

            {renderAuthForms()}
          </div>

          <div
            className={`w-full max-w-md mx-auto pt-4 border-t flex items-center justify-between text-[11px] opacity-65 font-bold ${
              isDarkMode ? "border-white/10" : "border-slate-200/80"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-theme-primary" />
              <span>اتصال مشفّر ومؤمّن سحابياً</span>
            </span>
            <span dir="ltr" className="font-mono text-[10px]">
              AQSATAK PRO
            </span>
          </div>
        </div>

        {/* القسم الأيسر: عرض تفاعلي كامل للشرائح الثلاث ومزايا المنظومة */}
        <div
          className={`lg:col-span-7 xl:col-span-7 relative overflow-hidden flex flex-col justify-between p-12 xl:p-16 ${
            isDarkMode ? "bg-[#000000]" : "bg-[#F4F6FA]"
          }`}
        >
          <div
            className="absolute inset-0 pointer-events-none opacity-[0.05]"
            style={{
              backgroundImage: `radial-gradient(${
                isDarkMode ? "#ffffff" : "#000000"
              } 1px, transparent 1px)`,
              backgroundSize: "26px 26px",
            }}
          />

          <div className="absolute -top-28 -left-28 w-[500px] h-[500px] bg-theme-primary/20 rounded-full blur-[150px] pointer-events-none" />
          <div className="absolute -bottom-32 -right-24 w-[450px] h-[450px] bg-theme-primary/15 rounded-full blur-[140px] pointer-events-none" />

          <div className="relative z-10 flex items-center justify-between">
            <div
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-black border ${
                isDarkMode
                  ? "bg-white/[0.04] border-white/10 text-white/90"
                  : "bg-white border-slate-200/80 text-slate-700 shadow-xs"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-theme-primary" />
              <span>الجيل الجديد لإدارة مبيعات التقسيط والمخزون</span>
            </div>

            <div className="flex items-center gap-2 text-xs font-bold opacity-75">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>جميع الأنظمة تعمل بكفاءة</span>
            </div>
          </div>

          <div className="relative z-10 my-auto max-w-2xl mx-auto w-full space-y-8">
            <div className="text-center space-y-3">
              <span className="inline-block px-3.5 py-1 rounded-full text-xs font-black bg-theme-primary/15 text-theme-primary border border-theme-primary/25">
                {activeSlide.badge}
              </span>
              <h2 className="text-3xl xl:text-4xl font-black tracking-tight leading-tight">
                {activeSlide.title}
              </h2>
              <p className="text-sm xl:text-base opacity-70 font-medium max-w-xl mx-auto leading-relaxed">
                {activeSlide.desc}
              </p>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={currentSlide}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -14 }}
                transition={{ duration: 0.3 }}
              >
                <SlideIllustration
                  slideIndex={currentSlide}
                  isDarkMode={isDarkMode}
                />
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center justify-center gap-4 pt-2">
              <button
                type="button"
                onClick={() =>
                  setCurrentSlide((prev) =>
                    prev === 0 ? ONBOARDING_SLIDES.length - 1 : prev - 1
                  )
                }
                className={`w-11 h-11 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                  isDarkMode
                    ? "bg-[#0A0C10] border-white/12 hover:bg-white/10 text-white"
                    : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800 shadow-xs"
                }`}
                aria-label="الشريحة السابقة"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2">
                {ONBOARDING_SLIDES.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setCurrentSlide(idx)}
                    className={`h-2.5 rounded-full transition-all cursor-pointer ${
                      idx === currentSlide
                        ? "w-9 bg-theme-primary"
                        : isDarkMode
                        ? "w-2.5 bg-white/20 hover:bg-white/40"
                        : "w-2.5 bg-slate-300 hover:bg-slate-400"
                    }`}
                    aria-label={`الانتقال إلى ${s.title}`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setCurrentSlide(
                    (prev) => (prev + 1) % ONBOARDING_SLIDES.length
                  )
                }
                className={`w-11 h-11 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                  isDarkMode
                    ? "bg-[#0A0C10] border-white/12 hover:bg-white/10 text-white"
                    : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800 shadow-xs"
                }`}
                aria-label="الشريحة التالية"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="relative z-10 grid grid-cols-3 gap-3 max-w-2xl mx-auto w-full">
            {ONBOARDING_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setCurrentSlide(idx)}
                className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer ${
                  currentSlide === idx
                    ? isDarkMode
                      ? "bg-white/[0.06] border-theme-primary/50"
                      : "bg-white border-theme-primary/50 shadow-sm"
                    : isDarkMode
                    ? "bg-[#06070A] border-white/10 opacity-65 hover:opacity-100"
                    : "bg-white/60 border-slate-200/70 opacity-70 hover:opacity-100"
                }`}
              >
                <span className="text-[10px] font-black text-theme-primary block">
                  0{idx + 1}
                </span>
                <span className="text-xs font-black mt-0.5 block truncate">
                  {slide.title}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}