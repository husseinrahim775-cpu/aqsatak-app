"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import MetricCard from "@/components/dashboard/MetricCard";
import ProfitSimulator from "@/components/dashboard/ProfitSimulator";
import AnimatedNumber from "@/components/dashboard/AnimatedNumber";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Wallet, Users, Percent, Coins, Banknote, 
  Loader2, Activity,
  CalendarCheck, CalendarDays, CalendarRange, ArrowUpRight, ArrowDownRight, Plus, Calendar,
  ChevronRight, ChevronLeft, X, Layers, TrendingUp,
  Search, Phone, ExternalLink, Receipt, CheckCircle2, Sun, Check
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { auth } from "@/services/firebase";
import { 
  getUserInstallments, 
  getUserPayments, 
  PaymentRecord, 
  InstallmentData 
} from "@/services/firestore";
import {
  uploadBackupToDrive,
  getDriveStatus,
  getBaghdadDateParts,
  getLastBackupDateKey,
  clearDriveTokenMemory,
} from "@/services/driveBackup";
import Link from "next/link";
import { useTheme } from "next-themes";
import { requestNotificationPermission } from "@/services/notifications";

type TimeRange = "today" | "week" | "month" | "custom" | "all";
type PaymentPeriodType = "daily" | "weekly" | "monthly";

// توحيد الحروف العربية لتسهيل البحث الفوري
const normalizeSearchText = (text: string) =>
  text
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();

// تحويل آمن لأي قيمة تاريخ (نص ISO / YYYY-MM-DD / Date / Firestore Timestamp)
const parseDateValue = (value: unknown): Date | null => {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "object") {
    const obj = value as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === "function") {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    if (typeof obj.seconds === "number") {
      const d = new Date(obj.seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
  }
  if (typeof value === "string" || typeof value === "number") {
    if (typeof value === "string") {
      const dateOnlyMatch = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (dateOnlyMatch) {
        const y = Number(dateOnlyMatch[1]);
        const m = Number(dateOnlyMatch[2]);
        const day = Number(dateOnlyMatch[3]);
        const d = new Date(y, m - 1, day);
        return Number.isNaN(d.getTime()) ? null : d;
      }
    }
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};

// قراءة أجزاء تاريخ البداية (سنة، شهر، يوم) بأمان سواء كان YYYY-MM-DD أو ISO أو Timestamp
const parseStartDateParts = (
  value: unknown
): { year: number; month: number; day: number } | null => {
  if (typeof value === "string") {
    const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (
        Number.isFinite(year) &&
        month >= 1 &&
        month <= 12 &&
        day >= 1 &&
        day <= 31
      ) {
        return { year, month, day };
      }
    }
  }
  const d = parseDateValue(value);
  if (!d) return null;
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
  };
};

