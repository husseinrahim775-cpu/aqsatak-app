"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useAuth } from "../../components/AuthProvider";
import {
  getUserInstallments,
  getUserPayments,
  InstallmentData,
  PaymentRecord,
  updateInstallment,
  deleteInstallment,
  addPenaltyRecord,
  calculateCustomerRisk,
  toggleCustomerBlacklist,
  CustomerRiskStatus,
} from "../../services/firestore";
import {
  Plus,
  Search,
  Eye,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  Clock,
  Users,
  Phone,
  ChevronRight,
  Layers,
  CheckSquare,
  Square,
  Calendar,
  Package,
  ChevronLeft,
  Image as ImageIcon,
  MessageSquare,
  Share2,
  QrCode,
  Sun,
  CalendarRange,
  CalendarDays,
  Check,
  FolderOpen,
  Pencil,
  FileText,
  BadgeAlert,
  Ban,
  UserCheck,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";

// تحميل نافذة الباركود ديناميكياً عند فتحها فقط لتقليل حجم حزمة الصفحة
const ContractQRModal = dynamic(
  () => import("../../components/ContractQRModal"),
  { ssr: false }
) as React.ComponentType<any>;

// أبعاد ورقة A4 القياسية بدقة 96 DPI (نسبة 1 : 1.414)
const A4_WIDTH = 794;
const A4_HEIGHT = 1123;
const A4_PADDING = 32;
const A4_CONTENT_MAX_HEIGHT = A4_HEIGHT - A4_PADDING * 2 - 44;
const INITIAL_VISIBLE_CUSTOMERS = 36;

type StatementBlock =
  | { id: string; type: "main-header" }
  | { id: string; type: "inst-header"; instIndex: number }
  | { id: string; type: "sched-head"; instIndex: number; isContinuation?: boolean }
  | { id: string; type: "sched-row"; instIndex: number; rowIndex: number }
  | { id: string; type: "pay-head"; instIndex: number; isContinuation?: boolean }
  | { id: string; type: "pay-row"; instIndex: number; rowIndex: number }
  | { id: string; type: "pay-empty"; instIndex: number };

interface ScheduleRowItem {
  index: number;
  dueDate: string;
  amount: number;
  isPaid: boolean;
  paidDate: string;
  isFromOldAgreement?: boolean;
  isFinalRemainder?: boolean;
}

interface NextDueInfo {
  amount: number;
  dueDate: string;
}

interface GroupedCustomer {
  customerKey: string;
  customerName: string;
  phoneNumber: string;
  address: string;
  installments: InstallmentData[];
  nextDueByInstId: Record<string, NextDueInfo>;
  totalOriginalDue: number;
  totalPaid: number;
  totalRemaining: number;
  totalDueInstallment: number;
  isFullyPaid: boolean;
  riskStatus: CustomerRiskStatus;
  latestAddedAt: number;
}

// تحويل أي صيغة تاريخ (نص، ISO، أو Firestore Timestamp) إلى كائن Date صالح بدون انزياح
const parseAnyDate = (dateVal: any): Date | null => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) {
    return isNaN(dateVal.getTime()) ? null : dateVal;
  }
  if (typeof dateVal === "object") {
    if (typeof dateVal.toDate === "function") {
      const d = dateVal.toDate();
      return isNaN(d.getTime()) ? null : d;
    }
    if (typeof dateVal.seconds === "number") {
      const d = new Date(dateVal.seconds * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  const str = String(dateVal).trim();
  if (!str) return null;

  const ymdMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]) - 1;
    const d = Number(ymdMatch[3]);
    const parsed = new Date(y, m, d);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  const ymMatch = str.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]) - 1;
    const parsed = new Date(y, m, 1);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  const fallback = new Date(str);
  return isNaN(fallback.getTime()) ? null : fallback;
};

// تنسيق التاريخ بصيغة YYYY-MM-DD ثابتة
const formatDateYMD = (dateVal: any): string => {
  if (!dateVal) return "";
  if (typeof dateVal === "string") {
    const trimmed = dateVal.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = parseAnyDate(dateVal);
  if (!d) return typeof dateVal === "string" ? dateVal : "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

// ترتيب الدفعات زمنياً بالتسلسل الصحيح
const sortPaymentsChronologically = (list: PaymentRecord[]): PaymentRecord[] => {
  return [...list].sort((a, b) => {
    const targetA = parseAnyDate(a.targetMonth)?.getTime();
    const targetB = parseAnyDate(b.targetMonth)?.getTime();
    if (targetA && targetB && targetA !== targetB) {
      return targetA - targetB;
    }
    const paidA = parseAnyDate(a.paidAt || a.createdAt || a.targetMonth)?.getTime() || 0;
    const paidB = parseAnyDate(b.paidAt || b.createdAt || b.targetMonth)?.getTime() || 0;
    return paidA - paidB;
  });
};

// حساب تاريخ الاستحقاق لكل فترة بالترتيب (يومي / أسبوعي / شهري)
const getDueDate = (
  startDateStr: any,
  index: number,
  period?: string,
  fallbackCreatedAt?: any
): string => {
  const baseDate = parseAnyDate(startDateStr) || parseAnyDate(fallbackCreatedAt) || new Date();
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth() + 1;
  const day = baseDate.getDate();

  let date: Date;
  if (period === "daily") {
    date = new Date(year, month - 1, day + index);
  } else if (period === "weekly") {
    date = new Date(year, month - 1, day + index * 7);
  } else {
    const totalMonths = month - 1 + index;
    const targetYear = year + Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const daysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    date = new Date(targetYear, targetMonth, Math.min(day, daysInTargetMonth));
  }

  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

// بناء جدول الدفعات بالترتيب الزمني وحصر فرق المتبقي في الدفعة الأخيرة فقط
const buildInstallmentSchedule = (
  item: InstallmentData,
  sortedInstPayments: PaymentRecord[]
): ScheduleRowItem[] => {
  const sortedPaid = sortedInstPayments;
  const lockedPaidCount = Math.min(
    Number((item as any).rescheduledPaidCount) || 0,
    sortedPaid.length
  );
  const totalMonths = Math.max(0, Number(item.months) || 0);
  const currentInstallmentAmount = Math.round(Number(item.monthlyInstallment) || 0);

  const totalPaidSoFar = sortedPaid.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0
  );
  const exactTotalContract = Math.max(
    0,
    (Number(item.totalDue) || 0) + totalPaidSoFar
  );

  const rows: ScheduleRowItem[] = [];

  if (lockedPaidCount > 0) {
    let lockedPaidSum = 0;

    // 1) الدفعات المسددة مسبقاً على الاتفاق القديم
    for (let i = 0; i < lockedPaidCount; i++) {
      const p = sortedPaid[i];
      const paidAmt = Math.round(Number(p.amount) || 0);
      lockedPaidSum += paidAmt;

      const dueLabel = p.targetMonth
        ? p.targetMonth
        : getDueDate(item.startDate, i, item.paymentPeriod, (item as any).createdAt);

      rows.push({
        index: rows.length,
        dueDate: dueLabel,
        amount: paidAmt,
        isPaid: true,
        paidDate: formatDateYMD(p.paidAt || p.createdAt) || "-",
        isFromOldAgreement: true,
      });
    }

    // 2) الفترات المتبقية بعد إعادة الجدولة بالترتيب الزمني
    const remainingCount = Math.max(0, totalMonths - lockedPaidCount);
    const rescheduleStart = (item as any).rescheduledStartDate || item.startDate;
    const postReschedulePayments = sortedPaid.slice(lockedPaidCount);
    const usedNewIds = new Set<string>();

    const targetTotalForRemaining = Math.max(0, exactTotalContract - lockedPaidSum);
    let accumulatedRemaining = 0;

    for (let r = 0; r < remainingCount; r++) {
      const dueDateFormatted = getDueDate(
        rescheduleStart,
        r,
        item.paymentPeriod,
        (item as any).createdAt
      );
      const [year, month] = dueDateFormatted.split("-");
      const targetMonthString = `${year}-${month}`;

      const matched =
        postReschedulePayments.find((p, idx) => {
          const pKey = p.id || `new-${idx}`;
          if (usedNewIds.has(pKey)) return false;
          return p.targetMonth === dueDateFormatted || p.targetMonth === targetMonthString;
        }) ||
        (item.paymentPeriod === "monthly"
          ? postReschedulePayments.find((p, idx) => {
              const pKey = p.id || `new-${idx}`;
              if (usedNewIds.has(pKey)) return false;
              return Boolean(p.targetMonth && p.targetMonth.startsWith(targetMonthString));
            })
          : undefined) ||
        postReschedulePayments.find((p, idx) => {
          const pKey = p.id || `new-${idx}`;
          if (usedNewIds.has(pKey)) return false;
          return !p.targetMonth;
        });

      if (matched) {
        usedNewIds.add(matched.id || `new-${postReschedulePayments.indexOf(matched)}`);
      }

      const isLastRow = r === remainingCount - 1;
      let rowAmount = currentInstallmentAmount;

      if (matched) {
        rowAmount = Math.round(Number(matched.amount) || currentInstallmentAmount);
      } else if (targetTotalForRemaining > 0) {
        const leftToPay = Math.max(0, Math.round(targetTotalForRemaining - accumulatedRemaining));
        if (leftToPay <= 0) continue;
        rowAmount = isLastRow ? leftToPay : Math.min(currentInstallmentAmount, leftToPay);
      }

      accumulatedRemaining += rowAmount;

      rows.push({
        index: rows.length,
        dueDate: dueDateFormatted,
        amount: rowAmount,
        isPaid: Boolean(matched),
        paidDate: matched ? formatDateYMD(matched.paidAt || matched.createdAt) || "-" : "-",
        isFromOldAgreement: false,
        isFinalRemainder: isLastRow && rowAmount > 0 && rowAmount !== currentInstallmentAmount,
      });
    }

    return rows;
  }

  // الحالة القياسية: قراءة كل الفترات بالترتيب وحصر فرق المتبقي في الدفعة الأخيرة
  const usedIds = new Set<string>();
  let accumulatedStandard = 0;

  for (let mIdx = 0; mIdx < totalMonths; mIdx++) {
    const dueDateFormatted = getDueDate(
      item.startDate,
      mIdx,
      item.paymentPeriod,
      (item as any).createdAt
    );
    const [year, month] = dueDateFormatted.split("-");
    const targetMonthString = `${year}-${month}`;

    const matched =
      sortedPaid.find((p, idx) => {
        const pKey = p.id || `pay-${idx}`;
        if (usedIds.has(pKey)) return false;
        return p.targetMonth === dueDateFormatted || p.targetMonth === targetMonthString;
      }) ||
      (item.paymentPeriod === "monthly"
        ? sortedPaid.find((p, idx) => {
            const pKey = p.id || `pay-${idx}`;
            if (usedIds.has(pKey)) return false;
            return Boolean(p.targetMonth && p.targetMonth.startsWith(targetMonthString));
          })
        : undefined) ||
      sortedPaid.find((p, idx) => {
        const pKey = p.id || `pay-${idx}`;
        if (usedIds.has(pKey)) return false;
        return !p.targetMonth;
      });

    if (matched) {
      usedIds.add(matched.id || `pay-${sortedPaid.indexOf(matched)}`);
    }

    const isPaid =
      Boolean(matched) ||
      Boolean(item.paidMonths?.includes(dueDateFormatted)) ||
      Boolean(item.paidMonths?.includes(targetMonthString));

    const isLastRow = mIdx === totalMonths - 1;
    let rowAmount = currentInstallmentAmount;

    if (matched) {
      rowAmount = Math.round(Number(matched.amount) || currentInstallmentAmount);
    } else if (exactTotalContract > 0) {
      const leftToPay = Math.max(0, Math.round(exactTotalContract - accumulatedStandard));
      if (leftToPay <= 0 && !isPaid) continue;
      rowAmount = isLastRow ? leftToPay : Math.min(currentInstallmentAmount, leftToPay);
    }

    accumulatedStandard += rowAmount;

    rows.push({
      index: rows.length,
      dueDate: dueDateFormatted,
      amount: rowAmount,
      isPaid,
      paidDate: matched ? formatDateYMD(matched.paidAt || matched.createdAt) || "-" : "-",
      isFromOldAgreement: false,
      isFinalRemainder: isLastRow && rowAmount > 0 && rowAmount !== currentInstallmentAmount,
    });
  }

  return rows;
};

// جلب القسط المستحق القادم وتاريخه بالترتيب الزمني مباشرة بعد آخر فترة مسددة
const getNextDueInstallmentInfo = (
  inst: InstallmentData,
  sortedInstPayments: PaymentRecord[]
): NextDueInfo => {
  const remaining = Math.max(0, Number(inst.totalDue) || 0);
  if (remaining <= 0) return { amount: 0, dueDate: "" };

  const baseInstallment = Math.max(0, Number(inst.monthlyInstallment) || 0);
  const scheduleRows = buildInstallmentSchedule(inst, sortedInstPayments);

  // البحث بالترتيب الزمني عن أول فترة غير مسددة
  const nextUnpaidRow = scheduleRows.find((row) => !row.isPaid);

  if (nextUnpaidRow) {
    const dueAmount =
      nextUnpaidRow.amount > 0
        ? Math.min(nextUnpaidRow.amount, remaining)
        : baseInstallment > 0
        ? Math.min(baseInstallment, remaining)
        : remaining;

    return {
      amount: dueAmount,
      dueDate: nextUnpaidRow.dueDate,
    };
  }

  return {
    amount: baseInstallment > 0 ? Math.min(baseInstallment, remaining) : remaining,
    dueDate: formatDateYMD(inst.startDate || (inst as any).createdAt),
  };
};

// ترتيب الأقساط زمنياً حسب تاريخ البدء
const sortInstallmentsChronologically = (list: InstallmentData[]): InstallmentData[] => {
  return [...list].sort((a, b) => {
    const dateA = parseAnyDate(a.startDate || (a as any).createdAt)?.getTime() || 0;
    const dateB = parseAnyDate(b.startDate || (b as any).createdAt)?.getTime() || 0;
    return dateA - dateB;
  });
};

// دالة تفقيط وتسهيل قراءة المبالغ المالية بالعربية
const formatArabicCurrency = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val)) || Number(val) === 0) return "";
  const num = Number(val);

  if (num >= 1000000000) {
    const bil = Math.floor(num / 1000000000);
    const rem = num % 1000000000;
    return `${bil} مليار ${rem > 0 ? "و " + formatArabicCurrency(rem) : "د.ع"}`;
  }
  if (num >= 1000000) {
    const mil = Math.floor(num / 1000000);
    const rem = num % 1000000;
    return `${mil} مليون ${rem > 0 ? "و " + formatArabicCurrency(rem) : "د.ع"}`;
  }
  if (num >= 1000) {
    const th = Math.floor(num / 1000);
    const rem = num % 1000;
    return `${th} ألف ${rem > 0 ? "و " + rem + " د.ع" : "د.ع"}`;
  }
  return `${num.toLocaleString("en-US")} د.ع`;
};

