"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  getPublicStatementByToken,
  PublicStatementContractItem,
  PublicStatementData,
} from "@/services/firestore";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar,
  Package,
  MessageSquare,
  Receipt,
  ShieldCheck,
  Layers,
  ListChecks,
  ChevronLeft,
  Search,
  X,
  ArrowRight,
  Wallet,
  Smartphone,
} from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const formatAmount = (value?: number) =>
  Math.round(Number(value) || 0).toLocaleString("en-US");

const normalizeWhatsAppPhone = (phone?: string) => {
  const raw = phone || "";
  const candidates = raw
    .split(/[-–—,/،\n|]+/)
    .map((part) => part.replace(/[^0-9]/g, ""));
  let cleanPhone =
    candidates.find((digits) => digits.length >= 10 && digits.length <= 15) || "";

  if (!cleanPhone) {
    const joined = raw.replace(/[^0-9]/g, "");
    if (joined.length >= 10 && joined.length <= 15) {
      cleanPhone = joined;
    }
  }

  if (cleanPhone.startsWith("00")) {
    cleanPhone = cleanPhone.slice(2);
  } else if (cleanPhone.startsWith("0")) {
    cleanPhone = "964" + cleanPhone.slice(1);
  }
  return cleanPhone;
};

const getSafeLogoUrl = (url?: string) => {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" ? parsed.toString() : "";
    } catch {
      return "";
    }
  }
  return "";
};

const getLocalTodayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
};

function StatementContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("k") || "";

  const [statement, setStatement] = useState<PublicStatementData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [selectedContractIdx, setSelectedContractIdx] = useState<"all" | number>("all");
  const [contractFilter, setContractFilter] = useState<"all" | "active" | "overdue" | "completed">("all");
  const [contractSearch, setContractSearch] = useState("");
  const [detailTab, setDetailTab] = useState<"schedule" | "payments">("schedule");
  const [overviewTab, setOverviewTab] = useState<"contracts" | "payments">("contracts");

  // حالات التثبيت على الشاشة الرئيسية
  const [isStandalone, setIsStandalone] = useState(true);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  // تحميل كشف الحساب مع معالجة الأخطاء ومنع التحديث بعد مغادرة الصفحة
  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setNotFound(false);
      setStatement(null);

      if (!token) {
        if (!cancelled) {
          setNotFound(true);
          setLoading(false);
        }
        return;
      }

      try {
        const data = await getPublicStatementByToken(token);
        if (cancelled) return;

        if (!data) {
          setNotFound(true);
        } else {
          setStatement(data);
          const contractsList = data.contracts || [];
          setSelectedContractIdx(contractsList.length > 1 ? "all" : 0);
        }
      } catch (err) {
        console.error("خطأ قراءة كشف الحساب:", err);
        if (!cancelled) {
          setNotFound(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // فحص وضع التثبيت والاستماع لحدث beforeinstallprompt مرة واحدة عند فتح الصفحة
  useEffect(() => {
    if (typeof window === "undefined") return;

    const standaloneMode =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsStandalone(standaloneMode);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  // ضبط Manifest وعنوان الآيفون وحفظ الرمز فقط بعد نجاح تحميل كشف حساب صالح
  useEffect(() => {
    if (!token || !statement || typeof window === "undefined") return;

    try {
      localStorage.setItem("aqsatak_customer_statement_token", token);
    } catch {}

    const safeCustomerName = (statement.customerName || "").trim();
    const pageTitle = safeCustomerName
      ? `كشف حساب - ${safeCustomerName}`
      : "كشف حساب الأقساط";

    document.title = pageTitle;

    // تحديث عنوان تطبيق الويب الخاص بمتصفح Safari في الآيفون حتى لا يأخذ اسم "أقساطك" العام
    let appleTitleMeta = document.querySelector(
      'meta[name="apple-mobile-web-app-title"]'
    ) as HTMLMetaElement | null;
    if (!appleTitleMeta) {
      appleTitleMeta = document.createElement("meta");
      appleTitleMeta.name = "apple-mobile-web-app-title";
      document.head.appendChild(appleTitleMeta);
    }
    appleTitleMeta.content = pageTitle;

    const manifestHref = `/api/statement-manifest?k=${encodeURIComponent(token)}${
      safeCustomerName
        ? `&name=${encodeURIComponent(safeCustomerName.slice(0, 80))}`
        : ""
    }`;

    // إزالة وسم manifest القديم وإعادة إنشائه ليجبر Safari على قراءة الرابط والاسم المحدّثين
    const existingManifest = document.querySelector('link[rel="manifest"]');
    if (existingManifest) {
      existingManifest.remove();
    }
    const manifestLink = document.createElement("link");
    manifestLink.rel = "manifest";
    manifestLink.href = manifestHref;
    document.head.appendChild(manifestLink);
  }, [token, statement]);

  const handleInstallToHomeScreen = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowInstallHelp((prev) => !prev);
  };

  const contractsList: PublicStatementContractItem[] = useMemo(() => {
    if (!statement) return [];
    if (statement.contracts && statement.contracts.length > 0) {
      return statement.contracts;
    }
    const remainingDue = Number(statement.remainingDue) || 0;
    const monthlyInstallment = Number(statement.monthlyInstallment) || 0;
    return [
      {
        installmentId: statement.installmentId,
        productName: statement.productName || "",
        productPrice: Number(statement.productPrice) || 0,
        downPayment: Number(statement.downPayment) || 0,
        totalContractAmount: Number(statement.totalContractAmount) || 0,
        totalPaid: Number(statement.totalPaid) || 0,
        remainingDue,
        monthlyInstallment,
        nextDueAmount:
          statement.totalNextDueInstallment ??
          (remainingDue > 0
            ? Math.min(monthlyInstallment || remainingDue, remainingDue)
            : 0),
        months: statement.months,
        paymentPeriod: statement.paymentPeriod,
        startDate: statement.startDate,
        nextDueDate: statement.nextDueDate,
        paidMonths: statement.paidMonths || [],
        schedule: statement.schedule || [],
        payments: statement.payments || [],
      },
    ];
  }, [statement]);

  const todayStr = getLocalTodayStr();

  const filteredContractsWithIndex = useMemo(() => {
    const query = contractSearch.trim().toLowerCase();
    return contractsList
      .map((contract, originalIndex) => ({ contract, originalIndex }))
      .filter(({ contract }) => {
        const isDone = (Number(contract.remainingDue) || 0) <= 0;
        const isOverdue =
          !isDone && Boolean(contract.nextDueDate) && contract.nextDueDate < todayStr;

        if (contractFilter === "completed" && !isDone) return false;
        if (contractFilter === "active" && isDone) return false;
        if (contractFilter === "overdue" && !isOverdue) return false;

        if (
          query &&
          !(contract.productName || "").toLowerCase().includes(query)
        ) {
          return false;
        }
        return true;
      });
  }, [contractsList, contractFilter, contractSearch, todayStr]);

  if (loading) {
    return (
      <div
        dir="rtl"
        className="min-h-screen w-full bg-background flex flex-col items-center justify-center p-6 text-center font-sans"
      >
        <div className="w-10 h-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin mb-3" />
        <p className="text-xs font-bold text-muted-foreground">
          جاري تحميل كشف الحساب...
        </p>
      </div>
    );
  }

  if (notFound || !statement) {
    return (
      <div
        dir="rtl"
        className="min-h-screen w-full bg-background flex items-center justify-center p-4 font-sans"
      >
        <div className="max-w-sm w-full bg-card border border-border rounded-3xl p-6 text-center space-y-3 shadow-xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-black text-foreground">
            الرابط غير صالح أو منتهي
          </h2>
          <p className="text-xs text-muted-foreground font-medium leading-relaxed">
            تعذر العثور على كشف الحساب المطلوب. يرجى مسح رمز QR الصحيح أو التواصل مع الجهة المانحة للعقد.
          </p>
        </div>
      </div>
    );
  }

  const allPayments = statement.payments || [];
  const isMultiFile = contractsList.length > 1;
  const activeContract =
    selectedContractIdx === "all"
      ? null
      : contractsList[selectedContractIdx] || contractsList[0];

  const displayTotalAmount = Number(
    activeContract ? activeContract.totalContractAmount : statement.totalContractAmount
  ) || 0;
  const displayTotalPaid = Number(
    activeContract ? activeContract.totalPaid : statement.totalPaid
  ) || 0;
  const displayRemainingDue = Number(
    activeContract ? activeContract.remainingDue : statement.remainingDue
  ) || 0;
  const displayNextDueDate = activeContract
    ? activeContract.nextDueDate
    : statement.nextDueDate;
  const displayNextDueAmount = Number(
    activeContract
      ? activeContract.nextDueAmount
      : statement.totalNextDueInstallment ?? statement.monthlyInstallment
  ) || 0;

  const isCompleted = displayRemainingDue <= 0;
  const isOverdue =
    !isCompleted && Boolean(displayNextDueDate) && displayNextDueDate < todayStr;

  const progressPercent =
    displayTotalAmount > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((displayTotalPaid / displayTotalAmount) * 100))
        )
      : 100;

  const getPeriodLabel = (period?: string) => {
    if (period === "daily") return "يومي";
    if (period === "weekly") return "أسبوعي";
    return "شهري";
  };

  const getPeriodUnit = (period?: string) => {
    if (period === "daily") return "يوم";
    if (period === "weekly") return "أسبوع";
    return "شهر";
  };

  const activePayments = activeContract
    ? activeContract.payments || []
    : allPayments;
  const activeSchedule = activeContract ? activeContract.schedule || [] : [];

  const cleanSupportPhone = normalizeWhatsAppPhone(statement.companyPhone);
  const safeLogoUrl = getSafeLogoUrl(statement.companyLogoUrl);

  const handleWhatsAppSupport = () => {
    if (!cleanSupportPhone) return;
    const subject = activeContract
      ? `عقد (${activeContract.productName || ""})`
      : `ملفي الكامل (${contractsList.length} أقساط)`;
    const text = `مرحباً ${statement.companyName}، أنا الزبون (${statement.customerName}) بخصوص ${subject}.`;
    window.open(
      `https://wa.me/${cleanSupportPhone}?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const completedContractsCount = contractsList.filter(
    (c) => (Number(c.remainingDue) || 0) <= 0
  ).length;
  const activeContractsCount = contractsList.length - completedContractsCount;

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full bg-background text-foreground overflow-y-auto py-5 px-3.5 sm:px-6 font-sans"
    >
      <div className="max-w-2xl mx-auto space-y-4 pb-12">
        {/* 1. ترويسة المحل / الشركة */}
        <div className="bg-card border border-border rounded-3xl p-4 sm:p-5 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {safeLogoUrl ? (
              <img
                src={safeLogoUrl}
                alt={statement.companyName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-2xl object-cover border border-border shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-theme-gradient text-white flex items-center justify-center font-black text-lg shrink-0">
                {(statement.companyName || "أ").charAt(0)}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-black text-foreground truncate">
                {statement.companyName || "أقساطك"}
              </h1>
              {statement.companyAddress && (
                <p className="text-[11px] text-muted-foreground font-medium truncate">
                  {statement.companyAddress}
                </p>
              )}
            </div>
          </div>

          <span
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black border ${
              isCompleted
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
                : isOverdue
                ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25"
                : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
            }`}
          >
            {isCompleted ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>مكتمل التسديد</span>
              </>
            ) : isOverdue ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>قسط مستحق</span>
              </>
            ) : (
              <>
                <Clock className="w-3.5 h-3.5" />
                <span>حساب نشط</span>
              </>
            )}
          </span>
        </div>

        {/* شريط تثبيت كشف الحساب على الشاشة الرئيسية (يختفي تلقائياً بعد التثبيت) */}
        {!isStandalone && (
          <div className="bg-card border border-primary/25 rounded-2xl p-3 shadow-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-primary/10 text-theme-primary flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="block text-xs font-black text-foreground truncate">
                    احفظ كشف حسابك على الشاشة الرئيسية
                  </span>
                  <span className="block text-[10px] text-muted-foreground font-medium truncate">
                    للدخول المباشر ومتابعة أقساطك بضغطة واحدة
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleInstallToHomeScreen}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-theme-gradient text-white text-[11px] font-black shadow-xs cursor-pointer"
              >
                {deferredPrompt ? "تثبيت الآن" : "طريقة الحفظ"}
              </button>
            </div>

            {showInstallHelp && !deferredPrompt && (
              <div className="p-2.5 rounded-xl bg-secondary/60 border border-border text-[11px] font-bold text-foreground space-y-1">
                <p>• <strong>آيفون (Safari):</strong> اضغط زر المشاركة (⬆️) بالأسفل ثم اختر <strong>إضافة إلى الصفحة الرئيسية</strong>.</p>
                <p>• <strong>أندرويد (Chrome):</strong> اضغط القائمة (⋮) بالأعلى ثم اختر <strong>الإضافة إلى الشاشة الرئيسية</strong>.</p>
              </div>
            )}
          </div>
        )}

        {/* 2. شريط التنقل السريع للعميل بين الملف الشامل وأي قسط */}
        {isMultiFile && (
          <div className="bg-card border border-border rounded-3xl p-3 shadow-sm space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-black text-muted-foreground flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-theme-primary" />
                <span>التنقل السريع بين أقساطك ({contractsList.length}):</span>
              </span>
              {selectedContractIdx !== "all" && (
                <button
                  type="button"
                  onClick={() => setSelectedContractIdx("all")}
                  className="text-[11px] font-black text-theme-primary inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <ArrowRight className="w-3 h-3" />
                  <span>رجوع لكل الأقساط</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedContractIdx("all")}
                className={`px-3.5 py-2 rounded-2xl text-xs font-black shrink-0 transition-all border cursor-pointer ${
                  selectedContractIdx === "all"
                    ? "bg-theme-gradient text-white border-transparent shadow-sm"
                    : "bg-secondary/60 text-foreground border-border hover:bg-secondary"
                }`}
              >
                الملف الكامل ({contractsList.length})
              </button>

              {contractsList.map((c, idx) => {
                const isSelected = selectedContractIdx === idx;
                const cDone = (Number(c.remainingDue) || 0) <= 0;
                const cOverdue =
                  !cDone && Boolean(c.nextDueDate) && c.nextDueDate < todayStr;

                return (
                  <button
                    key={c.installmentId || idx}
                    type="button"
                    onClick={() => {
                      setSelectedContractIdx(idx);
                      setDetailTab("schedule");
                    }}
                    className={`px-3.5 py-2 rounded-2xl text-xs font-black shrink-0 inline-flex items-center gap-1.5 transition-all border cursor-pointer ${
                      isSelected
                        ? "bg-theme-gradient text-white border-transparent shadow-sm"
                        : "bg-secondary/60 text-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isSelected
                          ? "bg-white"
                          : cDone
                          ? "bg-emerald-500"
                          : cOverdue
                          ? "bg-rose-500"
                          : "bg-amber-500"
                      }`}
                    />
                    <span>
                      {idx + 1}. {c.productName}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. بطاقة الملخص المالي الرئيسي */}
        <div className="bg-card border border-border rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-3.5">
            <div>
              <span className="text-[10px] font-bold text-muted-foreground">
                {selectedContractIdx === "all"
                  ? "ملخص الحساب الكامل للزبون"
                  : `تفاصيل القسط رقم #${(selectedContractIdx as number) + 1}`}
              </span>
              <h2 className="text-base sm:text-lg font-black text-foreground">
                {statement.customerName}
              </h2>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-primary/10 text-theme-primary text-xs font-extrabold border border-primary/20">
              {selectedContractIdx === "all" ? (
                <>
                  <Layers className="w-3.5 h-3.5" />
                  <span>
                    {contractsList.length} أقساط ({activeContractsCount} نشط)
                  </span>
                </>
              ) : (
                <>
                  <Package className="w-3.5 h-3.5" />
                  <span>{activeContract?.productName}</span>
                </>
              )}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-muted-foreground">نسبة التسديد الكلية</span>
              <span className="text-theme-primary">{progressPercent}%</span>
            </div>
            <div className="w-full h-2.5 bg-secondary rounded-full overflow-hidden">
              <div
                style={{ width: `${progressPercent}%` }}
                className="h-full bg-theme-gradient rounded-full transition-all duration-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="p-3 rounded-2xl bg-secondary/45 border border-border/60 text-center space-y-0.5">
              <span className="block text-[10px] font-bold text-muted-foreground">
                المبلغ الكلي
              </span>
              <span
                className="block text-xs sm:text-sm font-black text-foreground font-mono"
                dir="ltr"
              >
                {formatAmount(displayTotalAmount)}
              </span>
              <span className="block text-[9px] text-muted-foreground font-bold">
                د.ع
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-center space-y-0.5">
              <span className="block text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                الواصل (المسدد)
              </span>
              <span
                className="block text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400 font-mono"
                dir="ltr"
              >
                {formatAmount(displayTotalPaid)}
              </span>
              <span className="block text-[9px] text-emerald-600/80 font-bold">
                د.ع
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-center space-y-0.5">
              <span className="block text-[10px] font-bold text-rose-700 dark:text-rose-400">
                المتبقي
              </span>
              <span
                className="block text-xs sm:text-sm font-black text-rose-600 dark:text-rose-400 font-mono"
                dir="ltr"
              >
                {formatAmount(displayRemainingDue)}
              </span>
              <span className="block text-[9px] text-rose-600/80 font-bold">
                د.ع
              </span>
            </div>
          </div>

          {activeContract && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center text-[11px]">
              <div className="p-2.5 rounded-xl bg-secondary/35 border border-border/50">
                <span className="text-muted-foreground block text-[10px]">
                  سعر المنتج
                </span>
                <span className="font-black text-foreground font-mono" dir="ltr">
                  {formatAmount(activeContract.productPrice)} د.ع
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-secondary/35 border border-border/50">
                <span className="text-muted-foreground block text-[10px]">
                  المقدمة
                </span>
                <span className="font-black text-foreground font-mono" dir="ltr">
                  {formatAmount(activeContract.downPayment)} د.ع
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-secondary/35 border border-border/50">
                <span className="text-muted-foreground block text-[10px]">
                  نظام القسط
                </span>
                <span className="font-black text-foreground">
                  {getPeriodLabel(activeContract.paymentPeriod)} ({activeContract.months}{" "}
                  {getPeriodUnit(activeContract.paymentPeriod)})
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-secondary/35 border border-border/50">
                <span className="text-muted-foreground block text-[10px]">
                  تاريخ البدء
                </span>
                <span className="font-black text-foreground font-mono" dir="ltr">
                  {activeContract.startDate || "-"}
                </span>
              </div>
            </div>
          )}

          {!isCompleted && (
            <div
              className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 ${
                isOverdue
                  ? "bg-rose-500/10 border-rose-500/25"
                  : "bg-secondary/50 border-border/70"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isOverdue
                      ? "bg-rose-500/15 text-rose-600"
                      : "bg-primary/10 text-theme-primary"
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-muted-foreground">
                    {selectedContractIdx === "all"
                      ? isOverdue
                        ? "أقرب استحقاق متأخر"
                        : "أقرب موعد استحقاق"
                      : `${
                          isOverdue ? "موعد القسط المستحق" : "موعد الدفعة القادمة"
                        } (قسط ${getPeriodLabel(activeContract?.paymentPeriod)})`}
                  </span>
                  <span
                    className="block text-xs sm:text-sm font-black text-foreground font-mono"
                    dir="ltr"
                  >
                    {displayNextDueDate || "غير محدد"}
                  </span>
                </div>
              </div>

              <div className="text-left">
                <span className="block text-[10px] font-bold text-muted-foreground">
                  {selectedContractIdx === "all"
                    ? "مجموع الأقساط القادمة"
                    : "قيمة القسط"}
                </span>
                <span
                  className="block text-xs sm:text-sm font-black text-theme-primary font-mono"
                  dir="ltr"
                >
                  {formatAmount(displayNextDueAmount)} د.ع
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 4. عرض جميع الأقساط والمنتجات */}
        {selectedContractIdx === "all" ? (
          <div className="space-y-4">
            {isMultiFile && (
              <div className="grid grid-cols-2 gap-1.5 bg-card p-1.5 rounded-2xl border border-border shadow-sm">
                <button
                  type="button"
                  onClick={() => setOverviewTab("contracts")}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    overviewTab === "contracts"
                      ? "bg-theme-gradient text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Package className="w-4 h-4 shrink-0" />
                  <span>الأقساط والمنتجات ({contractsList.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setOverviewTab("payments")}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    overviewTab === "payments"
                      ? "bg-theme-gradient text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Receipt className="w-4 h-4 shrink-0" />
                  <span>كل الدفعات المسددة ({allPayments.length})</span>
                </button>
              </div>
            )}

            {overviewTab === "contracts" && isMultiFile ? (
              <div className="bg-card border border-border rounded-3xl p-4 sm:p-5 shadow-sm space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-theme-primary" />
                    <h3 className="text-xs sm:text-sm font-black text-foreground">
                      الأقساط المسجلة باسمك ({filteredContractsWithIndex.length} من{" "}
                      {contractsList.length})
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 bg-secondary/60 p-1 rounded-xl border border-border text-[11px]">
                    {[
                      { id: "all", label: "الكل" },
                      { id: "active", label: "النشطة" },
                      { id: "overdue", label: "المتأخرة" },
                      { id: "completed", label: "المكتملة" },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setContractFilter(
                            f.id as "all" | "active" | "overdue" | "completed"
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg font-black transition-all cursor-pointer ${
                          contractFilter === f.id
                            ? "bg-theme-gradient text-white shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {contractsList.length > 4 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={contractSearch}
                      onChange={(e) => setContractSearch(e.target.value)}
                      placeholder="ابحث باسم المنتج أو السلعة..."
                      className="w-full pr-9 pl-8 py-2 rounded-xl border border-border bg-secondary/40 text-xs font-bold text-foreground focus:border-primary outline-none"
                    />
                    {contractSearch && (
                      <button
                        type="button"
                        onClick={() => setContractSearch("")}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {filteredContractsWithIndex.length === 0 ? (
                  <p className="text-center text-xs text-muted-foreground py-6 font-bold">
                    لا توجد أقساط مطابقة للتصفية الحالية.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredContractsWithIndex.map(({ contract, originalIndex }) => {
                      const cTotal = Number(contract.totalContractAmount) || 0;
                      const cPaid = Number(contract.totalPaid) || 0;
                      const cRemaining = Number(contract.remainingDue) || 0;
                      const cDone = cRemaining <= 0;
                      const cOverdue =
                        !cDone &&
                        Boolean(contract.nextDueDate) &&
                        contract.nextDueDate < todayStr;
                      const cProgress =
                        cTotal > 0
                          ? Math.min(100, Math.max(0, Math.round((cPaid / cTotal) * 100)))
                          : 100;
                      const cSchedule = contract.schedule || [];
                      const paidInstallmentsCount = cSchedule.filter(
                        (s) => s.isPaid
                      ).length;

                      return (
                        <div
                          key={contract.installmentId || originalIndex}
                          onClick={() => {
                            setSelectedContractIdx(originalIndex);
                            setDetailTab("schedule");
                          }}
                          className="p-4 rounded-2xl bg-secondary/35 hover:bg-secondary/65 border border-border/80 hover:border-primary/40 transition-all space-y-3 cursor-pointer group"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded-lg bg-primary/10 text-theme-primary text-[10px] font-black">
                                  قسط {getPeriodLabel(contract.paymentPeriod)}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                                    cDone
                                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                      : cOverdue
                                      ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                      : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                  }`}
                                >
                                  {cDone
                                    ? "مكتمل التسديد ✓"
                                    : cOverdue
                                    ? "مستحق الدفع"
                                    : "مستمر"}
                                </span>
                              </div>
                              <h4 className="font-black text-sm text-foreground truncate">
                                {originalIndex + 1}. {contract.productName}
                              </h4>
                            </div>

                            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-card border border-border text-[11px] font-black text-theme-primary shrink-0 group-hover:bg-primary group-hover:text-white transition-colors">
                              <span>الجدول والتفاصيل</span>
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                            <div className="bg-card/90 p-2 rounded-xl border border-border/60">
                              <span className="text-muted-foreground block text-[10px] font-bold">
                                الكلي
                              </span>
                              <span
                                className="font-black text-foreground font-mono"
                                dir="ltr"
                              >
                                {formatAmount(cTotal)} د.ع
                              </span>
                            </div>

                            <div className="bg-emerald-500/10 p-2 rounded-xl border border-emerald-500/20">
                              <span className="text-emerald-700 dark:text-emerald-400 block text-[10px] font-bold">
                                الواصل منه ({cProgress}%)
                              </span>
                              <span
                                className="font-black text-emerald-600 dark:text-emerald-400 font-mono"
                                dir="ltr"
                              >
                                {formatAmount(cPaid)} د.ع
                              </span>
                            </div>

                            <div className="bg-rose-500/10 p-2 rounded-xl border border-rose-500/20">
                              <span className="text-rose-700 dark:text-rose-400 block text-[10px] font-bold">
                                الباقي
                              </span>
                              <span
                                className="font-black text-rose-600 dark:text-rose-400 font-mono"
                                dir="ltr"
                              >
                                {formatAmount(cRemaining)} د.ع
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground font-bold pt-0.5">
                            <span>
                              القسط:{" "}
                              <strong className="text-foreground font-mono" dir="ltr">
                                {formatAmount(contract.monthlyInstallment)} د.ع
                              </strong>
                            </span>

                            {cSchedule.length > 0 && (
                              <span>
                                المسدد:{" "}
                                <strong className="text-foreground">
                                  {paidInstallmentsCount} من {cSchedule.length}
                                </strong>
                              </span>
                            )}

                            {!cDone && contract.nextDueDate && (
                              <span>
                                القادم:{" "}
                                <strong
                                  className={`font-mono ${
                                    cOverdue ? "text-rose-600" : "text-foreground"
                                  }`}
                                  dir="ltr"
                                >
                                  {contract.nextDueDate}
                                </strong>
                              </span>
                            )}
                          </div>

                          <div className="w-full h-1.5 bg-secondary rounded-full overflow-hidden">
                            <div
                              style={{ width: `${cProgress}%` }}
                              className="h-full bg-theme-gradient rounded-full"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-card border border-border rounded-3xl p-4 sm:p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-theme-primary" />
                    <h3 className="text-xs sm:text-sm font-black text-foreground">
                      سجل الدفعات المسددة ({allPayments.length})
                    </h3>
                  </div>
                  <span className="text-[10px] font-bold text-muted-foreground">
                    محدّث تلقائياً
                  </span>
                </div>

                {allPayments.length === 0 ? (
                  <p className="text-center text-xs text-muted-foreground py-6 font-medium">
                    لا توجد دفعات مسجلة حتى الآن
                  </p>
                ) : (
                  <div className="space-y-2">
                    {allPayments.map((pay, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-2xl bg-secondary/35 border border-border/50 flex items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <span className="block text-xs font-extrabold text-foreground truncate">
                            {pay.isPenalty
                              ? "غرامة تأخير"
                              : pay.targetMonth
                              ? `دفعة عن: ${pay.targetMonth}`
                              : "دفعة قسط"}
                            {pay.productName ? ` • (${pay.productName})` : ""}
                          </span>
                          <span className="block text-[10px] text-muted-foreground font-mono">
                            {pay.paidAt ? pay.paidAt.split("T")[0] : ""}
                            {pay.notes ? ` • ${pay.notes}` : ""}
                          </span>
                        </div>

                        <span
                          className={`text-xs sm:text-sm font-black font-mono shrink-0 ${
                            pay.isPenalty
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                          dir="ltr"
                        >
                          {pay.isPenalty ? "+" : ""}
                          {formatAmount(pay.amount)} د.ع
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* 5. وضع القسط المحدد */
          <div className="bg-card border border-border rounded-3xl p-4 sm:p-5 shadow-sm space-y-3.5">
            {activeSchedule.length > 0 ? (
              <div className="grid grid-cols-2 gap-1.5 bg-secondary/60 p-1 rounded-2xl border border-border">
                <button
                  type="button"
                  onClick={() => setDetailTab("schedule")}
                  className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    detailTab === "schedule"
                      ? "bg-theme-gradient text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ListChecks className="w-4 h-4 shrink-0" />
                  <span>جدول الأقساط ({activeSchedule.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDetailTab("payments")}
                  className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    detailTab === "payments"
                      ? "bg-theme-gradient text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Receipt className="w-4 h-4 shrink-0" />
                  <span>الدفعات الواصلة ({activePayments.length})</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-theme-primary" />
                  <h3 className="text-xs sm:text-sm font-black text-foreground">
                    سجل الدفعات الواصلة ({activePayments.length})
                  </h3>
                </div>
                <span className="text-[10px] font-bold text-muted-foreground">
                  محدّث تلقائياً
                </span>
              </div>
            )}

            {activeSchedule.length > 0 && detailTab === "schedule" ? (
              <div className="space-y-2">
                {activeSchedule.map((row) => {
                  const rowOverdue = !row.isPaid && row.dueDate < todayStr;
                  return (
                    <div
                      key={row.index}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                        row.isPaid
                          ? "bg-emerald-500/5 border-emerald-500/20"
                          : rowOverdue
                          ? "bg-rose-500/5 border-rose-500/25"
                          : "bg-secondary/35 border-border/50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-7 h-7 rounded-xl text-[11px] font-black flex items-center justify-center shrink-0 ${
                            row.isPaid
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : rowOverdue
                              ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              : "bg-primary/10 text-theme-primary"
                          }`}
                        >
                          #{row.index}
                        </span>
                        <div>
                          <span
                            className="block text-xs font-black text-foreground font-mono"
                            dir="ltr"
                          >
                            {row.dueDate}
                          </span>
                          <span className="block text-[10px] font-bold text-muted-foreground">
                            {row.isPaid
                              ? `مسدد بتاريخ: ${row.paidDate || "-"}`
                              : rowOverdue
                              ? "قسط مستحق (متأخر)"
                              : "قسط قادم"}
                          </span>
                        </div>
                      </div>

                      <div className="text-left">
                        <span
                          className="block text-xs sm:text-sm font-black text-foreground font-mono"
                          dir="ltr"
                        >
                          {formatAmount(row.amount)} د.ع
                        </span>
                        <span
                          className={`block text-[10px] font-black ${
                            row.isPaid
                              ? "text-emerald-600 dark:text-emerald-400"
                              : rowOverdue
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {row.isPaid ? "مسدد ✓" : rowOverdue ? "مستحق" : "قادم"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : activePayments.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground py-6 font-medium">
                لا توجد دفعات مسجلة لهذا العقد حتى الآن
              </p>
            ) : (
              <div className="space-y-2">
                {activePayments.map((pay, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-secondary/35 border border-border/50 flex items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <span className="block text-xs font-extrabold text-foreground truncate">
                        {pay.isPenalty
                          ? "غرامة تأخير"
                          : pay.targetMonth
                          ? `دفعة عن: ${pay.targetMonth}`
                          : "دفعة قسط"}
                      </span>
                      <span className="block text-[10px] text-muted-foreground font-mono">
                        {pay.paidAt ? pay.paidAt.split("T")[0] : ""}
                        {pay.notes ? ` • ${pay.notes}` : ""}
                      </span>
                    </div>

                    <span
                      className={`text-xs sm:text-sm font-black font-mono shrink-0 ${
                        pay.isPenalty
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                      dir="ltr"
                    >
                      {pay.isPenalty ? "+" : ""}
                      {formatAmount(pay.amount)} د.ع
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 6. زر التواصل مع المحل */}
        {cleanSupportPhone && (
          <button
            type="button"
            onClick={handleWhatsAppSupport}
            className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-[0.99] transition-all cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            <span>تواصل مع {statement.companyName} عبر واتساب</span>
          </button>
        )}

        <div className="flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground font-bold pt-2">
          <ShieldCheck className="w-3.5 h-3.5 text-theme-primary" />
          <span>كشف حساب إلكتروني موثق عبر نظام أقساطك</span>
        </div>
      </div>
    </div>
  );
}

export default function PublicStatementPage() {
  return (
    <Suspense
      fallback={
        <div
          dir="rtl"
          className="min-h-screen w-full bg-background flex items-center justify-center text-xs font-bold text-muted-foreground"
        >
          جاري التحميل...
        </div>
      }
    >
      <StatementContent />
    </Suspense>
  );
}