// تحويل تاريخ الفلتر المخصص (YYYY-MM أو YYYY-MM-DD) إلى حدود زمنية محلية دقيقة
const parseFilterDate = (dateStr: string, isEnd: boolean): Date | null => {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const yearMonthMatch = trimmed.match(/^(\d{4})-(\d{2})$/);
  if (yearMonthMatch) {
    const year = Number(yearMonthMatch[1]);
    const month = Number(yearMonthMatch[2]);
    if (month < 1 || month > 12) return null;
    if (isEnd) {
      return new Date(year, month, 0, 23, 59, 59, 999);
    }
    return new Date(year, month - 1, 1, 0, 0, 0, 0);
  }

  const fullDateMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (fullDateMatch) {
    const year = Number(fullDateMatch[1]);
    const month = Number(fullDateMatch[2]);
    const day = Number(fullDateMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return isEnd
      ? new Date(year, month - 1, day, 23, 59, 59, 999)
      : new Date(year, month - 1, day, 0, 0, 0, 0);
  }

  const parsed = parseDateValue(trimmed);
  if (!parsed) return null;
  if (isEnd) {
    parsed.setHours(23, 59, 59, 999);
  } else {
    parsed.setHours(0, 0, 0, 0);
  }
  return parsed;
};

export default function DashboardPage() {
  const { user, userData, loading: authLoading } = useAuth() as any;
  const { theme } = useTheme();
  const [loading, setLoading] = useState(true);

  // 🔍 حالات شريط البحث الفوري عن عميل أو وصل
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // اختصار Ctrl+K للتركيز السريع على البحث وإغلاق القائمة عند النقر خارجها
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchFocused(true);
      } else if (e.key === "Escape") {
        setIsSearchFocused(false);
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsSearchFocused(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // 🔔 فحص وتحديث توكن إشعارات FCM صامتاً إذا كان الإذن ممنوحاً سابقاً
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") {
        requestNotificationPermission();
      }
    }
  }, []);

  // تحديد معرّف المالك من مصدر موثّق (Firestore/Auth) دون الاعتماد على sessionStorage
  const isEmp = userData?.role === "employee";
  const dashboardOwnerUid: string | null = useMemo(() => {
    if (isEmp) {
      return typeof userData?.ownerUid === "string" && userData.ownerUid.trim()
        ? userData.ownerUid.trim()
        : null;
    }
    return user?.uid || auth?.currentUser?.uid || null;
  }, [isEmp, userData?.ownerUid, user?.uid]);

  // ☁️ المزامنة والرفع السحابي التلقائي الصامت لـ Google Drive (للمالك فقط وعبر السيرفر الموثّق)
  const isOwnerReadyForBackup =
    !authLoading &&
    Boolean(user?.uid) &&
    Boolean(userData) &&
    userData?.role !== "employee";

  useEffect(() => {
    // تنظيف أي توكن قديم مكشوف متبقٍ في localStorage من النسخة السابقة
    if (typeof window !== "undefined") {
      localStorage.removeItem("google_drive_access_token");
    }

    if (!isOwnerReadyForBackup || !user?.uid) {
      clearDriveTokenMemory();
      return;
    }

    const ownerUid: string = user.uid;
    if (auth.currentUser?.uid !== ownerUid) {
      clearDriveTokenMemory();
      return;
    }

    let isCancelled = false;
    let isRunning = false;
    let retryCount = 0;
    let nextRetryAt = 0;
    let cachedConnected: boolean | null = null;
    let stoppedDateStr: string | null = null;
    let permanentlyRevoked = false;

    const getBackoffMs = (attempt: number) => {
      const minutes = [5, 15, 30, 60];
      return minutes[Math.min(attempt, minutes.length - 1)] * 60 * 1000;
    };

    const runSilentBackup = async (forceCheckStatus = false) => {
      if (isCancelled || isRunning || permanentlyRevoked) return;
      if (auth.currentUser?.uid !== ownerUid) return;

      const { dateStr: todayDateStr } = getBaghdadDateParts();
      const dateKey = getLastBackupDateKey(ownerUid);

      if (localStorage.getItem(dateKey) === todayDateStr) {
        retryCount = 0;
        nextRetryAt = 0;
        return;
      }

      if (!forceCheckStatus && stoppedDateStr === todayDateStr) return;
      if (!forceCheckStatus && Date.now() < nextRetryAt) return;

      isRunning = true;
      try {
        if (forceCheckStatus || cachedConnected === null || stoppedDateStr !== null) {
          const status = await getDriveStatus(ownerUid);
          if (isCancelled) return;
          cachedConnected = status.connected;
          if (!status.connected) {
            stoppedDateStr = todayDateStr;
            return;
          }
          stoppedDateStr = null;
        }

        const result = await uploadBackupToDrive(ownerUid);
        if (isCancelled) return;

        if (result.ok) {
          retryCount = 0;
          nextRetryAt = 0;
          stoppedDateStr = null;
        } else if (result.code === "TOKEN_REVOKED") {
          permanentlyRevoked = true;
          cachedConnected = false;
        } else if (result.skipped) {
          // عدم إعادة القراءة كل دقيقة إذا لم توجد بيانات بعد
          stoppedDateStr = todayDateStr;
        } else {
          nextRetryAt = Date.now() + getBackoffMs(retryCount);
          retryCount++;
        }
      } catch (err) {
        console.error("خطأ في المزامنة السحابية التلقائية:", err);
        nextRetryAt = Date.now() + getBackoffMs(retryCount);
        retryCount++;
      } finally {
        isRunning = false;
      }
    };

    // فحص فوري عند فتح الداشبورد + فحص خفيف كل دقيقة لرصد منتصف الليل بتوقيت بغداد
    void runSilentBackup();
    const interval = setInterval(() => {
      void runSilentBackup();
    }, 60000);

    let cleanupElectronListener: (() => void) | null = null;
    const onMidnight = () => {
      permanentlyRevoked = false;
      cachedConnected = null;
      stoppedDateStr = null;
      retryCount = 0;
      nextRetryAt = 0;
      void runSilentBackup(true);
    };

    if (typeof window !== "undefined") {
      const win = window as any;
      if (typeof win.electronAPI?.onMidnightTrigger === "function") {
        const maybeUnsub = win.electronAPI.onMidnightTrigger(onMidnight);
        if (typeof maybeUnsub === "function") {
          cleanupElectronListener = maybeUnsub;
        }
      } else if (typeof win.require === "function") {
        try {
          const { ipcRenderer } = win.require("electron");
          if (ipcRenderer?.on && ipcRenderer?.removeListener) {
            ipcRenderer.on("midnight_trigger", onMidnight);
            cleanupElectronListener = () => {
              try {
                ipcRenderer.removeListener("midnight_trigger", onMidnight);
              } catch {}
            };
          }
        } catch {}
      }
    }

    return () => {
      isCancelled = true;
      clearInterval(interval);
      if (cleanupElectronListener) cleanupElectronListener();
    };
  }, [isOwnerReadyForBackup, user?.uid, userData?.role]);

  const [timeRange, setTimeRange] = useState<TimeRange>("today");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");

  // 🗂️ نظام الفصل بين الدفاتر المخصص للتحديد المتعدد الديناميكي
  const [showLedgerFilter, setShowLedgerFilter] = useState(false);
  const [selectedPeriods, setSelectedPeriods] = useState<PaymentPeriodType[]>(["daily", "weekly", "monthly"]);

  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [startYear, setStartYear] = useState(new Date().getFullYear());
  const [startMonthObj, setStartMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`
  });
  const [startStep, setStartStep] = useState<"months" | "days">("months");

  const [endYear, setEndYear] = useState(new Date().getFullYear());
  const [endMonthObj, setEndMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`
  });
  const [endStep, setEndStep] = useState<"months" | "days">("months");

  const monthsList = [
    { num: "01", name: "شهر 1" }, { num: "02", name: "شهر 2" },
    { num: "03", name: "شهر 3" }, { num: "04", name: "شهر 4" },
    { num: "05", name: "شهر 5" }, { num: "06", name: "شهر 6" },
    { num: "07", name: "شهر 7" }, { num: "08", name: "شهر 8" },
    { num: "09", name: "شهر 9" }, { num: "10", name: "شهر 10" },
    { num: "11", name: "شهر 11" }, { num: "12", name: "شهر 12" },
  ];

  const getDaysInMonth = (year: number, monthNumStr?: string): string[] => {
    if (!monthNumStr) return [];
    const monthIndex = parseInt(monthNumStr, 10) - 1;
    const count = new Date(year, monthIndex + 1, 0).getDate();
    const daysArr: string[] = [];
    for (let i = 1; i <= count; i++) {
      daysArr.push(String(i).padStart(2, "0"));
    }
    return daysArr;
  };

  const daysInStartMonth = useMemo(() => getDaysInMonth(startYear, startMonthObj?.num), [startYear, startMonthObj]);
  const daysInEndMonth = useMemo(() => getDaysInMonth(endYear, endMonthObj?.num), [endYear, endMonthObj]);

  const [rawPayments, setRawPayments] = useState<PaymentRecord[]>([]);
  const [rawInstallments, setRawInstallments] = useState<InstallmentData[]>([]);
  const [selectedBarIndex, setSelectedBarIndex] = useState<number | null>(null);

  const [stats, setStats] = useState({
    totalRemainingCapital: 0, 
    totalRemainingProfits: 0, 
    totalRemainingDebt: 0,    
    activeCustomers: 0,
    avgInterest: 0,
    collectionEfficiency: 100, 
  });

  const [expectedIncome, setExpectedIncome] = useState({
    daily: 0,
    weekly: 0,
    monthly: 0,
  });

  const [activePeriodCounts, setActivePeriodCounts] = useState({
    daily: 0,
    weekly: 0,
    monthly: 0,
  });

  // 🎯 تبديل أو تفعيل الخيارات المحددة لنظام الفصل
  const togglePeriodSelection = (period: PaymentPeriodType) => {
    setSelectedPeriods((prev) => {
      if (prev.includes(period)) {
        return prev.length > 1 ? prev.filter((p) => p !== period) : prev;
      }
      return [...prev, period];
    });
  };

  // 🎯 تصفية العقود بناءً على الفلاتر المختارة بالتحديد المتعدد
  const activeInstallments = useMemo(() => {
    if (!showLedgerFilter) return rawInstallments;
    return rawInstallments.filter((inst) => {
      const p = inst.paymentPeriod || "monthly";
      return selectedPeriods.includes(p as PaymentPeriodType);
    });
  }, [rawInstallments, showLedgerFilter, selectedPeriods]);

  const activeInstallmentIds = useMemo(
    () => new Set(activeInstallments.map((i) => i.id).filter(Boolean)),
    [activeInstallments]
  );

  // 🎯 تصفية المقبوضات التابعة للعقود الفعالة
  const activePayments = useMemo(() => {
    if (!showLedgerFilter) return rawPayments;
    return rawPayments.filter((p) => activeInstallmentIds.has(p.installmentId));
  }, [rawPayments, activeInstallmentIds, showLedgerFilter]);

  // ⚡ نتائج البحث الفوري في العقود/العملاء والوصولات
  const instantSearchResults = useMemo(() => {
    const rawQ = searchQuery.trim();
    if (!rawQ) return { contracts: [], receipts: [] };

    const normQ = normalizeSearchText(rawQ);
    const digitsQ = rawQ.replace(/\D/g, "");

    const installmentsMap = new Map<string, any>();
    rawInstallments.forEach((inst: any) => {
      if (inst.id) installmentsMap.set(inst.id, inst);
    });

    // 1. مطابقة العملاء والعقود
    const matchedContracts = rawInstallments
      .map((inst: any) => {
        const customerName = String(
          inst.customerName || inst.fullName || inst.name || "عميل بدون اسم"
        );
        const phone = String(inst.phoneNumber || inst.phone || "").trim();
        const cleanPhone = phone.replace(/\D/g, "");
        const itemTitle = String(
          inst.itemName || inst.productName || inst.deviceName || inst.notes || ""
        );
        const contractId = String(inst.id || "");
        const remainingDebt = Math.max(0, Number(inst.totalDue) || 0);
        const installmentAmt = Number(inst.monthlyInstallment) || 0;
        const period = inst.paymentPeriod || "monthly";

        const nameMatch = normalizeSearchText(customerName).includes(normQ);
        const itemMatch = itemTitle
          ? normalizeSearchText(itemTitle).includes(normQ)
          : false;
        const idMatch = contractId.toLowerCase().includes(rawQ.toLowerCase());
        const phoneMatch =
          digitsQ.length >= 2 && cleanPhone.includes(digitsQ);

        if (!nameMatch && !itemMatch && !idMatch && !phoneMatch) return null;

        return {
          id: contractId,
          customerName,
          phone,
          itemTitle,
          remainingDebt,
          installmentAmt,
          period,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        // العقود التي عليها رصيد متبقٍ تظهر أولاً
        if (a.remainingDebt > 0 && b.remainingDebt === 0) return -1;
        if (a.remainingDebt === 0 && b.remainingDebt > 0) return 1;
        return b.remainingDebt - a.remainingDebt;
      })
      .slice(0, 6);

    // 2. مطابقة الوصولات والدفعات
    const matchedReceipts = rawPayments
      .map((p: any) => {
        const linkedInst = installmentsMap.get(p.installmentId);
        const customerName = String(
          p.customerName ||
            linkedInst?.customerName ||
            linkedInst?.fullName ||
            linkedInst?.name ||
            "دفعة قسط"
        );
        const phone = String(
          p.phoneNumber || linkedInst?.phoneNumber || linkedInst?.phone || ""
        ).trim();
        const receiptCode = String(
          p.receiptNumber || p.voucherNumber || p.id || ""
        );
        const amount = Number(p.amount) || 0;
        const parsedDate = parseDateValue(p.paidAt || p.createdAt);
        const dateDisplay = parsedDate
          ? parsedDate.toLocaleDateString("ar-IQ")
          : "وصل قبض";

        const receiptMatch = receiptCode
          .toLowerCase()
          .includes(rawQ.toLowerCase());
        const nameMatch = normalizeSearchText(customerName).includes(normQ);
        const phoneMatch =
          digitsQ.length >= 3 && phone.replace(/\D/g, "").includes(digitsQ);
        const amountMatch =
          digitsQ.length >= 3 && String(amount).includes(digitsQ);

        if (!receiptMatch && !nameMatch && !phoneMatch && !amountMatch)
          return null;

        return {
          id: String(p.id || receiptCode),
          installmentId: String(p.installmentId || ""),
          receiptCode,
          customerName,
          phone,
          amount,
          dateDisplay,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .slice(0, 3);

    return {
      contracts: matchedContracts,
      receipts: matchedReceipts,
    };
  }, [searchQuery, rawInstallments, rawPayments]);

  useEffect(() => {
    let cancelled = false;

    async function fetchDashboardData() {
      if (authLoading) return;

      if (!dashboardOwnerUid) {
        if (!cancelled) {
          setRawPayments([]);
          setRawInstallments([]);
          setLoading(false);
        }
        return;
      }

      try {
        if (!cancelled) setLoading(true);

        const [installments, payments] = await Promise.all([
          getUserInstallments(dashboardOwnerUid),
          getUserPayments(dashboardOwnerUid),
        ]);

        if (cancelled) return;
        setRawPayments(payments || []);
        setRawInstallments(installments || []);
      } catch (error) {
        console.error("خطأ في جلب بيانات الداشبورد:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchDashboardData();
    return () => {
      cancelled = true;
    };
  }, [dashboardOwnerUid, authLoading]);

  // 🎯 حساب الإحصائيات الشاملة
  useEffect(() => {
    if (!rawInstallments) return;

    let remainingCapitalSum = 0;
    let remainingProfitsSum = 0;
    let remainingDebtSum = 0;
    let profitMarginSum = 0;

    let expectedDailySum = 0;
    let expectedWeeklySum = 0;
    let expectedMonthlySum = 0;

    let dailyCount = 0;
    let weeklyCount = 0;
    let monthlyCount = 0;

    let totalExpectedToDate = 0;
    let totalCollectedForDueCalc = 0;

    const uniquePhones = new Set<string>();

    // تجميع الدفعات مرة واحدة بـ Map لتحسين الأداء مع كثرة العقود
    const paidByInstallmentId = new Map<string, number>();
    activePayments.forEach((p: any) => {
      if (!p.installmentId) return;
      const current = paidByInstallmentId.get(p.installmentId) || 0;
      paidByInstallmentId.set(p.installmentId, current + (Number(p.amount) || 0));
    });

    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    activeInstallments.forEach((inst: any) => {
      const installmentAmount = Number(inst.monthlyInstallment) || 0;
      const totalMonths = Number(inst.months) || 1;
      const margin = Number(inst.profitMargin) || 0;
      const totalProfit = Number(inst.totalProfit) || 0;

      const totalPaidForInst = inst.id ? paidByInstallmentId.get(inst.id) || 0 : 0;
      const calculatedRemainingDebt = Math.max(0, Number(inst.totalDue) || 0);

      profitMarginSum += margin;

      const remainingProfit = Math.min(totalProfit, calculatedRemainingDebt);
      const remainingCapital = Math.max(0, calculatedRemainingDebt - remainingProfit);

      remainingDebtSum += calculatedRemainingDebt;
      remainingCapitalSum += remainingCapital;
      remainingProfitsSum += remainingProfit;

      if (calculatedRemainingDebt > 0 && inst.phoneNumber) {
        uniquePhones.add(String(inst.phoneNumber).trim());
      }

      if (calculatedRemainingDebt > 0) {
        const dueNow = Math.min(installmentAmount, calculatedRemainingDebt);
        if (inst.paymentPeriod === "daily") {
          expectedDailySum += dueNow;
          dailyCount++;
        } else if (inst.paymentPeriod === "weekly") {
          expectedWeeklySum += dueNow;
          weeklyCount++;
        } else {
          expectedMonthlySum += dueNow;
          monthlyCount++;
        }
      }

      if (calculatedRemainingDebt <= 0) return;

      const parsedStart = parseStartDateParts(inst.startDate);
      if (!parsedStart) return;

      let instExpectedToDate = 0;
      for (let m = 0; m < totalMonths; m++) {
        let dueDate: Date;
        if (inst.paymentPeriod === "daily") {
          dueDate = new Date(parsedStart.year, parsedStart.month - 1, parsedStart.day + m);
        } else if (inst.paymentPeriod === "weekly") {
          dueDate = new Date(parsedStart.year, parsedStart.month - 1, parsedStart.day + m * 7);
        } else {
          dueDate = new Date(parsedStart.year, parsedStart.month - 1 + m, parsedStart.day);
        }

        const dueDateMidnight = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();

        if (dueDateMidnight <= todayMidnight) {
          instExpectedToDate += installmentAmount;
        }
      }

      // مطابقة البسط والمقام على نفس العقود المستحقة حالياً لمنع تضخيم النسبة
      if (instExpectedToDate > 0) {
        totalExpectedToDate += instExpectedToDate;
        totalCollectedForDueCalc += Math.min(totalPaidForInst, instExpectedToDate);
      }
    });

    const avgProfitMargin = activeInstallments.length > 0 ? Math.round(profitMarginSum / activeInstallments.length) : 0;

    const efficiency = totalExpectedToDate > 0
      ? Math.min(100, Math.round((totalCollectedForDueCalc / totalExpectedToDate) * 100))
      : 100;

    setStats({
      totalRemainingCapital: remainingCapitalSum,
      totalRemainingProfits: remainingProfitsSum,
      totalRemainingDebt: remainingDebtSum,
      activeCustomers: uniquePhones.size,
      avgInterest: avgProfitMargin,
      collectionEfficiency: efficiency,
    });

    setExpectedIncome({
      daily: expectedDailySum,
      weekly: expectedWeeklySum,
      monthly: expectedMonthlySum,
    });

    setActivePeriodCounts({
      daily: dailyCount,
      weekly: weeklyCount,
      monthly: monthlyCount,
    });
  }, [activeInstallments, activePayments, rawInstallments]);

  // 📊 تصفية المقبوضات وحساب نسبة النمو الحقيقية (Growth Rate %)
  const { filteredCollectedAmount, growthRate, growthLabel } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const dayOfWeek = now.getDay();
    const distanceToSaturday = (dayOfWeek + 1) % 7;
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - distanceToSaturday);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    let currentSum = 0;
    let previousSum = 0;

    const startOfYesterday = new Date(startOfToday.getTime() - 86400000);
    const startOfPrevWeek = new Date(startOfWeek.getTime() - 7 * 86400000);
    const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const customStart =
      timeRange === "custom" ? parseFilterDate(customStartDate, false) : null;
    const customEnd =
      timeRange === "custom" ? parseFilterDate(customEndDate, true) : null;

    let customPrevStart: Date | null = null;
    let customPrevEnd: Date | null = null;
    if (customStart && customEnd && customEnd.getTime() >= customStart.getTime()) {
      const durationMs = customEnd.getTime() - customStart.getTime() + 1;
      customPrevEnd = new Date(customStart.getTime() - 1);
      customPrevStart = new Date(customStart.getTime() - durationMs);
    }

    activePayments.forEach((p: any) => {
      const pDate = parseDateValue(p.paidAt || p.createdAt);
      if (!pDate) return;
      const amount = Number(p.amount) || 0;

      if (timeRange === "today") {
        if (pDate >= startOfToday) currentSum += amount;
        else if (pDate >= startOfYesterday && pDate < startOfToday) previousSum += amount;
      } else if (timeRange === "week") {
        if (pDate >= startOfWeek) currentSum += amount;
        else if (pDate >= startOfPrevWeek && pDate < startOfWeek) previousSum += amount;
      } else if (timeRange === "month") {
        if (pDate >= startOfMonth) currentSum += amount;
        else if (pDate >= startOfPrevMonth && pDate < startOfMonth) previousSum += amount;
      } else if (timeRange === "custom") {
        if (customStart && customEnd) {
          if (pDate >= customStart && pDate <= customEnd) currentSum += amount;
          else if (
            customPrevStart &&
            customPrevEnd &&
            pDate >= customPrevStart &&
            pDate <= customPrevEnd
          ) {
            previousSum += amount;
          }
        } else if (customStart) {
          if (pDate >= customStart) currentSum += amount;
        } else if (customEnd) {
          if (pDate <= customEnd) currentSum += amount;
        } else {
          currentSum += amount;
        }
      } else {
        currentSum += amount;
      }
    });

    const hasComparablePeriod =
      timeRange === "today" ||
      timeRange === "week" ||
      timeRange === "month" ||
      (timeRange === "custom" && Boolean(customPrevStart && customPrevEnd));

    let growth = 0;
    let label = "";

    if (!hasComparablePeriod) {
      growth = 0;
      label = "";
    } else if (previousSum === 0 && currentSum === 0) {
      growth = 0;
      label = "0%";
    } else if (previousSum === 0 && currentSum > 0) {
      growth = 100;
      label = "نشاط جديد";
    } else if (currentSum === 0 && previousSum > 0) {
      growth = -100;
      label = "-100% (توقف)";
    } else {
      growth = Math.round(((currentSum - previousSum) / previousSum) * 100);
      label = `${growth > 0 ? "+" : ""}${growth}%`;
    }

    return { filteredCollectedAmount: currentSum, growthRate: growth, growthLabel: label };
  }, [activePayments, timeRange, customStartDate, customEndDate]);

  // رسم الأسبوع الحقيقي
  const weeklyDailyBreakdown = useMemo(() => {
    const daysName = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
    const now = new Date();
    const currentDayIdxIndex = (now.getDay() + 1) % 7;

    const dayOfWeek = now.getDay();
    const distanceToSaturday = (dayOfWeek + 1) % 7;
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - distanceToSaturday);

    const totals = [0, 0, 0, 0, 0, 0, 0];

    activePayments.forEach((p: any) => {
      const pDate = parseDateValue(p.paidAt || p.createdAt);
      if (!pDate) return;

      if (pDate >= startOfWeek) {
        const pDayOfWeek = pDate.getDay();
        const pSatIndex = (pDayOfWeek + 1) % 7;
        if (pSatIndex >= 0 && pSatIndex < 7) {
          totals[pSatIndex] += Number(p.amount) || 0;
        }
      }
    });

    const maxVal = Math.max(...totals, 1);

    return totals.map((amount, idx) => ({
      dayName: daysName[idx],
      amount: amount,
      heightPercent: amount > 0 ? Math.max(15, Math.round((amount / maxVal) * 100)) : 8,
      isToday: idx === currentDayIdxIndex,
    }));
  }, [activePayments]);

  const getPeriodLabel = (period: string) => {
    if (period === "daily") return "يومي";
    if (period === "weekly") return "أسبوعي";
    return "شهري";
  };

  if (loading) {
    return (
      <div className="h-[75vh] flex flex-col items-center justify-center gap-3 text-primary">
        <Loader2 className="w-10 h-10 animate-spin" />
        <span className="text-xs font-bold text-muted-foreground animate-pulse">جاري تحميل لوحة التحكم...</span>
      </div>
    );
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div 
        key={theme || "dashboard-reveal"}
        initial={{ opacity: 0, y: 18, filter: "blur(6px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: -10, filter: "blur(4px)" }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-6 pb-12 max-w-7xl mx-auto font-sans dir-rtl text-right"
      >
        
        {/* 1. الترويسة الرئيسية: شريط البحث الفوري عن عميل أو وصل + أزرار التحكم */}
        <div className="relative z-30 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3.5 bg-card/85 backdrop-blur-xl p-4 md:p-5 rounded-3xl border border-border shadow-sm">
          
          {/* 🔍 حقل البحث الفوري المباشر */}
          <div ref={searchContainerRef} className="relative flex-1 max-w-2xl">
            <div
              className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl border bg-background/90 transition-all ${
                isSearchFocused
                  ? "border-primary ring-2 ring-primary/20 shadow-md"
                  : "border-border/80 hover:border-primary/40"
              }`}
            >
              <Search className="w-4 h-4 text-primary shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setIsSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchFocused(true);
                }}
                placeholder="بحث فوري: اكتب اسم العميل، رقم الهاتف، أو رقم/مبلغ الوصل..."
                className="w-full bg-transparent text-xs md:text-sm font-bold text-foreground placeholder:text-muted-foreground/80 outline-none"
              />

              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus();
                  }}
                  aria-label="مسح البحث"
                  className="p-1 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>

            {/* ⚡ قائمة النتائج الفورية المنبثقة */}
            <AnimatePresence>
              {isSearchFocused && searchQuery.trim().length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.99 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.99 }}
                  transition={{ duration: 0.16 }}
                  className="absolute top-full mt-2 right-0 left-0 bg-card/98 backdrop-blur-2xl border border-border rounded-3xl shadow-2xl p-3.5 z-50 max-h-[75vh] overflow-y-auto space-y-3"
                >
                  {instantSearchResults.contracts.length === 0 &&
                  instantSearchResults.receipts.length === 0 ? (
                    <div className="py-6 text-center space-y-3">
                      <p className="text-xs font-bold text-muted-foreground">
                        لا توجد نتائج مطابقة لـ &ldquo;{searchQuery}&rdquo;
                      </p>
                      <Link
                        href="/customers/new"
                        onClick={() => setIsSearchFocused(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-theme-gradient text-white text-xs font-black shadow-sm hover:opacity-95 transition-all"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>إضافة عقد جديد</span>
                      </Link>
                    </div>
                  ) : (
                    <>
                      {/* 1. بطاقات العملاء والعقود المطابقة */}
                      {instantSearchResults.contracts.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[11px] font-black text-muted-foreground">
                              العملاء والعقود المطابقة ({instantSearchResults.contracts.length})
                            </span>
                            <span className="text-[10px] font-bold text-primary">
                              إجراء مباشر
                            </span>
                          </div>

                          <div className="space-y-2">
                            {instantSearchResults.contracts.map((item) => {
                              const customerHrefId = encodeURIComponent(
                                item.phone || item.id
                              );
                              const installmentHrefId = encodeURIComponent(item.id);
                              const isPaidOff = item.remainingDebt === 0;

                              return (
                                <div
                                  key={item.id}
                                  className="p-3 rounded-2xl bg-secondary/40 hover:bg-secondary/75 border border-border/70 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                  {/* بيانات العميل والمبلغ */}
                                  <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-xs md:text-sm font-black text-foreground truncate">
                                        {item.customerName}
                                      </span>
                                      <span className="text-[10px] font-black px-2 py-0.5 rounded-lg bg-primary/10 text-primary">
                                        {getPeriodLabel(item.period)}
                                      </span>
                                      {isPaidOff ? (
                                        <span className="inline-flex items-center gap-0.5 text-[10px] font-black px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                          <CheckCircle2 className="w-2.5 h-2.5" /> مصفّى
                                        </span>
                                      ) : null}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-muted-foreground">
                                      {item.phone && (
                                        <span
                                          dir="ltr"
                                          className="inline-flex items-center gap-1 font-mono"
                                        >
                                          <Phone className="w-3 h-3 text-primary" />
                                          {item.phone}
                                        </span>
                                      )}
                                      <span>
                                        المتبقي:{" "}
                                        <strong className="font-mono text-foreground">
                                          {item.remainingDebt.toLocaleString()} د.ع
                                        </strong>
                                      </span>
                                      {item.installmentAmt > 0 && (
                                        <span>
                                          القسط:{" "}
                                          <strong className="font-mono text-primary">
                                            {item.installmentAmt.toLocaleString()} د.ع
                                          </strong>
                                        </span>
                                      )}
                                    </div>

                                    {item.itemTitle && (
                                      <p className="text-[10px] font-bold text-muted-foreground/90 truncate">
                                        {item.itemTitle}
                                      </p>
                                    )}
                                  </div>

                                  {/* أزرار التنفيذ الفوري */}
                                  <div className="flex items-center gap-2 shrink-0">
                                    <Link
                                      href={`/customers/details?id=${customerHrefId}&installmentId=${installmentHrefId}&tab=dues`}
                                      onClick={() => setIsSearchFocused(false)}
                                      className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-theme-gradient text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 active:scale-95 transition-all"
                                    >
                                      <Coins className="w-3.5 h-3.5" />
                                      <span>تسديد</span>
                                    </Link>

                                    <Link
                                      href={`/customers/details?id=${customerHrefId}`}
                                      onClick={() => setIsSearchFocused(false)}
                                      className="flex-1 sm:flex-none px-3 py-2 rounded-xl bg-card hover:bg-secondary border border-border text-foreground text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5 text-primary" />
                                      <span>فتح ملف</span>
                                    </Link>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* 2. الوصولات والدفعات المطابقة */}
                      {instantSearchResults.receipts.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-border/60">
                          <span className="block px-1 text-[11px] font-black text-muted-foreground">
                            الوصولات والدفعات المطابقة
                          </span>
                          <div className="space-y-1.5">
                            {instantSearchResults.receipts.map((rec) => (
                              <Link
                                key={rec.id}
                                href={`/customers/details?id=${encodeURIComponent(
                                  rec.phone || rec.installmentId || rec.id
                                )}`}
                                onClick={() => setIsSearchFocused(false)}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-emerald-500/5 hover:bg-emerald-500/10 border border-emerald-500/20 transition-all"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                    <Receipt className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-black text-foreground truncate">
                                      {rec.customerName}
                                    </p>
                                    <p className="text-[10px] font-bold text-muted-foreground font-mono">
                                      {rec.dateDisplay}
                                    </p>
                                  </div>
                                </div>

                                <span className="text-xs font-black font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                                  +{rec.amount.toLocaleString()} د.ع
                                </span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* أزرار التحكم الجانبية */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5 shrink-0">
            {/* 🎯 زر التحكم في فتح/إغلاق نظام الفصل بهوية السستم الموحدة */}
            <button
              type="button"
              onClick={() => {
                setShowLedgerFilter(!showLedgerFilter);
                if (showLedgerFilter) setSelectedPeriods(["daily", "weekly", "monthly"]);
              }}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 border cursor-pointer ${
                showLedgerFilter
                  ? "bg-primary/10 text-primary border-primary/30 shadow-xs hover:bg-primary/15"
                  : "bg-secondary/80 hover:bg-secondary text-foreground border-border"
              }`}
            >
              <Layers className="w-4 h-4 text-primary" />
              <span>{showLedgerFilter ? "إلغاء نظام الفصل" : "نظام فصل الدفاتر"}</span>
              <span
                className={`w-2 h-2 rounded-full transition-colors ${
                  showLedgerFilter ? "bg-primary animate-pulse" : "bg-muted-foreground/35"
                }`}
              />
            </button>

            <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-card border border-border shadow-sm">
              <Activity className="w-4 h-4 text-emerald-500" />
              <div className="text-right">
                <span className="text-[10px] text-muted-foreground font-bold block">كفاءة التحصيل</span>
                <span className="text-sm font-black text-foreground"><AnimatedNumber value={stats.collectionEfficiency} suffix="%" /></span>
              </div>
            </div>
          </div>
        </div>

        {/* 🗂️ شريط خيارات التصفية بالتحديد المتعدد بتصميم مودرن ولون موحد */}
        <AnimatePresence>
          {showLedgerFilter && (
            <motion.div
              initial={{ opacity: 0, height: 0, y: -8 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="bg-card/90 backdrop-blur-xl border border-border/90 p-3.5 md:px-5 rounded-3xl shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-xs font-black text-muted-foreground">
                <span className="w-7 h-7 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5" />
                </span>
                <span>حدد الأنواع المراد إظهارها بـ الإحصائيات (تحديد متعدد):</span>
              </div>

              <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap bg-secondary/50 p-1.5 rounded-2xl border border-border/60">
                {[
                  { id: "daily" as PaymentPeriodType, label: "الدفتر اليومي", icon: Sun },
                  { id: "weekly" as PaymentPeriodType, label: "الدفتر الأسبوعي", icon: CalendarRange },
                  { id: "monthly" as PaymentPeriodType, label: "الدفتر الشهري", icon: CalendarDays },
                ].map((periodItem) => {
                  const Icon = periodItem.icon;
                  const isSelected = selectedPeriods.includes(periodItem.id);

                  return (
                    <button
                      key={periodItem.id}
                      type="button"
                      onClick={() => togglePeriodSelection(periodItem.id)}
                      className={`flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-black transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                        isSelected
                          ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                          : "bg-transparent text-muted-foreground hover:text-foreground hover:bg-card/80"
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${isSelected ? "text-white" : "text-primary"}`} />
                      <span>{periodItem.label}</span>
                      <span
                        className={`w-4 h-4 rounded-md flex items-center justify-center transition-all ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "border border-border bg-background/70 text-transparent"
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 💳 2. بطاقات الأرصدة الرئيسية */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          
          {/* البطاقة الرئيسية الكبيرة (إجمالي الديون بالسوق) */}
          <motion.div 
            whileHover={{ y: -3 }}
            className="lg:col-span-5 bg-card/90 backdrop-blur-md border border-border rounded-3xl p-6 shadow-sm flex flex-col justify-between relative overflow-hidden"
          >
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-muted-foreground">
                  إجمالي الديون بالسوق (الرصيد المفلتر)
                </span>
                <span className="text-xs font-black px-3 py-1 bg-primary/10 text-primary rounded-full border border-primary/20">
                  د.ع (IQD)
                </span>
              </div>

              <div className="space-y-1">
                <h2 className="text-3xl md:text-4xl font-black text-foreground tracking-tight font-mono">
                  <AnimatedNumber value={stats.totalRemainingDebt} suffix="د.ع" />
                </h2>
                <div className="flex items-center gap-3 pt-1">
                  <p className="text-[11px] text-emerald-500 font-bold flex items-center gap-1">
                    <ArrowUpRight className="w-3.5 h-3.5" /> +{stats.collectionEfficiency}% معدل الاسترداد المالي
                  </p>
                  
                  {/* مؤشر نسبة النمو */}
                  {timeRange !== "all" && growthLabel && (
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg flex items-center gap-1 dir-ltr ${
                      growthRate > 0 ? "bg-emerald-500/10 text-emerald-500" : growthRate < 0 ? "bg-rose-500/10 text-rose-500" : "bg-secondary text-muted-foreground"
                    }`}>
                      {growthRate > 0 ? <TrendingUp className="w-3 h-3" /> : growthRate < 0 ? <ArrowDownRight className="w-3 h-3" /> : null}
                      {growthLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* أزرار الإجراءات السريعة */}
              <div className="flex items-center gap-3 pt-2">
                <Link 
                  href="/customers/new" 
                  className="flex-1 py-3 px-4 bg-theme-gradient text-white font-black text-xs rounded-2xl flex items-center justify-center gap-2 border border-transparent shadow-md hover:opacity-90 transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> إضافة عقد جديد
                </Link>
                <Link 
                  href="/accounts" 
                  className="flex-1 py-3 px-4 bg-primary/10 text-theme-primary border border-theme-primary font-black text-xs rounded-2xl flex items-center justify-center gap-2 hover:bg-primary/20 transition-all cursor-pointer"
                >
                  <Coins className="w-4 h-4 text-primary" /> استلام دفعة
                </Link>
              </div>
            </div>

            {/* 🌟 كارتان متراصان */}
            <div className="mt-6 pt-4 border-t border-border/60 flex flex-col gap-3">
              
              {/* 1. كارت رأس المال المتبقي بالسوق */}
              <motion.div 
                whileHover={{ scale: 1.01 }}
                className="bg-secondary/40 border border-border/60 p-4 rounded-2xl shadow-sm flex flex-col justify-between"
              >
                <div className="flex justify-between items-center text-muted-foreground">
                  <span className="text-xs font-black">رأس المال المتبقي بالسوق</span>
                  <Wallet className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="my-1.5">
                  <h3 className="text-xl font-black text-foreground tracking-tight font-mono">
                    <AnimatedNumber value={stats.totalRemainingCapital} suffix="د.ع" />
                  </h3>
                </div>
                <div className="bg-background/50 border border-border/40 px-2.5 py-1 rounded-xl text-[10px] font-bold text-muted-foreground flex items-center justify-between">
                  <span>أصل التكلفة</span>
                  <span className="text-emerald-500 font-mono font-black">نشط</span>
                </div>
              </motion.div>

              {/* 2. كارت الأرباح المتوقعة */}
              <motion.div 
                whileHover={{ scale: 1.01 }}
                className="bg-secondary/40 border border-border/60 p-4 rounded-2xl shadow-sm flex flex-col justify-between"
              >
                <div className="flex justify-between items-center text-muted-foreground">
                  <span className="text-xs font-black">الأرباح المتوقعة</span>
                  <Banknote className="w-4 h-4 text-primary" />
                </div>
                <div className="my-1.5">
                  <h3 className="text-xl font-black text-primary tracking-tight font-mono">
                    <AnimatedNumber value={stats.totalRemainingProfits} suffix="د.ع" />
                  </h3>
                </div>
                <div className="bg-background/50 border border-border/40 px-2.5 py-1 rounded-xl text-[10px] font-bold text-muted-foreground flex items-center justify-between">
                  <span>صافي أرباح العقود القائمة</span>
                  <span className="text-primary font-mono font-black">مستقبلي</span>
                </div>
              </motion.div>

            </div>
          </motion.div>

          {/* الكروت البارزة للمجموعات والرسم البياني */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            
            {/* 1. الوارد اليومي المتوقع */}
            <motion.div 
              whileHover={{ y: -3 }}
              className="bg-theme-gradient text-white p-5 rounded-3xl shadow-lg shadow-primary/20 flex flex-col justify-between"
            >
              <div className="flex justify-between items-center">
                <span className="text-xs font-black opacity-90">الوارد اليومي المتوقع</span>
                <CalendarDays className="w-5 h-5 opacity-80" />
              </div>
              <div className="my-3">
                <h3 className="text-3xl font-black tracking-tight font-mono"><AnimatedNumber value={expectedIncome.daily} suffix="د.ع" /></h3>
              </div>
              <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl text-[10px] font-black flex items-center justify-between">
                <span>أقساط يومية نشطة</span>
                <span>{activePeriodCounts.daily} عقد نشط</span>
              </div>
            </motion.div>

            {/* 2. الوارد الأسبوعي المتوقع */}
            <motion.div 
              whileHover={{ y: -3 }}
              className="bg-gradient-to-br from-amber-500 to-amber-600 text-white p-5 rounded-3xl shadow-lg shadow-amber-500/20 flex flex-col justify-between"
            >
              <div className="flex justify-between items-center">
                <span className="text-xs font-black opacity-90">الوارد الأسبوعي المتوقع</span>
                <Calendar className="w-5 h-5 opacity-80" />
              </div>
              <div className="my-3">
                <h3 className="text-3xl font-black tracking-tight font-mono"><AnimatedNumber value={expectedIncome.weekly} suffix="د.ع" /></h3>
              </div>
              <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl text-[10px] font-black flex items-center justify-between">
                <span>أقساط أسبوعية نشطة</span>
                <span>{activePeriodCounts.weekly} عقد نشط</span>
              </div>
            </motion.div>

            {/* 3. الوارد الشهري المتوقع */}
            <motion.div 
              whileHover={{ y: -3 }}
              className="sm:col-span-2 bg-card/90 backdrop-blur-md border border-border p-5 rounded-3xl shadow-sm flex flex-col justify-between"
            >
              <div className="flex justify-between items-center text-muted-foreground">
                <span className="text-xs font-black">الوارد الشهري المتوقع</span>
                <CalendarRange className="w-5 h-5 text-purple-500" />
              </div>
              <div className="my-3">
                <h3 className="text-3xl font-black text-foreground tracking-tight font-mono"><AnimatedNumber value={expectedIncome.monthly} suffix="د.ع" /></h3>
              </div>
              <div className="bg-secondary/70 border border-border px-3 py-1.5 rounded-xl text-[10px] font-black text-muted-foreground flex items-center justify-between">
                <span>أقساط شهرية</span>
                <span className="text-emerald-500 font-bold">{activePeriodCounts.monthly} عقد نشط</span>
              </div>
            </motion.div>

            {/* 📊 رسم الأعمدة البيانية */}
            <div className="sm:col-span-2 bg-card/90 backdrop-blur-md border border-border p-5 rounded-3xl shadow-sm space-y-3 relative">
              <div className="flex justify-between items-center">
                <div>
                  <h4 className="text-xs font-black text-foreground">تدفق المقبوضات الأسبوعية الحقيقي</h4>
                  <p className="text-[10px] text-muted-foreground font-bold">اضغط على أي يوم لعرض مقبوضاته الفعليّة</p>
                </div>
                <span className="text-[10px] font-black px-3 py-1 bg-secondary rounded-xl text-foreground border border-border font-mono">
                  المحصل الأسبوعي: <AnimatedNumber value={weeklyDailyBreakdown.reduce((a, b) => a + b.amount, 0)} suffix="د.ع" />
                </span>
              </div>

              <div className="h-32 flex items-end justify-between gap-2 pt-6 px-2 border-b border-border/40 pb-2 relative">
                {weeklyDailyBreakdown.map((item, idx) => (
                  <div 
                    key={idx} 
                    onClick={() => setSelectedBarIndex(selectedBarIndex === idx ? null : idx)}
                    className="flex-1 h-full flex flex-col justify-end items-center gap-2 cursor-pointer group relative"
                  >
                    <AnimatePresence>
                      {(selectedBarIndex === idx) && (
                        <motion.div
                          initial={{ opacity: 0, y: 5, scale: 0.9 }}
                          animate={{ opacity: 1, y: -30, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          className="absolute -top-2 bg-foreground text-background text-[10px] font-black px-2.5 py-1 rounded-xl shadow-xl z-20 whitespace-nowrap pointer-events-none font-mono"
                        >
                          {item.amount.toLocaleString()} د.ع
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <motion.div 
                      initial={{ height: "0%" }}
                      animate={{ height: `${item.heightPercent}%` }}
                      transition={{ duration: 0.7, delay: idx * 0.07, ease: "easeOut" }}
                      className={`w-full max-w-[28px] rounded-t-xl transition-all ${
                        item.isToday
                          ? "bg-gradient-to-t from-primary to-primary/80 shadow-md shadow-primary/30 ring-2 ring-primary/50"
                          : item.amount > 0
                          ? "bg-emerald-500/80 hover:bg-emerald-500 shadow-sm"
                          : "bg-secondary/60 hover:bg-primary/30 border border-border/50"
                      }`}
                    />
                    
                    <span className={`text-[10px] font-bold ${item.isToday ? "text-primary font-black underline" : "text-muted-foreground"}`}>
                      {item.dayName}
                    </span>
                  </div>
                ))}
              </div>
            </div>

          </div>

        </div>

        {/* 📊 3. شريط تصفية المقبوضات والتقويم */}
        <div className="bg-card/90 backdrop-blur-md p-4 rounded-3xl border border-border shadow-sm space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 text-xs font-black text-foreground">
              <CalendarCheck className="w-4 h-4 text-primary" />
              <span>تصفية مبالغ المقبوضات حسب الفترة:</span>
            </div>

            <div className="flex items-center gap-1 bg-secondary/60 p-1 rounded-2xl w-full sm:w-auto justify-between sm:justify-start">
              {[
                { id: "today", label: "اليوم" },
                { id: "week", label: "هذا الأسبوع" },
                { id: "month", label: "هذا الشهر" },
                { id: "custom", label: "نطاق مخصص (من - إلى)" },
                { id: "all", label: "الإجمالي العام" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setTimeRange(tab.id as TimeRange)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all ${
                    timeRange === tab.id
                      ? "bg-gradient-to-r from-primary to-primary/80 text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence>
            {timeRange === "custom" && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="pt-3 border-t border-border/50 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs"
              >
                {/* من تاريخ */}
                <div className="relative">
                  <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    <span>من تاريخ (يوم/شهر/سنة):</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowStartPicker(!showStartPicker);
                      setStartStep("months");
                      setShowEndPicker(false);
                    }}
                    className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                  >
                    <span className={customStartDate ? "text-foreground font-mono font-bold" : "text-muted-foreground"}>
                      {customStartDate || "اختر بداية الفترة..."}
                    </span>
                    <div className="flex items-center gap-1">
                      {customStartDate && (
                        <X 
                          className="w-3.5 h-3.5 text-muted-foreground hover:text-rose-500 cursor-pointer" 
                          onClick={(e) => {
                            e.stopPropagation();
                            setCustomStartDate("");
                          }} 
                        />
                      )}
                      <Calendar className="w-4 h-4 text-primary" />
                    </div>
                  </button>

                  <AnimatePresence>
                    {showStartPicker && (
                      <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        className="absolute bottom-full mb-2 right-0 z-[99999] w-72 bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between border-b border-border/50 pb-2">
                            <button
                              type="button"
                              onClick={() => setStartYear((y) => y - 1)}
                              className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                            
                            <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                              <span>{startYear}</span>
                              {startMonthObj && startStep === "days" && (
                                <span>- {startMonthObj.num}</span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setStartYear((y) => y + 1)}
                              className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {startStep === "days" ? (
                            <div className="space-y-2">
                              <div className="flex justify-between items-center px-1 text-[11px]">
                                <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                <button
                                  type="button"
                                  onClick={() => setStartStep("months")}
                                  className="text-primary hover:underline font-bold text-[10px]"
                                >
                                  تغيير الشهر ({startMonthObj?.name || "اختر"})
                                </button>
                              </div>
                              <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto pt-1">
                                {daysInStartMonth.map((dayNum) => {
                                  const dateString = `${startYear}-${startMonthObj?.num || "01"}-${dayNum}`;
                                  const isSelected = customStartDate === dateString;
                                  return (
                                    <button
                                      key={dayNum}
                                      type="button"
                                      onClick={() => {
                                        setCustomStartDate(dateString);
                                        setShowStartPicker(false);
                                      }}
                                      className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                                        isSelected
                                          ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
                                          : "bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                      }`}
                                    >
                                      {dayNum}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-3 gap-2 pt-1">
                              {monthsList.map((m) => (
                                <button
                                  key={m.num}
                                  type="button"
                                  onClick={() => {
                                    setStartMonthObj(m);
                                    setStartStep("days");
                                    setCustomStartDate(`${startYear}-${m.num}`);
                                  }}
                                  className="p-2 rounded-xl text-xs font-bold transition-all bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                >
                                  {m.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* إلى تاريخ */}
                <div className="relative">
                  <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    <span>إلى تاريخ (يوم/شهر/سنة):</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowEndPicker(!showEndPicker);
                      setEndStep("months");
                      setShowStartPicker(false);
                    }}
                    className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                  >
                    <span className={customEndDate ? "text-foreground font-mono font-bold" : "text-muted-foreground"}>
                      {customEndDate || "اختر نهاية الفترة..."}
                    </span>
                    <div className="flex items-center gap-1">
                      {customEndDate && (
                        <X 
                          className="w-3.5 h-3.5 text-muted-foreground hover:text-rose-500 cursor-pointer" 
                          onClick={(e) => {
                            e.stopPropagation();
                            setCustomEndDate("");
                          }} 
                        />
                      )}
                      <Calendar className="w-4 h-4 text-primary" />
                    </div>
                  </button>

                  <AnimatePresence>
                    {showEndPicker && (
                      <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        className="absolute bottom-full mb-2 left-0 z-[99999] w-72 bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between border-b border-border/50 pb-2">
                            <button
                              type="button"
                              onClick={() => setEndYear((y) => y - 1)}
                              className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                            
                            <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                              <span>{endYear}</span>
                              {endMonthObj && endStep === "days" && (
                                <span>- {endMonthObj.num}</span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setEndYear((y) => y + 1)}
                              className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {endStep === "days" ? (
                            <div className="space-y-2">
                              <div className="flex justify-between items-center px-1 text-[11px]">
                                <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                <button
                                  type="button"
                                  onClick={() => setEndStep("months")}
                                  className="text-primary hover:underline font-bold text-[10px]"
                                >
                                  تغيير الشهر ({endMonthObj?.name || "اختر"})
                                </button>
                              </div>
                              <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto pt-1">
                                {daysInEndMonth.map((dayNum) => {
                                  const dateString = `${endYear}-${endMonthObj?.num || "01"}-${dayNum}`;
                                  const isSelected = customEndDate === dateString;
                                  return (
                                    <button
                                      key={dayNum}
                                      type="button"
                                      onClick={() => {
                                        setCustomEndDate(dateString);
                                        setShowEndPicker(false);
                                      }}
                                      className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                                        isSelected
                                          ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
                                          : "bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                      }`}
                                    >
                                      {dayNum}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-3 gap-2 pt-1">
                              {monthsList.map((m) => (
                                <button
                                  key={m.num}
                                  type="button"
                                  onClick={() => {
                                    setEndMonthObj(m);
                                    setEndStep("days");
                                    setCustomEndDate(`${endYear}-${m.num}`);
                                  }}
                                  className="p-2 rounded-xl text-xs font-bold transition-all bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                >
                                  {m.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 🎯 4. شبكة البطاقات المترية المتبقية (3 كروت سفلية) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MetricCard title="العملاء النشطين" value={stats.activeCustomers.toString()} icon={Users} />
          <MetricCard title="المحصل بالفترة" value={`${filteredCollectedAmount.toLocaleString()} د.ع`} icon={Coins} />
          <MetricCard title="متوسط الفائدة" value={`${stats.avgInterest}%`} icon={Percent} />
        </div>

        {/* 📈 5. محاكي الأرباح بالكامل دون كارت التعثرات */}
        <div className="w-full">
          <ProfitSimulator 
            initialCapital={stats.totalRemainingCapital} 
            currentCapital={stats.totalRemainingCapital}
            defaultProfitMargin={stats.avgInterest || 20}
            monthlyCashFlow={expectedIncome.monthly + expectedIncome.daily * 30 + expectedIncome.weekly * 4} 
          />
        </div>

      </motion.div>
    </AnimatePresence>
  );
}