// تحويل النص المنسق بالفواصل إلى رقم صافي
const parseFormattedNumber = (val: string): number | "" => {
  const clean = val.replace(/,/g, "").trim();
  if (clean === "" || isNaN(Number(clean))) return "";
  return Number(clean);
};

// تنسيق العرض للمستخدم بالفواصل
const formatInputDisplay = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val))) return "";
  return val.toLocaleString("en-US");
};

const MONTHS_LIST = [
  { num: "01", name: "شهر 1" },
  { num: "02", name: "شهر 2" },
  { num: "03", name: "شهر 3" },
  { num: "04", name: "شهر 4" },
  { num: "05", name: "شهر 5" },
  { num: "06", name: "شهر 6" },
  { num: "07", name: "شهر 7" },
  { num: "08", name: "شهر 8" },
  { num: "09", name: "شهر 9" },
  { num: "10", name: "شهر 10" },
  { num: "11", name: "شهر 11" },
  { num: "12", name: "شهر 12" },
];

const EMPTY_PAYMENTS: PaymentRecord[] = [];

export default function CustomersPage() {
  const { user, userData } = useAuth() as any;
  const ownerUid = user?.uid || null;

  const [installments, setInstallments] = useState<InstallmentData[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "completed" | "blacklist"
  >("all");
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_CUSTOMERS);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // حالات نظام فصل الدفاتر المماثلة للداشبورد (تحديد متعدد)
  const [isBookMode, setIsBookMode] = useState(false);
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>([
    "monthly",
    "weekly",
    "daily",
  ]);

  const togglePeriodFilter = (period: string) => {
    if (selectedPeriods.includes(period)) {
      if (selectedPeriods.length === 1) return;
      setSelectedPeriods(selectedPeriods.filter((p) => p !== period));
    } else {
      setSelectedPeriods([...selectedPeriods, period]);
    }
  };

  // إعادة ضبط عداد العرض التدريجي عند تغيير البحث أو الفلترة
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_CUSTOMERS);
  }, [deferredSearch, statusFilter, isBookMode, selectedPeriods]);

  // فحص الصلاحيات الأمنية
  const isEmployee = userData?.role === "employee";
  const canDeleteOrEdit = !isEmployee || !!userData?.permissions?.canDeleteOrEdit;

  const [editingCustomer, setEditingCustomer] = useState<GroupedCustomer | null>(null);
  const [selectedInstallmentId, setSelectedInstallmentId] = useState<string>("");

  // نموذج التعديل الشامل لكل تفاصيل العقد والعميل
  const [editForm, setEditForm] = useState({
    customerName: "",
    phoneNumber: "",
    address: "",
    guarantorName: "",
    guarantorPhone: "",
    productName: "",
    purchasePrice: "" as number | "",
    profitMargin: "40" as number | string,
    productPrice: "" as number | "",
    downPayment: "" as number | "",
    monthlyInstallment: "" as number | "",
    paymentPeriod: "monthly" as "daily" | "weekly" | "monthly",
    startDate: "",
  });

  // حالات التقويم المخصص للنموذج
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonthObj, setSelectedMonthObj] = useState<{
    num: string;
    name: string;
  } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [datePickerStep, setDatePickerStep] = useState<"months" | "days">("months");

  const [isSaving, setIsSaving] = useState(false);

  const [isFineModalOpen, setIsFineModalOpen] = useState(false);
  const [fineCustomer, setFineCustomer] = useState<GroupedCustomer | null>(null);
  const [fineForm, setFineForm] = useState({ installmentId: "", amount: "", reason: "" });
  const [isSavingFine, setIsSavingFine] = useState(false);

  // حالة مودال الحظر / القائمة السوداء
  const [blacklistModalCust, setBlacklistModalCust] = useState<GroupedCustomer | null>(
    null
  );
  const [blacklistReasonInput, setBlacklistReasonInput] = useState("");
  const [isSavingBlacklist, setIsSavingBlacklist] = useState(false);

  // حالة مودال باركود كشف حساب العميل (QR)
  const [qrCustomer, setQrCustomer] = useState<GroupedCustomer | null>(null);

  // =========================================================================
  // حالات كشف حساب العميل وتقسيمه تلقائياً إلى صفحات A4 (صور + PDF + واتساب)
  // =========================================================================
  const [printModalCustomer, setPrintModalCustomer] = useState<GroupedCustomer | null>(
    null
  );
  const [statementCustomer, setStatementCustomer] = useState<GroupedCustomer | null>(null);
  const [selectedPrintInstIds, setSelectedPrintInstIds] = useState<string[]>([]);
  const [includeScheduleInPrint, setIncludeScheduleInPrint] = useState(true);
  const [includePaymentsInPrint, setIncludePaymentsInPrint] = useState(true);
  const [isStatementPreviewOpen, setIsStatementPreviewOpen] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [paginatedA4Pages, setPaginatedA4Pages] = useState<StatementBlock[][]>([]);
  const [previewScale, setPreviewScale] = useState(1);

  const measureContainerRef = useRef<HTMLDivElement>(null);
  const a4PageRefs = useRef<(HTMLDivElement | null)[]>([]);

  // حساب مقياس العرض لمعاينة أوراق A4 على شاشة الهاتف بدون انقطاع
  useEffect(() => {
    if (!isStatementPreviewOpen) return;
    const updateScale = () => {
      const availableW = Math.min(window.innerWidth - 24, A4_WIDTH);
      setPreviewScale(Math.min(1, availableW / A4_WIDTH));
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, [isStatementPreviewOpen]);

  const daysInSelectedMonth = useMemo(() => {
    if (!selectedMonthObj) return [];
    const monthIndex = parseInt(selectedMonthObj.num, 10) - 1;
    const count = new Date(selectedYear, monthIndex + 1, 0).getDate();
    const daysArr: string[] = [];
    for (let i = 1; i <= count; i++) {
      daysArr.push(String(i).padStart(2, "0"));
    }
    return daysArr;
  }, [selectedYear, selectedMonthObj]);

  const addAmount = (
    currentVal: number | "",
    setterFunc: (v: number | "") => void,
    multiplierOrAdd: number,
    isMultiplier = false
  ) => {
    const base = Number(currentVal) || 0;
    if (isMultiplier) {
      setterFunc(base === 0 ? multiplierOrAdd : base * multiplierOrAdd);
    } else {
      setterFunc(base + multiplierOrAdd);
    }
  };

  const fetchData = useCallback(
    async (silent = false) => {
      if (!ownerUid) {
        setIsLoadingData(false);
        return;
      }
      if (!silent) setIsLoadingData(true);
      try {
        const [instData, payData] = await Promise.all([
          getUserInstallments(ownerUid),
          getUserPayments(ownerUid),
        ]);
        setInstallments(instData || []);
        setPayments(payData || []);
      } catch (error) {
        console.error("خطأ في جلب بيانات العملاء:", error);
      } finally {
        setIsLoadingData(false);
      }
    },
    [ownerUid]
  );

  useEffect(() => {
    let cancelled = false;
    if (!ownerUid) {
      setIsLoadingData(false);
      return;
    }

    setIsLoadingData(true);
    Promise.all([getUserInstallments(ownerUid), getUserPayments(ownerUid)])
      .then(([instData, payData]) => {
        if (cancelled) return;
        setInstallments(instData || []);
        setPayments(payData || []);
      })
      .catch((error) => {
        if (!cancelled) console.error("خطأ في جلب بيانات العملاء:", error);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingData(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ownerUid]);

  // ⚡ فهرسة الدفعات وترتيبها زمنياً مرة واحدة فقط بدلاً من الفلترة المتكررة O(N*M)
  const paymentsByInstallmentId = useMemo(() => {
    const map = new Map<string, PaymentRecord[]>();
    for (let i = 0; i < payments.length; i++) {
      const p = payments[i];
      if (!p.installmentId) continue;
      let list = map.get(p.installmentId);
      if (!list) {
        list = [];
        map.set(p.installmentId, list);
      }
      list.push(p);
    }
    map.forEach((list, id) => {
      if (list.length > 1) {
        map.set(id, sortPaymentsChronologically(list));
      }
    });
    return map;
  }, [payments]);

  // ⚡ تجميع العملاء وحساب المخاطر والقسط القادم مرة واحدة (معزول عن البحث والتبويبات)
  const allGroupedCustomers = useMemo(() => {
    const map = new Map<
      string,
      { customer: GroupedCustomer; customerPayments: PaymentRecord[] }
    >();

    for (let i = 0; i < installments.length; i++) {
      const item = installments[i];
      const instPeriod = item.paymentPeriod || "monthly";
      if (isBookMode && !selectedPeriods.includes(instPeriod)) {
        continue;
      }

      const key = item.phoneNumber?.trim() || item.customerName?.trim();
      if (!key) continue;

      let entry = map.get(key);
      if (!entry) {
        entry = {
          customer: {
            customerKey: key,
            customerName: item.customerName,
            phoneNumber: item.phoneNumber,
            address: item.address,
            installments: [],
            nextDueByInstId: {},
            totalOriginalDue: 0,
            totalPaid: 0,
            totalRemaining: 0,
            totalDueInstallment: 0,
            isFullyPaid: false,
            riskStatus: {
              level: "excellent",
              label: "🟢 عميل ممتاز",
              color:
                "bg-emerald-500/10 text-emerald-600 border-emerald-500/20 font-bold",
              isBlacklisted: false,
              maxDaysOverdue: 0,
            },
            latestAddedAt: 0,
          },
          customerPayments: [],
        };
        map.set(key, entry);
      }

      const cust = entry.customer;
      cust.installments.push(item);

      const itemAddedTime =
        parseAnyDate((item as any).createdAt)?.getTime() ||
        parseAnyDate(item.startDate)?.getTime() ||
        0;
      if (itemAddedTime > cust.latestAddedAt) {
        cust.latestAddedAt = itemAddedTime;
      }

      const instPayments =
        (item.id && paymentsByInstallmentId.get(item.id)) || EMPTY_PAYMENTS;
      if (instPayments.length > 0) {
        for (let pIdx = 0; pIdx < instPayments.length; pIdx++) {
          entry.customerPayments.push(instPayments[pIdx]);
        }
      }

      const paidForInst = instPayments.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );

      const remainingForInst = Math.max(0, Number(item.totalDue) || 0);
      const financedFromPrice = Math.max(
        0,
        (Number(item.productPrice) || 0) - (Number(item.downPayment) || 0)
      );
      const originalForInst =
        financedFromPrice > 0 ? financedFromPrice : remainingForInst + paidForInst;
      const nextDueInfo = getNextDueInstallmentInfo(item, instPayments);

      const instLookupKey = item.id || String(cust.installments.length - 1);
      cust.nextDueByInstId[instLookupKey] = nextDueInfo;

      cust.totalOriginalDue += originalForInst;
      cust.totalRemaining += remainingForInst;
      cust.totalPaid += paidForInst;
      cust.totalDueInstallment += nextDueInfo.amount;
    }

    const result: GroupedCustomer[] = [];

    map.forEach(({ customer: cust, customerPayments }) => {
      cust.installments = sortInstallmentsChronologically(cust.installments);
      cust.isFullyPaid = cust.totalRemaining <= 0;

      // تمرير دفعات هذا العميل فقط بدلاً من جميع دفعات المنظومة
      cust.riskStatus = calculateCustomerRisk(
        cust.installments,
        customerPayments,
        cust.installments.some((i) => i.isBlacklisted)
      );

      result.push(cust);
    });

    // ترتيب العملاء بحيث يظهر أحدث عميل أو أحدث قسط مضاف في البداية
    result.sort((a, b) => b.latestAddedAt - a.latestAddedAt);

    return result;
  }, [installments, paymentsByInstallmentId, isBookMode, selectedPeriods]);

  // ⚡ فلترة سريعة فورية بالبحث والتبويبات بدون إعادة تجميع البيانات
  const groupedCustomers = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();

    return allGroupedCustomers.filter((cust) => {
      if (statusFilter === "active" && cust.isFullyPaid) return false;
      if (statusFilter === "completed" && !cust.isFullyPaid) return false;
      if (statusFilter === "blacklist" && !cust.riskStatus.isBlacklisted) return false;

      if (!query) return true;
      return (
        Boolean(cust.customerName?.toLowerCase().includes(query)) ||
        Boolean(cust.phoneNumber?.includes(query))
      );
    });
  }, [allGroupedCustomers, deferredSearch, statusFilter]);

  const visibleCustomers = useMemo(
    () => groupedCustomers.slice(0, visibleCount),
    [groupedCustomers, visibleCount]
  );

  // =========================================================================
  // إعداد كشف الحساب وتجهيز الكتل للتقسيم الذكي على صفحات A4
  // =========================================================================
  const openPrintModal = (customer: GroupedCustomer) => {
    const allIds = customer.installments.map((inst, idx) => inst.id || String(idx));
    setSelectedPrintInstIds(allIds);
    setStatementCustomer(customer);
    setPrintModalCustomer(customer);
  };

  const togglePrintInstallment = (id: string) => {
    setSelectedPrintInstIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllPrint = () => {
    if (!printModalCustomer) return;
    const allIds = printModalCustomer.installments.map(
      (inst, idx) => inst.id || String(idx)
    );
    if (selectedPrintInstIds.length === allIds.length) {
      setSelectedPrintInstIds([]);
    } else {
      setSelectedPrintInstIds(allIds);
    }
  };

  const activeStatementCustomer = printModalCustomer || statementCustomer;

  const chosenStatementInstallments = useMemo(() => {
    if (!activeStatementCustomer) return [];
    return activeStatementCustomer.installments.filter((inst, idx) =>
      selectedPrintInstIds.includes(inst.id || String(idx))
    );
  }, [activeStatementCustomer, selectedPrintInstIds]);

  const statementSummary = useMemo(() => {
    let totalProductPrice = 0;
    let totalDownPayment = 0;
    let totalDue = 0;
    let totalPaid = 0;
    let totalRemaining = 0;

    chosenStatementInstallments.forEach((inst) => {
      const price = Number(inst.productPrice) || 0;
      const down = Number(inst.downPayment) || 0;
      const remaining = Math.max(0, Number(inst.totalDue) || 0);
      const instPayments =
        (inst.id && paymentsByInstallmentId.get(inst.id)) || EMPTY_PAYMENTS;
      const instPaid = instPayments.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );

      const financedFromPrice = Math.max(0, price - down);
      const originalInstallment =
        financedFromPrice > 0 ? financedFromPrice : remaining + instPaid;

      totalProductPrice += price;
      totalDownPayment += down;
      totalDue += originalInstallment;
      totalRemaining += remaining;
      totalPaid += instPaid;
    });

    return {
      count: chosenStatementInstallments.length,
      totalProductPrice,
      totalDownPayment,
      totalDue,
      totalPaid,
      totalRemaining,
    };
  }, [chosenStatementInstallments, paymentsByInstallmentId]);

  // ⚡ بناء جداول الأقساط المحددة لكشف الحساب مرة واحدة فقط بدلاً من إعادة بنائها لكل صف
  const statementSchedulesByKey = useMemo(() => {
    const map = new Map<string, ScheduleRowItem[]>();
    if (!statementCustomer || !includeScheduleInPrint) return map;

    chosenStatementInstallments.forEach((inst, instIndex) => {
      const key = inst.id || String(instIndex);
      const instPayments =
        (inst.id && paymentsByInstallmentId.get(inst.id)) || EMPTY_PAYMENTS;
      map.set(key, buildInstallmentSchedule(inst, instPayments));
    });

    return map;
  }, [
    statementCustomer,
    chosenStatementInstallments,
    includeScheduleInPrint,
    paymentsByInstallmentId,
  ]);

  // بناء قائمة الكتل الذرية للكشف (رأس الكشف + كل قسط + أسطر الجداول)
  const statementBlocks = useMemo<StatementBlock[]>(() => {
    if (!statementCustomer) return [];
    const blocks: StatementBlock[] = [{ id: "main-header", type: "main-header" }];

    chosenStatementInstallments.forEach((inst, instIndex) => {
      blocks.push({ id: `inst-${instIndex}-header`, type: "inst-header", instIndex });

      const instPayments =
        (inst.id && paymentsByInstallmentId.get(inst.id)) || EMPTY_PAYMENTS;

      if (includeScheduleInPrint) {
        blocks.push({
          id: `inst-${instIndex}-sched-head`,
          type: "sched-head",
          instIndex,
        });
        const scheduleRows =
          statementSchedulesByKey.get(inst.id || String(instIndex)) || [];
        for (let rowIndex = 0; rowIndex < scheduleRows.length; rowIndex++) {
          blocks.push({
            id: `inst-${instIndex}-sched-row-${rowIndex}`,
            type: "sched-row",
            instIndex,
            rowIndex,
          });
        }
      }

      if (includePaymentsInPrint) {
        blocks.push({
          id: `inst-${instIndex}-pay-head`,
          type: "pay-head",
          instIndex,
        });
        if (instPayments.length === 0) {
          blocks.push({
            id: `inst-${instIndex}-pay-empty`,
            type: "pay-empty",
            instIndex,
          });
        } else {
          for (let rowIndex = 0; rowIndex < instPayments.length; rowIndex++) {
            blocks.push({
              id: `inst-${instIndex}-pay-row-${rowIndex}`,
              type: "pay-row",
              instIndex,
              rowIndex,
            });
          }
        }
      }
    });

    return blocks;
  }, [
    statementCustomer,
    chosenStatementInstallments,
    includeScheduleInPrint,
    includePaymentsInPrint,
    paymentsByInstallmentId,
    statementSchedulesByKey,
  ]);

  // قياس ارتفاع كل كتلة مع الهوامش وتوزيعها تلقائياً على صفحات A4 (ورقة 1، ورقة 2، ...)
  useEffect(() => {
    if (!isStatementPreviewOpen || !statementCustomer) return;

    a4PageRefs.current = [];

    const timer = setTimeout(() => {
      const container = measureContainerRef.current;
      if (!container) return;

      const heights: Record<string, number> = {};
      statementBlocks.forEach((b) => {
        const el = container.querySelector(
          `[data-block-id="${b.id}"]`
        ) as HTMLElement | null;
        if (el) {
          const style = window.getComputedStyle(el);
          const marginTop = parseFloat(style.marginTop) || 0;
          const marginBottom = parseFloat(style.marginBottom) || 0;
          heights[b.id] = el.offsetHeight + marginTop + marginBottom;
        } else {
          heights[b.id] = 36;
        }
      });

      const pages: StatementBlock[][] = [];
      let currentPage: StatementBlock[] = [];
      let currentH = 0;

      const startNewPage = () => {
        if (currentPage.length > 0) {
          pages.push(currentPage);
        }
        currentPage = [];
        currentH = 0;
      };

      for (let i = 0; i < statementBlocks.length; i++) {
        const block = statementBlocks[i];
        const h = heights[block.id] || 36;

        // لا نضع ترويسة قسط في آخر الورقة وحدها بدون أي صف تحتها
        if (block.type === "inst-header") {
          const nextBlock = statementBlocks[i + 1];
          const nextH = nextBlock ? heights[nextBlock.id] || 40 : 0;
          if (
            currentPage.length > 0 &&
            currentH + h + nextH + 40 > A4_CONTENT_MAX_HEIGHT
          ) {
            startNewPage();
          }
          currentPage.push(block);
          currentH += h;
          continue;
        }

        // لا نضع رأس جدول في آخر الورقة وحده بدون أول سطر
        if (block.type === "sched-head" || block.type === "pay-head") {
          const nextBlock = statementBlocks[i + 1];
          const nextH = nextBlock ? heights[nextBlock.id] || 34 : 0;
          if (currentPage.length > 0 && currentH + h + nextH > A4_CONTENT_MAX_HEIGHT) {
            startNewPage();
          }
          currentPage.push(block);
          currentH += h;
          continue;
        }

        // إذا تجاوز السطر ارتفاع ورقة A4 الحالية نفتح ورقة A4 جديدة ونكرر رأس الجدول تلقائياً
        if (currentPage.length > 0 && currentH + h > A4_CONTENT_MAX_HEIGHT) {
          startNewPage();

          if (block.type === "sched-row") {
            const headId = `inst-${block.instIndex}-sched-head`;
            const headH = heights[headId] || 56;
            currentPage.push({
              id: `${headId}-cont-${pages.length}`,
              type: "sched-head",
              instIndex: block.instIndex,
              isContinuation: true,
            });
            currentH += headH;
          } else if (block.type === "pay-row" || block.type === "pay-empty") {
            const headId = `inst-${block.instIndex}-pay-head`;
            const headH = heights[headId] || 56;
            currentPage.push({
              id: `${headId}-cont-${pages.length}`,
              type: "pay-head",
              instIndex: block.instIndex,
              isContinuation: true,
            });
            currentH += headH;
          }
        }

        currentPage.push(block);
        currentH += h;
      }

      if (currentPage.length > 0) {
        pages.push(currentPage);
      }

      setPaginatedA4Pages(pages);
    }, 80);

    return () => clearTimeout(timer);
  }, [isStatementPreviewOpen, statementCustomer, statementBlocks]);

  const handleOpenStatementPreview = () => {
    if (!printModalCustomer || chosenStatementInstallments.length === 0) {
      toast.error("يرجى تحديد قسط واحد على الأقل.");
      return;
    }
    setStatementCustomer(printModalCustomer);
    setPaginatedA4Pages([]);
    setPrintModalCustomer(null);
    setIsStatementPreviewOpen(true);
  };

  // تحويل كل ورقة A4 إلى صورة PNG مستقلة ومشاركتها للواتساب (مع تحميل المكتبة عند الحاجة فقط)
  const handleShareStatementAsA4Images = async () => {
    if (paginatedA4Pages.length === 0 || !statementCustomer) return;
    try {
      setIsGeneratingImage(true);
      toast.info(
        paginatedA4Pages.length > 1
          ? `جاري تجهيز (${paginatedA4Pages.length}) أوراق A4 بدقة عالية...`
          : "جاري تجهيز ورقة A4 بدقة عالية..."
      );

      const { toBlob } = await import("html-to-image");
      const generatedFiles: File[] = [];
      const customerCleanName = (statementCustomer.customerName || "عميل").replace(
        /\s+/g,
        "-"
      );

      for (let idx = 0; idx < paginatedA4Pages.length; idx++) {
        const pageNode = a4PageRefs.current[idx];
        if (!pageNode) continue;

        const captureOptions = {
          cacheBust: true,
          backgroundColor: "#ffffff",
          width: A4_WIDTH,
          height: A4_HEIGHT,
          pixelRatio: 2.5,
        };

        // تمرير أولي لضمان رسم الخطوط والحدود في متصفح الآيفون
        await toBlob(pageNode, captureOptions);
        const blob = await toBlob(pageNode, captureOptions);

        if (blob) {
          const fileName =
            paginatedA4Pages.length > 1
              ? `كشف-حساب-${customerCleanName}-ورقة-${idx + 1}.png`
              : `كشف-حساب-${customerCleanName}.png`;
          generatedFiles.push(new File([blob], fileName, { type: "image/png" }));
        }
      }

      if (generatedFiles.length === 0) {
        toast.error("تعذر إنشاء الصور، يرجى المحاولة مرة أخرى.");
        return;
      }

      if (navigator.canShare && navigator.canShare({ files: generatedFiles })) {
        await navigator.share({
          files: generatedFiles,
          title: `كشف حساب - ${statementCustomer.customerName || ""}`,
        });
      } else {
        generatedFiles.forEach((file) => {
          const url = URL.createObjectURL(file);
          const link = document.createElement("a");
          link.href = url;
          link.download = file.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
        toast.success(`تم حفظ (${generatedFiles.length}) ورقة A4 بنجاح!`);
      }
    } catch (error: any) {
      if (error?.name !== "AbortError") {
        console.error("خطأ في إنشاء صور A4:", error);
        toast.error("حدث خطأ أثناء تجهيز أوراق A4.");
      }
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // إرسال كشف الحساب المفصل للزبون كنص مباشر عبر الواتساب
  const handleSendStatementToWhatsApp = () => {
    if (!statementCustomer?.phoneNumber) {
      toast.error("رقم هاتف العميل غير متوفر.");
      return;
    }
    let cleanPhone = statementCustomer.phoneNumber.replace(/[^0-9]/g, "");
    if (cleanPhone.startsWith("0")) {
      cleanPhone = "964" + cleanPhone.slice(1);
    }

    const todayStr = formatDateYMD(new Date());
    const lines: string[] = [
      `📄 *كشف حساب عميل*`,
      `التاريخ: ${todayStr}`,
      `الاسم: *${statementCustomer.customerName}*`,
      `الهاتف: ${statementCustomer.phoneNumber}`,
      `----------------------------`,
      `💰 *الملخص المالي العام:*`,
      `• إجمالي المقسط: ${Math.round(statementSummary.totalDue).toLocaleString("en-US")} د.ع`,
      `• إجمالي المسدد: ${Math.round(statementSummary.totalPaid).toLocaleString("en-US")} د.ع`,
      `• *المتبقي بذمتكم:* *${Math.round(statementSummary.totalRemaining).toLocaleString("en-US")} د.ع*`,
      `----------------------------`,
    ];

    chosenStatementInstallments.forEach((inst, idx) => {
      const instPayments =
        (inst.id && paymentsByInstallmentId.get(inst.id)) || EMPTY_PAYMENTS;
      const instPaid = instPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const instRem = Math.max(0, Number(inst.totalDue) || 0);
      const financedFromPrice = Math.max(
        0,
        (Number(inst.productPrice) || 0) - (Number(inst.downPayment) || 0)
      );
      const instOriginal =
        financedFromPrice > 0 ? financedFromPrice : instRem + instPaid;
      const pLabel =
        inst.paymentPeriod === "daily"
          ? "يومي"
          : inst.paymentPeriod === "weekly"
          ? "أسبوعي"
          : "شهري";

      lines.push(`*${idx + 1}. ${inst.productName}* (${pLabel})`);
      lines.push(`   - المقسط: ${Math.round(instOriginal).toLocaleString("en-US")} د.ع`);
      lines.push(`   - المسدد: ${Math.round(instPaid).toLocaleString("en-US")} د.ع`);
      lines.push(`   - المتبقي: *${Math.round(instRem).toLocaleString("en-US")} د.ع*`);

      if (instPayments.length > 0) {
        lines.push(`   - الدفعات المسددة (${instPayments.length}):`);
        instPayments.forEach((p, pIdx) => {
          const pDate = formatDateYMD(p.paidAt || p.createdAt) || "-";
          lines.push(
            `     ${pIdx + 1}) ${Number(p.amount).toLocaleString("en-US")} د.ع (${pDate})`
          );
        });
      }
      lines.push(``);
    });

    const fullText = lines.join("\n");
    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(fullText)}`;
    window.location.href = waUrl;
  };

  // دالة رسم كل كتلة داخل ورقة A4 بدقة عالية وأعمدة ثابتة
  const renderStatementBlock = (block: StatementBlock) => {
    if (!statementCustomer) return null;

    if (block.type === "main-header") {
      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className="border-2 border-slate-900 rounded-2xl p-4 mb-4 bg-white"
        >
          <div className="flex justify-between items-center border-b-2 border-slate-300 pb-2.5 mb-3">
            <div>
              <h1 className="text-xl font-black text-slate-950">كشف حساب عميل</h1>
              <p className="text-xs text-slate-700 font-bold mt-0.5">
                يشمل ({chosenStatementInstallments.length}) من أصل (
                {statementCustomer.installments.length}) أقساط مسجلة
              </p>
            </div>
            <div className="text-xs font-bold text-slate-800 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-300">
              تاريخ الإصدار:{" "}
              <span className="font-mono font-black" dir="ltr">
                {formatDateYMD(new Date())}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs mb-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <div>
              <strong className="text-slate-600">اسم العميل:</strong>{" "}
              <span className="font-black text-slate-950">
                {statementCustomer.customerName}
              </span>
            </div>
            <div>
              <strong className="text-slate-600">رقم الهاتف:</strong>{" "}
              <span className="font-mono font-black text-slate-950" dir="ltr">
                {statementCustomer.phoneNumber}
              </span>
            </div>
            <div>
              <strong className="text-slate-600">العنوان:</strong>{" "}
              <span className="font-bold text-slate-900">
                {statementCustomer.address || "غير محدد"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2.5 text-center">
            <div className="bg-slate-100 p-2.5 rounded-xl border border-slate-300">
              <div className="text-[11px] text-slate-600 font-extrabold">
                إجمالي أسعار المنتجات
              </div>
              <div className="font-black text-sm mt-1 font-mono text-slate-950" dir="ltr">
                {Math.round(statementSummary.totalProductPrice).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-slate-100 p-2.5 rounded-xl border border-slate-300">
              <div className="text-[11px] text-slate-600 font-extrabold">
                إجمالي المبالغ المقسطة
              </div>
              <div className="font-black text-sm mt-1 font-mono text-slate-950" dir="ltr">
                {Math.round(statementSummary.totalDue).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-300">
              <div className="text-[11px] text-emerald-800 font-extrabold">
                إجمالي المسدد
              </div>
              <div
                className="font-black text-sm text-emerald-700 mt-1 font-mono"
                dir="ltr"
              >
                {Math.round(statementSummary.totalPaid).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-rose-50 p-2.5 rounded-xl border border-rose-300">
              <div className="text-[11px] text-rose-800 font-extrabold">
                المتبقي بذمة العميل
              </div>
              <div className="font-black text-sm text-rose-700 mt-1 font-mono" dir="ltr">
                {Math.round(statementSummary.totalRemaining).toLocaleString("en-US")} د.ع
              </div>
            </div>
          </div>
        </div>
      );
    }

    const inst = chosenStatementInstallments[block.instIndex];
    if (!inst) return null;

    const instPayments =
      (inst.id && paymentsByInstallmentId.get(inst.id)) || EMPTY_PAYMENTS;

    if (block.type === "inst-header") {
      const instPaidSum = instPayments.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );
      const instRemaining = Math.max(0, Number(inst.totalDue) || 0);
      const financedFromPrice = Math.max(
        0,
        (Number(inst.productPrice) || 0) - (Number(inst.downPayment) || 0)
      );
      const instOriginalDue =
        financedFromPrice > 0 ? financedFromPrice : instRemaining + instPaidSum;
      const periodLabel =
        inst.paymentPeriod === "daily"
          ? "يومي"
          : inst.paymentPeriod === "weekly"
          ? "أسبوعي"
          : "شهري";
      const periodUnit =
        inst.paymentPeriod === "daily"
          ? "يوم"
          : inst.paymentPeriod === "weekly"
          ? "أسبوع"
          : "شهر";
      const startFormatted =
        formatDateYMD(inst.startDate || (inst as any).createdAt) || "-";
      const isSummaryOnly = !includeScheduleInPrint && !includePaymentsInPrint;

      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className={`mt-3 border-2 border-slate-800 overflow-hidden bg-white ${
            isSummaryOnly ? "rounded-2xl" : "rounded-t-2xl"
          }`}
        >
          <div className="bg-slate-200 px-3.5 py-2 border-b-2 border-slate-800 flex justify-between items-center">
            <div className="font-black text-sm text-slate-950">
              {block.instIndex + 1}. المنتج: {inst.productName}
            </div>
            <div className="text-xs font-extrabold text-slate-800">
              النظام: {periodLabel} ({inst.months} {periodUnit}) | البدء:{" "}
              <span className="font-mono font-black" dir="ltr">
                {startFormatted}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2 p-2.5 bg-white text-[11px] text-center">
            <div className="bg-slate-50 p-1.5 rounded-lg border border-slate-300">
              <div className="text-slate-600 font-bold">سعر المنتج</div>
              <div className="font-black mt-0.5 font-mono text-slate-950" dir="ltr">
                {Number(inst.productPrice).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-slate-50 p-1.5 rounded-lg border border-slate-300">
              <div className="text-slate-600 font-bold">المقدمة</div>
              <div className="font-black mt-0.5 font-mono text-slate-950" dir="ltr">
                {Number(inst.downPayment).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-slate-50 p-1.5 rounded-lg border border-slate-300">
              <div className="text-slate-600 font-bold">المبلغ المقسط</div>
              <div className="font-black mt-0.5 font-mono text-slate-950" dir="ltr">
                {Math.round(instOriginalDue).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-emerald-50 p-1.5 rounded-lg border border-emerald-300">
              <div className="text-emerald-800 font-bold">إجمالي المسدد</div>
              <div
                className="font-black text-emerald-700 mt-0.5 font-mono"
                dir="ltr"
              >
                {Math.round(instPaidSum).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-rose-50 p-1.5 rounded-lg border border-rose-300">
              <div className="text-rose-800 font-bold">المتبقي بذمته</div>
              <div className="font-black text-rose-700 mt-0.5 font-mono" dir="ltr">
                {Math.round(instRemaining).toLocaleString("en-US")} د.ع
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (block.type === "sched-head") {
      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className={`px-3 pt-2.5 bg-white border-x-2 border-slate-800 ${
            block.isContinuation
              ? "border-t-2 rounded-t-2xl mt-1"
              : "border-t border-slate-300"
          }`}
        >
          <div className="font-black text-xs text-slate-900 mb-1.5">
            {block.isContinuation
              ? `تابع (${inst.productName}) - جدول الأقساط المستحقة:`
              : "جدول الأقساط المستحقة (بالتسلسل):"}
          </div>
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="w-[12%] p-1.5 border border-slate-400 font-black">
                  الدفعة
                </th>
                <th className="w-[22%] p-1.5 border border-slate-400 font-black">
                  تاريخ الاستحقاق
                </th>
                <th className="w-[24%] p-1.5 border border-slate-400 font-black">
                  مبلغ القسط
                </th>
                <th className="w-[20%] p-1.5 border border-slate-400 font-black">
                  الحالة
                </th>
                <th className="w-[22%] p-1.5 border border-slate-400 font-black">
                  تاريخ التسديد
                </th>
              </tr>
            </thead>
          </table>
        </div>
      );
    }

    if (block.type === "sched-row") {
      const scheduleRows =
        statementSchedulesByKey.get(inst.id || String(block.instIndex)) || [];
      const row = scheduleRows[block.rowIndex];
      if (!row) return null;
      const isLastRow = block.rowIndex === scheduleRows.length - 1;

      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className={`px-3 bg-white border-x-2 border-slate-800 ${
            isLastRow && !includePaymentsInPrint
              ? "pb-3 border-b-2 rounded-b-2xl"
              : isLastRow
              ? "pb-2"
              : ""
          }`}
        >
          <table className="w-full table-fixed border-collapse text-xs">
            <tbody>
              <tr className={row.isPaid ? "bg-emerald-50/80" : "bg-white"}>
                <td className="w-[12%] p-1.5 border-x border-b border-slate-300 text-center font-black text-slate-900">
                  #{row.index + 1}
                </td>
                <td className="w-[22%] p-1.5 border-x border-b border-slate-300 text-center font-mono font-bold text-slate-900">
                  <span dir="ltr">{row.dueDate}</span>
                </td>
                <td className="w-[24%] p-1.5 border-x border-b border-slate-300 text-center font-mono font-black text-slate-950">
                  <span dir="ltr">{row.amount.toLocaleString("en-US")}</span> د.ع
                  {row.isFromOldAgreement && (
                    <span className="block text-[9px] font-sans font-bold text-slate-600">
                      (اتفاق سابق)
                    </span>
                  )}
                  {row.isFinalRemainder && (
                    <span className="block text-[9px] font-sans font-bold text-amber-700">
                      (الدفعة الأخيرة - المتبقي)
                    </span>
                  )}
                </td>
                <td
                  className={`w-[20%] p-1.5 border-x border-b border-slate-300 text-center font-black ${
                    row.isPaid ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {row.isPaid ? "مسدد ✓" : "مستحق"}
                </td>
                <td className="w-[22%] p-1.5 border-x border-b border-slate-300 text-center font-mono font-bold text-slate-800">
                  <span dir="ltr">{row.isPaid ? row.paidDate : "-"}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      );
    }

    if (block.type === "pay-head") {
      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className={`px-3 pt-2.5 bg-white border-x-2 border-slate-800 ${
            block.isContinuation
              ? "border-t-2 rounded-t-2xl mt-1"
              : "border-t-2 border-dashed border-slate-400"
          }`}
        >
          <div className="font-black text-xs text-slate-900 mb-1.5">
            {block.isContinuation
              ? `تابع (${inst.productName}) - سجل الدفعات المسددة:`
              : "سجل الدفعات المسددة (مرتب زمنياً):"}
          </div>
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="w-[8%] p-1.5 border border-slate-400 font-black">#</th>
                <th className="w-[20%] p-1.5 border border-slate-400 font-black">
                  تاريخ الدفع
                </th>
                <th className="w-[20%] p-1.5 border border-slate-400 font-black">
                  عن فترة / شهر
                </th>
                <th className="w-[24%] p-1.5 border border-slate-400 font-black">
                  المبلغ المدفوع
                </th>
                <th className="w-[28%] p-1.5 border border-slate-400 font-black">
                  الملاحظات
                </th>
              </tr>
            </thead>
          </table>
        </div>
      );
    }

    if (block.type === "pay-empty") {
      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className="px-3 pb-3 bg-white border-x-2 border-b-2 border-slate-800 rounded-b-2xl"
        >
          <table className="w-full table-fixed border-collapse text-xs">
            <tbody>
              <tr>
                <td className="p-2 border-x border-b border-slate-300 text-center text-slate-600 font-bold">
                  لا توجد دفعات مسجلة لهذا القسط.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      );
    }

    if (block.type === "pay-row") {
      const pIdx = block.rowIndex;
      const p = instPayments[pIdx];
      if (!p) return null;
      const isLastRow = pIdx === instPayments.length - 1;

      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className={`px-3 bg-white border-x-2 border-slate-800 ${
            isLastRow ? "pb-3 border-b-2 rounded-b-2xl" : ""
          }`}
        >
          <table className="w-full table-fixed border-collapse text-xs">
            <tbody>
              <tr className="bg-white">
                <td className="w-[8%] p-1.5 border-x border-b border-slate-300 text-center font-black text-slate-900">
                  {pIdx + 1}
                </td>
                <td className="w-[20%] p-1.5 border-x border-b border-slate-300 text-center font-mono font-bold text-slate-900">
                  <span dir="ltr">{formatDateYMD(p.paidAt || p.createdAt) || "-"}</span>
                </td>
                <td className="w-[20%] p-1.5 border-x border-b border-slate-300 text-center font-mono font-bold text-slate-900">
                  <span dir="ltr">{p.targetMonth || "-"}</span>
                </td>
                <td className="w-[24%] p-1.5 border-x border-b border-slate-300 text-center font-mono font-black text-emerald-700">
                  <span dir="ltr">+{Number(p.amount).toLocaleString("en-US")}</span> د.ع
                </td>
                <td className="w-[28%] p-1.5 border-x border-b border-slate-300 font-bold text-slate-800 truncate">
                  {p.notes || "دفعة اعتيادية"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      );
    }

    return null;
  };

  // رسم ورقة A4 كاملة بأبعاد ثابتة (794 × 1123 بكسل) مع التذييل والترقيم
  const renderA4Sheet = (
    pageBlocks: StatementBlock[],
    pageIndex: number,
    totalPages: number,
    assignRef?: (el: HTMLDivElement | null) => void
  ) => (
    <div
      ref={assignRef}
      style={{
        width: `${A4_WIDTH}px`,
        height: `${A4_HEIGHT}px`,
        padding: `${A4_PADDING}px`,
      }}
      className="statement-a4-sheet bg-white text-slate-950 font-sans dir-rtl text-right box-border flex flex-col justify-between overflow-hidden select-none"
      dir="rtl"
    >
      <div className="w-full">{pageBlocks.map((b) => renderStatementBlock(b))}</div>

      <div className="pt-2.5 border-t border-slate-300 flex items-center justify-between text-xs font-extrabold text-slate-600">
        <span>
          كشف حساب: {statementCustomer?.customerName} ({statementCustomer?.phoneNumber})
        </span>
        <span className="bg-slate-100 border border-slate-300 px-3 py-1 rounded-lg text-slate-900">
          صفحة {pageIndex + 1} من {totalPages}
        </span>
      </div>
    </div>
  );

  // مزامنة التقويم مع تاريخ العقد عند فتح نافذة التعديل
  const syncPickerWithDate = (dateStr: string) => {
    const parsed = parseAnyDate(dateStr) || new Date();
    const y = parsed.getFullYear();
    const mNum = String(parsed.getMonth() + 1).padStart(2, "0");
    setSelectedYear(y);
    setSelectedMonthObj({ num: mNum, name: `شهر ${parsed.getMonth() + 1}` });
  };

  // فتح مودال التعديل الشامل مع اختيار العقد المراد تعديله
  const openEditModal = (customer: GroupedCustomer) => {
    if (!canDeleteOrEdit) {
      toast.error("عذراً، لا تملك صلاحية تعديل بيانات العملاء. يرجى مراجعة المالك.");
      return;
    }

    const targetInst = customer.installments[0];
    setSelectedInstallmentId(targetInst?.id || "");
    const formattedStart = formatDateYMD(targetInst?.startDate) || "";
    syncPickerWithDate(formattedStart);
    setShowDatePicker(false);

    setEditForm({
      customerName: customer.customerName || "",
      phoneNumber: customer.phoneNumber || "",
      address: customer.address || "",
      guarantorName: targetInst?.guarantorName || "",
      guarantorPhone: targetInst?.guarantorPhone || "",
      productName: targetInst?.productName || "",
      purchasePrice: Number(targetInst?.purchasePrice || targetInst?.costPrice) || "",
      profitMargin: Number(targetInst?.profitMargin) || 40,
      productPrice: Number(targetInst?.productPrice) || "",
      downPayment: Number(targetInst?.downPayment) || "",
      monthlyInstallment: Number(targetInst?.monthlyInstallment) || "",
      paymentPeriod: targetInst?.paymentPeriod || "monthly",
      startDate: formattedStart,
    });

    setEditingCustomer(customer);
  };

  // تغيير العقد المحدد للتعديل في حال كان للزبون أكثر من عقد
  const handleSelectInstallmentForEdit = (instId: string) => {
    if (!editingCustomer) return;
    const targetInst = editingCustomer.installments.find((i) => i.id === instId);
    if (!targetInst) return;

    setSelectedInstallmentId(instId);
    const formattedStart = formatDateYMD(targetInst.startDate) || "";
    syncPickerWithDate(formattedStart);
    setShowDatePicker(false);

    setEditForm({
      customerName: editingCustomer.customerName || "",
      phoneNumber: editingCustomer.phoneNumber || "",
      address: editingCustomer.address || "",
      guarantorName: targetInst.guarantorName || "",
      guarantorPhone: targetInst.guarantorPhone || "",
      productName: targetInst.productName || "",
      purchasePrice: Number(targetInst.purchasePrice || targetInst.costPrice) || "",
      profitMargin: Number(targetInst.profitMargin) || 40,
      productPrice: Number(targetInst.productPrice) || "",
      downPayment: Number(targetInst.downPayment) || "",
      monthlyInstallment: Number(targetInst.monthlyInstallment) || "",
      paymentPeriod: targetInst.paymentPeriod || "monthly",
      startDate: formattedStart,
    });
  };

  // معالجات تغيير الأسعار
  const handlePurchasePriceChange = (val: number | "") => {
    const cost = val;
    let newSellPrice = editForm.productPrice;

    if (cost !== "" && editForm.profitMargin !== "" && Number(cost) > 0) {
      newSellPrice =
        Number(cost) + Number(cost) * (Number(editForm.profitMargin) / 100);
    }

    setEditForm((prev) => ({
      ...prev,
      purchasePrice: cost,
      productPrice: newSellPrice,
    }));
  };

  const handleProfitMarginChange = (val: number | "") => {
    const margin = val;
    let newSellPrice = editForm.productPrice;

    if (
      margin !== "" &&
      editForm.purchasePrice !== "" &&
      Number(editForm.purchasePrice) > 0
    ) {
      const cost = Number(editForm.purchasePrice);
      newSellPrice = cost + cost * (Number(margin) / 100);
    }

    setEditForm((prev) => ({
      ...prev,
      profitMargin: margin,
      productPrice: newSellPrice,
    }));
  };

  const handleProductPriceChange = (val: number | "") => {
    const sellPrice = val;
    let newMargin = editForm.profitMargin;

    if (
      sellPrice !== "" &&
      editForm.purchasePrice !== "" &&
      Number(editForm.purchasePrice) > 0
    ) {
      const cost = Number(editForm.purchasePrice);
      const profitAmount = Number(sellPrice) - cost;
      const rate = (profitAmount / cost) * 100;
      newMargin = Math.round(rate * 100) / 100;
    }

    setEditForm((prev) => ({
      ...prev,
      productPrice: sellPrice,
      profitMargin: newMargin,
    }));
  };

  // حفظ كل الحقول وتحديث العقد المحدد بالكامل مع الحفاظ على الدفعات المسددة مسبقاً
  const handleSaveChanges = async () => {
    if (!editingCustomer || !canDeleteOrEdit) return;
    try {
      setIsSaving(true);

      const rawPhone = editForm.phoneNumber || "";
      const cleanDigits = rawPhone.replace(/\D/g, "");
      const generatedPhoneE164 = cleanDigits.startsWith("964")
        ? "+" + cleanDigits
        : "+964" + cleanDigits.replace(/^0/, "");

      const editInstPayments =
        (selectedInstallmentId &&
          paymentsByInstallmentId.get(selectedInstallmentId)) ||
        EMPTY_PAYMENTS;
      const alreadyPaidForEdit = editInstPayments.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );

      const originalFinanced = Math.max(
        0,
        Number(editForm.productPrice) - Number(editForm.downPayment)
      );
      const actualRemainingDue = Math.max(0, originalFinanced - alreadyPaidForEdit);
      const calculatedTotalProfit = Math.max(
        0,
        Number(editForm.productPrice) - Number(editForm.purchasePrice)
      );

      if (selectedInstallmentId) {
        await updateInstallment(selectedInstallmentId, {
          customerName: editForm.customerName,
          phoneNumber: editForm.phoneNumber,
          phoneE164: generatedPhoneE164,
          address: editForm.address,
          guarantorName: editForm.guarantorName,
          guarantorPhone: editForm.guarantorPhone,
          productName: editForm.productName,
          purchasePrice: Number(editForm.purchasePrice) || 0,
          costPrice: Number(editForm.purchasePrice) || 0,
          profitMargin: Number(editForm.profitMargin) || 0,
          productPrice: Number(editForm.productPrice) || 0,
          downPayment: Number(editForm.downPayment) || 0,
          monthlyInstallment: Number(editForm.monthlyInstallment) || 0,
          paymentPeriod: editForm.paymentPeriod,
          startDate: editForm.startDate,
          totalDue: actualRemainingDue,
          remainingAmount: actualRemainingDue,
          status: actualRemainingDue <= 0 ? "completed" : "active",
          totalProfit: calculatedTotalProfit,
        } as Partial<InstallmentData>);
      }

      const otherInstallments = editingCustomer.installments.filter(
        (i) => i.id !== selectedInstallmentId
      );
      if (otherInstallments.length > 0) {
        const updatePromises = otherInstallments.map((inst) =>
          updateInstallment(inst.id!, {
            customerName: editForm.customerName,
            phoneNumber: editForm.phoneNumber,
            phoneE164: generatedPhoneE164,
            address: editForm.address,
          })
        );
        await Promise.all(updatePromises);
      }

      await fetchData(true);
      setEditingCustomer(null);
      toast.success("تم حفظ كافة تعديلات العقد والعميل بنجاح!");
    } catch (error) {
      console.error("خطأ في التعديل الشامل:", error);
      toast.error("حدث خطأ أثناء حفظ التعديلات.");
    } finally {
      setIsSaving(false);
    }
  };

  const openFineModal = (customer: GroupedCustomer) => {
    if (!canDeleteOrEdit) {
      toast.error("عذراً، لا تملك صلاحية إضافة غرامات مالية. يرجى مراجعة المالك.");
      return;
    }
    setFineCustomer(customer);
    setFineForm({
      installmentId:
        customer.installments.length === 1 ? customer.installments[0].id! : "",
      amount: "",
      reason: "",
    });
    setIsFineModalOpen(true);
  };

  const handleSaveFine = async () => {
    if (
      !fineCustomer ||
      !fineForm.installmentId ||
      !fineForm.amount ||
      !ownerUid ||
      !canDeleteOrEdit
    ) {
      return;
    }

    const selectedInst = fineCustomer.installments.find(
      (i) => i.id === fineForm.installmentId
    );
    if (!selectedInst) return;

    try {
      setIsSavingFine(true);
      const fineValue = Number(fineForm.amount);
      const reasonNote = fineForm.reason.trim() || "غرامة تأخير";

      await addPenaltyRecord(selectedInst.id!, ownerUid, fineValue, reasonNote);

      await fetchData(true);
      setIsFineModalOpen(false);
      setFineCustomer(null);
      toast.success("تمت إضافة الغرامة وحفظ السجل بنجاح!");
    } catch (error) {
      console.error("خطأ في إضافة الغرامة:", error);
      toast.error("حدث خطأ أثناء إضافة الغرامة.");
    } finally {
      setIsSavingFine(false);
    }
  };

  const handleToggleBlacklistSubmit = async () => {
    if (!blacklistModalCust || !ownerUid) return;
    if (!canDeleteOrEdit) {
      toast.error("عذراً، لا تملك صلاحية تعديل حالة حظر العملاء.");
      return;
    }
    try {
      setIsSavingBlacklist(true);
      const willBlacklist = !blacklistModalCust.riskStatus.isBlacklisted;

      await toggleCustomerBlacklist(
        ownerUid,
        blacklistModalCust.phoneNumber,
        willBlacklist,
        blacklistReasonInput
      );

      await fetchData(true);
      setBlacklistModalCust(null);
      setBlacklistReasonInput("");
      toast.success(
        willBlacklist
          ? "تم حظر العميل وإدراجه بالقائمة السوداء!"
          : "تم رفع الحظر عن العميل بنجاح."
      );
    } catch (error) {
      console.error("خطأ في تعديل القائمة السوداء:", error);
      toast.error("حدث خطأ أثناء تعديل حالة الحظر.");
    } finally {
      setIsSavingBlacklist(false);
    }
  };

  const handleDeleteCustomer = async (customer: GroupedCustomer) => {
    if (!canDeleteOrEdit) {
      toast.error("عذراً، لا تملك صلاحية حذف العملاء. يرجى مراجعة المالك.");
      return;
    }
    if (
      !window.confirm(
        `هل أنت متأكد من حذف العميل (${customer.customerName}) وإرجاع المواد للمخزن؟`
      )
    ) {
      return;
    }
    try {
      const deletePromises = customer.installments.map((inst) =>
        deleteInstallment(inst.id!)
      );

      await Promise.all(deletePromises);
      await fetchData(true);
      toast.success("تم حذف العميل وإرجاع المواد للمخزن بنجاح!");
    } catch (error) {
      console.error("خطأ في الحذف:", error);
      toast.error("حدث خطأ أثناء حذف العميل.");
    }
  };

  const renderPeriodBadge = (period?: string) => {
    switch (period) {
      case "daily":
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
            يومي
          </span>
        );
      case "weekly":
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
            أسبوعي
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-primary/10 text-primary border border-primary/20 shrink-0">
            شهري
          </span>
        );
    }
  };

  return (
    <>
      {/* ======================================================================== */}
      {/* شاشة معاينة كشف الحساب المقسم على ورق A4 (مفصولة عبر Portal للطباعة)    */}
      {/* ======================================================================== */}
      {isMounted &&
        isStatementPreviewOpen &&
        statementCustomer &&
        createPortal(
          <div className="statement-print-root fixed inset-0 z-[10050] bg-slate-200 text-slate-900 overflow-y-auto overflow-x-hidden font-sans dir-rtl text-right">
            {/* تنسيقات طباعة PDF فقط: إخفاء تخطيط التطبيق بالكامل وضبط أوراق A4 */}
            <style jsx global>{`
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 0;
                }
                html,
                body {
                  background: #ffffff !important;
                  background-color: #ffffff !important;
                  color-scheme: light !important;
                  overflow: visible !important;
                  height: auto !important;
                  min-height: 0 !important;
                  max-height: none !important;
                  width: 100% !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                body > *:not(.statement-print-root) {
                  display: none !important;
                }
                * {
                  scrollbar-width: none !important;
                  -ms-overflow-style: none !important;
                }
                *::-webkit-scrollbar {
                  display: none !important;
                  width: 0 !important;
                  height: 0 !important;
                  background: transparent !important;
                }
                .statement-print-root {
                  position: static !important;
                  inset: auto !important;
                  display: block !important;
                  width: 100% !important;
                  height: auto !important;
                  overflow: visible !important;
                  background: #ffffff !important;
                  padding: 0 !important;
                  margin: 0 !important;
                }
                .statement-print-pages {
                  display: block !important;
                  padding: 0 !important;
                  margin: 0 !important;
                  width: 100% !important;
                }
                .statement-a4-wrapper {
                  display: block !important;
                  position: relative !important;
                  width: 210mm !important;
                  height: 292mm !important;
                  max-height: 292mm !important;
                  margin: 0 auto !important;
                  padding: 0 !important;
                  box-shadow: none !important;
                  border: none !important;
                  overflow: hidden !important;
                  break-inside: avoid !important;
                  page-break-inside: avoid !important;
                }
                .statement-a4-wrapper:not(:last-child) {
                  break-after: page !important;
                  page-break-after: always !important;
                }
                .statement-a4-wrapper:last-child {
                  break-after: auto !important;
                  page-break-after: auto !important;
                }
                .statement-a4-scaler {
                  position: static !important;
                  transform: none !important;
                  width: 210mm !important;
                  height: 292mm !important;
                }
                .statement-a4-sheet {
                  width: 210mm !important;
                  height: 292mm !important;
                  max-height: 292mm !important;
                  padding: 7mm 10mm !important;
                  box-sizing: border-box !important;
                }
              }
            `}</style>

            {/* حاوية القياس الخفية لحساب ارتفاع كل سطر وتوزيعه على أوراق A4 */}
            <div
              ref={measureContainerRef}
              aria-hidden="true"
              style={{ width: `${A4_WIDTH - A4_PADDING * 2}px` }}
              className="fixed -left-[9999px] top-0 bg-white pointer-events-none -z-50 print:hidden"
              dir="rtl"
            >
              {statementBlocks.map((b) => renderStatementBlock(b))}
            </div>

            {/* حاوية التصدير المخفية بأبعاد A4 الحقيقية (794x1123) لكل ورقة */}
            <div
              aria-hidden="true"
              className="fixed -left-[9999px] top-0 pointer-events-none -z-50 print:hidden"
            >
              {paginatedA4Pages.map((pageBlocks, pIdx) => (
                <div key={pIdx}>
                  {renderA4Sheet(pageBlocks, pIdx, paginatedA4Pages.length, (el) => {
                    a4PageRefs.current[pIdx] = el;
                  })}
                </div>
              ))}
            </div>

            {/* شريط التحكم العلوي */}
            <div className="sticky top-0 z-20 bg-slate-900 text-white px-3 py-3 shadow-lg flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsStatementPreviewOpen(false);
                    setStatementCustomer(null);
                  }}
                  className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>رجوع</span>
                </button>

                {paginatedA4Pages.length > 0 && (
                  <span className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-[11px] font-black text-amber-400">
                    عدد أوراق A4: {paginatedA4Pages.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleShareStatementAsA4Images}
                  disabled={isGeneratingImage || paginatedA4Pages.length === 0}
                  className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow cursor-pointer disabled:opacity-60"
                >
                  {isGeneratingImage ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImageIcon className="w-4 h-4" />
                  )}
                  <span>
                    {isGeneratingImage
                      ? "جاري التجهيز..."
                      : paginatedA4Pages.length > 1
                      ? `إرسال (${paginatedA4Pages.length}) صور A4`
                      : "إرسال صورة A4"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSendStatementToWhatsApp}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>نص واتساب</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>PDF / طباعة</span>
                </button>
              </div>
            </div>

            {/* معاينة أوراق A4 على الشاشة بنفس النسبة الحقيقية */}
            <div className="statement-print-pages py-4 flex flex-col items-center gap-5 print:py-0 print:gap-0">
              {paginatedA4Pages.length === 0 ? (
                <div className="py-20 flex flex-col items-center gap-2 text-slate-700 font-bold text-sm">
                  <Loader2 className="w-7 h-7 animate-spin text-primary" />
                  <span>جاري تنسيق الكشف على أوراق A4...</span>
                </div>
              ) : (
                paginatedA4Pages.map((pageBlocks, pIdx) => (
                  <div
                    key={pIdx}
                    style={{
                      width: `${Math.round(A4_WIDTH * previewScale)}px`,
                      height: `${Math.round(A4_HEIGHT * previewScale)}px`,
                    }}
                    className="statement-a4-wrapper relative bg-white shadow-xl border border-slate-400 overflow-hidden"
                  >
                    <div
                      style={{
                        transform: `scale(${previewScale})`,
                        transformOrigin: "top left",
                      }}
                      className="statement-a4-scaler absolute top-0 left-0"
                    >
                      {renderA4Sheet(pageBlocks, pIdx, paginatedA4Pages.length)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ======================================================================== */}
      {/* المحتوى الرئيسي لصفحة إدارة العملاء                                      */}
      {/* ======================================================================== */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: "easeOut" }}
        className={`space-y-4 md:space-y-6 pb-12 max-w-[1440px] mx-auto font-sans dir-rtl text-right print:hidden ${
          isStatementPreviewOpen ? "hidden" : ""
        }`}
      >
        {/* 1. ترويسة الصفحة وزر نظام الفصل الموحد */}
        <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 bg-card/85 backdrop-blur-xl p-4 sm:p-5 md:p-6 rounded-3xl border border-border shadow-sm print:hidden">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 md:w-6 md:h-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl md:text-2xl font-black text-foreground tracking-tight">
                العملاء والأقساط
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5 font-medium">
                متابعة العملاء، حالة السداد، والعقود النشطة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => {
                setIsBookMode(!isBookMode);
                if (isBookMode) setSelectedPeriods(["monthly", "weekly", "daily"]);
              }}
              className={`flex-1 lg:flex-none px-4 py-3 rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 border cursor-pointer ${
                isBookMode
                  ? "bg-primary/10 text-primary border-primary/30 shadow-xs hover:bg-primary/15"
                  : "bg-secondary/80 hover:bg-secondary text-foreground border-border"
              }`}
            >
              <Layers className="w-4 h-4 text-primary shrink-0" />
              <span>{isBookMode ? "إلغاء نظام الفصل" : "نظام فصل الدفاتر"}</span>
              <span
                className={`w-2 h-2 rounded-full transition-colors shrink-0 ${
                  isBookMode ? "bg-primary animate-pulse" : "bg-muted-foreground/35"
                }`}
              />
            </button>

            <Link href="/customers/new" className="flex-1 lg:flex-none">
              <button
                type="button"
                className="w-full flex items-center justify-center gap-2 bg-theme-gradient text-white px-5 py-3 rounded-2xl font-black text-xs shadow-md shadow-primary/20 hover:opacity-95 active:scale-[0.985] transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>قسط جديد</span>
              </button>
            </Link>
          </div>
        </div>

        {/* 2. شريط التحديد المتعدد بتصميم مودرن ولون موحد */}
        <AnimatePresence>
          {isBookMode && (
            <motion.div
              initial={{ opacity: 0, height: 0, y: -8 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="overflow-hidden print:hidden"
            >
              <div className="bg-card/90 backdrop-blur-xl border border-border/90 p-3.5 md:px-5 rounded-3xl shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs font-black text-muted-foreground">
                  <span className="w-7 h-7 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Layers className="w-3.5 h-3.5" />
                  </span>
                  <span>تصفية حسب الدفتر:</span>
                </div>

                <div className="grid grid-cols-3 sm:flex items-center gap-1.5 w-full sm:w-auto bg-secondary/50 p-1.5 rounded-2xl border border-border/60">
                  {[
                    { id: "daily", label: "الدفتر اليومي", icon: Sun },
                    { id: "weekly", label: "الدفتر الأسبوعي", icon: CalendarRange },
                    { id: "monthly", label: "الدفتر الشهري", icon: CalendarDays },
                  ].map((periodItem) => {
                    const Icon = periodItem.icon;
                    const isSelected = selectedPeriods.includes(periodItem.id);

                    return (
                      <button
                        key={periodItem.id}
                        type="button"
                        onClick={() => togglePeriodFilter(periodItem.id)}
                        className={`px-3 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-black transition-all duration-200 flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer ${
                          isSelected
                            ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                            : "bg-transparent text-muted-foreground hover:text-foreground hover:bg-card/80"
                        }`}
                      >
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? "text-white" : "text-primary"
                          }`}
                        />
                        <span className="truncate">{periodItem.label}</span>
                        <span
                          className={`w-4 h-4 rounded-md hidden sm:flex items-center justify-center transition-all shrink-0 ${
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
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 3. شريط البحث والفلترة */}
        <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between print:hidden">
          <div className="relative w-full lg:max-w-md xl:max-w-lg">
            <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-primary/70 pointer-events-none" />
            <input
              type="text"
              placeholder="ابحث بالاسم أو رقم الهاتف..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pr-11 pl-9 py-3 rounded-2xl border border-border bg-card/90 backdrop-blur-md text-foreground text-xs font-bold focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all shadow-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="مسح البحث"
                className="absolute left-3 top-1/2 -translate-y-1/2 p-1 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-secondary/60 backdrop-blur-md border border-border p-1.5 rounded-2xl w-full lg:w-auto">
            {[
              { id: "all", label: "الكل" },
              { id: "active", label: "عليهم ديون" },
              { id: "completed", label: "مصفّاة" },
              { id: "blacklist", label: "القائمة السوداء" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id as any)}
                className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  statusFilter === tab.id
                    ? tab.id === "blacklist"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4. شبكة بطاقات العملاء */}
        {isLoadingData ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5 print:hidden">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-card/80 border border-border rounded-3xl p-5 space-y-4 animate-pulse"
              >
                <div className="flex justify-between items-start gap-3">
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-2/3 bg-secondary rounded-lg" />
                    <div className="h-3 w-1/2 bg-secondary rounded-lg" />
                  </div>
                  <div className="h-5 w-20 bg-secondary rounded-full" />
                </div>
                <div className="h-14 bg-secondary/60 rounded-2xl" />
                <div className="space-y-2">
                  <div className="h-3 w-full bg-secondary rounded-lg" />
                  <div className="h-3 w-4/5 bg-secondary rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : groupedCustomers.length === 0 ? (
          <div className="bg-card/80 border border-border rounded-3xl p-10 text-center space-y-2 print:hidden">
            <Users className="w-10 h-10 text-muted-foreground/40 mx-auto" />
            <p className="text-sm font-black text-foreground">لا يوجد عملاء مطابقون</p>
            <p className="text-xs text-muted-foreground">
              جرّب تغيير البحث أو خيارات التصفية
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5 print:hidden">
              {visibleCustomers.map((customer) => {
                const isRecentlyAdded =
                  customer.latestAddedAt > 0 &&
                  Date.now() - customer.latestAddedAt < 24 * 60 * 60 * 1000;

                return (
                  <div
                    key={customer.customerKey}
                    className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-sm hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md transition-all duration-200 relative group"
                  >
                    <div className="space-y-3.5">
                      {/* رأس البطاقة: الاسم والهاتف + حالة الالتزام */}
                      <div className="flex justify-between items-start gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h3 className="font-black text-base text-foreground truncate">
                              {customer.customerName}
                            </h3>
                            {isRecentlyAdded && (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-primary/15 text-primary border border-primary/25 shrink-0">
                                جديد
                              </span>
                            )}
                          </div>
                          <p
                            className="text-xs text-muted-foreground mt-1 font-mono inline-flex items-center gap-1.5"
                            dir="ltr"
                          >
                            <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span>{customer.phoneNumber}</span>
                          </p>
                        </div>

                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <span
                            className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold ${customer.riskStatus.color}`}
                          >
                            {customer.riskStatus.label}
                          </span>

                          {customer.isFullyPaid ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                              <CheckCircle2 className="w-3 h-3" /> مصفّر
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-primary/10 text-primary border border-primary/20 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                              <Clock className="w-3 h-3" /> {customer.installments.length}{" "}
                              أقساط
                            </span>
                          )}
                        </div>
                      </div>

                      {/* شريط الأدوات السريع بأيقونات متناسقة */}
                      <div className="flex items-center justify-between gap-1.5 pt-2.5 border-t border-border/60">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            onClick={() => openPrintModal(customer)}
                            className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                            title="كشف حساب (صور A4 / PDF / واتساب)"
                          >
                            <FileText className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => setQrCustomer(customer)}
                            className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                            title="باركود كشف حساب العميل (QR)"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>

                          {canDeleteOrEdit && (
                            <>
                              <button
                                onClick={() => openFineModal(customer)}
                                className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-amber-500/10 text-muted-foreground hover:text-amber-600 dark:hover:text-amber-400 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                                title="إضافة غرامة تأخير"
                              >
                                <BadgeAlert className="w-4 h-4" />
                              </button>

                              <button
                                onClick={() => {
                                  setBlacklistModalCust(customer);
                                  setBlacklistReasonInput(
                                    customer.installments.find((i) => i.blacklistReason)
                                      ?.blacklistReason || ""
                                  );
                                }}
                                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                                  customer.riskStatus.isBlacklisted
                                    ? "bg-rose-500/10 text-rose-600 border-rose-500/20 hover:bg-emerald-500/10 hover:text-emerald-600 hover:border-emerald-500/20"
                                    : "bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border-border/50"
                                }`}
                                title={
                                  customer.riskStatus.isBlacklisted
                                    ? "إلغاء الحظر"
                                    : "حظر العميل / القائمة السوداء"
                                }
                              >
                                {customer.riskStatus.isBlacklisted ? (
                                  <UserCheck className="w-4 h-4" />
                                ) : (
                                  <Ban className="w-4 h-4" />
                                )}
                              </button>

                              <button
                                onClick={() => openEditModal(customer)}
                                className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                                title="تعديل بيانات العميل والعقد"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>

                              <button
                                onClick={() => handleDeleteCustomer(customer)}
                                className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                                title="حذف العميل بالكامل"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>

                        <Link
                          href={`/customers/details?id=${encodeURIComponent(
                            customer.phoneNumber
                          )}`}
                          className="inline-flex items-center gap-1.5 text-xs bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground px-3.5 py-1.5 rounded-xl font-black border border-primary/20 transition-all shrink-0"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>الملف</span>
                        </Link>
                      </div>

                      {/* الملخص المالي السريع */}
                      <div className="grid grid-cols-2 gap-2.5 bg-secondary/40 p-3 rounded-2xl border border-border/50">
                        <div className="space-y-0.5">
                          <span className="text-[10px] font-bold text-muted-foreground block">
                            المتبقي
                          </span>
                          {customer.isFullyPaid ? (
                            <span className="font-black text-xs text-emerald-600 dark:text-emerald-400">
                              0 د.ع
                            </span>
                          ) : (
                            <span
                              className="font-black text-xs sm:text-sm text-foreground font-mono"
                              dir="ltr"
                            >
                              {Math.round(customer.totalRemaining).toLocaleString("en-US")}{" "}
                              د.ع
                            </span>
                          )}
                        </div>

                        <div className="space-y-0.5 border-r border-border/60 pr-2.5">
                          <span className="text-[10px] font-bold text-muted-foreground block">
                            القسط المستحق
                          </span>
                          {customer.isFullyPaid || customer.totalDueInstallment <= 0 ? (
                            <span className="font-black text-xs text-emerald-600 dark:text-emerald-400">
                              مسدد
                            </span>
                          ) : (
                            <span
                              className="font-black text-xs sm:text-sm text-primary font-mono"
                              dir="ltr"
                            >
                              {Math.round(customer.totalDueInstallment).toLocaleString(
                                "en-US"
                              )}{" "}
                              د.ع
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* قائمة العقود المختصرة */}
                    <div className="space-y-1.5 pt-1 border-t border-border/40">
                      {customer.installments.map((inst, idx) => {
                        const instKey = inst.id || String(idx);
                        const nextDue = customer.nextDueByInstId[instKey] || {
                          amount: 0,
                          dueDate: "",
                        };
                        const isInstDone = (Number(inst.totalDue) || 0) <= 0;

                        return (
                          <div
                            key={instKey}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {renderPeriodBadge(inst.paymentPeriod)}
                              <span
                                className={`font-bold truncate ${
                                  isInstDone
                                    ? "line-through opacity-55"
                                    : "text-foreground/90"
                                }`}
                              >
                                {inst.productName}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] font-mono font-bold shrink-0 ${
                                isInstDone
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-primary"
                              }`}
                            >
                              {isInstDone
                                ? "مسدد"
                                : `${Math.round(nextDue.amount).toLocaleString("en-US")} د.ع${
                                    nextDue.dueDate ? ` • ${nextDue.dueDate}` : ""
                                  }`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* زر تحميل المزيد للعملاء الكُثر للحفاظ على سلاسة الصفحة */}
            {groupedCustomers.length > visibleCount && (
              <div className="flex items-center justify-center gap-2.5 pt-2 print:hidden">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCount((prev) => prev + INITIAL_VISIBLE_CUSTOMERS)
                  }
                  className="px-5 py-2.5 rounded-2xl bg-card border border-border hover:border-primary/40 text-xs font-black text-foreground shadow-sm transition-all cursor-pointer"
                >
                  عرض المزيد ({groupedCustomers.length - visibleCount} متبقي)
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(groupedCustomers.length)}
                  className="px-4 py-2.5 rounded-2xl bg-secondary/70 hover:bg-secondary border border-border text-xs font-bold text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                >
                  عرض الكل ({groupedCustomers.length})
                </button>
              </div>
            )}
          </>
        )}

        {/* Modal باركود كشف حساب العميل (QR) */}
        {qrCustomer &&
          (() => {
            const defaultInst =
              qrCustomer.installments.find((i) => (Number(i.totalDue) || 0) > 0) ||
              qrCustomer.installments[0];

            return (
              <ContractQRModal
                isOpen={Boolean(qrCustomer)}
                open={Boolean(qrCustomer)}
                onClose={() => setQrCustomer(null)}
                userId={ownerUid}
                installmentId={defaultInst?.id || ""}
                customerName={qrCustomer.customerName}
                phoneNumber={qrCustomer.phoneNumber}
                productName={defaultInst?.productName || ""}
                publicToken={(defaultInst as any)?.publicToken}
                installments={qrCustomer.installments}
                installment={defaultInst}
                customer={qrCustomer}
              />
            );
          })()}

        {/* Modal التعديل الشامل والكامل لبيانات العميل والعقد */}
        <AnimatePresence>
          {editingCustomer && canDeleteOrEdit && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4 print:hidden overflow-y-auto"
            >
              <motion.div
                initial={{ scale: 0.95, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 10 }}
                className="bg-card rounded-3xl w-full max-w-2xl p-6 shadow-2xl border border-border space-y-5 my-8"
              >
                <div className="flex justify-between items-center border-b border-border pb-3">
                  <h2 className="text-base font-black text-foreground flex items-center gap-2">
                    <Pencil className="w-5 h-5 text-primary" />
                    <span>تعديل بيانات العميل والعقد</span>
                  </h2>
                  <button
                    onClick={() => setEditingCustomer(null)}
                    className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5 text-muted-foreground" />
                  </button>
                </div>

                {editingCustomer.installments.length > 1 && (
                  <div className="bg-primary/10 p-3.5 rounded-2xl border border-primary/20 space-y-1.5">
                    <label className="block text-xs font-extrabold text-primary">
                      اختر العقد المراد تعديل تفاصيله المالية:
                    </label>
                    <select
                      value={selectedInstallmentId}
                      onChange={(e) => handleSelectInstallmentForEdit(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                    >
                      {editingCustomer.installments.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.productName} - (سعر البيع:{" "}
                          {inst.productPrice?.toLocaleString()} د.ع)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
                  {/* 1. بيانات العميل والكفيل */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-black text-primary flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                      <Users className="w-4 h-4" /> بيانات العميل والكفيل
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          اسم العميل الرباعي
                        </label>
                        <input
                          type="text"
                          value={editForm.customerName}
                          onChange={(e) =>
                            setEditForm({ ...editForm, customerName: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          رقم الهاتف (الأساسي)
                        </label>
                        <input
                          type="text"
                          value={editForm.phoneNumber}
                          onChange={(e) =>
                            setEditForm({ ...editForm, phoneNumber: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none text-left dir-ltr"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          عنوان السكن الدقيق
                        </label>
                        <input
                          type="text"
                          value={editForm.address}
                          onChange={(e) =>
                            setEditForm({ ...editForm, address: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          اسم الكفيل الضامن
                        </label>
                        <input
                          type="text"
                          value={editForm.guarantorName}
                          onChange={(e) =>
                            setEditForm({ ...editForm, guarantorName: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          رقم هاتف الكفيل
                        </label>
                        <input
                          type="text"
                          value={editForm.guarantorPhone}
                          onChange={(e) =>
                            setEditForm({ ...editForm, guarantorPhone: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none text-left dir-ltr"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 2. تفاصيل العقد والماليات */}
                  <div className="space-y-3 pt-2">
                    <h4 className="text-xs font-black text-emerald-500 flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                      <Package className="w-4 h-4" /> تفاصيل السلعة والعقد المالي
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          نوع واسم المنتج
                        </label>
                        <input
                          type="text"
                          value={editForm.productName}
                          onChange={(e) =>
                            setEditForm({ ...editForm, productName: e.target.value })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-center">
                          <label className="block text-[11px] font-bold text-muted-foreground">
                            سعر الشراء / التكلفة (د.ع)
                          </label>
                          {editForm.purchasePrice !== "" && (
                            <span className="text-[10px] font-black text-amber-500">
                              {formatArabicCurrency(editForm.purchasePrice)}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="0"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-mono font-bold text-right dir-ltr outline-none focus:ring-2 focus:ring-primary"
                          value={formatInputDisplay(editForm.purchasePrice)}
                          onChange={(e) =>
                            handlePurchasePriceChange(
                              parseFormattedNumber(e.target.value)
                            )
                          }
                        />
                        <div className="flex gap-1 pt-0.5 dir-ltr justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.purchasePrice,
                                handlePurchasePriceChange,
                                1000,
                                true
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +000 (ألف)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.purchasePrice,
                                handlePurchasePriceChange,
                                1000000,
                                true
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +000000 (مليون)
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          نسبة الربح المضافة (%)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={editForm.profitMargin}
                          onChange={(e) =>
                            handleProfitMarginChange(
                              e.target.value === "" ? "" : Number(e.target.value)
                            )
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-mono font-bold text-right dir-ltr outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-center">
                          <label className="block text-[11px] font-bold text-muted-foreground">
                            سعر البيع الكلي (د.ع)
                          </label>
                          {editForm.productPrice !== "" && (
                            <span className="text-[10px] font-black text-emerald-500">
                              {formatArabicCurrency(editForm.productPrice)}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="0"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-mono font-bold text-right dir-ltr outline-none focus:ring-2 focus:ring-primary"
                          value={formatInputDisplay(editForm.productPrice)}
                          onChange={(e) =>
                            handleProductPriceChange(parseFormattedNumber(e.target.value))
                          }
                        />
                        <div className="flex gap-1 pt-0.5 dir-ltr justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.productPrice,
                                handleProductPriceChange,
                                1000,
                                true
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +000 (ألف)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.productPrice,
                                handleProductPriceChange,
                                1000000,
                                true
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +000000 (مليون)
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-center">
                          <label className="block text-[11px] font-bold text-muted-foreground">
                            الدفعة المقدمة (د.ع)
                          </label>
                          {editForm.downPayment !== "" && (
                            <span className="text-[10px] font-black text-emerald-500">
                              {formatArabicCurrency(editForm.downPayment)}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="0"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-mono font-bold text-right dir-ltr outline-none focus:ring-2 focus:ring-primary"
                          value={formatInputDisplay(editForm.downPayment)}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              downPayment: parseFormattedNumber(e.target.value),
                            })
                          }
                        />
                        <div className="flex gap-1 pt-0.5 dir-ltr justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.downPayment,
                                (v) => setEditForm((prev) => ({ ...prev, downPayment: v })),
                                1000,
                                true
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +000 (ألف)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.downPayment,
                                (v) => setEditForm((prev) => ({ ...prev, downPayment: v })),
                                100000,
                                false
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +100 ألف
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-center">
                          <label className="block text-[11px] font-bold text-primary">
                            مبلغ القسط الدوري (د.ع)
                          </label>
                          {editForm.monthlyInstallment !== "" && (
                            <span className="text-[10px] font-black text-primary">
                              {formatArabicCurrency(editForm.monthlyInstallment)}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          placeholder="0"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-mono font-bold text-right dir-ltr outline-none focus:ring-2 focus:ring-primary text-primary"
                          value={formatInputDisplay(editForm.monthlyInstallment)}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              monthlyInstallment: parseFormattedNumber(e.target.value),
                            })
                          }
                        />
                        <div className="flex gap-1 pt-0.5 dir-ltr justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.monthlyInstallment,
                                (v) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    monthlyInstallment: v,
                                  })),
                                1000,
                                true
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +000 (ألف)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              addAmount(
                                editForm.monthlyInstallment,
                                (v) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    monthlyInstallment: v,
                                  })),
                                25000,
                                false
                              )
                            }
                            className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all"
                          >
                            +25 ألف
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">
                          نوع القسط / السداد
                        </label>
                        <select
                          value={editForm.paymentPeriod}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              paymentPeriod: e.target.value as any,
                            })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-xs font-bold outline-none"
                        >
                          <option value="monthly">شهري</option>
                          <option value="weekly">أسبوعي</option>
                          <option value="daily">يومي</option>
                        </select>
                      </div>

                      <div className="md:col-span-2 relative">
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1 flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-primary" />
                          <span>تاريخ استحقاق أول قسط</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setShowDatePicker(!showDatePicker);
                            setDatePickerStep("months");
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                        >
                          <span
                            className={
                              editForm.startDate
                                ? "text-foreground font-mono font-bold"
                                : "text-muted-foreground"
                            }
                          >
                            {editForm.startDate
                              ? editForm.startDate
                              : `اختر تاريخ الاستحقاق...`}
                          </span>
                          <Calendar className="w-4 h-4 text-primary" />
                        </button>

                        <AnimatePresence>
                          {showDatePicker && (
                            <motion.div
                              initial={{ opacity: 0, y: -10, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: -10, scale: 0.95 }}
                              className="absolute bottom-full mb-2 right-0 z-[9999] w-full bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                            >
                              <div className="space-y-3">
                                <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedYear((y) => y - 1)}
                                    className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs flex items-center gap-1"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                    <span>السابقة</span>
                                  </button>

                                  <div className="flex items-center gap-1 font-mono font-bold text-sm text-primary">
                                    <span>{selectedYear}</span>
                                    {selectedMonthObj && datePickerStep === "days" && (
                                      <span>- {selectedMonthObj.num}</span>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => setSelectedYear((y) => y + 1)}
                                    className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs flex items-center gap-1"
                                  >
                                    <span>التالية</span>
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {datePickerStep === "days" ? (
                                  <div className="space-y-2">
                                    <div className="flex justify-between items-center px-1 text-xs">
                                      <span className="font-bold text-muted-foreground">
                                        اختر اليوم المطلوب:
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setDatePickerStep("months")}
                                        className="text-primary hover:underline font-bold text-[11px]"
                                      >
                                        تغيير الشهر ({selectedMonthObj?.name || "اختر"})
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-6 gap-1.5 max-h-44 overflow-y-auto pt-1">
                                      {daysInSelectedMonth.map((dayNum) => {
                                        const dateString = `${selectedYear}-${
                                          selectedMonthObj?.num || "01"
                                        }-${dayNum}`;
                                        const isSelected =
                                          editForm.startDate === dateString;
                                        return (
                                          <button
                                            key={dayNum}
                                            type="button"
                                            onClick={() => {
                                              setEditForm((prev) => ({
                                                ...prev,
                                                startDate: dateString,
                                              }));
                                              setShowDatePicker(false);
                                            }}
                                            className={`p-2 rounded-xl text-xs font-mono font-bold transition-all ${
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
                                    {MONTHS_LIST.map((m) => (
                                      <button
                                        key={m.num}
                                        type="button"
                                        onClick={() => {
                                          setSelectedMonthObj(m);
                                          setDatePickerStep("days");
                                        }}
                                        className="p-2.5 rounded-2xl text-xs font-bold transition-all bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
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
                    </div>
                  </div>

                  <div className="pt-3 flex gap-3">
                    <button
                      onClick={() => setEditingCustomer(null)}
                      className="flex-1 py-3 text-xs font-bold rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                      disabled={isSaving}
                    >
                      إلغاء
                    </button>
                    <button
                      onClick={handleSaveChanges}
                      disabled={
                        isSaving || !editForm.customerName || !editForm.phoneNumber
                      }
                      className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        "حفظ التعديلات"
                      )}
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Modal الحظر وتحديد القائمة السوداء */}
        <AnimatePresence>
          {blacklistModalCust && canDeleteOrEdit && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4 print:hidden"
            >
              <motion.div
                initial={{ scale: 0.95, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 10 }}
                className="bg-card rounded-3xl w-full max-w-md p-6 shadow-2xl border border-border space-y-4"
              >
                <div className="flex justify-between items-center border-b border-border pb-3">
                  <h3 className="font-extrabold text-base flex items-center gap-2 text-rose-500">
                    {blacklistModalCust.riskStatus.isBlacklisted ? (
                      <UserCheck className="w-5 h-5 text-emerald-500" />
                    ) : (
                      <Ban className="w-5 h-5" />
                    )}
                    {blacklistModalCust.riskStatus.isBlacklisted
                      ? "رفع الحظر عن العميل"
                      : "حظر العميل (القائمة السوداء)"}
                  </h3>
                  <button
                    onClick={() => setBlacklistModalCust(null)}
                    className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5 text-muted-foreground" />
                  </button>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  {blacklistModalCust.riskStatus.isBlacklisted
                    ? `هل أنت متأكد من رفع الحظر عن العميل (${blacklistModalCust.customerName}) والسماح بالبيع بالآجل له مجدداً؟`
                    : `عند حظر العميل (${blacklistModalCust.customerName})، سيتم إظهار تحذير يمنع إنشاء أقساط جديدة له.`}
                </p>

                {!blacklistModalCust.riskStatus.isBlacklisted && (
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                      سبب الحظر (اختياري)
                    </label>
                    <input
                      type="text"
                      placeholder="مثال: تأخر متكرر في السداد"
                      value={blacklistReasonInput}
                      onChange={(e) => setBlacklistReasonInput(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-rose-500 outline-none"
                    />
                  </div>
                )}

                <div className="pt-2 flex gap-3">
                  <button
                    onClick={() => setBlacklistModalCust(null)}
                    className="flex-1 py-3 text-xs font-bold rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                    disabled={isSavingBlacklist}
                  >
                    إلغاء
                  </button>
                  <button
                    onClick={handleToggleBlacklistSubmit}
                    disabled={isSavingBlacklist}
                    className={`flex-1 py-3 text-xs rounded-2xl text-white font-black transition-all flex justify-center items-center gap-2 shadow-sm cursor-pointer ${
                      blacklistModalCust.riskStatus.isBlacklisted
                        ? "bg-emerald-600 hover:bg-emerald-700"
                        : "bg-rose-600 hover:bg-rose-700"
                    }`}
                  >
                    {isSavingBlacklist ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : blacklistModalCust.riskStatus.isBlacklisted ? (
                      "رفع الحظر"
                    ) : (
                      "تأكيد الحظر"
                    )}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ======================================================================== */}
        {/* نافذة تحديد الأقساط وتفاصيل كشف حساب العميل (نفس ملف العميل بالضبط)       */}
        {/* ======================================================================== */}
        <AnimatePresence>
          {printModalCustomer && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-3 md:p-4 print:hidden"
            >
              <motion.div
                initial={{ scale: 0.95, y: 15 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 15 }}
                className="bg-card rounded-3xl w-full max-w-xl p-5 md:p-6 shadow-2xl border border-border space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex justify-between items-center border-b border-border/60 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-primary/10 text-primary">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-black text-base md:text-lg text-foreground">
                        كشف حساب: {printModalCustomer.customerName}
                      </h3>
                      <p className="text-[11px] text-muted-foreground font-bold">
                        اختر الأقساط المطلوبة لتجهيز أوراق A4
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPrintModalCustomer(null)}
                    className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5 text-muted-foreground" />
                  </button>
                </div>

                {/* شريط تحديد الكل */}
                <div className="flex items-center justify-between bg-secondary/40 p-3 rounded-2xl border border-border">
                  <button
                    type="button"
                    onClick={handleToggleSelectAllPrint}
                    className="flex items-center gap-2 text-xs font-black text-primary hover:opacity-80 transition cursor-pointer"
                  >
                    {selectedPrintInstIds.length ===
                    printModalCustomer.installments.length ? (
                      <CheckSquare className="w-4 h-4 text-primary" />
                    ) : (
                      <Square className="w-4 h-4 text-muted-foreground" />
                    )}
                    <span>
                      {selectedPrintInstIds.length ===
                      printModalCustomer.installments.length
                        ? "إلغاء تحديد الكل"
                        : "تحديد الكل"}
                    </span>
                  </button>

                  <span className="text-xs font-black text-muted-foreground">
                    محدد:{" "}
                    <span className="text-primary">{selectedPrintInstIds.length}</span> من{" "}
                    {printModalCustomer.installments.length}
                  </span>
                </div>

                {/* قائمة الأقساط / المنتجات للاختيار */}
                <div className="space-y-2.5 max-h-60 overflow-y-auto px-0.5">
                  {printModalCustomer.installments.map((inst, idx) => {
                    const id = inst.id || String(idx);
                    const isChecked = selectedPrintInstIds.includes(id);
                    const remaining = Math.max(0, Number(inst.totalDue) || 0);
                    const periodLabel =
                      inst.paymentPeriod === "daily"
                        ? "يومي"
                        : inst.paymentPeriod === "weekly"
                        ? "أسبوعي"
                        : "شهري";
                    const periodUnit =
                      inst.paymentPeriod === "daily"
                        ? "يوم"
                        : inst.paymentPeriod === "weekly"
                        ? "أسبوع"
                        : "شهر";
                    const startFormatted = formatDateYMD(
                      inst.startDate || (inst as any).createdAt
                    );

                    return (
                      <div
                        key={id}
                        onClick={() => togglePrintInstallment(id)}
                        className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isChecked
                            ? "bg-primary/10 border-primary shadow-sm"
                            : "bg-background border-border hover:bg-secondary/40"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-black text-xs md:text-sm text-foreground truncate">
                              #{idx + 1}: {inst.productName}
                            </p>
                            <p className="text-[11px] text-muted-foreground font-bold mt-0.5">
                              {periodLabel} ({inst.months} {periodUnit})
                              {startFormatted && (
                                <>
                                  {" "}
                                  • البدء:{" "}
                                  <span className="font-mono" dir="ltr">
                                    {startFormatted}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="text-left shrink-0">
                          <p className="text-[11px] text-muted-foreground font-bold">
                            المتبقي
                          </p>
                          <p
                            className="text-xs md:text-sm font-black text-primary font-mono"
                            dir="ltr"
                          >
                            {Math.round(remaining).toLocaleString("en-US")} د.ع
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* أزرار سريعة للاختيار (كشف تفصيلي / ملخص مالي) + خيارات الجداول */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setIncludeScheduleInPrint(true);
                        setIncludePaymentsInPrint(true);
                      }}
                      className={`p-2.5 rounded-xl border font-black transition cursor-pointer ${
                        includeScheduleInPrint || includePaymentsInPrint
                          ? "bg-primary/10 border-primary text-primary"
                          : "bg-background border-border text-muted-foreground"
                      }`}
                    >
                      كشف تفصيلي شامل
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIncludeScheduleInPrint(false);
                        setIncludePaymentsInPrint(false);
                      }}
                      className={`p-2.5 rounded-xl border font-black transition cursor-pointer ${
                        !includeScheduleInPrint && !includePaymentsInPrint
                          ? "bg-primary/10 border-primary text-primary"
                          : "bg-background border-border text-muted-foreground"
                      }`}
                    >
                      ملخص مالي فقط
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-secondary/30 border border-border cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={includeScheduleInPrint}
                        onChange={(e) => setIncludeScheduleInPrint(e.target.checked)}
                        className="accent-primary w-4 h-4"
                      />
                      <span>جدول الدفعات المستحقة</span>
                    </label>

                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-secondary/30 border border-border cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={includePaymentsInPrint}
                        onChange={(e) => setIncludePaymentsInPrint(e.target.checked)}
                        className="accent-primary w-4 h-4"
                      />
                      <span>سجل الدفعات المسددة</span>
                    </label>
                  </div>
                </div>

                {/* ملخص المبالغ المحددة */}
                <div className="grid grid-cols-3 gap-2 bg-secondary/30 p-3 rounded-2xl border border-border text-center text-xs">
                  <div>
                    <p className="text-muted-foreground font-bold">المقسط</p>
                    <p className="font-black text-foreground font-mono mt-0.5" dir="ltr">
                      {Math.round(statementSummary.totalDue).toLocaleString("en-US")} د.ع
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground font-bold">المسدد</p>
                    <p
                      className="font-black text-emerald-600 dark:text-emerald-400 font-mono mt-0.5"
                      dir="ltr"
                    >
                      {Math.round(statementSummary.totalPaid).toLocaleString("en-US")} د.ع
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground font-bold">المتبقي</p>
                    <p
                      className="font-black text-rose-600 dark:text-rose-400 font-mono mt-0.5"
                      dir="ltr"
                    >
                      {Math.round(statementSummary.totalRemaining).toLocaleString("en-US")}{" "}
                      د.ع
                    </p>
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPrintModalCustomer(null)}
                    className="py-3 px-4 bg-secondary border border-border text-foreground font-bold rounded-2xl hover:bg-secondary/80 transition-colors text-xs cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenStatementPreview}
                    disabled={selectedPrintInstIds.length === 0}
                    className="flex-1 py-3 bg-theme-gradient text-white font-black rounded-2xl hover:opacity-95 transition-opacity flex items-center justify-center gap-1.5 text-xs shadow-md shadow-primary/20 disabled:opacity-50 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>معاينة أوراق A4</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* modal إضافة الغرامة */}
        <AnimatePresence>
          {isFineModalOpen && fineCustomer && canDeleteOrEdit && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4 print:hidden"
            >
              <motion.div
                initial={{ scale: 0.95, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 10 }}
                className="bg-card rounded-3xl w-full max-w-md p-6 shadow-2xl border border-border space-y-4"
              >
                <div className="flex justify-between items-center border-b border-border pb-3">
                  <h2 className="text-base font-black flex items-center gap-2 text-primary">
                    <BadgeAlert className="w-5 h-5" />
                    إضافة غرامة تأخير
                  </h2>
                  <button
                    onClick={() => setIsFineModalOpen(false)}
                    className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5 text-muted-foreground" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="p-3 bg-primary/10 text-primary rounded-2xl text-xs border border-primary/20 font-medium">
                    سيتم إضافة الغرامة إلى <strong>إجمالي المتبقي</strong> للعميل (
                    {fineCustomer.customerName}).
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                      اختر القسط / المنتج
                    </label>
                    <select
                      value={fineForm.installmentId}
                      onChange={(e) =>
                        setFineForm({ ...fineForm, installmentId: e.target.value })
                      }
                      className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                    >
                      <option value="" disabled>
                        -- اختر القسط --
                      </option>
                      {fineCustomer.installments.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.productName} (متبقي:{" "}
                          {Math.round(inst.totalDue).toLocaleString("en-US")})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                      مبلغ الغرامة (د.ع)
                    </label>
                    <input
                      type="number"
                      min="1"
                      placeholder="مثال: 5000"
                      value={fineForm.amount}
                      onChange={(e) =>
                        setFineForm({ ...fineForm, amount: e.target.value })
                      }
                      className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-black focus:ring-2 focus:ring-primary outline-none dir-ltr text-right"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                      سبب الغرامة (ملاحظة)
                    </label>
                    <input
                      type="text"
                      placeholder="مثال: تأخير عن الدفع"
                      value={fineForm.reason}
                      onChange={(e) =>
                        setFineForm({ ...fineForm, reason: e.target.value })
                      }
                      className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                    />
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      onClick={() => setIsFineModalOpen(false)}
                      className="flex-1 py-3 text-xs font-bold rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                      disabled={isSavingFine}
                    >
                      إلغاء
                    </button>
                    <button
                      onClick={handleSaveFine}
                      disabled={
                        isSavingFine || !fineForm.installmentId || !fineForm.amount
                      }
                      className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                    >
                      {isSavingFine ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        "إضافة الغرامة"
                      )}
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </>
  );
}