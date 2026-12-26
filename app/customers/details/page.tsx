"use client";

import { useEffect, useState, useCallback, Suspense, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { useSearchParams, useRouter } from "next/navigation";
import {
  getInstallmentsByPhone,
  getInstallmentById,
  getPaymentsByInstallmentIds,
  addPaymentRecord,
  addBatchPaymentRecords,
  updateInstallment,
  deleteInstallment,
  updatePaymentRecord,
  deletePaymentRecord,
  deleteBatchPaymentRecords,
  updateContractDocuments,
  compressAndConvertToBase64,
  InstallmentData,
  PaymentRecord,
} from "../../../services/firestore";
import { useAuth } from "../../../components/AuthProvider";
import { 
  ArrowRight, User, ShieldCheck, Calendar, Loader2, CreditCard, MessageSquare, 
  Edit, Trash2, X, Receipt, Printer, Camera, FileText, Image as ImageIcon, Download, 
  ExternalLink, Eye, EyeOff, ChevronDown, ChevronUp, RefreshCw, Upload,
  Clock, CalendarDays, ChevronRight, ChevronLeft, Coins, Home, QrCode, Layers,
  Calculator, CheckCircle2, Check, Share2, CheckSquare, Square
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { toBlob } from "html-to-image";
import { ContractPrintTemplate, PaymentReceiptPrintTemplate } from "@/components/PrintTemplates";

// أبعاد ورقة A4 القياسية بدقة 96 DPI (نسبة 1 : 1.414)
const A4_WIDTH = 794;
const A4_HEIGHT = 1123;
const A4_PADDING = 32;
const A4_CONTENT_MAX_HEIGHT = A4_HEIGHT - A4_PADDING * 2 - 44; // المساحة المتاحة للمحتوى مع ترك مكان للتذييل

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

// دالة مساعدة لتنظيف النصوص من أي محتوى قد يسبب ثغرات XSS في الطباعة
const sanitizeText = (str: string | undefined | null) => {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

// دالة تحويل أي قيمة تاريخ (نص، ISO، أو Firestore Timestamp) إلى كائن Date صالح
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

// دالة تنسيق التاريخ بصيغة YYYY-MM-DD ثابتة بدون انزياح التوقيت
const formatPaymentDate = (dateVal?: any) => {
  if (!dateVal) return "-";
  if (typeof dateVal === "string") {
    const trimmed = dateVal.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = parseAnyDate(dateVal);
  if (!d) return typeof dateVal === "string" ? dateVal : "-";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

// ترتيب الدفعات زمنياً بالتسلسل الصحيح
const sortPaymentsChronologically = (list: PaymentRecord[]) => {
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

const parseFormattedNumber = (val: string): number | "" => {
  const clean = val.replace(/,/g, "").trim();
  if (clean === "" || isNaN(Number(clean))) return "";
  return Number(clean);
};

const formatInputDisplay = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val))) return "";
  return val.toLocaleString("en-US");
};

function CustomerDetailsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const getParamId = () => {
    const qId = searchParams.get("id");
    if (qId) return qId;
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      return urlParams.get("id") || "";
    }
    return "";
  };

  const rawParam = getParamId();
  const phoneOrId = rawParam ? decodeURIComponent(rawParam) : "";

  const targetInstallmentId = useMemo(() => {
    const qInst = searchParams.get("installmentId");
    if (qInst) return decodeURIComponent(qInst);
    if (typeof window !== "undefined") {
      const val = new URLSearchParams(window.location.search).get("installmentId");
      return val ? decodeURIComponent(val) : "";
    }
    return "";
  }, [searchParams]);

  const targetTab = useMemo(() => {
    const qTab = searchParams.get("tab");
    if (qTab) return qTab;
    if (typeof window !== "undefined") {
      return new URLSearchParams(window.location.search).get("tab") || "";
    }
    return "";
  }, [searchParams]);

  const duesTableRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const hasHandledTargetInst = useRef(false);

  const { user, userData } = useAuth() as any;
  
  const isEmployee = userData?.role === "employee";
  const canDeleteOrEdit = !isEmployee || !!userData?.permissions?.canDeleteOrEdit;

  const [installments, setInstallments] = useState<InstallmentData[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [sendingIndex, setSendingIndex] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const [expandedInstIds, setExpandedInstIds] = useState<Record<string, boolean>>({});

  const toggleExpandInst = (id: string) => {
    setExpandedInstIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const [showDocs, setShowDocs] = useState(false);
  const [updatingDocType, setUpdatingDocType] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);

  const [printContractData, setPrintContractData] = useState<InstallmentData | null>(null);
  const [printPaymentData, setPrintPaymentData] = useState<PaymentRecord | null>(null);

  // =========================================================================
  // حالات كشف حساب العميل وتقسيمه تلقائياً إلى صفحات A4
  // =========================================================================
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [selectedStatementIds, setSelectedStatementIds] = useState<string[]>([]);
  const [includeScheduleInPrint, setIncludeScheduleInPrint] = useState(true);
  const [includePaymentsInPrint, setIncludePaymentsInPrint] = useState(true);
  const [isStatementPreviewOpen, setIsStatementPreviewOpen] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [paginatedA4Pages, setPaginatedA4Pages] = useState<StatementBlock[][]>([]);
  const [previewScale, setPreviewScale] = useState(1);

  const measureContainerRef = useRef<HTMLDivElement>(null);
  const a4PageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const printAreaRef = useRef<HTMLDivElement>(null);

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

  // حالات تعديل القسط الذكي
  const [editingInstallment, setEditingInstallment] = useState<InstallmentData | null>(null);
  const [editCalcSource, setEditCalcSource] = useState<"duration" | "amount" | null>(null);
  const [editForm, setEditForm] = useState<{
    productName: string;
    productPrice: number;
    downPayment: number;
    totalDue: number;
    monthlyInstallment: number;
    months: number;
    paymentPeriod: "daily" | "weekly" | "monthly";
    startDate: string;
  }>({
    productName: "",
    productPrice: 0,
    downPayment: 0,
    totalDue: 0,
    monthlyInstallment: 0,
    months: 1,
    paymentPeriod: "monthly",
    startDate: "",
  });
  const [isSaving, setIsSaving] = useState(false);

  // حالات تعديل الدفعة
  const [editingPayment, setEditingPayment] = useState<PaymentRecord | null>(null);
  const [editPaymentForm, setEditPaymentForm] = useState({
    amount: 0,
    targetMonth: "",
    notes: "",
  });
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [pickerYear, setPickerYear] = useState(new Date().getFullYear());
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  // حالات التحديد المتعدد وحذف الدفعات دفعة واحدة
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<string[]>([]);
  const [isDeletingBulkPayments, setIsDeletingBulkPayments] = useState(false);

  // حالات التحديد المتعدد للدفعات المستحقة (غير المسددة) والتسديد بضغطة زر
  const [selectedDueKeys, setSelectedDueKeys] = useState<string[]>([]);
  const [isBulkPayingDues, setIsBulkPayingDues] = useState(false);
  const [bulkPayModalInstId, setBulkPayModalInstId] = useState<string | null>(null);
  const [bulkPayMethod, setBulkPayMethod] = useState<"cash" | "pos" | "transfer">("pos");
  const [bulkPayNotes, setBulkPayNotes] = useState("");

  // حالات نافذة التسديد
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [posStatusText, setPosStatusText] = useState("");

  const [selectedInstallmentId, setSelectedInstallmentId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState<number | "">("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [targetMonth, setTargetMonth] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<"cash" | "pos" | "transfer">("cash");
  const [paymentMode, setPaymentMode] = useState<"single" | "range">("single");
  const [rangeStartDate, setRangeStartDate] = useState("");
  const [rangeEndDate, setRangeEndDate] = useState("");

  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonthObj, setSelectedMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [datePickerStep, setDatePickerStep] = useState<"months" | "days">("days");

  const [showStartPicker, setShowStartPicker] = useState(false);
  const [startYear, setStartYear] = useState(new Date().getFullYear());
  const [startMonthObj, setStartMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [startPickerStep, setStartPickerStep] = useState<"months" | "days">("days");

  const [showEndPicker, setShowEndPicker] = useState(false);
  const [endYear, setEndYear] = useState(new Date().getFullYear());
  const [endMonthObj, setEndMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [endPickerStep, setEndPickerStep] = useState<"months" | "days">("days");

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

  const selectedInstallment = useMemo(() => {
    return installments.find((i) => i.id === selectedInstallmentId);
  }, [installments, selectedInstallmentId]);

  const payPeriodLabel = useMemo(() => {
    if (!selectedInstallment) return "شهري";
    return selectedInstallment.paymentPeriod === "daily"
      ? "يومي"
      : selectedInstallment.paymentPeriod === "weekly"
      ? "أسبوعي"
      : "شهري";
  }, [selectedInstallment]);

  const calculateRangePeriods = useCallback(
    (startStr: string, endStr: string) => {
      if (!startStr || !endStr || !selectedInstallment) return [];

      const start = parseAnyDate(startStr);
      const end = parseAnyDate(endStr);
      if (!start || !end || start > end) return [];

      const period = selectedInstallment.paymentPeriod || "monthly";
      const dates: string[] = [];
      const startYear = start.getFullYear();
      const startMonth = start.getMonth();
      const startDay = start.getDate();
      let stepIndex = 0;

      while (true) {
        let curr: Date;
        if (period === "monthly") {
          const totalMonths = startMonth + stepIndex;
          const targetYear = startYear + Math.floor(totalMonths / 12);
          const targetMonth = ((totalMonths % 12) + 12) % 12;
          const daysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
          curr = new Date(targetYear, targetMonth, Math.min(startDay, daysInTargetMonth));
        } else if (period === "weekly") {
          curr = new Date(startYear, startMonth, startDay + stepIndex * 7);
        } else {
          curr = new Date(startYear, startMonth, startDay + stepIndex);
        }

        if (curr > end) break;

        const y = curr.getFullYear();
        const m = String(curr.getMonth() + 1).padStart(2, "0");
        const d = String(curr.getDate()).padStart(2, "0");
        dates.push(`${y}-${m}-${d}`);
        stepIndex++;
      }

      return dates;
    },
    [selectedInstallment]
  );

  useEffect(() => {
    if (paymentMode === "range" && rangeStartDate && rangeEndDate && selectedInstallment) {
      const periods = calculateRangePeriods(rangeStartDate, rangeEndDate);
      if (periods.length > 0) {
        const totalCalc = Math.round(selectedInstallment.monthlyInstallment * periods.length);
        setPaymentAmount(totalCalc);
      }
    }
  }, [paymentMode, rangeStartDate, rangeEndDate, selectedInstallment, calculateRangePeriods]);

  const monthsList = [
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

  const getDaysInMonth = (year: number, monthNumStr?: string) => {
    if (!monthNumStr) return [];
    const monthIndex = parseInt(monthNumStr, 10) - 1;
    const count = new Date(year, monthIndex + 1, 0).getDate();
    const daysArr = [];
    for (let i = 1; i <= count; i++) {
      daysArr.push(String(i).padStart(2, "0"));
    }
    return daysArr;
  };

  const daysInSingleMonth = useMemo(() => getDaysInMonth(selectedYear, selectedMonthObj?.num), [selectedYear, selectedMonthObj]);
  const daysInStartMonth = useMemo(() => getDaysInMonth(startYear, startMonthObj?.num), [startYear, startMonthObj]);
  const daysInEndMonth = useMemo(() => getDaysInMonth(endYear, endMonthObj?.num), [endYear, endMonthObj]);

  // فهرسة وترتيب دفعات كل عقد مرة واحدة O(M) بدل تكرار filter في كل مكان
  const paymentsByInstId = useMemo(() => {
    const map = new Map<string, PaymentRecord[]>();
    for (let i = 0; i < payments.length; i++) {
      const p = payments[i];
      if (!p.installmentId) continue;
      const list = map.get(p.installmentId);
      if (list) {
        list.push(p);
      } else {
        map.set(p.installmentId, [p]);
      }
    }
    map.forEach((list, key) => {
      map.set(key, sortPaymentsChronologically(list));
    });
    return map;
  }, [payments]);

  // دوال التحديث الفوري للـ State المحلي بعد إضافة أو حذف الدفعات دون إعادة تحميل من الصفر
  const applyPaymentsAddedToState = useCallback(
    (instId: string, addedPayments: PaymentRecord[]) => {
      if (addedPayments.length === 0) return;

      const totalAddedAmount = addedPayments.reduce(
        (sum, p) => sum + (Number(p.amount) || 0),
        0
      );
      const addedMonths = addedPayments
        .map((p) => p.targetMonth)
        .filter((m): m is string => Boolean(m));

      setPayments((prev) => [...prev, ...addedPayments]);
      setInstallments((prev) =>
        prev.map((inst) => {
          if (inst.id !== instId) return inst;
          const nextTotalDue = Math.max(0, (Number(inst.totalDue) || 0) - totalAddedAmount);
          const nextPaidMonths = Array.from(
            new Set([...(inst.paidMonths || []), ...addedMonths])
          );
          return {
            ...inst,
            totalDue: nextTotalDue,
            paidMonths: nextPaidMonths,
          };
        })
      );
    },
    []
  );

  const applyPaymentsDeletedToState = useCallback((deletedList: PaymentRecord[]) => {
    if (deletedList.length === 0) return;
    const deletedIds = new Set(deletedList.map((p) => p.id).filter(Boolean));

    setPayments((prevPayments) => {
      const remainingPayments = prevPayments.filter((p) => !p.id || !deletedIds.has(p.id));

      const deltaByInst = new Map<string, number>();
      const monthsByInst = new Map<string, Set<string>>();

      deletedList.forEach((p) => {
        if (!p.installmentId) return;
        const delta = p.isPenalty ? -(Number(p.amount) || 0) : Number(p.amount) || 0;
        deltaByInst.set(p.installmentId, (deltaByInst.get(p.installmentId) || 0) + delta);
        if (p.targetMonth) {
          const set = monthsByInst.get(p.installmentId) || new Set<string>();
          set.add(p.targetMonth);
          monthsByInst.set(p.installmentId, set);
        }
      });

      setInstallments((prevInsts) =>
        prevInsts.map((inst) => {
          if (!inst.id || !deltaByInst.has(inst.id)) return inst;
          const delta = deltaByInst.get(inst.id) || 0;
          const removedMonths = monthsByInst.get(inst.id);
          const stillPaidMonths = new Set(
            remainingPayments
              .filter((p) => p.installmentId === inst.id && p.targetMonth)
              .map((p) => p.targetMonth!)
          );

          return {
            ...inst,
            totalDue: Math.max(0, (Number(inst.totalDue) || 0) + delta),
            paidMonths: removedMonths
              ? (inst.paidMonths || []).filter(
                  (m) => !removedMonths.has(m) || stillPaidMonths.has(m)
                )
              : inst.paidMonths,
          };
        })
      );

      return remainingPayments;
    });
  }, []);

  const fetchData = useCallback(async (silent = false) => {
    if (!phoneOrId || !user?.uid) return;
    try {
      if (!silent) setLoading(true);

      let loadedInstallments: InstallmentData[] = [];
      const data = await getInstallmentsByPhone(user.uid, phoneOrId);

      if (data.length > 0) {
        // ترتيب الأقساط من الأحدث إلى الأقدم لظهور آخر قسط مضاف أولاً
        loadedInstallments = [...data].sort((a, b) => {
          const timeA =
            parseAnyDate((a as any).createdAt)?.getTime() ||
            parseAnyDate(a.startDate)?.getTime() ||
            0;
          const timeB =
            parseAnyDate((b as any).createdAt)?.getTime() ||
            parseAnyDate(b.startDate)?.getTime() ||
            0;
          return timeB - timeA;
        });
      } else {
        const single = await getInstallmentById(phoneOrId);
        if (single) {
          loadedInstallments = [single];
        }
      }

      setInstallments(loadedInstallments);

      const instIds = loadedInstallments
        .map((inst) => inst.id)
        .filter((id): id is string => Boolean(id));

      if (instIds.length > 0) {
        const customerPayments = await getPaymentsByInstallmentIds(user.uid, instIds);
        setPayments(customerPayments);
      } else {
        setPayments([]);
      }
    } catch (error) {
      console.error("خطأ في جلب بيانات العميل:", error);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [phoneOrId, user?.uid]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    hasHandledTargetInst.current = false;
  }, [phoneOrId, targetInstallmentId]);

  useEffect(() => {
    if (loading || installments.length === 0 || hasHandledTargetInst.current) return;
    if (!targetInstallmentId && targetTab !== "dues") return;

    let matchedIdx = installments.findIndex(
      (inst) => String(inst.id) === String(targetInstallmentId)
    );
    if (matchedIdx === -1) {
      matchedIdx = installments.findIndex((inst) => (Number(inst.totalDue) || 0) > 0);
    }
    if (matchedIdx === -1) matchedIdx = 0;

    const matchedInst = installments[matchedIdx];
    const key = matchedInst.id || String(matchedIdx);
    hasHandledTargetInst.current = true;

    setExpandedInstIds((prev) => ({
      ...prev,
      [key]: true,
    }));

    setTimeout(() => {
      const el = duesTableRefs.current[key];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 250);
  }, [loading, installments, targetInstallmentId, targetTab]);

  const getDueDate = useCallback(
    (startDateStr: any, index: number, period?: string, fallbackCreatedAt?: any) => {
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
    },
    []
  );

  // =========================================================================
  // بناء جدول الدفعات بدقة:
  // 1) يحفظ الدفعات المسددة على الاتفاق القديم بمبالغها وتواريخها الحقيقية
  // 2) يضبط الدفعة الأخيرة (يوم / أسبوع / شهر) على المتبقي الفعلي فقط
  // =========================================================================
  const buildInstallmentSchedule = useCallback(
    (item: InstallmentData, instPayments: PaymentRecord[]): ScheduleRowItem[] => {
      const sortedPaid = sortPaymentsChronologically(instPayments);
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

        // 1) الدفعات المسددة مسبقاً على الاتفاق القديم (تظهر بمبلغها وتاريخها الحقيقي)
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
            paidDate: formatPaymentDate(p.paidAt || p.createdAt),
            isFromOldAgreement: true,
          });
        }

        // 2) الفترات المتبقية بعد التعديل بالسعر والنظام الجديدين مع ضبط المتبقي في آخر دفعة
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

          const matched = postReschedulePayments.find((p, idx) => {
            const pKey = p.id || `new-${idx}`;
            if (usedNewIds.has(pKey)) return false;
            return p.targetMonth === dueDateFormatted || p.targetMonth === targetMonthString;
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
            paidDate: matched ? formatPaymentDate(matched.paidAt || matched.createdAt) : "-",
            isFromOldAgreement: false,
            isFinalRemainder: isLastRow && rowAmount > 0 && rowAmount !== currentInstallmentAmount,
          });
        }

        return rows;
      }

      // الحالة القياسية (عقد غير معاد جدولته) مع ضبط المتبقي الفعلي في الدفعة الأخيرة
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

        const matched = sortedPaid.find((p, idx) => {
          const pKey = p.id || `pay-${idx}`;
          if (usedIds.has(pKey)) return false;
          return p.targetMonth === dueDateFormatted || p.targetMonth === targetMonthString;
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
          paidDate: matched ? formatPaymentDate(matched.paidAt || matched.createdAt) : "-",
          isFromOldAgreement: false,
          isFinalRemainder: isLastRow && rowAmount > 0 && rowAmount !== currentInstallmentAmount,
        });
      }

      return rows;
    },
    [getDueDate]
  );

  // =========================================================================
  // إعداد كشف الحساب وتجهيز الكتل للتقسيم الذكي على صفحات A4
  // =========================================================================
  const openStatementPrintModal = () => {
    const allIds = installments.map((inst, i) => inst.id || String(i));
    setSelectedStatementIds(allIds);
    setIsStatementModalOpen(true);
  };

  const toggleStatementInstallment = (id: string) => {
    setSelectedStatementIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllStatement = () => {
    const allIds = installments.map((inst, i) => inst.id || String(i));
    if (selectedStatementIds.length === allIds.length) {
      setSelectedStatementIds([]);
    } else {
      setSelectedStatementIds(allIds);
    }
  };

  const chosenStatementInstallments = useMemo(() => {
    return installments.filter((inst, i) =>
      selectedStatementIds.includes(inst.id || String(i))
    );
  }, [installments, selectedStatementIds]);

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
      const instPaid = (paymentsByInstId.get(inst.id || "") || [])
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

      const financedFromPrice = Math.max(0, price - down);
      const originalInstallment = financedFromPrice > 0 ? financedFromPrice : remaining + instPaid;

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
  }, [chosenStatementInstallments, paymentsByInstId]);

  // بناء قائمة الكتل الذرية للكشف (رأس الكشف + كل قسط + أسطر الجداول)
  const statementBlocks = useMemo<StatementBlock[]>(() => {
    const blocks: StatementBlock[] = [{ id: "main-header", type: "main-header" }];

    chosenStatementInstallments.forEach((inst, instIndex) => {
      blocks.push({ id: `inst-${instIndex}-header`, type: "inst-header", instIndex });

      const instPayments = paymentsByInstId.get(inst.id || "") || [];

      if (includeScheduleInPrint) {
        blocks.push({ id: `inst-${instIndex}-sched-head`, type: "sched-head", instIndex });
        const scheduleRows = buildInstallmentSchedule(inst, instPayments);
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
        blocks.push({ id: `inst-${instIndex}-pay-head`, type: "pay-head", instIndex });
        if (instPayments.length === 0) {
          blocks.push({ id: `inst-${instIndex}-pay-empty`, type: "pay-empty", instIndex });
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
  }, [chosenStatementInstallments, includeScheduleInPrint, includePaymentsInPrint, paymentsByInstId, buildInstallmentSchedule]);

  // قياس ارتفاع كل كتلة مع الهوامش وتوزيعها تلقائياً على صفحات A4 (ورقة 1، ورقة 2، ...)
  useEffect(() => {
    if (!isStatementPreviewOpen) return;

    const timer = setTimeout(() => {
      const container = measureContainerRef.current;
      if (!container) return;

      const heights: Record<string, number> = {};
      statementBlocks.forEach((b) => {
        const el = container.querySelector(`[data-block-id="${b.id}"]`) as HTMLElement | null;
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
          if (currentPage.length > 0 && currentH + h + nextH + 40 > A4_CONTENT_MAX_HEIGHT) {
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
  }, [isStatementPreviewOpen, statementBlocks]);

  const handleOpenStatementPreview = () => {
    if (chosenStatementInstallments.length === 0) {
      toast.error("يرجى تحديد قسط واحد على الأقل.");
      return;
    }
    setPaginatedA4Pages([]);
    setIsStatementModalOpen(false);
    setIsStatementPreviewOpen(true);
  };

  // تحويل كل ورقة A4 إلى صورة PNG مستقلة ومشاركتها للواتساب
  const handleShareStatementAsA4Images = async () => {
    if (paginatedA4Pages.length === 0) return;
    try {
      setIsGeneratingImage(true);
      toast.info(
        paginatedA4Pages.length > 1
          ? `جاري تجهيز (${paginatedA4Pages.length}) أوراق A4 بدقة عالية...`
          : "جاري تجهيز ورقة A4 بدقة عالية..."
      );

      const generatedFiles: File[] = [];
      const customerCleanName = (mainInfo?.customerName || "عميل").replace(/\s+/g, "-");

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
          title: `كشف حساب - ${mainInfo?.customerName || ""}`,
        });
      } else {
        generatedFiles.forEach((file) => {
          const url = URL.createObjectURL(file);
          const link = document.createElement("a");
          link.href = url;
          link.download = file.name;
          link.click();
          URL.revokeObjectURL(url);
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
    if (!mainInfo?.phoneNumber) {
      toast.error("رقم هاتف العميل غير متوفر.");
      return;
    }
    let cleanPhone = mainInfo.phoneNumber.replace(/[^0-9]/g, "");
    if (cleanPhone.startsWith("0")) {
      cleanPhone = "964" + cleanPhone.slice(1);
    }

    const todayStr = formatPaymentDate(new Date());
    const lines: string[] = [
      `📄 *كشف حساب عميل*`,
      `التاريخ: ${todayStr}`,
      `الاسم: *${mainInfo.customerName}*`,
      `الهاتف: ${mainInfo.phoneNumber}`,
      `----------------------------`,
      `💰 *الملخص المالي العام:*`,
      `• إجمالي المقسط: ${Math.round(statementSummary.totalDue).toLocaleString("en-US")} د.ع`,
      `• إجمالي المسدد: ${Math.round(statementSummary.totalPaid).toLocaleString("en-US")} د.ع`,
      `• *المتبقي بذمتكم:* *${Math.round(statementSummary.totalRemaining).toLocaleString("en-US")} د.ع*`,
      `----------------------------`,
    ];

    chosenStatementInstallments.forEach((inst, idx) => {
      const instPayments = paymentsByInstId.get(inst.id || "") || [];
      const instPaid = instPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const instRem = Math.max(0, Number(inst.totalDue) || 0);
      const financedFromPrice = Math.max(0, (Number(inst.productPrice) || 0) - (Number(inst.downPayment) || 0));
      const instOriginal = financedFromPrice > 0 ? financedFromPrice : instRem + instPaid;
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
          const pDate = formatPaymentDate(p.paidAt || p.createdAt);
          lines.push(`     ${pIdx + 1}) ${Number(p.amount).toLocaleString("en-US")} د.ع (${pDate})`);
        });
      }
      lines.push(``);
    });

    const fullText = lines.join("\n");
    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(fullText)}`;
    window.location.href = waUrl;
  };

  // دالة تغيير أو إضافة صورة وثيقة جديدة
  const handleUploadOrReplaceDoc = async (inst: InstallmentData, docKey: string, file: File) => {
    if (!inst.id) return;
    try {
      setUpdatingDocType(docKey);
      const compressedBase64 = await compressAndConvertToBase64(file);
      
      const currentDocs = inst.documents || {};
      const updatedDocs = {
        ...currentDocs,
        [docKey]: compressedBase64,
      };

      await updateContractDocuments(inst.id, updatedDocs);
      setInstallments((prev) =>
        prev.map((item) =>
          item.id === inst.id ? { ...item, documents: updatedDocs } : item
        )
      );
    } catch (error) {
      console.error("خطأ في تغيير الصورة:", error);
      alert("حدث خطأ أثناء تحميل الصورة الجديدة.");
    } finally {
      setUpdatingDocType(null);
    }
  };

  const handleDeleteDoc = async (inst: InstallmentData, docKey: string, docName: string) => {
    if (!canDeleteOrEdit) {
      alert("عذراً، لا تملك صلاحية حذف المستندات.");
      return;
    }
    if (!inst.id) return;
    const confirmDelete = window.confirm(`هل أنت متأكد من حذف صورة (${docName})؟`);
    if (!confirmDelete) return;

    try {
      setUpdatingDocType(docKey);
      const currentDocs = (inst.documents as any) || {};
      const updatedDocs = { ...currentDocs };
      delete updatedDocs[docKey];

      await updateContractDocuments(inst.id, updatedDocs);
      setInstallments((prev) =>
        prev.map((item) =>
          item.id === inst.id ? { ...item, documents: updatedDocs } : item
        )
      );
    } catch (error) {
      console.error("خطأ في حذف الصورة:", error);
      alert("حدث خطأ أثناء حذف الصورة.");
    } finally {
      setUpdatingDocType(null);
    }
  };

  // دالة الطباعة (العقد أو إيصال الدفع) - متوافقة مع الآيفون PWA بدون نوافذ عالقة
  const triggerPrint = (type: "contract" | "payment", paymentData?: PaymentRecord) => {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isStandalone =
      typeof window !== "undefined" &&
      ((window.navigator as any).standalone === true ||
        window.matchMedia("(display-mode: standalone)").matches);

    if (isIOS && isStandalone) {
      setTimeout(() => {
        window.print();
      }, 250);
      return;
    }

    let paperSize = "80mm";
    try {
      const savedHw = localStorage.getItem("app_hardware_settings");
      if (savedHw) {
        const parsed = JSON.parse(savedHw);
        if (parsed.receiptPaperSize) paperSize = parsed.receiptPaperSize;
      }
    } catch (e) {}

    const custName = mainInfo ? sanitizeText(mainInfo.customerName) : "";
    const custPhone = mainInfo ? sanitizeText(mainInfo.phoneNumber) : "";

    if (type === "payment" && paymentData) {
      const receiptWidth = paperSize === "80mm" ? "280px" : "190px";
      const printWin = window.open("", "_blank", "width=400,height=600");
      
      if (printWin) {
        const amountStr = paymentData.amount.toLocaleString("en-US");
        const monthStr = sanitizeText(paymentData.targetMonth || "-");
        const notesStr = sanitizeText(paymentData.notes || "تسديد قسط");
        const parsedPaidAt = parseAnyDate(paymentData.paidAt || paymentData.createdAt) || new Date();
        const dateStr = formatPaymentDate(parsedPaidAt);
        const timeStr = parsedPaidAt.toLocaleTimeString("ar-IQ", { hour: "2-digit", minute: "2-digit" });

        printWin.document.write(`
          <!DOCTYPE html>
          <html dir="rtl" lang="ar">
            <head>
              <title>إيصال قبض</title>
              <meta charset="utf-8">
              <style>
                body { 
                  font-family: 'Courier New', Courier, monospace, system-ui; 
                  width: ${receiptWidth}; 
                  margin: 0 auto; 
                  padding: 10px; 
                  font-size: 12px; 
                  color: #000;
                }
                .center { text-align: center; }
                .bold { font-weight: bold; }
                .line { border-bottom: 1px dashed #000; margin: 8px 0; }
                .num-ltr { direction: ltr; display: inline-block; unicode-bidi: isolate; }
              </style>
            </head>
            <body>
              <div class="center">
                <h2 style="margin: 0 0 5px 0;">وصل إيصال دفع</h2>
                <p style="margin: 3px 0;">العميل: <span class="bold">${custName}</span></p>
                <p style="margin: 3px 0;">الهاتف: <span class="num-ltr bold">${custPhone}</span></p>
              </div>
              <div class="line"></div>
              
              <div style="font-size: 13px; margin: 8px 0;">
                <span>المبلغ المدفوع: </span>
                <strong class="num-ltr" style="font-size: 15px;">${amountStr}</strong>
                <span> د.ع</span>
              </div>
              
              <div style="margin: 4px 0;">
                <span>عن فترة/شهر: </span>
                <span class="num-ltr bold">${monthStr}</span>
              </div>

              <div style="margin: 4px 0;">
                <span>ملاحظات: </span>
                <span>${notesStr}</span>
              </div>

              <div class="line"></div>
              
              <div class="center" style="font-size: 10px; margin-top: 6px;">
                <span>التاريخ: </span>
                <span class="num-ltr">${dateStr}</span>
                <span class="num-ltr">${timeStr}</span>
              </div>

              <script>
                window.onload = function() { 
                  setTimeout(function() {
                    window.print(); 
                    window.close(); 
                  }, 300);
                }
              </script>
            </body>
          </html>
        `);
        printWin.document.close();
      } else {
        window.print();
      }
      return;
    }

    setTimeout(() => {
      if (!printAreaRef.current) return;

      const contentHtml = printAreaRef.current.innerHTML;

      const fullDocumentHtml = `
        <!DOCTYPE html>
        <html dir="rtl" lang="ar">
          <head>
            <title>طباعة عقد العميل</title>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <script src="https://cdn.tailwindcss.com"></script>
            <style>
              @page { size: auto; margin: 10mm; }
              body { 
                font-family: system-ui, -apple-system, sans-serif; 
                padding: 15px; 
                background: white; 
                color: black; 
                -webkit-print-color-adjust: exact !important; 
                print-color-adjust: exact !important; 
              }
              .font-mono, [dir="ltr"], .num-ltr { 
                direction: ltr !important; 
                display: inline-block !important; 
                unicode-bidi: isolate !important; 
              }
              @media print {
                .no-print { display: none !important; }
              }
            </style>
          </head>
          <body>
            <div class="no-print mb-4 text-center">
              <button onclick="window.print()" style="background:#f97316; color:white; font-weight:bold; padding:10px 24px; border-radius:8px; border:none; cursor:pointer;">
                🖨️ اضغط هنا لتحديد الطابعة والبدء بالطباعة
              </button>
            </div>

            ${contentHtml}

            <script>
              window.onload = function() {
                setTimeout(function() {
                  try { window.print(); } catch(e){}
                }, 500);
              };
            </script>
          </body>
        </html>
      `;

      if (isIOS) {
        const printWindow = window.open("", "_blank");
        if (printWindow) {
          printWindow.document.open();
          printWindow.document.write(fullDocumentHtml);
          printWindow.document.close();
        } else {
          window.print();
        }
      } else {
        const blob = new Blob([fullDocumentHtml], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank", "width=900,height=800");
      }
    }, 250);
  };

  const handleDeleteInstallment = async (id: string, productName: string) => {
    if (!canDeleteOrEdit) {
      alert("عذراً، لا تملك صلاحية حذف الأقساط والعقود.");
      return;
    }
    const confirmDelete = window.confirm(
      `هل أنت متأكد من حذف قسط "${productName}" بالكامل؟\n\nتنبيه: سيتم إرجاع السلعة المربوطة للمخزن تلقائياً.`
    );
    if (confirmDelete) {
      try {
        await deleteInstallment(id);
        const remainingCount = installments.filter((inst) => inst.id !== id).length;
        setInstallments((prev) => prev.filter((inst) => inst.id !== id));
        setPayments((prev) => prev.filter((p) => p.installmentId !== id));
        if (remainingCount === 0) {
          router.push("/customers");
        }
      } catch (error) {
        console.error("خطأ في الحذف:", error);
        alert("حدث خطأ أثناء الحذف.");
      }
    }
  };

  // =========================================================================
  // نافذة تعديل القسط الذكي (يحسب المدة والمبلغ على المتبقي فقط عند وجود دفعات)
  // =========================================================================
  const editingInstPayments = useMemo(() => {
    if (!editingInstallment?.id) return [];
    return paymentsByInstId.get(editingInstallment.id) || [];
  }, [editingInstallment, paymentsByInstId]);

  const editingAlreadyPaid = useMemo(() => {
    return editingInstPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  }, [editingInstPayments]);

  const openEditModal = (inst: InstallmentData) => {
    if (!canDeleteOrEdit) {
      toast.error("عذراً، لا تملك صلاحية تعديل بيانات الأقساط.");
      return;
    }
    const initialPrice = Number(inst.productPrice) || 0;
    const initialDown = Number(inst.downPayment) || 0;
    const instPays = paymentsByInstId.get(inst.id || "") || [];
    const alreadyPaid = instPays.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const paidCount = instPays.length;

    const financedFromPrice = Math.max(0, initialPrice - initialDown);
    const initialTotalDue =
      financedFromPrice > 0
        ? financedFromPrice
        : Math.max(0, (Number(inst.totalDue) || 0) + alreadyPaid);

    const remainingToSchedule = Math.max(0, initialTotalDue - alreadyPaid);

    const lockedPaid = Number((inst as any).rescheduledPaidCount) || 0;
    const rawRemainingMonths =
      lockedPaid > 0
        ? Math.max(1, (Number(inst.months) || 1) - lockedPaid)
        : paidCount > 0
        ? Math.max(1, (Number(inst.months) || 1) - paidCount)
        : Math.max(1, Number(inst.months) || 1);

    const initialInstallment =
      Number(inst.monthlyInstallment) > 0
        ? Math.round(Number(inst.monthlyInstallment))
        : rawRemainingMonths > 0
        ? Math.round(remainingToSchedule / rawRemainingMonths)
        : 0;

    // تحديد تاريخ بدء الأقساط المتبقية تلقائياً بعد آخر دفعة مسددة
    let defaultStartDate = formatPaymentDate(
      (inst as any).rescheduledStartDate || inst.startDate || (inst as any).createdAt || new Date()
    );
    if (paidCount > 0 && !(inst as any).rescheduledStartDate) {
      const lastPaid = instPays[instPays.length - 1];
      if (lastPaid?.targetMonth) {
        defaultStartDate = getDueDate(lastPaid.targetMonth, 1, inst.paymentPeriod, (inst as any).createdAt);
      } else {
        defaultStartDate = getDueDate(inst.startDate, paidCount, inst.paymentPeriod, (inst as any).createdAt);
      }
    }

    setEditingInstallment(inst);
    setEditCalcSource(null);
    setEditForm({
      productName: inst.productName || "",
      productPrice: initialPrice,
      downPayment: initialDown,
      totalDue: initialTotalDue,
      monthlyInstallment: initialInstallment,
      months: rawRemainingMonths,
      paymentPeriod: (inst.paymentPeriod as "daily" | "weekly" | "monthly") || "monthly",
      startDate: defaultStartDate,
    });
  };

  const handleEditProductPriceChange = (rawVal: string) => {
    const newPrice = Number(parseFormattedNumber(rawVal)) || 0;
    const newTotalDue = Math.max(0, newPrice - editForm.downPayment);
    const remainingToSchedule = Math.max(0, newTotalDue - editingAlreadyPaid);
    const newInstallment =
      editForm.months > 0 ? Math.round(remainingToSchedule / editForm.months) : 0;

    setEditCalcSource("duration");
    setEditForm((prev) => ({
      ...prev,
      productPrice: newPrice,
      totalDue: newTotalDue,
      monthlyInstallment: newInstallment,
    }));
  };

  const handleEditDownPaymentChange = (rawVal: string) => {
    const newDown = Number(parseFormattedNumber(rawVal)) || 0;
    const newTotalDue = Math.max(0, editForm.productPrice - newDown);
    const remainingToSchedule = Math.max(0, newTotalDue - editingAlreadyPaid);
    const newInstallment =
      editForm.months > 0 ? Math.round(remainingToSchedule / editForm.months) : 0;

    setEditCalcSource("duration");
    setEditForm((prev) => ({
      ...prev,
      downPayment: newDown,
      totalDue: newTotalDue,
      monthlyInstallment: newInstallment,
    }));
  };

  const handleEditTotalDueChange = (rawVal: string) => {
    const newTotalDue = Math.max(0, Number(parseFormattedNumber(rawVal)) || 0);
    const remainingToSchedule = Math.max(0, newTotalDue - editingAlreadyPaid);
    const newInstallment =
      editForm.months > 0 ? Math.round(remainingToSchedule / editForm.months) : 0;

    setEditCalcSource("duration");
    setEditForm((prev) => ({
      ...prev,
      totalDue: newTotalDue,
      monthlyInstallment: newInstallment,
    }));
  };

  const handleEditDurationChange = (rawVal: string) => {
    const clean = rawVal.replace(/\D/g, "");
    const newMonths = clean === "" ? 0 : Math.max(0, parseInt(clean, 10));
    const remainingToSchedule = Math.max(0, editForm.totalDue - editingAlreadyPaid);
    const newInstallment =
      newMonths > 0 ? Math.round(remainingToSchedule / newMonths) : 0;

    setEditCalcSource("duration");
    setEditForm((prev) => ({
      ...prev,
      months: newMonths,
      monthlyInstallment: newInstallment,
    }));
  };

  const handleEditInstallmentAmountChange = (rawVal: string) => {
    const newAmount = Math.max(0, Number(parseFormattedNumber(rawVal)) || 0);
    const remainingToSchedule = Math.max(0, editForm.totalDue - editingAlreadyPaid);
    const newMonths =
      newAmount > 0 && remainingToSchedule > 0
        ? Math.max(1, Math.ceil(remainingToSchedule / newAmount))
        : editForm.months;

    setEditCalcSource("amount");
    setEditForm((prev) => ({
      ...prev,
      monthlyInstallment: newAmount,
      months: newMonths,
    }));
  };

  const handleSaveEdit = async () => {
    if (!editingInstallment?.id || !canDeleteOrEdit) return;

    const finalRemainingMonths = Math.max(1, Math.floor(Number(editForm.months) || 0));
    const finalInstallmentAmount = Math.round(Number(editForm.monthlyInstallment) || 0);
    const finalTotalDue = Math.max(0, Number(editForm.totalDue) || 0);
    const paidCount = editingInstPayments.length;

    if (!editForm.productName.trim()) {
      toast.error("يرجى إدخال اسم المنتج.");
      return;
    }
    if (finalRemainingMonths < 1) {
      toast.error("يرجى إدخال عدد دفعات صحيح (1 على الأقل).");
      return;
    }
    if (finalInstallmentAmount <= 0) {
      toast.error("يرجى إدخال مبلغ القسط بشكل صحيح.");
      return;
    }

    setIsSaving(true);
    try {
      const finalRemaining = Math.max(0, finalTotalDue - editingAlreadyPaid);
      const finalStatus = finalRemaining <= 0 ? "completed" : "active";

      // إجمالي الفترات = الدفعات المسددة سابقاً + الفترات المتبقية الجديدة
      const totalCombinedMonths =
        paidCount > 0 ? paidCount + finalRemainingMonths : finalRemainingMonths;

      const updatePayload: Record<string, any> = {
        productName: editForm.productName.trim(),
        productPrice: Number(editForm.productPrice) || 0,
        downPayment: Number(editForm.downPayment) || 0,
        totalDue: finalRemaining,
        remainingAmount: finalRemaining,
        monthlyInstallment: finalInstallmentAmount,
        months: totalCombinedMonths,
        paymentPeriod: editForm.paymentPeriod,
        status: finalStatus,
      };

      if (paidCount > 0) {
        updatePayload.rescheduledPaidCount = paidCount;
        updatePayload.rescheduledStartDate = editForm.startDate || editingInstallment.startDate;
      } else {
        updatePayload.rescheduledPaidCount = 0;
        updatePayload.rescheduledStartDate = "";
        updatePayload.startDate = editForm.startDate || editingInstallment.startDate;
      }

      await updateInstallment(editingInstallment.id, updatePayload as Partial<InstallmentData>);

      setInstallments((prev) =>
        prev.map((inst) =>
          inst.id === editingInstallment.id
            ? { ...inst, ...(updatePayload as Partial<InstallmentData>) }
            : inst
        )
      );
      toast.success("تم تعديل وضبط القسط وجدول الدفعات بنجاح!");
      setEditingInstallment(null);
    } catch (error) {
      console.error("خطأ في التعديل:", error);
      toast.error("حدث خطأ أثناء حفظ التعديلات.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePayment = async (payment: PaymentRecord) => {
    if (!canDeleteOrEdit) {
      alert("عذراً، لا تملك صلاحية حذف سجل الدفعات.");
      return;
    }
    const confirmDelete = window.confirm(
      `هل أنت متأكد من حذف هذه الدفعة بقيمة ${payment.amount} د.ع؟\nسيتم إرجاع المبلغ إلى ديون العميل وإلغاء حالة الدفع.`
    );
    if (confirmDelete && payment.id) {
      try {
        await deletePaymentRecord(payment.id, payment.installmentId, payment.amount);
        setSelectedPaymentIds((prev) => prev.filter((id) => id !== payment.id));
        applyPaymentsDeletedToState([payment]);
      } catch (error) {
        console.error("خطأ في حذف الدفعة:", error);
        alert("حدث خطأ أثناء حذف الدفعة.");
      }
    }
  };

  const toggleSelectPayment = (paymentId: string) => {
    setSelectedPaymentIds((prev) =>
      prev.includes(paymentId)
        ? prev.filter((id) => id !== paymentId)
        : [...prev, paymentId]
    );
  };

  const toggleSelectAllPaymentsForInst = (instPayments: PaymentRecord[]) => {
    const validIds = instPayments
      .map((p) => p.id)
      .filter((id): id is string => Boolean(id));
    if (validIds.length === 0) return;

    const allSelected = validIds.every((id) => selectedPaymentIds.includes(id));
    if (allSelected) {
      setSelectedPaymentIds((prev) => prev.filter((id) => !validIds.includes(id)));
    } else {
      setSelectedPaymentIds((prev) => Array.from(new Set([...prev, ...validIds])));
    }
  };

  const handleBulkDeletePayments = async (instPayments: PaymentRecord[]) => {
    if (!canDeleteOrEdit) {
      alert("عذراً، لا تملك صلاحية حذف سجل الدفعات.");
      return;
    }

    const toDelete = instPayments.filter(
      (p): p is PaymentRecord & { id: string } =>
        Boolean(p.id) && selectedPaymentIds.includes(p.id!)
    );

    if (toDelete.length === 0) return;

    const totalAmount = toDelete.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const confirmDelete = window.confirm(
      `هل أنت متأكد من حذف (${toDelete.length}) دفعات محددة بإجمالي ${totalAmount.toLocaleString("en-US")} د.ع؟\nسيتم إرجاع المبالغ إلى ديون العميل وإلغاء حالة الدفع.`
    );

    if (!confirmDelete) return;

    setIsDeletingBulkPayments(true);
    try {
      await deleteBatchPaymentRecords(toDelete);
      const deletedIds = new Set(toDelete.map((p) => p.id));
      setSelectedPaymentIds((prev) => prev.filter((id) => !deletedIds.has(id)));
      applyPaymentsDeletedToState(toDelete);
      toast.success(`تم حذف (${toDelete.length}) دفعات بنجاح!`);
    } catch (error) {
      console.error("خطأ في الحذف الجماعي للدفعات:", error);
      alert("حدث خطأ أثناء حذف بعض الدفعات، يرجى تحديث الصفحة والمحاولة مرة أخرى.");
      await fetchData(true);
    } finally {
      setIsDeletingBulkPayments(false);
    }
  };

  const openEditPaymentModal = (payment: PaymentRecord) => {
    if (!canDeleteOrEdit) {
      alert("عذراً، لا تملك صلاحية تعديل سجل الدفعات.");
      return;
    }
    setEditingPayment(payment);
    const target = payment.targetMonth || "";
    setEditPaymentForm({
      amount: payment.amount,
      targetMonth: target,
      notes: payment.notes || "",
    });

    if (target.includes("-")) {
      const yearPart = parseInt(target.split("-")[0]);
      if (!isNaN(yearPart)) setPickerYear(yearPart);
    } else {
      setPickerYear(new Date().getFullYear());
    }
    setShowDatePickerModal(false);
  };

  const handleSavePaymentEdit = async () => {
    if (!editingPayment?.id || !canDeleteOrEdit) return;
    setIsSavingPayment(true);
    try {
      const oldAmount = Number(editingPayment.amount) || 0;
      const newAmount = Number(editPaymentForm.amount) || 0;

      await updatePaymentRecord(
        editingPayment.id,
        editingPayment.installmentId,
        oldAmount,
        newAmount,
        {
          amount: newAmount,
          targetMonth: editPaymentForm.targetMonth,
          notes: editPaymentForm.notes,
        }
      );

      const diff = oldAmount - newAmount;
      setPayments((prev) =>
        prev.map((p) =>
          p.id === editingPayment.id
            ? {
                ...p,
                amount: newAmount,
                targetMonth: editPaymentForm.targetMonth,
                notes: editPaymentForm.notes,
              }
            : p
        )
      );

      if (diff !== 0 && editingPayment.installmentId) {
        setInstallments((prev) =>
          prev.map((inst) =>
            inst.id === editingPayment.installmentId
              ? { ...inst, totalDue: Math.max(0, (Number(inst.totalDue) || 0) + diff) }
              : inst
          )
        );
      }

      setEditingPayment(null);
    } catch (error) {
      console.error("خطأ في التعديل:", error);
      alert("حدث خطأ أثناء حفظ تعديل الدفعة.");
    } finally {
      setIsSavingPayment(false);
    }
  };

  const handleSendWhatsApp = async (
    btnKey: string,
    customerName: string, 
    phoneNumber: string, 
    amount: number, 
    productName: string,
    dueDateStr: string
  ) => {
    let cleanPhone = phoneNumber.replace(/[^0-9]/g, "");
    if (cleanPhone.startsWith("0")) {
      cleanPhone = "964" + cleanPhone.slice(1);
    }

    const useApi = localStorage.getItem("app_wa_use_api") === "true";
    const instanceId = localStorage.getItem("app_wa_instance_id") || "";
    const token = localStorage.getItem("app_wa_token") || "";
    const template = localStorage.getItem("app_whatsapp_template") || 
      "مرحباً {name}، نود تذكيرك بحلول موعد قسط مبلغ {amount} د.ع الخاص بمنتج ({product}). يرجى التسديد في أقرب وقت.";

    const message = template
      .replace(/{name}/g, customerName)
      .replace(/{amount}/g, Math.round(amount).toLocaleString())
      .replace(/{product}/g, productName)
      .replace(/{month}/g, dueDateStr);

    if (useApi && instanceId && token) {
      try {
        setSendingIndex(btnKey);
        const response = await fetch(`https://api.ultramsg.com/${instanceId}/messages/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            token: token,
            to: cleanPhone,
            body: message,
          }),
        });

        const resData = await response.json();
        if (resData.sent === "true" || resData.id) {
          alert("تم إرسال رسالة التذكير بنجاح عبر API الواتساب!");
          return;
        }
      } catch (error) {
        console.error("خطأ في إرسال API الواتساب:", error);
        alert("تعذر الإرسال عبر API، سيتم فتح الواتساب المباشر بدلاً من ذلك.");
      } finally {
        setSendingIndex(null);
      }
    }
    window.location.href = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
  };

  const handleQuickPay = (inst: InstallmentData, dueDate: string, amount: number) => {
    if (!inst.id) return;

    const [yStr, mStr] = dueDate.split("-");
    const yNum = Number(yStr) || new Date().getFullYear();
    const mNum = Number(mStr) || new Date().getMonth() + 1;

    setSelectedInstallmentId(inst.id);
    setPaymentAmount(Math.round(amount || 0));
    setTargetMonth(dueDate);
    setPaymentNotes("");
    setPaymentMethod("cash");
    setPaymentMode("single");
    setRangeStartDate("");
    setRangeEndDate("");
    setPosStatusText("");

    setShowDatePicker(false);
    setShowStartPicker(false);
    setShowEndPicker(false);

    setDatePickerStep("days");
    setStartPickerStep("days");
    setEndPickerStep("days");

    const monthObj = {
      num: String(mNum).padStart(2, "0"),
      name: `شهر ${mNum}`,
    };

    setSelectedYear(yNum);
    setSelectedMonthObj(monthObj);
    setStartYear(yNum);
    setStartMonthObj(monthObj);
    setEndYear(yNum);
    setEndMonthObj(monthObj);

    setIsPayModalOpen(true);
  };

  const triggerPosPayment = async (
    amount: number,
    customerName: string
  ): Promise<{ success: boolean; txnId?: string; error?: string }> => {
    try {
      setPosStatusText(
        `جاري إرسال الطلب لجهاز POS... المرجو تمرير بطاقة العميل للمبلغ (${amount.toLocaleString()} د.ع)`
      );

      const response = await fetch("/api/pos/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount, customerName, userId: user?.uid }),
      });

      if (response.ok) {
        const data = await response.json();
        return { success: true, txnId: data.transactionId };
      } else {
        const errData = await response.json().catch(() => ({}));
        return {
          success: false,
          error: errData.message || "فشلت عملية الدفع على جهاز POS أو تم الغاؤها.",
        };
      }
    } catch (e) {
      return {
        success: false,
        error:
          "لم يتم العثور على جهاز POS مربوط بالنظام! يرجى الربط من الإعدادات أو اختيار طريقة دفع نقدي.",
      };
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !selectedInstallmentId || !paymentAmount) {
      toast.error("يرجى تحديد المبلغ المطلوب.");
      return;
    }

    try {
      setSubmittingPayment(true);
      const inst = selectedInstallment;
      const resolvedCustomerName =
        inst?.customerName || installments[0]?.customerName || "غير محدد";
      let posTxnDetails = "";

      if (paymentMethod === "pos") {
        const posResult = await triggerPosPayment(
          Number(paymentAmount),
          resolvedCustomerName
        );

        if (!posResult.success) {
          toast.error(posResult.error || "خطأ في عملية الـ POS.");
          setSubmittingPayment(false);
          setPosStatusText("");
          return;
        }

        posTxnDetails = `[دفع إلكتروني POS - رقم العملية: ${posResult.txnId}]`;
        toast.success(
          `تم استلام المبلغ بنجاح عبر جهاز POS! (${Number(paymentAmount).toLocaleString()} د.ع)`
        );
      }

      const methodText =
        paymentMethod === "pos"
          ? posTxnDetails
          : paymentMethod === "transfer"
          ? "[تحويل مالي/زين كاش]"
          : "[دفع نقدي]";
      const combinedNotes = paymentNotes ? `${methodText} ${paymentNotes}` : methodText;
      const nowIso = new Date().toISOString();

      if (paymentMode === "range" && rangeStartDate && rangeEndDate) {
        const periods = calculateRangePeriods(rangeStartDate, rangeEndDate);
        if (periods.length === 0) {
          toast.error("يرجى التأكد من أن تاريخ البداية أقدم من تاريخ النهاية.");
          setSubmittingPayment(false);
          setPosStatusText("");
          return;
        }

        const singlePeriodAmount = Math.round(Number(paymentAmount) / periods.length);
        const batchRecords: Omit<PaymentRecord, "id">[] = periods.map((pDate) => ({
          userId: user.uid,
          installmentId: selectedInstallmentId,
          customerName: resolvedCustomerName,
          productName: inst?.productName || "غير محدد",
          amount: singlePeriodAmount,
          paidAt: nowIso,
          targetMonth: pDate,
          notes: `${combinedNotes} (تسديد دفعة فترة ${pDate})`,
        }));

        const res = await addBatchPaymentRecords(batchRecords, {
          currentTotalDueByInstId: {
            [selectedInstallmentId]: Number(inst?.totalDue || 0),
          },
        });

        if (!res.success) {
          throw res.error || new Error("فشل حفظ الدفعات المتعددة");
        }

        applyPaymentsAddedToState(selectedInstallmentId, res.createdPayments);
        toast.success(
          `تم تسجيل ${periods.length} دفعات بنجاح من (${rangeStartDate}) إلى (${rangeEndDate})!`
        );
      } else {
        const amountNum = Number(paymentAmount);
        const singleRecord: Omit<PaymentRecord, "id"> = {
          userId: user.uid,
          installmentId: selectedInstallmentId,
          customerName: resolvedCustomerName,
          productName: inst?.productName || "غير محدد",
          amount: amountNum,
          paidAt: nowIso,
          targetMonth: targetMonth || undefined,
          notes: combinedNotes,
        };

        const res = await addPaymentRecord(singleRecord, {
          currentTotalDue: Number(inst?.totalDue || 0),
        });

        if (!res.success) {
          throw res.error || new Error("فشل حفظ الدفعة");
        }

        applyPaymentsAddedToState(selectedInstallmentId, [
          { ...singleRecord, id: res.id },
        ]);

        if (paymentMethod !== "pos") {
          toast.success("تم تسجيل الدفعة بنجاح!");
        }
      }

      setIsPayModalOpen(false);
    } catch (error) {
      console.error("خطأ أثناء تسجيل الدفعة:", error);
      toast.error("حدث خطأ أثناء حفظ الدفعة، يرجى إعادة المحاولة.");
    } finally {
      setSubmittingPayment(false);
      setPosStatusText("");
    }
  };

  // =========================================================================
  // التحديد المتعدد للدفعات المستحقة (غير المسددة) والتسديد بضغطة زر
  // مفتاح الدفعة = معرّف القسط + تاريخ الاستحقاق (فريد داخل القسط الواحد)
  // =========================================================================
  const getDueKey = (instKey: string, dueDate: string) => `${instKey}::${dueDate}`;

  const toggleSelectDue = (instKey: string, dueDate: string) => {
    const key = getDueKey(instKey, dueDate);
    setSelectedDueKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectAllDuesForInst = (instKey: string, unpaidRows: ScheduleRowItem[]) => {
    const keys = unpaidRows.map((r) => getDueKey(instKey, r.dueDate));
    if (keys.length === 0) return;

    const allSelected = keys.every((k) => selectedDueKeys.includes(k));
    if (allSelected) {
      setSelectedDueKeys((prev) => prev.filter((k) => !keys.includes(k)));
    } else {
      setSelectedDueKeys((prev) => Array.from(new Set([...prev, ...keys])));
    }
  };

  const clearDueSelectionForInst = (instKey: string) => {
    const prefix = `${instKey}::`;
    setSelectedDueKeys((prev) => prev.filter((k) => !k.startsWith(prefix)));
  };

  // الضغط على بطاقة أو صف الدفعة نفسها يحدد/يلغي التحديد (مع تجاهل الأزرار والروابط داخلها)
  const handleDueRowClick = (
    e: React.MouseEvent<HTMLElement>,
    instKey: string,
    dueDate: string
  ) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, label")) return;
    toggleSelectDue(instKey, dueDate);
  };

  // إرجاع الدفعات المستحقة المحددة حالياً لقسط معين (تتجاهل أي تحديد قديم لدفعة سُدّدت)
  const getSelectedDueRowsForInst = (item: InstallmentData, instKey: string): ScheduleRowItem[] => {
    const instPayments = paymentsByInstId.get(item.id || "") || [];
    return buildInstallmentSchedule(item, instPayments).filter(
      (r) => !r.isPaid && selectedDueKeys.includes(getDueKey(instKey, r.dueDate))
    );
  };

  // تسديد مجموعة دفعات مستحقة: كل دفعة تُسجل بمبلغها الدقيق (بما فيها الدفعة الأخيرة المتبقية)
  const payDueRows = async (
    item: InstallmentData,
    rows: ScheduleRowItem[],
    method: "cash" | "pos" | "transfer",
    extraNotes: string
  ): Promise<boolean> => {
    if (!user?.uid || !item.id) {
      toast.error("تعذر تحديد القسط أو المستخدم، يرجى تحديث الصفحة.");
      return false;
    }
    const instId = item.id;
    const customerName = item.customerName || installments[0]?.customerName || "غير محدد";
    const total = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    if (rows.length === 0 || total <= 0) {
      toast.error("لا توجد دفعات محددة بمبلغ صالح للتسديد.");
      return false;
    }

    let posTxnDetails = "";
    if (method === "pos") {
      const posResult = await triggerPosPayment(total, customerName);
      if (!posResult.success) {
        toast.error(posResult.error || "خطأ في عملية الـ POS.");
        setPosStatusText("");
        return false;
      }
      posTxnDetails = `[دفع إلكتروني POS - رقم العملية: ${posResult.txnId}]`;
      toast.success(`تم استلام المبلغ بنجاح عبر جهاز POS! (${total.toLocaleString()} د.ع)`);
    }

    const methodText =
      method === "pos"
        ? posTxnDetails
        : method === "transfer"
        ? "[تحويل مالي/زين كاش]"
        : "[دفع نقدي]";
    const cleanExtraNotes = extraNotes.trim();
    const combinedNotes = cleanExtraNotes ? `${methodText} ${cleanExtraNotes}` : methodText;

    const nowIso = new Date().toISOString();
    const batchRecords: Omit<PaymentRecord, "id">[] = rows.map((row) => ({
      userId: user.uid,
      installmentId: instId,
      customerName,
      productName: item.productName || "غير محدد",
      amount: row.amount,
      paidAt: nowIso,
      targetMonth: row.dueDate,
      notes: `${combinedNotes} (تسديد دفعة فترة ${row.dueDate})`,
    }));

    try {
      const res = await addBatchPaymentRecords(batchRecords, {
        currentTotalDueByInstId: { [instId]: Number(item.totalDue || 0) },
      });

      if (!res.success) {
        throw res.error || new Error("فشل التسديد الجماعي");
      }

      applyPaymentsAddedToState(instId, res.createdPayments);
      const paidKeys = new Set(rows.map((r) => getDueKey(instId, r.dueDate)));
      setSelectedDueKeys((prev) => prev.filter((k) => !paidKeys.has(k)));

      toast.success(
        `تم تسديد (${rows.length}) دفعات بإجمالي ${total.toLocaleString("en-US")} د.ع بنجاح!`
      );
      return true;
    } catch (error) {
      console.error("خطأ أثناء التسديد الجماعي للدفعات:", error);
      toast.error("حدث خطأ أثناء حفظ الدفعات، يرجى إعادة المحاولة.");
      return false;
    } finally {
      setPosStatusText("");
    }
  };

  // زر «تسديد المحدد نقداً»: تسديد فوري من الشريط بدون فتح نافذة التسديد
  const handleBulkCashPay = async (item: InstallmentData, rows: ScheduleRowItem[]) => {
    if (isBulkPayingDues || rows.length === 0) return;
    setIsBulkPayingDues(true);
    try {
      await payDueRows(item, rows, "cash", "");
    } finally {
      setIsBulkPayingDues(false);
    }
  };

  // زر «POS / تحويل»: نافذة صغيرة لاختيار الطريقة وإضافة ملاحظات على نفس الدفعات المحددة
  const openBulkPayModal = (instKey: string) => {
    setBulkPayMethod("pos");
    setBulkPayNotes("");
    setPosStatusText("");
    setBulkPayModalInstId(instKey);
  };

  const handleBulkPayModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBulkPayingDues || !bulkPayModalInstId) return;

    const targetItem = installments.find((inst, i) => (inst.id || String(i)) === bulkPayModalInstId);
    if (!targetItem) return;

    const rows = getSelectedDueRowsForInst(targetItem, bulkPayModalInstId);
    if (rows.length === 0) {
      setBulkPayModalInstId(null);
      return;
    }

    setIsBulkPayingDues(true);
    try {
      const ok = await payDueRows(targetItem, rows, bulkPayMethod, bulkPayNotes);
      if (ok) setBulkPayModalInstId(null);
    } finally {
      setIsBulkPayingDues(false);
    }
  };

  if (loading) {
    return (
      <div className="h-[80vh] flex flex-col items-center justify-center gap-3 text-primary">
        <Loader2 className="w-10 h-10 animate-spin" />
        <span className="text-sm font-bold text-muted-foreground animate-pulse">جاري جلب ملف العميل ...</span>
      </div>
    );
  }

  if (installments.length === 0) {
    return (
      <div className="text-center py-16 space-y-4">
        <h2 className="text-2xl font-black text-foreground">لم يتم العثور على أقساط لهذا العميل</h2>
        <Link href="/customers" className="text-primary hover:underline text-sm font-bold">العودة لقائمة العملاء ←</Link>
      </div>
    );
  }

  const mainInfo = installments[0];

  // بيانات نافذة التسديد الجماعي (POS / تحويل) للدفعات المستحقة المحددة
  const bulkModalItem = bulkPayModalInstId
    ? installments.find((inst, i) => (inst.id || String(i)) === bulkPayModalInstId)
    : undefined;
  const bulkModalRows: ScheduleRowItem[] =
    bulkModalItem && bulkPayModalInstId
      ? getSelectedDueRowsForInst(bulkModalItem, bulkPayModalInstId)
      : [];
  const bulkModalTotal = bulkModalRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const editPeriodUnitPlural =
    editForm.paymentPeriod === "daily"
      ? "أيام"
      : editForm.paymentPeriod === "weekly"
      ? "أسابيع"
      : "أشهر";
  const editPeriodSingularLast =
    editForm.paymentPeriod === "daily"
      ? "اليوم الأخير"
      : editForm.paymentPeriod === "weekly"
      ? "الأسبوع الأخير"
      : "الشهر الأخير";
  const editPeriodLabel =
    editForm.paymentPeriod === "daily"
      ? "اليومي"
      : editForm.paymentPeriod === "weekly"
      ? "الأسبوعي"
      : "الشهري";

  const remainingToScheduleEdit = Math.max(0, (Number(editForm.totalDue) || 0) - editingAlreadyPaid);
  const editCountNum = Math.max(0, Math.floor(Number(editForm.months) || 0));
  const editAmountNum = Math.max(0, Math.round(Number(editForm.monthlyInstallment) || 0));

  // حساب عدد الدفعات الكاملة وقيمة الدفعة الأخيرة المتبقية بدقة
  const editFullInstallmentsCount =
    editCountNum > 1 && editAmountNum > 0
      ? Math.min(editCountNum - 1, Math.floor(remainingToScheduleEdit / editAmountNum))
      : editCountNum === 1
      ? 0
      : 0;
  const editFullInstallmentsSum = editFullInstallmentsCount * editAmountNum;
  const editFinalInstallmentAmount =
    editCountNum > 0 && editAmountNum > 0
      ? Math.max(0, remainingToScheduleEdit - editFullInstallmentsSum)
      : 0;
  const hasFinalRemainderInstallment =
    editCountNum > 1 &&
    editAmountNum > 0 &&
    editFinalInstallmentAmount > 0 &&
    editFinalInstallmentAmount !== editAmountNum &&
    editFullInstallmentsSum + editFinalInstallmentAmount === remainingToScheduleEdit;

  const totalByNewSchedule = hasFinalRemainderInstallment
    ? remainingToScheduleEdit
    : editCountNum * editAmountNum;
  const scheduleDiff = remainingToScheduleEdit - totalByNewSchedule;

  // دالة رسم كل كتلة داخل ورقة A4 بدقة عالية وأعمدة ثابتة
  const renderStatementBlock = (block: StatementBlock) => {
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
                يشمل ({chosenStatementInstallments.length}) من أصل ({installments.length}) أقساط مسجلة
              </p>
            </div>
            <div className="text-xs font-bold text-slate-800 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-300">
              تاريخ الإصدار:{" "}
              <span className="font-mono font-black" dir="ltr">
                {formatPaymentDate(new Date())}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs mb-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <div>
              <strong className="text-slate-600">اسم العميل:</strong>{" "}
              <span className="font-black text-slate-950">{mainInfo.customerName}</span>
            </div>
            <div>
              <strong className="text-slate-600">رقم الهاتف:</strong>{" "}
              <span className="font-mono font-black text-slate-950" dir="ltr">
                {mainInfo.phoneNumber}
              </span>
            </div>
            <div>
              <strong className="text-slate-600">العنوان:</strong>{" "}
              <span className="font-bold text-slate-900">{mainInfo.address || "غير محدد"}</span>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2.5 text-center">
            <div className="bg-slate-100 p-2.5 rounded-xl border border-slate-300">
              <div className="text-[11px] text-slate-600 font-extrabold">إجمالي أسعار المنتجات</div>
              <div className="font-black text-sm mt-1 font-mono text-slate-950" dir="ltr">
                {Math.round(statementSummary.totalProductPrice).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-slate-100 p-2.5 rounded-xl border border-slate-300">
              <div className="text-[11px] text-slate-600 font-extrabold">إجمالي المبالغ المقسطة</div>
              <div className="font-black text-sm mt-1 font-mono text-slate-950" dir="ltr">
                {Math.round(statementSummary.totalDue).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-300">
              <div className="text-[11px] text-emerald-800 font-extrabold">إجمالي المسدد</div>
              <div className="font-black text-sm text-emerald-700 mt-1 font-mono" dir="ltr">
                {Math.round(statementSummary.totalPaid).toLocaleString("en-US")} د.ع
              </div>
            </div>
            <div className="bg-rose-50 p-2.5 rounded-xl border border-rose-300">
              <div className="text-[11px] text-rose-800 font-extrabold">المتبقي بذمة العميل</div>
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

    const instPayments = paymentsByInstId.get(inst.id || "") || [];

    if (block.type === "inst-header") {
      const instPaidSum = instPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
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
      const startFormatted = formatPaymentDate(inst.startDate || (inst as any).createdAt);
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
              <div className="font-black text-emerald-700 mt-0.5 font-mono" dir="ltr">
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
            block.isContinuation ? "border-t-2 rounded-t-2xl mt-1" : "border-t border-slate-300"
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
                <th className="w-[12%] p-1.5 border border-slate-400 font-black">الدفعة</th>
                <th className="w-[22%] p-1.5 border border-slate-400 font-black">تاريخ الاستحقاق</th>
                <th className="w-[24%] p-1.5 border border-slate-400 font-black">مبلغ القسط</th>
                <th className="w-[20%] p-1.5 border border-slate-400 font-black">الحالة</th>
                <th className="w-[22%] p-1.5 border border-slate-400 font-black">تاريخ التسديد</th>
              </tr>
            </thead>
          </table>
        </div>
      );
    }

    if (block.type === "sched-row") {
      const scheduleRows = buildInstallmentSchedule(inst, instPayments);
      const row = scheduleRows[block.rowIndex];
      if (!row) return null;
      const isLastRow = block.rowIndex === scheduleRows.length - 1;

      return (
        <div
          key={block.id}
          data-block-id={block.id}
          className={`px-3 bg-white border-x-2 border-slate-800 ${
            isLastRow && !includePaymentsInPrint ? "pb-3 border-b-2 rounded-b-2xl" : isLastRow ? "pb-2" : ""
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
                <th className="w-[20%] p-1.5 border border-slate-400 font-black">تاريخ الدفع</th>
                <th className="w-[20%] p-1.5 border border-slate-400 font-black">عن فترة / شهر</th>
                <th className="w-[24%] p-1.5 border border-slate-400 font-black">المبلغ المدفوع</th>
                <th className="w-[28%] p-1.5 border border-slate-400 font-black">الملاحظات</th>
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
                  <span dir="ltr">{formatPaymentDate(p.paidAt || p.createdAt)}</span>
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
          كشف حساب: {mainInfo.customerName} ({mainInfo.phoneNumber})
        </span>
        <span className="bg-slate-100 border border-slate-300 px-3 py-1 rounded-lg text-slate-900">
          صفحة {pageIndex + 1} من {totalPages}
        </span>
      </div>
    </div>
  );

  return (
    <>
      {/* ======================================================================== */}
      {/* شاشة معاينة كشف الحساب المقسم على ورق A4 (مفصولة عبر Portal للطباعة)    */}
      {/* ======================================================================== */}
      {isMounted &&
        isStatementPreviewOpen &&
        createPortal(
          <div className="statement-print-root fixed inset-0 z-[10050] bg-slate-200 text-slate-900 overflow-y-auto overflow-x-hidden font-sans dir-rtl text-right">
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
                  onClick={() => setIsStatementPreviewOpen(false)}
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
      {/* المحتوى الرئيسي لصفحة العميل                                             */}
      {/* ======================================================================== */}
      <motion.div 
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className={`w-full max-w-[1440px] mx-auto px-3 sm:px-4 md:px-6 space-y-4 md:space-y-6 pb-12 relative font-sans dir-rtl text-right print:hidden ${
          isStatementPreviewOpen ? "hidden" : ""
        }`}
      >
        {/* 1. الترويسة الرئيسية */}
        <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3.5 sm:gap-4 bg-card/85 backdrop-blur-xl p-4 sm:p-5 md:p-6 rounded-3xl border border-border shadow-sm">
          <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0">
            <Link
              href="/customers"
              className="w-10 h-10 sm:w-11 sm:h-11 md:w-12 md:h-12 bg-secondary/80 hover:bg-primary/10 text-foreground hover:text-primary rounded-2xl border border-border flex items-center justify-center transition-all shrink-0 mt-0.5 sm:mt-0"
            >
              <ArrowRight className="w-5 h-5 md:w-6 md:h-6" />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-xl md:text-2xl font-black text-foreground tracking-tight break-words leading-snug">
                ملف العميل: {mainInfo.customerName}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-medium">
                يملك العميل ({installments.length}) أقساط مسجلة بالنظام
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={openStatementPrintModal}
              className="flex-1 lg:flex-none px-4 sm:px-5 py-2.5 sm:py-3 bg-theme-gradient hover:opacity-95 text-white text-xs sm:text-sm font-black rounded-2xl transition-all flex items-center justify-center gap-2 shadow-md shadow-primary/20 cursor-pointer"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>كشف حساب</span>
            </button>

            <span className="text-xs sm:text-sm font-black px-3.5 sm:px-4 py-2.5 sm:py-3 bg-primary/10 text-primary border border-primary/20 rounded-2xl shrink-0 text-center">
              حساب نشط
            </span>
          </div>
        </div>

        {/* 2. بطاقات بيانات العميل والكفيل */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5 items-stretch">
          <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-4 sm:p-6 shadow-sm flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center gap-3 border-b border-border/60 pb-3.5">
                <div className="w-10 h-10 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5" />
                </div>
                <h2 className="font-black text-base md:text-lg text-foreground">معلومات العميل الشخصية</h2>
              </div>
              <div className="space-y-2.5 text-xs sm:text-sm">
                <div className="flex justify-between items-start sm:items-center gap-3 bg-secondary/40 border border-border/40 p-3 rounded-2xl">
                  <span className="text-muted-foreground font-bold shrink-0">الاسم الرباعي:</span>
                  <span className="font-black text-foreground text-left break-words">{mainInfo.customerName}</span>
                </div>
                <div className="flex justify-between items-center gap-3 bg-secondary/40 border border-border/40 p-3 rounded-2xl">
                  <span className="text-muted-foreground font-bold shrink-0">رقم الهاتف الأساسي:</span>
                  <span className="font-black text-foreground font-mono inline-block shrink-0" dir="ltr" style={{ unicodeBidi: "embed" }}>
                    {mainInfo.phoneNumber}
                  </span>
                </div>
                <div className="flex justify-between items-start sm:items-center gap-3 bg-secondary/40 border border-border/40 p-3 rounded-2xl">
                  <span className="text-muted-foreground font-bold shrink-0">العنوان السكني:</span>
                  <span className="font-bold text-foreground text-left break-words">{mainInfo.address || "غير محدد"}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-4 sm:p-6 shadow-sm flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center gap-3 border-b border-border/60 pb-3.5">
                <div className="w-10 h-10 rounded-2xl bg-purple-500/10 text-purple-500 border border-purple-500/20 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h2 className="font-black text-base md:text-lg text-foreground">معلومات الكفيل الضامن</h2>
              </div>
              <div className="space-y-2.5 text-xs sm:text-sm">
                <div className="flex justify-between items-start sm:items-center gap-3 bg-secondary/40 border border-border/40 p-3 rounded-2xl">
                  <span className="text-muted-foreground font-bold shrink-0">اسم الكفيل:</span>
                  <span className="font-black text-foreground text-left break-words">{mainInfo.guarantorName || "لا يوجد كفيل"}</span>
                </div>
                <div className="flex justify-between items-center gap-3 bg-secondary/40 border border-border/40 p-3 rounded-2xl">
                  <span className="text-muted-foreground font-bold shrink-0">رقم هاتف الكفيل:</span>
                  <span className="font-black text-foreground font-mono inline-block shrink-0" dir="ltr" style={{ unicodeBidi: "embed" }}>
                    {mainInfo.guarantorPhone || "لا يوجد"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3. بطاقة المستندات والأوراق الثبوتية المنفصلة */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => setShowDocs(!showDocs)}
            className="w-full p-4 sm:p-5 flex items-center justify-between gap-2.5 bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 sm:gap-3 text-primary font-black text-xs sm:text-base min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <span className="truncate">الأوراق والمستندات الثبوتية</span>
              <span className="hidden md:inline-block text-[11px] bg-primary/10 px-3 py-1 rounded-full text-primary font-extrabold border border-primary/20 shrink-0">
                إدارة وتعديل
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-black text-muted-foreground shrink-0">
              {showDocs ? (
                <>
                  <EyeOff className="w-4 h-4 sm:w-5 sm:h-5 text-amber-500" />
                  <span className="hidden xs:inline">إخفاء المستندات</span>
                  <span className="xs:hidden">إخفاء</span>
                  <ChevronUp className="w-4 h-4 sm:w-5 sm:h-5" />
                </>
              ) : (
                <>
                  <Eye className="w-4 h-4 sm:w-5 sm:h-5 text-primary" />
                  <span className="hidden xs:inline">عرض المستندات</span>
                  <span className="xs:hidden">عرض</span>
                  <ChevronDown className="w-4 h-4 sm:w-5 sm:h-5" />
                </>
              )}
            </div>
          </button>

          {showDocs && (
            <div className="p-4 sm:p-6 border-t border-border animate-in fade-in duration-200 space-y-6">
              {installments.map((inst, instIdx) => {
                const docs: any = inst.documents || {};

                const docCards = [
                  { key: "idCardUrl", title: "الهوية (أمامي)", icon: ImageIcon },
                  { key: "idCardBackUrl", title: "الهوية (خلفي)", icon: ImageIcon },
                  { key: "residenceCardFrontUrl", title: "بطاقة السكن (أمامي)", icon: Home },
                  { key: "residenceCardBackUrl", title: "بطاقة السكن (خلفي)", icon: Home },
                  { key: "contractUrl", title: "العقد الورقي", icon: FileText },
                  { key: "personalPhotoUrl", title: "الصورة الشخصية", icon: User },
                ];

                return (
                  <div key={inst.id || instIdx} className="space-y-4">
                    {installments.length > 1 && (
                      <p className="text-xs sm:text-sm font-black text-primary border-b border-border/60 pb-2">
                        مستندات العقد ({inst.productName}):
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5 items-stretch">
                      {docCards.map((card) => {
                        const IconComp = card.icon;
                        const imageUrl = docs[card.key];

                        return (
                          <div key={card.key} className="bg-secondary/40 border border-border/80 rounded-2xl p-4 text-center flex flex-col justify-between space-y-3 group hover:border-primary/50 transition relative">
                            <div className="flex items-center justify-between text-xs font-black text-muted-foreground px-1">
                              <span className="flex items-center gap-2">
                                <IconComp className="w-4 h-4 text-primary shrink-0" /> {card.title}
                              </span>
                              {imageUrl && canDeleteOrEdit && (
                                <button
                                  onClick={() => handleDeleteDoc(inst, card.key, card.title)}
                                  disabled={updatingDocType === card.key}
                                  className="text-rose-500 hover:text-rose-700 p-1.5 rounded-xl hover:bg-rose-500/10 transition cursor-pointer"
                                  title="حذف الصورة"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>

                            {imageUrl ? (
                              <div 
                                onClick={() => setPreviewImage({ url: imageUrl, title: `${card.title} - ${inst.customerName}` })}
                                className="relative h-44 w-full rounded-2xl overflow-hidden cursor-pointer border border-border/60 bg-black/10 group-hover:opacity-90 transition shadow-sm"
                              >
                                <img src={imageUrl} alt={card.title} className="w-full h-full object-cover" />
                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition text-white font-bold text-xs gap-1">
                                  <ExternalLink className="w-5 h-5" />
                                  <span>تكبير الصورة</span>
                                </div>
                              </div>
                            ) : (
                              <div className="h-44 w-full rounded-2xl border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground gap-2 bg-background/50">
                                <IconComp className="w-9 h-9 opacity-50" />
                                <span className="text-xs font-bold">لم ترفع صورة {card.title}</span>
                              </div>
                            )}

                            <label className="block w-full">
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) handleUploadOrReplaceDoc(inst, card.key, file);
                                }}
                              />
                              <span className="w-full py-2.5 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 rounded-2xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition shadow-sm">
                                {updatingDocType === card.key ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : imageUrl ? (
                                  <>
                                    <RefreshCw className="w-4 h-4" />
                                    <span>تغيير الصورة</span>
                                  </>
                                ) : (
                                  <>
                                    <Upload className="w-4 h-4" />
                                    <span>إضافة صورة</span>
                                  </>
                                )}
                              </span>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4. تفاصيل الأقساط وجدول الدفعات */}
        {installments.map((item, idx) => {
          const instId = item.id || String(idx);
          const isExpanded = !!expandedInstIds[instId];
          const currentInstPayments = paymentsByInstId.get(item.id || "") || [];
          const instPaymentIds = currentInstPayments
            .map((p) => p.id)
            .filter((id): id is string => Boolean(id));
          const selectedInstPaymentsCount = instPaymentIds.filter((id) =>
            selectedPaymentIds.includes(id)
          ).length;
          const isAllInstPaymentsSelected =
            instPaymentIds.length > 0 && selectedInstPaymentsCount === instPaymentIds.length;

          const scheduleRows = buildInstallmentSchedule(item, currentInstPayments);

          // التحديد المتعدد للدفعات المستحقة (غير المسددة) في هذا القسط
          const unpaidScheduleRows = scheduleRows.filter((r) => !r.isPaid);
          const canSelectDues = Boolean(item.id) && unpaidScheduleRows.length > 0;
          const selectedDueRows = canSelectDues
            ? unpaidScheduleRows.filter((r) => selectedDueKeys.includes(getDueKey(instId, r.dueDate)))
            : [];
          const selectedDueCount = selectedDueRows.length;
          const selectedDueTotal = selectedDueRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
          const isAllDuesSelected =
            unpaidScheduleRows.length > 0 && selectedDueCount === unpaidScheduleRows.length;
          const hasFinalRemainderSelected = selectedDueRows.some((r) => r.isFinalRemainder);
          const periodUnitName = item.paymentPeriod === "daily" ? "أيام" : item.paymentPeriod === "weekly" ? "أسابيع" : "أشهر";
          const periodLabel = item.paymentPeriod === "daily" ? "يومي" : item.paymentPeriod === "weekly" ? "أسبوعي" : "شهري";
          const itemAddedTime =
            parseAnyDate((item as any).createdAt)?.getTime() ||
            parseAnyDate(item.startDate)?.getTime() ||
            0;
          const isRecentlyAdded =
            itemAddedTime > 0 && Date.now() - itemAddedTime < 24 * 60 * 60 * 1000;

          return (
            <div key={instId} className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm hover:border-primary/40 transition-all">
              {/* ترويسة بطاقة القسط متجاوبة للهواتف والحواسيب */}
              <div 
                onClick={() => toggleExpandInst(instId)}
                className="p-4 sm:p-5 md:p-6 bg-secondary/30 hover:bg-secondary/60 cursor-pointer transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 border-b border-border/60 group select-none"
              >
                <div className="flex items-start sm:items-center justify-between gap-2.5 min-w-0">
                  <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 text-primary font-black text-sm sm:text-lg md:text-xl flex-wrap min-w-0">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                      <CreditCard className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <span className="text-foreground break-words leading-snug">
                      القسط #{idx + 1}: {item.productName}
                    </span>
                    {isRecentlyAdded && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-primary/15 text-primary border border-primary/25 shrink-0">
                        جديد
                      </span>
                    )}
                    
                    {canDeleteOrEdit && (
                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => openEditModal(item)}
                          className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                          title="تعديل بيانات القسط"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => item.id && handleDeleteInstallment(item.id, item.productName)}
                          className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                          title="حذف القسط بالكامل"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* زر الفتح والإغلاق يظهر هنا على الهواتف لسهولة الوصول */}
                  <button 
                    type="button" 
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpandInst(instId);
                    }} 
                    className="lg:hidden w-8 h-8 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
                
                <div className="flex items-center justify-between sm:justify-start lg:justify-end gap-2 flex-wrap" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => {
                      setPrintPaymentData(null);
                      setPrintContractData(item);
                      triggerPrint("contract");
                    }}
                    className="px-3.5 py-2 bg-theme-gradient hover:opacity-95 text-white text-xs font-black rounded-2xl transition-all flex items-center gap-1.5 shadow-sm shadow-primary/20 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة العقد</span>
                  </button>

                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-2xl bg-card text-foreground border border-border">
                      <Clock className="w-3.5 h-3.5 text-amber-500" />
                      <span>{periodLabel}</span>
                    </span>

                    <span className="inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-2xl bg-card text-foreground border border-border">
                      <CalendarDays className="w-3.5 h-3.5 text-primary" />
                      <span>{item.months} {periodUnitName}</span>
                    </span>
                  </div>

                  {/* زر الفتح والإغلاق للشاشات الكبيرة */}
                  <button 
                    type="button" 
                    onClick={() => toggleExpandInst(instId)} 
                    className="hidden lg:flex w-8 h-8 rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground items-center justify-center transition-colors cursor-pointer"
                  >
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="p-4 sm:p-6 md:p-7 space-y-5 animate-in fade-in duration-200 border-t border-border/40">
                  {/* بطاقات ملخص القسط الأربعة */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 bg-secondary/35 p-3.5 sm:p-5 rounded-2xl text-xs md:text-sm border border-border/50">
                    <div className="bg-card/85 border border-border/60 rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between">
                      <p className="text-muted-foreground font-bold text-[11px] sm:text-xs">سعر المنتج</p>
                      <p className="font-black text-foreground text-sm sm:text-base md:text-lg mt-1 font-mono inline-block" dir="ltr" style={{ unicodeBidi: "embed" }}>
                        {item.productPrice.toLocaleString("en-US")} د.ع
                      </p>
                    </div>
                    <div className="bg-card/85 border border-border/60 rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between">
                      <p className="text-muted-foreground font-bold text-[11px] sm:text-xs">الدفعة المقدمة</p>
                      <p className="font-black text-foreground text-sm sm:text-base md:text-lg mt-1 font-mono inline-block" dir="ltr" style={{ unicodeBidi: "embed" }}>
                        {item.downPayment.toLocaleString("en-US")} د.ع
                      </p>
                    </div>
                    <div className="bg-card/85 border border-border/60 rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between">
                      <p className="text-muted-foreground font-bold text-[11px] sm:text-xs">المتبقي للتقسيط</p>
                      <p className="font-black text-foreground text-sm sm:text-base md:text-lg mt-1 font-mono inline-block" dir="ltr" style={{ unicodeBidi: "embed" }}>
                        {Math.round(item.totalDue).toLocaleString("en-US")} د.ع
                      </p>
                    </div>
                    <div className="bg-card/85 border border-primary/25 rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between">
                      <p className="text-muted-foreground font-bold text-[11px] sm:text-xs">القسط الـ{periodLabel}</p>
                      <p className="font-black text-primary text-sm sm:text-base md:text-lg mt-1 font-mono inline-block" dir="ltr" style={{ unicodeBidi: "embed" }}>
                        {Math.round(item.monthlyInstallment).toLocaleString("en-US")} د.ع
                      </p>
                    </div>
                  </div>

                  {/* قسم جدول الدفعات المستحقة (بطاقات كاملة للهواتف + جدول منظم للحواسيب) */}
                  <div
                    ref={(el) => {
                      duesTableRefs.current[instId] = el;
                    }}
                    className="border border-border/80 rounded-2xl overflow-hidden mt-5 shadow-sm"
                  >
                    <div className="p-3.5 sm:p-4 bg-secondary/40 border-b border-border font-black text-sm md:text-base flex items-center gap-2.5">
                      <Calendar className="w-5 h-5 text-primary shrink-0" />
                      <span className="break-words">جدول دفعات ({item.productName})</span>
                    </div>

                    {/* تحديد الكل للدفعات المستحقة (يظهر على الهواتف، وعلى الحواسيب يوجد مربع بالترويسة) */}
                    {canSelectDues && (
                      <div className="md:hidden flex items-center justify-between gap-2 px-3.5 py-2.5 bg-secondary/20 border-b border-border/60 print:hidden">
                        <button
                          type="button"
                          onClick={() => toggleSelectAllDuesForInst(instId, unpaidScheduleRows)}
                          className="px-3 py-1.5 rounded-xl bg-card hover:bg-primary/10 text-foreground hover:text-primary border border-border text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          {isAllDuesSelected ? (
                            <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                          )}
                          <span>
                            {isAllDuesSelected
                              ? "إلغاء تحديد الكل"
                              : `تحديد الكل (${unpaidScheduleRows.length})`}
                          </span>
                        </button>
                        <span className="text-[11px] text-muted-foreground font-bold">
                          اضغط على أي دفعة لتحديدها
                        </span>
                      </div>
                    )}

                    {/* شريط الإجراءات: يظهر فوق الجدول بمجرد تحديد دفعة أو أكثر */}
                    {canSelectDues && selectedDueCount > 0 && (
                      <div className="p-3 sm:p-3.5 bg-primary/5 border-b border-primary/25 flex flex-col lg:flex-row lg:items-center justify-between gap-3 animate-in fade-in duration-200 print:hidden">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                            <CheckSquare className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] sm:text-xs text-muted-foreground font-bold">
                              تم تحديد <span className="text-primary font-black">{selectedDueCount}</span> دفعة · الإجمالي
                            </p>
                            <p
                              className="font-black text-foreground font-mono text-sm sm:text-base"
                              dir="ltr"
                              style={{ unicodeBidi: "embed" }}
                            >
                              {selectedDueTotal.toLocaleString("en-US")} د.ع
                            </p>
                            {hasFinalRemainderSelected && (
                              <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                يشمل الدفعة الأخيرة (المتبقي)
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleBulkCashPay(item, selectedDueRows)}
                            disabled={isBulkPayingDues}
                            className="col-span-2 sm:col-span-1 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs font-black shadow-sm cursor-pointer disabled:opacity-50"
                            title="تسديد الدفعات المحددة نقداً فوراً"
                          >
                            {isBulkPayingDues ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Coins className="w-4 h-4" />
                            )}
                            <span>تسديد المحدد نقداً</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openBulkPayModal(instId)}
                            disabled={isBulkPayingDues}
                            className="px-4 py-2.5 bg-card hover:bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/30 rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs font-black shadow-sm cursor-pointer disabled:opacity-50"
                            title="تسديد المحدد عبر POS أو تحويل / زين كاش مع ملاحظات"
                          >
                            <CreditCard className="w-4 h-4" />
                            <span>POS / تحويل</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => clearDueSelectionForInst(instId)}
                            disabled={isBulkPayingDues}
                            className="px-4 py-2.5 bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                            title="إلغاء تحديد الدفعات"
                          >
                            <X className="w-4 h-4" />
                            <span>إلغاء التحديد</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* عرض الهواتف: كارتات كاملة مرتبة بدون تمرير أفقي */}
                    <div className="md:hidden divide-y divide-border bg-card/40">
                      {scheduleRows.map((row) => {
                        const btnKey = `${item.id || idx}-${row.index}`;
                        const isDueSelectable = canSelectDues && !row.isPaid;
                        const isDueSelected =
                          isDueSelectable && selectedDueKeys.includes(getDueKey(instId, row.dueDate));

                        return (
                          <div
                            key={row.index}
                            onClick={
                              isDueSelectable
                                ? (e) => handleDueRowClick(e, instId, row.dueDate)
                                : undefined
                            }
                            className={`p-3.5 space-y-2.5 transition-colors ${
                              isDueSelected ? "bg-primary/5" : "hover:bg-secondary/20"
                            } ${isDueSelectable ? "cursor-pointer" : ""}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isDueSelectable && (
                                  <button
                                    type="button"
                                    onClick={() => toggleSelectDue(instId, row.dueDate)}
                                    className="p-1 rounded-lg hover:bg-secondary text-primary transition-colors cursor-pointer"
                                    title="تحديد الدفعة"
                                  >
                                    {isDueSelected ? (
                                      <CheckSquare className="w-4 h-4 text-primary" />
                                    ) : (
                                      <Square className="w-4 h-4 text-muted-foreground" />
                                    )}
                                  </button>
                                )}
                                <span className="font-black text-xs text-primary">
                                  الدفعة #{row.index + 1}
                                </span>
                                {row.isFromOldAgreement && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-secondary text-muted-foreground border border-border">
                                    اتفاق سابق
                                  </span>
                                )}
                                {row.isFinalRemainder && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                    الدفعة الأخيرة (المتبقي)
                                  </span>
                                )}
                              </div>

                              {row.isPaid ? (
                                <span className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full text-[11px] font-black shrink-0">
                                  تم الدفع ✓
                                </span>
                              ) : (
                                <span className="bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 px-3 py-1 rounded-full text-[11px] font-black shrink-0">
                                  مستحق
                                </span>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 bg-secondary/35 px-3 py-2 rounded-xl border border-border/40 text-xs">
                              <div>
                                <span className="text-[10px] text-muted-foreground font-bold block">المبلغ المطلوب</span>
                                <span className="font-black text-foreground font-mono text-sm" dir="ltr" style={{ unicodeBidi: "embed" }}>
                                  {row.amount.toLocaleString("en-US")} د.ع
                                </span>
                              </div>
                              <div className="text-left">
                                <span className="text-[10px] text-muted-foreground font-bold block">تاريخ الاستحقاق</span>
                                <span className="text-muted-foreground font-mono font-black" dir="ltr" style={{ unicodeBidi: "embed" }}>
                                  {row.dueDate}
                                </span>
                              </div>
                            </div>

                            {!row.isPaid && (
                              <div className="grid grid-cols-2 gap-2 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => item.id && handleQuickPay(item, row.dueDate, row.amount)}
                                  className="w-full py-2 px-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs font-black shadow-sm cursor-pointer"
                                  title="تسديد الدفعة"
                                >
                                  <Coins className="w-3.5 h-3.5" />
                                  <span>تسديد</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(
                                    btnKey,
                                    mainInfo.customerName, 
                                    mainInfo.phoneNumber, 
                                    row.amount, 
                                    item.productName,
                                    row.dueDate
                                  )}
                                  disabled={sendingIndex === btnKey}
                                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs font-black shadow-sm cursor-pointer"
                                  title="إرسال تذكير عبر الواتساب"
                                >
                                  {sendingIndex === btnKey ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  )}
                                  <span>تذكير</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* عرض الحواسيب والشاشات الكبيرة: جدول كامل ومنظم */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-right text-sm">
                        <thead className="bg-secondary/30 text-muted-foreground border-b border-border">
                          <tr>
                            {canSelectDues && (
                              <th className="p-3.5 w-10 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleSelectAllDuesForInst(instId, unpaidScheduleRows)}
                                  className="inline-flex items-center justify-center text-primary hover:opacity-80 cursor-pointer"
                                  title="تحديد كل الدفعات المستحقة"
                                >
                                  {isAllDuesSelected ? (
                                    <CheckSquare className="w-4 h-4 text-primary" />
                                  ) : (
                                    <Square className="w-4 h-4 text-muted-foreground" />
                                  )}
                                </button>
                              </th>
                            )}
                            <th className="p-3.5 font-black">رقم الدفعة</th>
                            <th className="p-3.5 font-black">المبلغ المطلوب</th>
                            <th className="p-3.5 font-black">تاريخ الاستحقاق</th>
                            <th className="p-3.5 font-black text-center">الحالة / الإجراء</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {scheduleRows.map((row) => {
                            const btnKey = `${item.id || idx}-${row.index}`;
                            const isDueSelectable = canSelectDues && !row.isPaid;
                            const isDueSelected =
                              isDueSelectable && selectedDueKeys.includes(getDueKey(instId, row.dueDate));

                            return (
                              <tr
                                key={row.index}
                                onClick={
                                  isDueSelectable
                                    ? (e) => handleDueRowClick(e, instId, row.dueDate)
                                    : undefined
                                }
                                className={`transition-colors ${
                                  isDueSelected ? "bg-primary/5" : "hover:bg-secondary/20"
                                } ${isDueSelectable ? "cursor-pointer" : ""}`}
                              >
                                {canSelectDues && (
                                  <td className="p-3.5 text-center">
                                    {isDueSelectable && (
                                      <button
                                        type="button"
                                        onClick={() => toggleSelectDue(instId, row.dueDate)}
                                        className="inline-flex items-center justify-center text-primary hover:opacity-80 cursor-pointer"
                                        title="تحديد الدفعة"
                                      >
                                        {isDueSelected ? (
                                          <CheckSquare className="w-4 h-4 text-primary" />
                                        ) : (
                                          <Square className="w-4 h-4 text-muted-foreground" />
                                        )}
                                      </button>
                                    )}
                                  </td>
                                )}
                                <td className="p-3.5 font-black text-primary">
                                  <span>الدفعة #{row.index + 1}</span>
                                  {row.isFromOldAgreement && (
                                    <span className="mr-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-secondary text-muted-foreground border border-border">
                                      اتفاق سابق
                                    </span>
                                  )}
                                  {row.isFinalRemainder && (
                                    <span className="mr-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                      الدفعة الأخيرة (المتبقي)
                                    </span>
                                  )}
                                </td>
                                <td className="p-3.5 font-black text-foreground font-mono whitespace-nowrap">
                                  <span dir="ltr" style={{ unicodeBidi: "embed" }}>
                                    {row.amount.toLocaleString("en-US")} د.ع
                                  </span>
                                </td>
                                <td className="p-3.5 text-muted-foreground font-mono font-black whitespace-nowrap">
                                  <span dir="ltr" style={{ unicodeBidi: "embed" }}>{row.dueDate}</span>
                                </td>
                                <td className="p-3.5 text-center whitespace-nowrap">
                                  {row.isPaid ? (
                                    <span className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 px-3.5 py-1.5 rounded-full text-xs font-black shadow-sm inline-block">
                                      تم الدفع ✓
                                    </span>
                                  ) : (
                                    <div className="flex items-center justify-center gap-2">
                                      <span className="bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 px-3 py-1.5 rounded-full text-xs font-black shadow-sm">
                                        مستحق
                                      </span>

                                      <button
                                        type="button"
                                        onClick={() => item.id && handleQuickPay(item, row.dueDate, row.amount)}
                                        className="px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white rounded-xl transition-all flex items-center gap-1 text-xs font-black shadow-sm cursor-pointer"
                                        title="تسديد الدفعة"
                                      >
                                        <Coins className="w-3.5 h-3.5" />
                                        <span>تسديد</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleSendWhatsApp(
                                          btnKey,
                                          mainInfo.customerName, 
                                          mainInfo.phoneNumber, 
                                          row.amount, 
                                          item.productName,
                                          row.dueDate
                                        )}
                                        disabled={sendingIndex === btnKey}
                                        className="p-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-all flex items-center gap-1 text-xs font-black shadow-sm cursor-pointer"
                                        title="إرسال تذكير عبر الواتساب"
                                      >
                                        {sendingIndex === btnKey ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <MessageSquare className="w-3.5 h-3.5" />
                                        )}
                                        <span>تذكير</span>
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* قسم سجل الدفعات والغرامات المسددة (بطاقات كاملة للهواتف + جدول منظم للحواسيب) */}
                  <div className="border border-border/80 rounded-2xl overflow-hidden mt-6 shadow-sm">
                    <div className="p-3.5 sm:p-4 bg-secondary/40 border-b border-border font-black text-sm md:text-base flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5">
                        <Receipt className="w-5 h-5 text-primary shrink-0" />
                        <span>سجل الدفعات والغرامات المسددة</span>
                      </div>

                      {canDeleteOrEdit && instPaymentIds.length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => toggleSelectAllPaymentsForInst(currentInstPayments)}
                            className="px-3 py-1.5 rounded-xl bg-card hover:bg-primary/10 text-foreground hover:text-primary border border-border text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            {isAllInstPaymentsSelected ? (
                              <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                            )}
                            <span>
                              {isAllInstPaymentsSelected
                                ? "إلغاء تحديد الكل"
                                : `تحديد الكل (${instPaymentIds.length})`}
                            </span>
                          </button>

                          {selectedInstPaymentsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => handleBulkDeletePayments(currentInstPayments)}
                              disabled={isDeletingBulkPayments}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isDeletingBulkPayments ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>حذف المحدد ({selectedInstPaymentsCount})</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* عرض الهواتف: كارتات كاملة مرتبة */}
                    <div className="md:hidden divide-y divide-border bg-card/40">
                      {currentInstPayments.length === 0 ? (
                        <div className="p-5 text-center text-muted-foreground font-bold text-xs">
                          لا توجد دفعات أو غرامات مسجلة بعد.
                        </div>
                      ) : (
                        currentInstPayments.map((p) => {
                          const paidDate = formatPaymentDate(p.paidAt || p.createdAt);
                          const isSelected = Boolean(p.id && selectedPaymentIds.includes(p.id));
                          return (
                            <div
                              key={p.id}
                              className={`p-3.5 space-y-2.5 transition-colors ${
                                isSelected ? "bg-primary/5" : "hover:bg-secondary/20"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  {canDeleteOrEdit && p.id && (
                                    <button
                                      type="button"
                                      onClick={() => toggleSelectPayment(p.id!)}
                                      className="p-1 rounded-lg hover:bg-secondary text-primary transition-colors cursor-pointer"
                                      title="تحديد الدفعة"
                                    >
                                      {isSelected ? (
                                        <CheckSquare className="w-4 h-4 text-primary" />
                                      ) : (
                                        <Square className="w-4 h-4 text-muted-foreground" />
                                      )}
                                    </button>
                                  )}
                                  <span className="font-black text-emerald-600 dark:text-emerald-400 font-mono text-base" dir="ltr" style={{ unicodeBidi: "embed" }}>
                                    +{p.amount.toLocaleString("en-US")} د.ع
                                  </span>
                                </div>
                                <span className="text-xs font-bold font-mono text-muted-foreground bg-secondary/60 px-2.5 py-1 rounded-lg border border-border/40" dir="ltr" style={{ unicodeBidi: "embed" }}>
                                  {paidDate}
                                </span>
                              </div>

                              <div className="bg-secondary/35 px-3 py-2 rounded-xl border border-border/40 space-y-1 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-muted-foreground font-bold">عن فترة/شهر:</span>
                                  <span className="font-black text-foreground font-mono" dir="ltr" style={{ unicodeBidi: "embed" }}>
                                    {p.targetMonth || "-"}
                                  </span>
                                </div>
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-muted-foreground font-bold shrink-0">الملاحظات:</span>
                                  <span className="text-foreground font-bold text-left break-words">
                                    {p.notes || "دفعة اعتيادية"}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPrintContractData(null);
                                    setPrintPaymentData(p);
                                    triggerPrint("payment", p);
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 border border-emerald-500/20 flex items-center gap-1.5 text-xs font-black transition-colors cursor-pointer"
                                  title="طباعة وصل إيصال"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>وصل</span>
                                </button>

                                {canDeleteOrEdit && (
                                  <>
                                    <button
                                      onClick={() => openEditPaymentModal(p)}
                                      className="px-3 py-1.5 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer"
                                      title="تعديل الدفعة"
                                    >
                                      <Edit className="w-3.5 h-3.5" />
                                      <span>تعديل</span>
                                    </button>
                                    <button
                                      onClick={() => handleDeletePayment(p)}
                                      className="px-3 py-1.5 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer"
                                      title="حذف الدفعة"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>حذف</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* عرض الحواسيب والشاشات الكبيرة: جدول كامل ومنظم */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-right text-sm">
                        <thead className="bg-secondary/30 text-muted-foreground border-b border-border">
                          <tr>
                            {canDeleteOrEdit && (
                              <th className="p-3.5 w-10 text-center">
                                {instPaymentIds.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleSelectAllPaymentsForInst(currentInstPayments)}
                                    className="inline-flex items-center justify-center text-primary hover:opacity-80 cursor-pointer"
                                    title="تحديد الكل"
                                  >
                                    {isAllInstPaymentsSelected ? (
                                      <CheckSquare className="w-4 h-4 text-primary" />
                                    ) : (
                                      <Square className="w-4 h-4 text-muted-foreground" />
                                    )}
                                  </button>
                                )}
                              </th>
                            )}
                            <th className="p-3.5 font-black">التاريخ</th>
                            <th className="p-3.5 font-black">المبلغ</th>
                            <th className="p-3.5 font-black">عن فترة/شهر</th>
                            <th className="p-3.5 font-black">النوع / الملاحظات</th>
                            <th className="p-3.5 font-black text-center">إجراءات</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {currentInstPayments.length === 0 ? (
                            <tr>
                              <td colSpan={canDeleteOrEdit ? 6 : 5} className="p-5 text-center text-muted-foreground font-bold text-sm">لا توجد دفعات أو غرامات مسجلة بعد.</td>
                            </tr>
                          ) : (
                            currentInstPayments.map((p) => {
                              const paidDate = formatPaymentDate(p.paidAt || p.createdAt);
                              const isSelected = Boolean(p.id && selectedPaymentIds.includes(p.id));
                              return (
                                <tr
                                  key={p.id}
                                  className={`transition-colors ${
                                    isSelected ? "bg-primary/5" : "hover:bg-secondary/20"
                                  }`}
                                >
                                  {canDeleteOrEdit && (
                                    <td className="p-3.5 text-center">
                                      {p.id && (
                                        <button
                                          type="button"
                                          onClick={() => toggleSelectPayment(p.id!)}
                                          className="inline-flex items-center justify-center text-primary hover:opacity-80 cursor-pointer"
                                          title="تحديد الدفعة"
                                        >
                                          {isSelected ? (
                                            <CheckSquare className="w-4 h-4 text-primary" />
                                          ) : (
                                            <Square className="w-4 h-4 text-muted-foreground" />
                                          )}
                                        </button>
                                      )}
                                    </td>
                                  )}
                                  <td className="p-3.5 font-bold font-mono whitespace-nowrap">
                                    <span dir="ltr" style={{ unicodeBidi: "embed" }}>{paidDate}</span>
                                  </td>
                                  <td className="p-3.5 font-black text-emerald-600 dark:text-emerald-400 font-mono text-base whitespace-nowrap">
                                    <span dir="ltr" style={{ unicodeBidi: "embed" }}>+{p.amount.toLocaleString("en-US")} د.ع</span>
                                  </td>
                                  <td className="p-3.5 font-black text-muted-foreground font-mono whitespace-nowrap">
                                    <span dir="ltr" style={{ unicodeBidi: "embed" }}>{p.targetMonth || "-"}</span>
                                  </td>
                                  <td className="p-3.5 text-muted-foreground font-bold text-xs max-w-[260px] break-words" title={p.notes}>
                                    {p.notes || "دفعة اعتيادية"}
                                  </td>
                                  <td className="p-3.5 text-center whitespace-nowrap">
                                    <div className="flex justify-center items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPrintContractData(null);
                                          setPrintPaymentData(p);
                                          triggerPrint("payment", p);
                                        }}
                                        className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-emerald-500/10 text-emerald-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                                        title="طباعة وصل إيصال"
                                      >
                                        <Printer className="w-4 h-4" />
                                      </button>

                                      {canDeleteOrEdit && (
                                        <>
                                          <button
                                            onClick={() => openEditPaymentModal(p)}
                                            className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                                            title="تعديل الدفعة"
                                          >
                                            <Edit className="w-4 h-4" />
                                          </button>
                                          <button
                                            onClick={() => handleDeletePayment(p)}
                                            className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                                            title="حذف الدفعة"
                                          >
                                            <Trash2 className="w-4 h-4" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* ======================================================================== */}
        {/* نافذة تحديد الأقساط لكشف حساب العميل                                    */}
        {/* ======================================================================== */}
        <AnimatePresence>
          {isStatementModalOpen && (
            <div className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-md flex items-center justify-center p-3 md:p-4 print:hidden">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="bg-card border border-border rounded-3xl w-full max-w-xl shadow-2xl p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-start sm:items-center justify-between gap-2 border-b border-border/60 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
                      <Printer className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-black text-sm sm:text-lg text-foreground break-words">
                        كشف حساب: {mainInfo.customerName}
                      </h3>
                      <p className="text-[11px] text-muted-foreground font-bold">
                        اختر جميع الأقساط أو حدد منتجات معينة لتقسم تلقائياً على أوراق A4
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsStatementModalOpen(false)}
                    className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground shrink-0 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* شريط تحديد الكل */}
                <div className="flex items-center justify-between bg-secondary/40 p-3 rounded-2xl border border-border">
                  <button
                    type="button"
                    onClick={handleToggleSelectAllStatement}
                    className="flex items-center gap-2 text-xs font-black text-primary hover:opacity-80 transition cursor-pointer"
                  >
                    {selectedStatementIds.length === installments.length ? (
                      <CheckSquare className="w-4 h-4 text-primary" />
                    ) : (
                      <Square className="w-4 h-4 text-muted-foreground" />
                    )}
                    <span>
                      {selectedStatementIds.length === installments.length
                        ? "إلغاء تحديد الكل"
                        : "تحديد كل الأقساط"}
                    </span>
                  </button>

                  <span className="text-xs font-black text-muted-foreground">
                    محدد: <span className="text-primary">{selectedStatementIds.length}</span> من{" "}
                    {installments.length}
                  </span>
                </div>

                {/* قائمة الأقساط / المنتجات للاختيار */}
                <div className="space-y-2.5 max-h-60 overflow-y-auto px-0.5">
                  {installments.map((inst, idx) => {
                    const id = inst.id || String(idx);
                    const isChecked = selectedStatementIds.includes(id);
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

                    return (
                      <div
                        key={id}
                        onClick={() => toggleStatementInstallment(id)}
                        className={`p-3 sm:p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isChecked
                            ? "bg-primary/10 border-primary shadow-sm"
                            : "bg-background border-border hover:bg-secondary/40"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-black text-xs md:text-sm text-foreground break-words">
                              #{idx + 1}: {inst.productName}
                            </p>
                            <p className="text-[11px] text-muted-foreground font-bold mt-0.5">
                              {periodLabel} ({inst.months} {periodUnit}) • تاريخ البدء:{" "}
                              <span className="font-mono" dir="ltr">
                                {formatPaymentDate(inst.startDate || (inst as any).createdAt)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="text-left shrink-0">
                          <p className="text-[11px] text-muted-foreground font-bold">المتبقي</p>
                          <p className="text-xs md:text-sm font-black text-primary font-mono" dir="ltr">
                            {Math.round(remaining).toLocaleString("en-US")} د.ع
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* أزرار سريعة للاختيار (كشف تفصيلي / ملخص مالي) + خيارات محتوى الكشف */}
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
                        className="accent-primary w-4 h-4 shrink-0"
                      />
                      <span>إظهار جدول الدفعات المستحقة</span>
                    </label>

                    <label className="flex items-center gap-2 p-2.5 rounded-xl bg-secondary/30 border border-border cursor-pointer font-bold">
                      <input
                        type="checkbox"
                        checked={includePaymentsInPrint}
                        onChange={(e) => setIncludePaymentsInPrint(e.target.checked)}
                        className="accent-primary w-4 h-4 shrink-0"
                      />
                      <span>إظهار سجل الدفعات المسددة</span>
                    </label>
                  </div>
                </div>

                {/* ملخص المبالغ المحددة */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-secondary/30 p-3 rounded-2xl border border-border text-center text-xs">
                  <div className="bg-card/80 p-2 rounded-xl border border-border/50">
                    <p className="text-muted-foreground font-bold">المبلغ المقسط</p>
                    <p className="font-black text-foreground font-mono mt-0.5" dir="ltr">
                      {Math.round(statementSummary.totalDue).toLocaleString("en-US")} د.ع
                    </p>
                  </div>
                  <div className="bg-card/80 p-2 rounded-xl border border-border/50">
                    <p className="text-muted-foreground font-bold">المسدد</p>
                    <p className="font-black text-emerald-600 dark:text-emerald-400 font-mono mt-0.5" dir="ltr">
                      {Math.round(statementSummary.totalPaid).toLocaleString("en-US")} د.ع
                    </p>
                  </div>
                  <div className="bg-card/80 p-2 rounded-xl border border-border/50">
                    <p className="text-muted-foreground font-bold">المتبقي</p>
                    <p className="font-black text-rose-600 dark:text-rose-400 font-mono mt-0.5" dir="ltr">
                      {Math.round(statementSummary.totalRemaining).toLocaleString("en-US")} د.ع
                    </p>
                  </div>
                </div>

                <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsStatementModalOpen(false)}
                    className="py-3 px-4 bg-secondary border border-border text-foreground font-bold rounded-2xl hover:bg-secondary/80 transition-colors text-xs cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenStatementPreview}
                    disabled={selectedStatementIds.length === 0}
                    className="flex-1 py-3 px-4 bg-theme-gradient text-white font-black rounded-2xl hover:opacity-95 transition-opacity flex items-center justify-center gap-1.5 text-xs shadow-md shadow-primary/20 disabled:opacity-50 cursor-pointer"
                  >
                    <Eye className="w-4 h-4 shrink-0" />
                    <span>معاينة أوراق A4 (إرسال صور / PDF)</span>
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* ======================================================================== */}
        {/* نافذة تسجيل دفعة قسط جديدة                                               */}
        {/* ======================================================================== */}
        <AnimatePresence>
          {isPayModalOpen && (
            <div className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-md flex items-center justify-center p-3 md:p-4 print:hidden">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="bg-card border border-border rounded-3xl w-full max-w-lg shadow-2xl p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto relative z-[10000]"
              >
                <div className="flex items-center justify-between border-b border-border/60 pb-3">
                  <h3 className="font-bold text-base md:text-lg text-foreground flex items-center gap-2">
                    <Coins className="w-5 h-5 text-primary" />
                    <span>تسجيل دفعة قسط جديدة</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => !submittingPayment && setIsPayModalOpen(false)}
                    className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleAddPayment} className="space-y-4">
                  {selectedInstallment && (
                    <div className="p-3 bg-primary/10 border border-primary/20 rounded-2xl space-y-1 text-xs">
                      <p className="text-foreground font-bold">
                        <span>اسم العميل:</span> {selectedInstallment.customerName || mainInfo.customerName}
                      </p>
                      <p className="text-foreground font-bold">
                        <span>المنتج:</span> {selectedInstallment.productName}
                      </p>
                      <p className="text-primary font-extrabold font-mono">
                        المبلغ المفترض للقسط الواحد: {Math.round(selectedInstallment.monthlyInstallment || 0).toLocaleString()} د.ع
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">طريقة التسديد والدفع</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod("cash")}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          paymentMethod === "cash"
                            ? "bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400 shadow-sm"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <Coins className="w-4 h-4 shrink-0" />
                        <span>نقدي 💵</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentMethod("pos")}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          paymentMethod === "pos"
                            ? "bg-blue-500/15 border-blue-500 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <CreditCard className="w-4 h-4 shrink-0" />
                        <span>جهاز POS 💳</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentMethod("transfer")}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          paymentMethod === "transfer"
                            ? "bg-purple-500/15 border-purple-500 text-purple-600 dark:text-purple-400 shadow-sm"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <QrCode className="w-4 h-4 shrink-0" />
                        <span>زين كاش/كارت 📱</span>
                      </button>
                    </div>
                  </div>

                  {posStatusText && (
                    <div className="p-3 bg-blue-500/10 text-blue-600 rounded-2xl text-xs font-bold border border-blue-500/20 flex items-center gap-2 animate-pulse">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{posStatusText}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">نوع وعمق عملية التسديد</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMode("single");
                          setShowStartPicker(false);
                          setShowEndPicker(false);
                        }}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          paymentMode === "single"
                            ? "bg-primary/15 border-primary text-primary"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <Calendar className="w-4 h-4 shrink-0" />
                        <span>تاريخ قسط واحد</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMode("range");
                          setShowDatePicker(false);
                        }}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          paymentMode === "range"
                            ? "bg-primary/15 border-primary text-primary"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <Layers className="w-4 h-4 shrink-0" />
                        <span>تسديد عدة فترات (من - إلى)</span>
                      </button>
                    </div>
                  </div>

                  {paymentMode === "single" ? (
                    <div className="relative">
                      <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-primary" />
                        <span>الدفعة تخص أي تاريخ / فترة؟ ({payPeriodLabel})</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          setShowDatePicker(!showDatePicker);
                          setDatePickerStep("days");
                        }}
                        className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs md:text-sm font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                      >
                        <span className={targetMonth ? "text-foreground font-mono" : "text-muted-foreground"}>
                          {targetMonth ? targetMonth : `اختر تاريخ الاستحقاق الـ${payPeriodLabel}...`}
                        </span>
                        <Calendar className="w-4 h-4 text-primary" />
                      </button>

                      <AnimatePresence>
                        {showDatePicker && (
                          <motion.div
                            initial={{ opacity: 0, y: 10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                            className="absolute z-[10002] mt-2 w-full bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                          >
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedYear((y) => y - 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs flex items-center gap-1 cursor-pointer"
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
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs flex items-center gap-1 cursor-pointer"
                                >
                                  <span>التالية</span>
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {datePickerStep === "days" ? (
                                <div className="space-y-2">
                                  <div className="flex justify-between items-center px-1 text-xs">
                                    <span className="font-bold text-muted-foreground">اختر اليوم المطلوب:</span>
                                    <button
                                      type="button"
                                      onClick={() => setDatePickerStep("months")}
                                      className="text-primary hover:underline font-bold text-[11px] cursor-pointer"
                                    >
                                      تغيير الشهر ({selectedMonthObj?.name || "اختر"})
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-6 gap-1.5 max-h-44 overflow-y-auto pt-1">
                                    {daysInSingleMonth.map((dayNum) => {
                                      const dateString = `${selectedYear}-${selectedMonthObj?.num || "01"}-${dayNum}`;
                                      const isSelected = targetMonth === dateString;
                                      return (
                                        <button
                                          key={dayNum}
                                          type="button"
                                          onClick={() => {
                                            setTargetMonth(dateString);
                                            setShowDatePicker(false);
                                          }}
                                          className={`p-2 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                            isSelected
                                              ? "bg-theme-gradient text-white shadow-md shadow-primary/20"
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
                                  {monthsList.map((m) => {
                                    const monthString = `${selectedYear}-${m.num}`;
                                    const isSelected = targetMonth.startsWith(monthString);
                                    return (
                                      <button
                                        key={m.num}
                                        type="button"
                                        onClick={() => {
                                          setSelectedMonthObj(m);
                                          setDatePickerStep("days");
                                        }}
                                        className={`p-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
                                          isSelected
                                            ? "bg-theme-gradient text-white shadow-md shadow-primary/20"
                                            : "bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                        }`}
                                      >
                                        {m.name}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="relative">
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">من تاريخ / فترة</label>
                        <button
                          type="button"
                          onClick={() => {
                            setShowStartPicker(!showStartPicker);
                            setShowEndPicker(false);
                            setStartPickerStep("days");
                          }}
                          className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                        >
                          <span className={rangeStartDate ? "text-foreground font-mono" : "text-muted-foreground"}>
                            {rangeStartDate || "اختر البداية..."}
                          </span>
                          <Calendar className="w-4 h-4 text-primary" />
                        </button>

                        <AnimatePresence>
                          {showStartPicker && (
                            <motion.div
                              initial={{ opacity: 0, y: 10, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 10, scale: 0.95 }}
                              className="absolute z-[10002] mt-2 w-full sm:w-72 right-0 bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                            >
                              <div className="space-y-3">
                                <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                  <button
                                    type="button"
                                    onClick={() => setStartYear((y) => y - 1)}
                                    className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>

                                  <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                                    <span>{startYear}</span>
                                    {startMonthObj && startPickerStep === "days" && (
                                      <span>- {startMonthObj.num}</span>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => setStartYear((y) => y + 1)}
                                    className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                                  >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {startPickerStep === "days" ? (
                                  <div className="space-y-2">
                                    <div className="flex justify-between items-center px-1 text-[11px]">
                                      <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                      <button
                                        type="button"
                                        onClick={() => setStartPickerStep("months")}
                                        className="text-primary hover:underline font-bold text-[10px] cursor-pointer"
                                      >
                                        تغيير الشهر ({startMonthObj?.name || "اختر"})
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto pt-1">
                                      {daysInStartMonth.map((dayNum) => {
                                        const dateString = `${startYear}-${startMonthObj?.num || "01"}-${dayNum}`;
                                        const isSelected = rangeStartDate === dateString;
                                        return (
                                          <button
                                            key={dayNum}
                                            type="button"
                                            onClick={() => {
                                              setRangeStartDate(dateString);
                                              setShowStartPicker(false);
                                            }}
                                            className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                              isSelected
                                                ? "bg-theme-gradient text-white shadow-md shadow-primary/20"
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
                                    {monthsList.map((m) => {
                                      const monthString = `${startYear}-${m.num}`;
                                      const isSelected = rangeStartDate.startsWith(monthString);
                                      return (
                                        <button
                                          key={m.num}
                                          type="button"
                                          onClick={() => {
                                            setStartMonthObj(m);
                                            setStartPickerStep("days");
                                          }}
                                          className={`p-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                            isSelected
                                              ? "bg-theme-gradient text-white shadow-md shadow-primary/20"
                                              : "bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                          }`}
                                        >
                                          {m.name}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      <div className="relative">
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">إلى تاريخ / فترة</label>
                        <button
                          type="button"
                          onClick={() => {
                            setShowEndPicker(!showEndPicker);
                            setShowStartPicker(false);
                            setEndPickerStep("days");
                          }}
                          className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                        >
                          <span className={rangeEndDate ? "text-foreground font-mono" : "text-muted-foreground"}>
                            {rangeEndDate || "اختر النهاية..."}
                          </span>
                          <Calendar className="w-4 h-4 text-primary" />
                        </button>

                        <AnimatePresence>
                          {showEndPicker && (
                            <motion.div
                              initial={{ opacity: 0, y: 10, scale: 0.95 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 10, scale: 0.95 }}
                              className="absolute z-[10002] mt-2 w-full sm:w-72 left-0 bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                            >
                              <div className="space-y-3">
                                <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                  <button
                                    type="button"
                                    onClick={() => setEndYear((y) => y - 1)}
                                    className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                                  >
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>

                                  <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                                    <span>{endYear}</span>
                                    {endMonthObj && endPickerStep === "days" && (
                                      <span>- {endMonthObj.num}</span>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => setEndYear((y) => y + 1)}
                                    className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                                  >
                                    <ChevronLeft className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {endPickerStep === "days" ? (
                                  <div className="space-y-2">
                                    <div className="flex justify-between items-center px-1 text-[11px]">
                                      <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                      <button
                                        type="button"
                                        onClick={() => setEndPickerStep("months")}
                                        className="text-primary hover:underline font-bold text-[10px] cursor-pointer"
                                      >
                                        تغيير الشهر ({endMonthObj?.name || "اختر"})
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto pt-1">
                                      {daysInEndMonth.map((dayNum) => {
                                        const dateString = `${endYear}-${endMonthObj?.num || "01"}-${dayNum}`;
                                        const isSelected = rangeEndDate === dateString;
                                        return (
                                          <button
                                            key={dayNum}
                                            type="button"
                                            onClick={() => {
                                              setRangeEndDate(dateString);
                                              setShowEndPicker(false);
                                            }}
                                            className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                              isSelected
                                                ? "bg-theme-gradient text-white shadow-md shadow-primary/20"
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
                                    {monthsList.map((m) => {
                                      const monthString = `${endYear}-${m.num}`;
                                      const isSelected = rangeEndDate.startsWith(monthString);

                                      return (
                                        <button
                                          key={m.num}
                                          type="button"
                                          onClick={() => {
                                            setEndMonthObj(m);
                                            setEndPickerStep("days");
                                          }}
                                          className={`p-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                            isSelected
                                              ? "bg-theme-gradient text-white shadow-md shadow-primary/20"
                                              : "bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary"
                                          }`}
                                        >
                                          {m.name}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex justify-between items-center gap-2">
                      <label className="block text-xs font-bold text-muted-foreground">المبلغ الإجمالي المستلم (د.ع)</label>
                      {paymentAmount !== "" && (
                        <span className="text-[10px] font-black text-emerald-500 animate-pulse">
                          {formatArabicCurrency(paymentAmount)}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="أدخل قيمة الدفعة المستلمة..."
                      value={formatInputDisplay(paymentAmount)}
                      onChange={(e) => setPaymentAmount(parseFormattedNumber(e.target.value))}
                      className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-sm font-bold font-mono outline-none focus:ring-2 focus:ring-primary dir-ltr text-right"
                    />
                    <div className="flex flex-wrap gap-1.5 pt-0.5 dir-ltr justify-end">
                      <button
                        type="button"
                        onClick={() => addAmount(paymentAmount, (v) => setPaymentAmount(v), 1000, true)}
                        className="px-2 py-1 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +000 (ألف)
                      </button>
                      <button
                        type="button"
                        onClick={() => addAmount(paymentAmount, (v) => setPaymentAmount(v), 25000, false)}
                        className="px-2 py-1 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +25 ألف
                      </button>
                      <button
                        type="button"
                        onClick={() => addAmount(paymentAmount, (v) => setPaymentAmount(v), 1000000, true)}
                        className="px-2 py-1 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +000000 (مليون)
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-primary" />
                      <span>ملاحظات الدفعة (اختياري)</span>
                    </label>
                    <textarea
                      placeholder="اكتب أي ملاحظة تخص هذا القسط..."
                      value={paymentNotes}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      rows={2}
                      className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs outline-none focus:ring-2 focus:ring-primary resize-none font-bold"
                    />
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setIsPayModalOpen(false)}
                      className="flex-1 py-3 bg-secondary border border-border text-foreground font-bold rounded-2xl hover:bg-secondary/80 transition-colors text-xs cursor-pointer"
                      disabled={submittingPayment}
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={submittingPayment || !selectedInstallmentId}
                      className="flex-1 py-3 bg-theme-gradient text-white font-black rounded-2xl hover:opacity-95 transition-opacity flex items-center justify-center gap-2 text-xs shadow-md shadow-primary/20 disabled:opacity-50 cursor-pointer"
                    >
                      {submittingPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>تأكيد التسديد</span>}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* ======================================================================== */}
        {/* نافذة تسديد الدفعات المستحقة المحددة (POS / تحويل / نقدي + ملاحظات)       */}
        {/* ======================================================================== */}
        <AnimatePresence>
          {bulkPayModalInstId && bulkModalItem && bulkModalRows.length > 0 && (
            <div className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-md flex items-center justify-center p-3 md:p-4 print:hidden">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="bg-card border border-border rounded-3xl w-full max-w-lg shadow-2xl p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto relative z-[10000]"
              >
                <div className="flex items-center justify-between border-b border-border/60 pb-3">
                  <h3 className="font-bold text-base md:text-lg text-foreground flex items-center gap-2">
                    <Coins className="w-5 h-5 text-primary" />
                    <span>تسديد الدفعات المحددة</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => !isBulkPayingDues && setBulkPayModalInstId(null)}
                    className="p-1.5 rounded-xl hover:bg-secondary text-muted-foreground cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleBulkPayModalSubmit} className="space-y-4">
                  <div className="p-3 bg-primary/10 border border-primary/20 rounded-2xl space-y-1 text-xs">
                    <p className="text-foreground font-bold">
                      <span>اسم العميل:</span> {bulkModalItem.customerName || mainInfo.customerName}
                    </p>
                    <p className="text-foreground font-bold">
                      <span>المنتج:</span> {bulkModalItem.productName}
                    </p>
                    <p className="text-primary font-extrabold font-mono">
                      عدد الدفعات: {bulkModalRows.length} · الإجمالي: {bulkModalTotal.toLocaleString("en-US")} د.ع
                    </p>
                  </div>

                  <div className="border border-border/70 rounded-2xl overflow-hidden">
                    <div className="max-h-44 overflow-y-auto divide-y divide-border bg-card/40">
                      {bulkModalRows.map((row) => (
                        <div
                          key={row.index}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-primary">الدفعة #{row.index + 1}</span>
                            {row.isFinalRemainder && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                الأخيرة (المتبقي)
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-muted-foreground font-mono font-black" dir="ltr" style={{ unicodeBidi: "embed" }}>
                              {row.dueDate}
                            </span>
                            <span className="text-foreground font-mono font-black" dir="ltr" style={{ unicodeBidi: "embed" }}>
                              {row.amount.toLocaleString("en-US")} د.ع
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">طريقة التسديد والدفع</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkPayMethod("cash")}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          bulkPayMethod === "cash"
                            ? "bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400 shadow-sm"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <Coins className="w-4 h-4 shrink-0" />
                        <span>نقدي 💵</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBulkPayMethod("pos")}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          bulkPayMethod === "pos"
                            ? "bg-blue-500/15 border-blue-500 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <CreditCard className="w-4 h-4 shrink-0" />
                        <span>جهاز POS 💳</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBulkPayMethod("transfer")}
                        className={`p-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          bulkPayMethod === "transfer"
                            ? "bg-purple-500/15 border-purple-500 text-purple-600 dark:text-purple-400 shadow-sm"
                            : "bg-background border-border text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        <QrCode className="w-4 h-4 shrink-0" />
                        <span>زين كاش/كارت 📱</span>
                      </button>
                    </div>
                  </div>

                  {posStatusText && (
                    <div className="p-3 bg-blue-500/10 text-blue-600 rounded-2xl text-xs font-bold border border-blue-500/20 flex items-center gap-2 animate-pulse">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>{posStatusText}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-primary" />
                      <span>ملاحظات الدفعات (اختياري)</span>
                    </label>
                    <textarea
                      placeholder="اكتب أي ملاحظة تُضاف على كل الدفعات المحددة..."
                      value={bulkPayNotes}
                      onChange={(e) => setBulkPayNotes(e.target.value)}
                      rows={2}
                      className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs outline-none focus:ring-2 focus:ring-primary resize-none font-bold"
                    />
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setBulkPayModalInstId(null)}
                      className="flex-1 py-3 bg-secondary border border-border text-foreground font-bold rounded-2xl hover:bg-secondary/80 transition-colors text-xs cursor-pointer"
                      disabled={isBulkPayingDues}
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={isBulkPayingDues}
                      className="flex-1 py-3 bg-theme-gradient text-white font-black rounded-2xl hover:opacity-95 transition-opacity flex items-center justify-center gap-2 text-xs shadow-md shadow-primary/20 disabled:opacity-50 cursor-pointer"
                    >
                      {isBulkPayingDues ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <span>تأكيد تسديد ({bulkModalRows.length}) دفعات</span>
                      )}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* نافذة تكبير الصورة والتحميل */}
        <AnimatePresence>
          {previewImage && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/80 backdrop-blur-md z-[70] flex items-center justify-center p-3 sm:p-4 print:hidden"
              onClick={() => setPreviewImage(null)}
            >
              <motion.div 
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-card border border-border rounded-3xl p-4 sm:p-5 max-w-3xl w-full space-y-4 relative overflow-hidden shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-between items-center gap-2 border-b border-border pb-3">
                  <h3 className="font-extrabold text-foreground text-xs sm:text-sm break-words">{previewImage.title}</h3>
                  <button 
                    onClick={() => setPreviewImage(null)}
                    className="p-1.5 hover:bg-secondary rounded-xl text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="relative max-h-[70vh] flex items-center justify-center overflow-hidden rounded-2xl bg-black/20">
                  <img src={previewImage.url} alt="مكبر" className="max-h-[65vh] w-auto object-contain rounded-xl" />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-border">
                  <a 
                    href={previewImage.url} 
                    download="document.jpg"
                    className="px-4 py-2 bg-theme-gradient text-white rounded-2xl text-xs font-black flex items-center gap-1.5 hover:opacity-95 transition"
                  >
                    <Download className="w-4 h-4" />
                    <span>تحميل الصورة</span>
                  </a>
                  <button 
                    onClick={() => setPreviewImage(null)}
                    className="px-4 py-2 bg-secondary text-foreground rounded-2xl text-xs font-bold hover:bg-secondary/80 transition cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* modal تعديل القسط الذكي */}
        <AnimatePresence>
          {editingInstallment && canDeleteOrEdit && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/65 backdrop-blur-md z-50 flex items-center justify-center p-3 md:p-4 print:hidden"
            >
              <motion.div 
                initial={{ scale: 0.95, y: 10 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.95, y: 10 }}
                className="bg-card rounded-3xl w-full max-w-lg p-4 sm:p-6 shadow-2xl border border-border space-y-4"
              >
                <div className="flex justify-between items-start sm:items-center gap-2 border-b border-border pb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
                      <Calculator className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm sm:text-base font-black text-foreground">تعديل وضبط بيانات القسط</h2>
                      <p className="text-[11px] text-muted-foreground font-bold leading-snug">
                        {editingInstPayments.length > 0
                          ? "يُحسب التعديل على المتبقي فقط مع حفظ الدفعات السابقة بأسعارها"
                          : "غيّر المدة ليُحسب مبلغ القسط تلقائياً، أو غيّر مبلغ القسط ليُحسب عدد الدفعات"}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => setEditingInstallment(null)} className="p-1.5 hover:bg-secondary rounded-xl transition-colors shrink-0 cursor-pointer">
                    <X className="w-5 h-5 text-muted-foreground" />
                  </button>
                </div>
                
                <div className="space-y-3.5 max-h-[75vh] overflow-y-auto px-0.5">
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1">اسم المنتج / السلعة</label>
                    <input
                      type="text"
                      value={editForm.productName}
                      onChange={(e) => setEditForm({ ...editForm, productName: e.target.value })}
                      className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">
                        {editingInstPayments.length > 0 ? "نظام التقسيط للمتبقي" : "نظام التقسيط"}
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: "daily", label: "يومي" },
                          { id: "weekly", label: "أسبوعي" },
                          { id: "monthly", label: "شهري" },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setEditForm((prev) => ({
                                ...prev,
                                paymentPeriod: opt.id as "daily" | "weekly" | "monthly",
                              }))
                            }
                            className={`py-2.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                              editForm.paymentPeriod === opt.id
                                ? "bg-primary/15 border-primary text-primary shadow-sm"
                                : "bg-background border-border text-muted-foreground hover:bg-secondary"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">
                        {editingInstPayments.length > 0 ? "تاريخ بدء الأقساط المتبقية" : "تاريخ أول قسط"}
                      </label>
                      <input
                        type="date"
                        value={editForm.startDate}
                        onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })}
                        className="w-full px-3 py-2.5 rounded-2xl border border-border bg-background text-xs font-mono font-bold focus:ring-2 focus:ring-primary outline-none text-center cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">سعر المنتج (د.ع)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatInputDisplay(editForm.productPrice)}
                        onChange={(e) => handleEditProductPriceChange(e.target.value)}
                        className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-black font-mono focus:ring-2 focus:ring-primary outline-none text-right"
                        dir="ltr"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1">الدفعة المقدمة (د.ع)</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatInputDisplay(editForm.downPayment)}
                        onChange={(e) => handleEditDownPaymentChange(e.target.value)}
                        className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-black font-mono focus:ring-2 focus:ring-primary outline-none text-right"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center gap-2 mb-1">
                      <label className="block text-xs font-bold text-muted-foreground">المبلغ الكلي للتقسيط (بعد المقدمة)</label>
                      {editForm.totalDue > 0 && (
                        <span className="text-[10px] font-black text-primary">
                          {formatArabicCurrency(editForm.totalDue)}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatInputDisplay(editForm.totalDue)}
                      onChange={(e) => handleEditTotalDueChange(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl border border-primary/40 bg-primary/5 text-sm font-black font-mono text-primary focus:ring-2 focus:ring-primary outline-none text-right"
                      dir="ltr"
                    />
                  </div>

                  {/* تنبيه واضح بالمبلغ المتبقي المطلوب جدولته عند وجود دفعات سابقة */}
                  {editingInstPayments.length > 0 && (
                    <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-black text-emerald-700 dark:text-emerald-300">
                          تم تسديد ({editingInstPayments.length}) دفعات سابقاً بقيمة:{" "}
                          <span className="font-mono">{editingAlreadyPaid.toLocaleString("en-US")} د.ع</span>
                        </p>
                        <p className="text-[11px] font-bold text-muted-foreground mt-0.5">
                          الجدولة الجديدة أدناه تُطبق على المتبقي فقط:
                        </p>
                      </div>
                      <div className="text-right sm:text-left shrink-0 bg-background/80 px-3 py-1.5 rounded-xl border border-emerald-500/30">
                        <span className="block text-[10px] font-bold text-muted-foreground">المتبقي للجدولة</span>
                        <span className="font-mono font-black text-sm text-primary" dir="ltr">
                          {remainingToScheduleEdit.toLocaleString("en-US")} د.ع
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-secondary/40 border border-border">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-xs font-black text-foreground">
                          {editingInstPayments.length > 0
                            ? `عدد الـ${editPeriodUnitPlural} المتبقية`
                            : `عدد الـ${editPeriodUnitPlural} (المدة)`}
                        </label>
                        {editCalcSource === "amount" && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                            حُسب تلقائياً
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={editForm.months === 0 ? "" : editForm.months}
                        onChange={(e) => handleEditDurationChange(e.target.value)}
                        placeholder={`أدخل عدد الـ${editPeriodUnitPlural}`}
                        className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-sm font-black font-mono focus:ring-2 focus:ring-primary outline-none text-center"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-xs font-black text-foreground">
                          القسط الـ{editPeriodLabel} (د.ع)
                        </label>
                        {editCalcSource === "duration" && (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                            حُسب تلقائياً
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatInputDisplay(editForm.monthlyInstallment === 0 ? "" : editForm.monthlyInstallment)}
                        onChange={(e) => handleEditInstallmentAmountChange(e.target.value)}
                        placeholder="أدخل مبلغ القسط"
                        className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-sm font-black font-mono text-primary focus:ring-2 focus:ring-primary outline-none text-right"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-background border border-border/80 space-y-2 text-xs">
                    {hasFinalRemainderInstallment ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="text-muted-foreground font-bold">الدفعات الكاملة:</span>
                          <span className="font-black text-foreground font-mono">
                            {editFullInstallmentsCount} {editPeriodUnitPlural} × {editAmountNum.toLocaleString("en-US")} د.ع = {editFullInstallmentsSum.toLocaleString("en-US")} د.ع
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2.5 py-1.5 rounded-xl border border-amber-500/20">
                          <span className="font-black">
                            {editPeriodSingularLast} (#{editingInstPayments.length + editCountNum}) المتبقي:
                          </span>
                          <span className="font-black font-mono text-sm">
                            {editFinalInstallmentAmount.toLocaleString("en-US")} د.ع
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-muted-foreground font-bold">
                          {editingInstPayments.length > 0 ? "الجدول المتبقي الجديد:" : "الجدول الجديد:"}
                        </span>
                        <span className="font-black text-foreground font-mono">
                          {editCountNum} {editPeriodUnitPlural} × {editAmountNum.toLocaleString("en-US")} د.ع = {totalByNewSchedule.toLocaleString("en-US")} د.ع
                        </span>
                      </div>
                    )}

                    {editingAlreadyPaid > 0 && (
                      <div className="flex items-center justify-between gap-2 text-emerald-600 dark:text-emerald-400">
                        <span className="font-bold">المسدد سابقاً ({editingInstPayments.length} دفعات):</span>
                        <span className="font-black font-mono">{editingAlreadyPaid.toLocaleString("en-US")} د.ع</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5">
                      <span className="text-muted-foreground font-bold">المتبقي الفعلي بعد التعديل:</span>
                      <span className="font-black text-primary font-mono">
                        {remainingToScheduleEdit.toLocaleString("en-US")} د.ع
                      </span>
                    </div>

                    {scheduleDiff !== 0 && editCountNum > 0 && editAmountNum > 0 && (
                      <div className="pt-1.5 border-t border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-amber-600 dark:text-amber-400 font-bold">
                        <span>
                          يوجد فرق تقريب ({Math.abs(scheduleDiff).toLocaleString("en-US")} د.ع) بين مجموع المتبقي والمبلغ المطلوب.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((prev) => ({
                              ...prev,
                              totalDue: editingAlreadyPaid + totalByNewSchedule,
                            }))
                          }
                          className="px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 font-black shrink-0 cursor-pointer"
                        >
                          توحيد الإجمالي إلى {(editingAlreadyPaid + totalByNewSchedule).toLocaleString("en-US")}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setEditingInstallment(null)}
                      className="flex-1 py-3 text-xs font-bold rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                      disabled={isSaving}
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      disabled={isSaving || !editForm.productName.trim() || editForm.months < 1 || editForm.monthlyInstallment <= 0}
                      className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                    >
                      {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>حفظ وضبط القسط</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* modal تعديل الدفعة */}
        <AnimatePresence>
          {editingPayment && canDeleteOrEdit && (() => {
            const matchedInst = installments.find(inst => inst.id === editingPayment.installmentId);
            const isMonthly = matchedInst?.paymentPeriod === "monthly" || !matchedInst?.paymentPeriod;

            return (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 print:hidden"
              >
                <motion.div 
                  initial={{ scale: 0.95, y: 10 }}
                  animate={{ scale: 1, y: 0 }}
                  exit={{ scale: 0.95, y: 10 }}
                  className="bg-card rounded-3xl w-full max-w-md p-4 sm:p-6 shadow-2xl border border-border space-y-4 relative overflow-hidden"
                >
                  <div className="flex justify-between items-center border-b border-border/70 pb-3">
                    <h2 className="text-base font-black text-foreground">تعديل الدفعة / الغرامة</h2>
                    <button onClick={() => setEditingPayment(null)} className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer">
                      <X className="w-5 h-5 text-muted-foreground" />
                    </button>
                  </div>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1.5">المبلغ (د.ع)</label>
                      <input
                        type="number"
                        value={editPaymentForm.amount}
                        onChange={(e) => setEditPaymentForm({...editPaymentForm, amount: Number(e.target.value)})}
                        className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-sm font-black focus:ring-2 focus:ring-primary outline-none text-right font-mono"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1.5 flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-primary" />
                        <span>{isMonthly ? "اختر الشهر والسنة المستحقة" : "اختر تاريخ الدفعة المستحقة"}</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => setShowDatePickerModal(!showDatePickerModal)}
                        className="w-full p-3.5 bg-background border border-border hover:border-primary rounded-2xl text-xs font-bold flex items-center justify-between transition shadow-sm cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-primary" />
                          <span className="font-mono text-sm font-black dir-ltr text-right">
                            {editPaymentForm.targetMonth || "اختر تاريخ الاستحقاق..."}
                          </span>
                        </div>
                        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${showDatePickerModal ? "rotate-180" : ""}`} />
                      </button>

                      {showDatePickerModal && (
                        <motion.div 
                          initial={{ opacity: 0, y: -5 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="mt-2.5 p-4 bg-secondary/40 border border-border/90 rounded-2xl space-y-3.5 shadow-inner"
                        >
                          {isMonthly ? (
                            <>
                              <div className="flex items-center justify-between border-b border-border/60 pb-2">
                                <button
                                  type="button"
                                  onClick={() => setPickerYear(pickerYear - 1)}
                                  className="p-1.5 bg-background border border-border/80 hover:bg-secondary rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <ChevronRight className="w-4 h-4" />
                                  <span>السابقة</span>
                                </button>

                                <span className="font-mono text-base font-black text-primary">{pickerYear}</span>

                                <button
                                  type="button"
                                  onClick={() => setPickerYear(pickerYear + 1)}
                                  className="p-1.5 bg-background border border-border/80 hover:bg-secondary rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <span>التالية</span>
                                  <ChevronLeft className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="grid grid-cols-3 gap-2 pt-1">
                                {Array.from({ length: 12 }).map((_, mIdx) => {
                                  const mNum = mIdx + 1;
                                  const formattedMonth = `${pickerYear}-${String(mNum).padStart(2, '0')}`;
                                  const isSelected = editPaymentForm.targetMonth === formattedMonth;

                                  return (
                                    <button
                                      key={mNum}
                                      type="button"
                                      onClick={() => {
                                        setEditPaymentForm({ ...editPaymentForm, targetMonth: formattedMonth });
                                        setShowDatePickerModal(false);
                                      }}
                                      className={`py-2.5 px-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                                        isSelected
                                          ? "bg-primary text-primary-foreground shadow-md shadow-primary/30 scale-105"
                                          : "bg-background border border-border/80 hover:border-primary text-foreground"
                                      }`}
                                    >
                                      شهر {mNum}
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          ) : (
                            <div>
                              <input
                                type="date"
                                value={editPaymentForm.targetMonth}
                                onChange={(e) => {
                                  setEditPaymentForm({ ...editPaymentForm, targetMonth: e.target.value });
                                  setShowDatePickerModal(false);
                                }}
                                className="w-full p-3 bg-background border border-border rounded-xl text-xs font-mono font-bold text-center outline-none focus:ring-2 focus:ring-primary cursor-pointer"
                              />
                            </div>
                          )}
                        </motion.div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-muted-foreground mb-1.5">ملاحظات / غرامة</label>
                      <textarea
                        value={editPaymentForm.notes}
                        onChange={(e) => setEditPaymentForm({...editPaymentForm, notes: e.target.value})}
                        rows={3}
                        className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary outline-none resize-none"
                        placeholder="مثال: [دفع نقدي] أو غرامة تأخير..."
                      />
                    </div>

                    <div className="pt-2 flex gap-3">
                      <button
                        onClick={() => setEditingPayment(null)}
                        className="flex-1 py-3 text-xs font-bold rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                        disabled={isSavingPayment}
                      >
                        إلغاء
                      </button>
                      <button
                        onClick={handleSavePaymentEdit}
                        disabled={isSavingPayment || !editPaymentForm.amount}
                        className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                      >
                        {isSavingPayment ? <Loader2 className="w-4 h-4 animate-spin" /> : 'حفظ التعديلات'}
                      </button>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            );
          })()}
        </AnimatePresence>
      </motion.div>

      {/* حاوية قوالب الطباعة (للعقود والوصولات) */}
      <div
        ref={printAreaRef}
        className={`print-container ${
          !isStatementPreviewOpen && (printContractData || printPaymentData)
            ? "hidden print:block"
            : "hidden"
        }`}
      >
        {printContractData && <ContractPrintTemplate installment={printContractData} />}
        {printPaymentData && <PaymentReceiptPrintTemplate payment={printPaymentData} />}
      </div>
    </>
  );
}

export default function CustomerDetailPage() {
  return (
    <Suspense fallback={
      <div className="h-[80vh] flex flex-col items-center justify-center gap-3 text-primary">
        <Loader2 className="w-10 h-10 animate-spin" />
        <span className="text-xs font-bold text-muted-foreground animate-pulse">جاري جلب تفاصيل العميل...</span>
      </div>
    }>
      <CustomerDetailsContent />
    </Suspense>
  );
}