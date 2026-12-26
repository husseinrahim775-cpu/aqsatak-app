"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  getUserTreasuryTransactions,
  addTreasuryTransaction,
  deleteTreasuryTransaction,
  getUserPayments,
  getUserInstallments,
  TreasuryTransaction,
} from "@/services/firestore";
import {
  Vault,
  PlusCircle,
  MinusCircle,
  Loader2,
  Calendar,
  Search,
  TrendingUp,
  TrendingDown,
  Trash2,
  X,
  Receipt,
  RotateCcw,
  History,
  ChevronRight,
  ChevronLeft,
  Layers,
  BookOpen,
  Sun,
  CalendarRange,
  CalendarDays,
  Check,
  ClipboardCheck,
  Download,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import ExcelJS from "exceljs";

type ShiftSnapshot = {
  id: string;
  closedAt: string;
  openingBalance: number;
  periodInflow: number;
  periodOutflow: number;
  systemClosingBalance: number;
  countedCash: number;
  variance: number;
  note?: string;
};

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

const parseDateObj = (dateVal: any): Date | null => {
  if (!dateVal) return null;
  try {
    if (typeof dateVal === "object" && typeof dateVal.toDate === "function") return dateVal.toDate();
    if (typeof dateVal === "object" && dateVal.seconds) return new Date(dateVal.seconds * 1000);
    if (dateVal instanceof Date && !isNaN(dateVal.getTime())) return dateVal;
    if (typeof dateVal === "number") {
      const d = new Date(dateVal);
      return !isNaN(d.getTime()) ? d : null;
    }
    const parsedDate = new Date(dateVal);
    return !isNaN(parsedDate.getTime()) ? parsedDate : null;
  } catch {
    return null;
  }
};

const toLocalDateStr = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const formatDateForDisplay = (dateVal: any): string => {
  const parsed = parseDateObj(dateVal);
  if (!parsed) return new Date().toLocaleDateString("ar-IQ");
  return parsed.toLocaleDateString("ar-IQ", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function MoneyText({
  value,
  prefix = "",
  className = "",
}: {
  value: number;
  prefix?: string;
  className?: string;
}) {
  return (
    <span dir="ltr" className={`inline-block font-mono tabular-nums ${className}`}>
      {prefix}
      {value.toLocaleString("en-US")} د.ع
    </span>
  );
}

export default function TreasuryPage() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<
    (TreasuryTransaction & { installmentId?: string; bookPeriod?: string; bookPeriods?: string[] })[]
  >([]);
  const [installmentsMap, setInstallmentsMap] = useState(() => new Map<string, string>());
  const [searchQuery, setSearchQuery] = useState("");
  const [exportingXlsx, setExportingXlsx] = useState(false);

  // فصل الدفاتر
  const [isBookMode, setIsBookMode] = useState(false);
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>(["monthly", "weekly", "daily"]);

  const togglePeriodFilter = (period: string) => {
    if (selectedPeriods.includes(period)) {
      if (selectedPeriods.length === 1) return;
      setSelectedPeriods(selectedPeriods.filter((p) => p !== period));
    } else {
      setSelectedPeriods([...selectedPeriods, period]);
    }
  };

  // فلترة التاريخ والتصفير
  const [dateFilterType, setDateFilterType] = useState<"all" | "today" | "month" | "year" | "custom">("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [lastResetDate, setLastResetDate] = useState<string | null>(null);
  const [showArchivedBeforeReset, setShowArchivedBeforeReset] = useState(false);

  // سجل الورديات / الجرد
  const [shiftSnapshots, setShiftSnapshots] = useState<ShiftSnapshot[]>([]);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [countedCash, setCountedCash] = useState<number | "">("");
  const [shiftNote, setShiftNote] = useState("");
  const [startNewShift, setStartNewShift] = useState(false);

  // التقويم التفاعلي
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [startYear, setStartYear] = useState(new Date().getFullYear());
  const [startMonthObj, setStartMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [startStep, setStartStep] = useState<"months" | "days">("months");

  const [endYear, setEndYear] = useState(new Date().getFullYear());
  const [endMonthObj, setEndMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [endStep, setEndStep] = useState<"months" | "days">("months");

  const monthsList = [
    { num: "01", name: "شهر 1" }, { num: "02", name: "شهر 2" }, { num: "03", name: "شهر 3" },
    { num: "04", name: "شهر 4" }, { num: "05", name: "شهر 5" }, { num: "06", name: "شهر 6" },
    { num: "07", name: "شهر 7" }, { num: "08", name: "شهر 8" }, { num: "09", name: "شهر 9" },
    { num: "10", name: "شهر 10" }, { num: "11", name: "شهر 11" }, { num: "12", name: "شهر 12" },
  ];

  const getDaysInMonth = (year: number, monthNumStr?: string) => {
    if (!monthNumStr) return [];
    const monthIndex = parseInt(monthNumStr, 10) - 1;
    const count = new Date(year, monthIndex + 1, 0).getDate();
    return Array.from({ length: count }, (_, i) => String(i + 1).padStart(2, "0"));
  };

  const daysInStartMonth = useMemo(() => getDaysInMonth(startYear, startMonthObj?.num), [startYear, startMonthObj]);
  const daysInEndMonth = useMemo(() => getDaysInMonth(endYear, endMonthObj?.num), [endYear, endMonthObj]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<"inflow" | "outflow">("inflow");
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    amount: "" as number | "",
    category: "capital_deposit" as TreasuryTransaction["category"],
    description: "",
    bookPeriods: ["general"] as string[],
  });

  const handleSelectDateFilter = (type: "all" | "today" | "month" | "year" | "custom") => {
    setDateFilterType(type);
    setShowStartPicker(false);
    setShowEndPicker(false);
  };

  const toggleFormBookPeriod = (period: string) => {
    if (period === "general") {
      setForm((prev) => ({ ...prev, bookPeriods: ["general"] }));
      return;
    }
    setForm((prev) => {
      let filtered = prev.bookPeriods.filter((p) => p !== "general");
      filtered = filtered.includes(period) ? filtered.filter((p) => p !== period) : [...filtered, period];
      return { ...prev, bookPeriods: filtered.length === 0 ? ["general"] : filtered };
    });
  };

  const addAmount = (
    currentVal: number | "",
    setterFunc: (v: number | "") => void,
    multiplierOrAdd: number,
    isMultiplier = false
  ) => {
    const base = Number(currentVal) || 0;
    setterFunc(isMultiplier ? (base === 0 ? multiplierOrAdd : base * multiplierOrAdd) : base + multiplierOrAdd);
  };

  const getOwnerUid = useCallback(() => {
    const activeSession = sessionStorage.getItem("active_session");
    if (activeSession) {
      try {
        const parsed = JSON.parse(activeSession);
        if (parsed.ownerUid) return parsed.ownerUid;
      } catch {}
    }
    return user?.uid || null;
  }, [user]);

  useEffect(() => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const savedResetDate = localStorage.getItem(`treasury_last_reset_${ownerUid}`);
    if (savedResetDate) setLastResetDate(savedResetDate);

    const savedShifts = localStorage.getItem(`treasury_shift_snapshots_${ownerUid}`);
    if (savedShifts) {
      try {
        setShiftSnapshots(JSON.parse(savedShifts) as ShiftSnapshot[]);
      } catch {}
    }
  }, [getOwnerUid]);

  const fetchData = useCallback(async () => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const manualTx = await getUserTreasuryTransactions(ownerUid).catch(() => []);
      const [payments, installments] = await Promise.all([
        getUserPayments(ownerUid).catch(() => []),
        getUserInstallments(ownerUid).catch(() => []),
      ]);

      const periodMap = new Map<string, string>();
      (installments || []).forEach((inst: any) => {
        if (inst.id) periodMap.set(inst.id, inst.paymentPeriod || "monthly");
      });
      setInstallmentsMap(periodMap);

      const autoTx: (TreasuryTransaction & { installmentId?: string; bookPeriod?: string; bookPeriods?: string[] })[] = [];

      (payments || []).forEach((p: any) => {
        autoTx.push({
          id: `pay_${p.id}`,
          userId: ownerUid,
          type: "inflow",
          category: "installment_payment",
          amount: Number(p.amount) || 0,
          description: `تسديد قسط: ${p.customerName || "عميل"} (${p.productName || "منتج"})`,
          date: p.paidAt || p.createdAt || p.date || new Date().toISOString(),
          installmentId: p.installmentId,
        });
      });

      (installments || []).forEach((inst: any) => {
        const instDate = inst.createdAt || inst.startDate || inst.date || new Date().toISOString();

        if (inst.downPayment && Number(inst.downPayment) > 0) {
          autoTx.push({
            id: `down_${inst.id}`,
            userId: ownerUid,
            type: "inflow",
            category: "down_payment",
            amount: Number(inst.downPayment) || 0,
            description: `دفعة مقدمة عقد: ${inst.customerName} (${inst.productName})`,
            date: instDate,
            installmentId: inst.id,
          });
        }

        const cost = Number(inst.costPrice || inst.purchasePrice || inst.originalCost || 0);
        const isFromInventory = inst.fromInventory === true || inst.fromInventory === "true";

        if (cost > 0 && !isFromInventory) {
          autoTx.push({
            id: `cost_${inst.id}`,
            userId: ownerUid,
            type: "outflow",
            category: "inventory_purchase",
            amount: cost,
            description: `تكلفة شراء وتجهيز مباشر: ${inst.productName || "بضاعة"} للعميل (${inst.customerName})`,
            date: instDate,
            installmentId: inst.id,
          });
        }
      });

      const allTx = [...(manualTx || []), ...autoTx].sort((a, b) => {
        const timeA = parseDateObj(a.date)?.getTime() || 0;
        const timeB = parseDateObj(b.date)?.getTime() || 0;
        return timeB - timeA;
      });

      setTransactions(allTx);
    } catch (error) {
      console.error("خطأ في جلب بيانات الخزينة:", error);
    } finally {
      setLoading(false);
    }
  }, [getOwnerUid]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const baseTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (isBookMode) {
        if (tx.installmentId) {
          const instPeriod = installmentsMap.get(tx.installmentId) || "monthly";
          if (!selectedPeriods.includes(instPeriod)) return false;
        } else {
          const txPeriods =
            tx.bookPeriods && tx.bookPeriods.length > 0
              ? tx.bookPeriods
              : tx.bookPeriod
              ? [tx.bookPeriod]
              : ["general"];
          if (!txPeriods.includes("general") && !txPeriods.some((p) => selectedPeriods.includes(p))) {
            return false;
          }
        }
      }

      if (lastResetDate && !showArchivedBeforeReset) {
        const txDate = parseDateObj(tx.date);
        const resetDate = parseDateObj(lastResetDate);
        if (txDate && resetDate && txDate.getTime() < resetDate.getTime()) return false;
      }

      return true;
    });
  }, [transactions, isBookMode, selectedPeriods, installmentsMap, lastResetDate, showArchivedBeforeReset]);

  const filteredTransactions = useMemo(() => {
    return baseTransactions.filter((tx) => {
      const matchesSearch =
        (tx.description && tx.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (tx.category && tx.category.toLowerCase().includes(searchQuery.toLowerCase()));
      if (!matchesSearch) return false;

      const txDate = parseDateObj(tx.date);
      if (!txDate && dateFilterType !== "all") return false;
      const now = new Date();

      if (dateFilterType === "today" && txDate) {
        return (
          txDate.getDate() === now.getDate() &&
          txDate.getMonth() === now.getMonth() &&
          txDate.getFullYear() === now.getFullYear()
        );
      }
      if (dateFilterType === "month" && txDate) {
        return txDate.getMonth() === now.getMonth() && txDate.getFullYear() === now.getFullYear();
      }
      if (dateFilterType === "year" && txDate) {
        return txDate.getFullYear() === now.getFullYear();
      }
      if (dateFilterType === "custom" && txDate) {
        const txLocalStr = toLocalDateStr(txDate);
        if (startDate && txLocalStr < startDate) return false;
        if (endDate && txLocalStr > endDate) return false;
      }
      return true;
    });
  }, [baseTransactions, searchQuery, dateFilterType, startDate, endDate]);

  const summary = useMemo(() => {
    let totalInflow = 0;
    let totalOutflow = 0;
    filteredTransactions.forEach((tx) => {
      if (tx.type === "inflow") totalInflow += Number(tx.amount) || 0;
      else totalOutflow += Number(tx.amount) || 0;
    });

    const periodNet = totalInflow - totalOutflow;
    let carriedOverBalance = 0;

    if (dateFilterType !== "all") {
      const now = new Date();
      const todayStr = toLocalDateStr(now);
      const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const currentYear = now.getFullYear();

      baseTransactions.forEach((tx) => {
        const txDate = parseDateObj(tx.date);
        if (!txDate) return;
        const txLocalStr = toLocalDateStr(txDate);
        let isBeforePeriod = false;
        if (dateFilterType === "today") isBeforePeriod = txLocalStr < todayStr;
        else if (dateFilterType === "month") isBeforePeriod = txLocalStr.slice(0, 7) < currentMonthStr;
        else if (dateFilterType === "year") isBeforePeriod = txDate.getFullYear() < currentYear;
        else if (dateFilterType === "custom" && startDate) isBeforePeriod = txLocalStr < startDate;

        if (isBeforePeriod) {
          const amt = Number(tx.amount) || 0;
          carriedOverBalance += tx.type === "inflow" ? amt : -amt;
        }
      });
    }

    return {
      totalInflow,
      totalOutflow,
      periodNet,
      carriedOverBalance,
      netBalance: carriedOverBalance + periodNet,
    };
  }, [filteredTransactions, baseTransactions, dateFilterType, startDate]);

  const getCategoryLabel = (cat: TreasuryTransaction["category"]) => {
    switch (cat) {
      case "installment_payment": return "تسديد قسط";
      case "down_payment": return "دفعة مقدمة";
      case "capital_deposit": return "إيداع رأس مال";
      case "inventory_purchase": return "شراء بضاعة ومخزن";
      case "expense": return "مصاريف ونثريات";
      case "withdrawal": return "مسحوبات شخصية/أرباح";
      default: return "حركة مالية";
    }
  };

  const getPeriodsTextForTx = (tx: any) => {
    const periods =
      tx.bookPeriods && tx.bookPeriods.length > 0
        ? tx.bookPeriods
        : tx.bookPeriod
        ? [tx.bookPeriod]
        : ["general"];
    if (periods.includes("general")) return "عام";
    return periods.map((p: string) => (p === "daily" ? "يومي" : p === "weekly" ? "أسبوعي" : "شهري")).join("، ");
  };

  const handleExportXlsx = async () => {
    if (filteredTransactions.length === 0) {
      toast.info("لا توجد حركات لتصديرها.");
      return;
    }

    try {
      setExportingXlsx(true);
      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Aqsatak Treasury";
      workbook.created = new Date();

      const sheet = workbook.addWorksheet("الخزينة والصندوق", {
        views: [{ rightToLeft: true, showGridLines: true }],
      });

      const headers = ["#", "التاريخ والوقت", "النوع", "التصنيف", "الدفتر", "البيان / التفاصيل", "المبلغ (د.ع)"];
      const widths = [8, 22, 12, 22, 16, 44, 20];
      const colCount = headers.length;
      sheet.columns = widths.map((w) => ({ width: w }));

      const bookLabel = isBookMode
        ? selectedPeriods.map((p) => (p === "daily" ? "يومي" : p === "weekly" ? "أسبوعي" : "شهري")).join(" + ")
        : "كافة الدفاتر";
      const filterMeta = `الدفاتر: ${bookLabel} | الفلتر: ${dateFilterType} | تاريخ التصدير: ${new Date().toLocaleDateString("ar-IQ")}`;

      // 1. العنوان الرئيسي
      sheet.mergeCells(1, 1, 1, colCount);
      const titleCell = sheet.getCell(1, 1);
      titleCell.value = "منظومة أقساطك المالية — تقرير كشف حركة الصندوق والتصرفات المالية";
      titleCell.font = { bold: true, size: 14, name: "Tahoma", color: { argb: "FFFFFFFF" } };
      titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
      titleCell.alignment = { vertical: "middle", horizontal: "right" };
      sheet.getRow(1).height = 30;

      // 2. شريط البيانات الوصفية
      sheet.mergeCells(2, 1, 2, colCount);
      const metaCell = sheet.getCell(2, 1);
      metaCell.value = filterMeta;
      metaCell.font = { bold: true, size: 10, name: "Tahoma", color: { argb: "FF334155" } };
      metaCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      metaCell.alignment = { vertical: "middle", horizontal: "right" };
      sheet.getRow(2).height = 22;

      // 3. بطاقات الملخص العلوية
      const kpis: { label: string; value: number; color: string }[] = [
        { label: "إجمالي المقبوضات والداخل", value: summary.totalInflow, color: "FF059669" },
        { label: "إجمالي المصاريف والخارج", value: -Math.abs(summary.totalOutflow), color: "FFDC2626" },
        { label: "صافي السيولة المتوفرة بالصندوق", value: summary.netBalance, color: "FF2563EB" },
      ];
      if (dateFilterType !== "all") {
        kpis.push(
          { label: "الرصيد المُدوَّر (السابق)", value: summary.carriedOverBalance, color: "FF0F172A" },
          { label: "صافي حركة الفترة", value: summary.periodNet, color: summary.periodNet >= 0 ? "FF059669" : "FFDC2626" }
        );
      }

      let rowIdx = 3;
      kpis.forEach((kpi) => {
        sheet.mergeCells(rowIdx, 1, rowIdx, colCount - 1);
        const lbl = sheet.getCell(rowIdx, 1);
        lbl.value = kpi.label;
        lbl.font = { bold: true, size: 11, name: "Tahoma", color: { argb: "FF0F172A" } };
        lbl.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        lbl.alignment = { vertical: "middle", horizontal: "right" };

        const val = sheet.getCell(rowIdx, colCount);
        val.value = kpi.value;
        val.numFmt = "#,##0;-#,##0;0";
        val.font = { bold: true, size: 11, name: "Tahoma", color: { argb: kpi.color } };
        val.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
        val.alignment = { vertical: "middle", horizontal: "left" };
        sheet.getRow(rowIdx).height = 22;
        rowIdx++;
      });

      rowIdx++; // سطر فاصل

      // 4. رأس الجدول وتجميده
      const headerRowIndex = rowIdx;
      const headerRow = sheet.getRow(headerRowIndex);
      headerRow.values = headers;
      headerRow.font = { bold: true, size: 11, name: "Tahoma", color: { argb: "FF0F172A" } };
      headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
      headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      headerRow.height = 26;
      sheet.views = [{ rightToLeft: true, showGridLines: true, state: "frozen", ySplit: headerRowIndex }];
      rowIdx++;

      // 5. صفوف الحركات
      const firstDataRow = rowIdx;
      filteredTransactions.forEach((tx, idx) => {
        const signed = tx.type === "inflow" ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0);
        const r = sheet.getRow(rowIdx);
        r.values = [
          idx + 1,
          formatDateForDisplay(tx.date),
          tx.type === "inflow" ? "داخل" : "خارج",
          getCategoryLabel(tx.category),
          getPeriodsTextForTx(tx),
          tx.description || "حركة سيولة",
          signed,
        ];

        const zebra = idx % 2 === 1 ? "FFF8FAFC" : "FFFFFFFF";
        r.font = { size: 10.5, name: "Tahoma", color: { argb: "FF0F172A" } };
        r.alignment = { vertical: "middle", horizontal: "right", wrapText: true };
        r.height = 22;

        for (let c = 1; c <= colCount; c++) {
          const cell = r.getCell(c);
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebra } };
          if (c === 1 || c === 3) cell.alignment = { vertical: "middle", horizontal: "center" };
          if (c === colCount) {
            cell.numFmt = "#,##0;-#,##0;0";
            cell.alignment = { vertical: "middle", horizontal: "left" };
            cell.font = {
              bold: true,
              size: 10.5,
              name: "Tahoma",
              color: { argb: signed >= 0 ? "FF059669" : "FFDC2626" },
            };
          }
        }
        rowIdx++;
      });
      const lastDataRow = rowIdx - 1;

      // 6. صف المجموع بصيغة SUM
      const totalRowIndex = rowIdx;
      const totalRow = sheet.getRow(totalRowIndex);
      const totalValues: any[] = new Array(colCount).fill("");
      totalValues[5] = "صافي الفترة الظاهرة";
      totalValues[6] = { formula: `SUM(G${firstDataRow}:G${lastDataRow})` };
      totalRow.values = totalValues;
      totalRow.font = { bold: true, size: 11, name: "Tahoma", color: { argb: "FF0F172A" } };
      totalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
      totalRow.height = 25;
      totalRow.getCell(6).alignment = { vertical: "middle", horizontal: "right" };
      totalRow.getCell(7).alignment = { vertical: "middle", horizontal: "left" };
      totalRow.getCell(7).numFmt = "#,##0;-#,##0;0";

      // 7. حدود موحدة
      const separatorRow = headerRowIndex - 1;
      for (let r = 1; r <= totalRowIndex; r++) {
        if (r === separatorRow) continue;
        for (let c = 1; c <= colCount; c++) {
          sheet.getCell(r, c).border = {
            top: { style: "thin", color: { argb: "FFCBD5E1" } },
            bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
            left: { style: "thin", color: { argb: "FFCBD5E1" } },
            right: { style: "thin", color: { argb: "FFCBD5E1" } },
          };
        }
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `treasury-${toLocalDateStr(new Date())}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast.success("تم تصدير كشف الصندوق بتنسيق Excel الموحد بنجاح.");
    } catch (err) {
      console.error("فشل تصدير XLSX:", err);
      toast.error("تعذر تصدير ملف Excel.");
    } finally {
      setExportingXlsx(false);
    }
  };
  const handlePrintShiftReport = (snap?: ShiftSnapshot) => {
    const target = snap || shiftSnapshots[0];
    const reportWindow = window.open("", "_blank", "width=720,height=640");
    if (!reportWindow) {
      toast.error("يرجى السماح بالنوافذ المنبثقة لطباعة التقرير.");
      return;
    }

    const data = target || {
      id: "live",
      closedAt: new Date().toISOString(),
      openingBalance: summary.carriedOverBalance,
      periodInflow: summary.totalInflow,
      periodOutflow: summary.totalOutflow,
      systemClosingBalance: summary.netBalance,
      countedCash: summary.netBalance,
      variance: 0,
      note: "لقطة جرد مباشرة",
    };

    reportWindow.document.write(`
      <html dir="rtl" lang="ar">
        <head>
          <title>تقرير جرد الوردية</title>
          <style>
            body { font-family: sans-serif; padding: 24px; color: #111; }
            h1 { margin-bottom: 4px; font-size: 20px; }
            .meta { color: #555; font-size: 12px; margin-bottom: 18px; }
            table { width: 100%; border-collapse: collapse; margin-top: 12px; }
            th, td { border: 1px solid #ddd; padding: 10px; text-align: right; font-size: 13px; }
            th { background: #f5f5f5; }
            .ltr { direction: ltr; unicode-bidi: embed; font-family: monospace; }
          </style>
        </head>
        <body>
          <h1>تقرير جرد الوردية وتسليم العهدة</h1>
          <div class="meta">تاريخ التقرير: <span class="ltr">${formatDateForDisplay(data.closedAt)}</span></div>
          <table>
            <tr><th>الرصيد المُدوَّر (الافتتاحي)</th><td class="ltr">${data.openingBalance.toLocaleString("en-US")} د.ع</td></tr>
            <tr><th>مقبوضات الفترة</th><td class="ltr">+${data.periodInflow.toLocaleString("en-US")} د.ع</td></tr>
            <tr><th>مصروفات الفترة</th><td class="ltr">-${data.periodOutflow.toLocaleString("en-US")} د.ع</td></tr>
            <tr><th>الرصيد الدفتري الختامي</th><td class="ltr">${data.systemClosingBalance.toLocaleString("en-US")} د.ع</td></tr>
            <tr><th>النقد المعدود فعلياً</th><td class="ltr">${data.countedCash.toLocaleString("en-US")} د.ع</td></tr>
            <tr><th>الفرق</th><td class="ltr">${data.variance.toLocaleString("en-US")} د.ع</td></tr>
            <tr><th>ملاحظة</th><td>${data.note || "—"}</td></tr>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    reportWindow.document.close();
  };

  const handleOpenModal = (type: "inflow" | "outflow") => {
    setModalType(type);
    setForm({ amount: "", category: type === "inflow" ? "capital_deposit" : "expense", description: "", bookPeriods: ["general"] });
    setIsModalOpen(true);
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const ownerUid = getOwnerUid();
    if (!ownerUid || !form.amount || Number(form.amount) <= 0) {
      toast.error("يرجى إدخال مبلغ صحيح.");
      return;
    }

    try {
      setSubmitting(true);
      await addTreasuryTransaction({
        userId: ownerUid,
        type: modalType,
        category: form.category,
        amount: Number(form.amount),
        description: form.description.trim() || (modalType === "inflow" ? "إيداع رأس مال/سيولة" : "مصروفات تشغيلية"),
        date: new Date().toISOString(),
        ...(form.bookPeriods.length > 0 ? { bookPeriods: form.bookPeriods, bookPeriod: form.bookPeriods[0] } : {}),
      } as any);

      toast.success("تم تسجيل الحركة في الخزينة بنجاح!");
      setIsModalOpen(false);
      await fetchData();
    } catch {
      toast.error("حدث خطأ أثناء معالجة العملية.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearTreasuryBalance = async () => {
    const confirmClear = window.confirm(
      "تنبيه: هل أنت متأكد من تصفير رصيد الخزينة والصندوق والبدء بصندوق جديد من الآن؟\n\n(لن يتم مسح أي حركة أو بضاعة بالمخزن)."
    );
    if (!confirmClear) return;
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;
    const nowIso = new Date().toISOString();
    localStorage.setItem(`treasury_last_reset_${ownerUid}`, nowIso);
    setLastResetDate(nowIso);
    setShowArchivedBeforeReset(false);
    toast.success("تم تصفير الصندوق بنجاح.");
  };

  const handleUndoReset = () => {
    const ownerUid = getOwnerUid();
    if (ownerUid) {
      localStorage.removeItem(`treasury_last_reset_${ownerUid}`);
      setLastResetDate(null);
      setShowArchivedBeforeReset(false);
      toast.info("تم إلغاء تصفير الصندوق واسترجاع السجل الكامل.");
    }
  };

  const handleOpenShiftModal = () => {
    setCountedCash(summary.netBalance);
    setShiftNote("");
    setStartNewShift(false);
    setIsShiftModalOpen(true);
  };

  const handleSaveShiftSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const counted = Number(countedCash) || 0;
    const systemClosing = summary.netBalance;
    const nowIso = new Date().toISOString();

    const snap: ShiftSnapshot = {
      id: `shift_${Date.now()}`,
      closedAt: nowIso,
      openingBalance: summary.carriedOverBalance,
      periodInflow: summary.totalInflow,
      periodOutflow: summary.totalOutflow,
      systemClosingBalance: systemClosing,
      countedCash: counted,
      variance: counted - systemClosing,
      note: shiftNote.trim() || undefined,
    };

    const updated = [snap, ...shiftSnapshots].slice(0, 20);
    setShiftSnapshots(updated);
    localStorage.setItem(`treasury_shift_snapshots_${ownerUid}`, JSON.stringify(updated));

    if (startNewShift) {
      localStorage.setItem(`treasury_last_reset_${ownerUid}`, nowIso);
      setLastResetDate(nowIso);
      setShowArchivedBeforeReset(false);
    }

    setIsShiftModalOpen(false);
    toast.success("تم حفظ جرد الوردية بنجاح.");
  };

  const handleDeleteTx = async (tx: TreasuryTransaction) => {
    if (tx.id?.startsWith("pay_") || tx.id?.startsWith("down_") || tx.id?.startsWith("cost_")) {
      toast.error("لا يمكن حذف الحركات التلقائية من الخزينة.");
      return;
    }
    try {
      await deleteTreasuryTransaction(tx.id!);
      toast.success("تم حذف الحركة المالية بنجاح.");
      await fetchData();
    } catch {
      toast.error("تعذر حذف الحركة.");
    }
  };

  if (loading) {
    return (
      <div className="h-[80vh] flex flex-col items-center justify-center gap-3 text-primary">
        <Loader2 className="w-10 h-10 animate-spin" />
        <span className="text-xs font-black text-muted-foreground">جاري جلب بيانات الخزينة ...</span>
      </div>
    );
  }

  const isNegative = summary.netBalance < 0;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12 font-sans dir-rtl text-right">
      {/* 1. الترويسة */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card/85 backdrop-blur-xl p-5 md:p-6 rounded-3xl border border-border shadow-sm">
        <div>
          <h1 className="text-xl md:text-3xl font-black text-foreground flex items-center gap-2.5">
            <Vault className="w-7 h-7 text-primary" />
            <span>خزينة الأموال والصندوق</span>
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground mt-1 font-bold">
            إدارة السيولة النقدية، الرصيد المُدوَّر، فصل الدفاتر، وجرد الورديات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button onClick={() => handleOpenModal("inflow")} className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-2xl font-black text-xs md:text-sm cursor-pointer">
            <PlusCircle className="w-4 h-4" />
            <span>إيداع (+)</span>
          </button>

          <button onClick={() => handleOpenModal("outflow")} className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 bg-red-600 hover:bg-red-700 text-white px-4 py-2.5 rounded-2xl font-black text-xs md:text-sm cursor-pointer">
            <MinusCircle className="w-4 h-4" />
            <span>مصروف (-)</span>
          </button>

          <button onClick={handleOpenShiftModal} className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2.5 rounded-2xl font-black text-xs md:text-sm cursor-pointer">
            <ClipboardCheck className="w-4 h-4" />
            <span>جرد وردية</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsBookMode(!isBookMode);
              if (isBookMode) setSelectedPeriods(["monthly", "weekly", "daily"]);
            }}
            className={`px-3.5 py-2.5 rounded-2xl text-xs font-black border flex items-center gap-1.5 cursor-pointer ${
              isBookMode ? "bg-primary/10 text-primary border-primary/30" : "bg-secondary/80 text-foreground border-border"
            }`}
          >
            <Layers className="w-4 h-4 text-primary" />
            <span>{isBookMode ? "إلغاء الفصل" : "فصل الدفاتر"}</span>
          </button>

          <button onClick={handleClearTreasuryBalance} className="px-3.5 py-2.5 rounded-2xl bg-red-700 hover:bg-red-800 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer">
            <RotateCcw className="w-4 h-4" />
            <span>تصفير</span>
          </button>
        </div>
      </div>

      {/* شريط فصل الدفاتر */}
      <AnimatePresence>
        {isBookMode && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="bg-card/90 border border-border p-3.5 md:px-5 rounded-3xl flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs font-black text-muted-foreground">حدد أنواع العقود المراد فصل سيولتها:</span>
              <div className="flex items-center gap-1.5 flex-wrap bg-secondary/50 p-1.5 rounded-2xl">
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
                      className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer ${
                        isSelected ? "bg-theme-gradient text-white" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{periodItem.label}</span>
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* تنبيه التصفير + سجل الجرد */}
      {(lastResetDate || shiftSnapshots.length > 0) && (
        <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs md:text-sm">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold">
            <History className="w-5 h-5 shrink-0" />
            <span>
              {lastResetDate ? (
                <>بداية صندوق/وردية من: <strong className="font-mono">{formatDateForDisplay(lastResetDate)}</strong></>
              ) : (
                <>سجل الجرد يحتوي على {shiftSnapshots.length} وردية.</>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {shiftSnapshots.length > 0 && (
              <>
                <button onClick={() => setShowSnapshots((v) => !v)} className="px-3 py-1.5 bg-card border border-border rounded-xl font-black text-xs cursor-pointer">
                  {showSnapshots ? "إخفاء الجرد" : `سجل الجرد (${shiftSnapshots.length})`}
                </button>
                <button onClick={() => handlePrintShiftReport()} className="px-3 py-1.5 bg-card border border-border rounded-xl font-black text-xs inline-flex items-center gap-1 cursor-pointer">
                  <Printer className="w-3.5 h-3.5 text-amber-600" />
                  <span>طباعة آخر جرد</span>
                </button>
              </>
            )}
            {lastResetDate && (
              <>
                <button onClick={() => setShowArchivedBeforeReset(!showArchivedBeforeReset)} className="px-3 py-1.5 bg-amber-500/20 rounded-xl font-black text-xs cursor-pointer">
                  {showArchivedBeforeReset ? "إخفاء القديم" : "عرض القديم"}
                </button>
                <button onClick={handleUndoReset} className="px-3 py-1.5 bg-card border border-border rounded-xl font-black text-xs cursor-pointer">
                  إلغاء التصفير
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {showSnapshots && shiftSnapshots.length > 0 && (
        <div className="bg-card border border-border rounded-3xl p-4 md:p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          {shiftSnapshots.map((snap) => (
            <div key={snap.id} className="p-3.5 rounded-2xl bg-secondary/40 border border-border/70 text-xs space-y-1.5">
              <div className="flex justify-between items-center font-bold">
                <span className="font-mono text-muted-foreground">{formatDateForDisplay(snap.closedAt)}</span>
                <div className="flex items-center gap-2">
                  <span className={snap.variance === 0 ? "text-emerald-600" : "text-rose-600"}>
                    {snap.variance === 0 ? "مطابق" : `فرق: ${snap.variance.toLocaleString("en-US")}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => handlePrintShiftReport(snap)}
                    className="p-1 rounded-lg bg-card border border-border hover:bg-secondary cursor-pointer"
                    title="طباعة هذا الجرد"
                  >
                    <Printer className="w-3.5 h-3.5 text-primary" />
                  </button>
                </div>
              </div>
              <p className="font-bold">
                الختامي: <MoneyText value={snap.systemClosingBalance} className="text-primary" /> | المعدود: <MoneyText value={snap.countedCash} />
              </p>
              {snap.note && <p className="text-muted-foreground truncate">{snap.note}</p>}
            </div>
          ))}
        </div>
      )}

      {/* 2. البطاقات المالية الثلاث */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-5">
        <div className={`p-5 md:p-6 rounded-3xl border shadow-sm flex items-center justify-between ${isNegative ? "bg-red-600 text-white border-red-500" : "bg-card/90 border-border"}`}>
          <div>
            <p className={`text-xs font-bold mb-1 ${isNegative ? "text-red-100" : "text-muted-foreground"}`}>صافي السيولة النقدية بالصندوق</p>
            <p className={`text-2xl md:text-3xl font-black ${isNegative ? "text-white" : "text-primary"}`}>
              <MoneyText value={summary.netBalance} />
            </p>
            {dateFilterType !== "all" && (
              <div className={`mt-2 pt-2 border-t text-[11px] font-bold flex flex-wrap gap-2 ${isNegative ? "border-white/20 text-red-100" : "border-border/60 text-muted-foreground"}`}>
                <span>المُدوَّر: <MoneyText value={summary.carriedOverBalance} /></span>
                <span>|</span>
                <span>الفترة: <MoneyText value={summary.periodNet} prefix={summary.periodNet > 0 ? "+" : ""} /></span>
              </div>
            )}
          </div>
          <div className={`p-4 rounded-2xl border ${isNegative ? "bg-white/20 border-white/30" : "bg-primary/10 text-primary border-primary/20"}`}>
            <Vault className="w-7 h-7" />
          </div>
        </div>

        <div className="bg-card/90 border border-border p-5 md:p-6 rounded-3xl shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-muted-foreground mb-1">إجمالي المقبوضات والداخل</p>
            <p className="text-2xl md:text-3xl font-black text-emerald-600 dark:text-emerald-400">
              <MoneyText value={summary.totalInflow} prefix="+" />
            </p>
            <p className="text-[11px] text-muted-foreground mt-1 font-bold">أقساط + مقدمات + إيداعات</p>
          </div>
          <div className="p-4 bg-emerald-500/10 text-emerald-600 rounded-2xl border border-emerald-500/20">
            <TrendingUp className="w-7 h-7" />
          </div>
        </div>

        <div className="bg-card/90 border border-border p-5 md:p-6 rounded-3xl shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-muted-foreground mb-1">إجمالي الخروج والمصاريف</p>
            <p className="text-2xl md:text-3xl font-black text-red-600 dark:text-red-400">
              <MoneyText value={summary.totalOutflow} prefix="-" />
            </p>
            <p className="text-[11px] text-muted-foreground mt-1 font-bold">تجهيز سلع + نثريات + مسحوبات</p>
          </div>
          <div className="p-4 bg-red-500/10 text-red-600 rounded-2xl border border-red-500/20">
            <TrendingDown className="w-7 h-7" />
          </div>
        </div>
      </div>

      {/* 3. التصفية والبحث */}
      <div className="bg-card/90 border border-border p-4 md:p-5 rounded-3xl shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="relative w-full md:w-80">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="ابحث في سجل كشف الخزينة والمصاريف..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pr-10 pl-4 py-2.5 rounded-2xl border border-border bg-background text-xs md:text-sm font-bold outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-secondary/40 p-1.5 rounded-2xl border border-border w-full md:w-auto overflow-x-auto">
            {(
              [
                { id: "all", label: `الكل (${filteredTransactions.length})` },
                { id: "today", label: "اليوم" },
                { id: "month", label: "هذا الشهر" },
                { id: "year", label: "هذه السنة" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                onClick={() => handleSelectDateFilter(btn.id)}
                className={`px-3.5 py-1.5 text-xs font-black rounded-xl shrink-0 cursor-pointer ${
                  dateFilterType === btn.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {btn.label}
              </button>
            ))}
            <button
              onClick={() => handleSelectDateFilter("custom")}
              className={`px-3.5 py-1.5 text-xs font-black rounded-xl shrink-0 flex items-center gap-1.5 cursor-pointer ${
                dateFilterType === "custom" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>مخصص</span>
            </button>
          </div>
        </div>

        {dateFilterType === "custom" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-border text-xs">
            <div className="relative">
              <label className="block font-bold text-muted-foreground mb-1">من تاريخ:</label>
              <button
                type="button"
                onClick={() => { setShowStartPicker(!showStartPicker); setStartStep("months"); setShowEndPicker(false); }}
                className="w-full p-3 rounded-2xl border border-border bg-background font-bold flex items-center justify-between cursor-pointer"
              >
                <span className="font-mono">{startDate || "اختر بداية الفترة..."}</span>
                <Calendar className="w-4 h-4 text-primary" />
              </button>
              <AnimatePresence>
                {showStartPicker && (
                  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} className="absolute z-[10002] bottom-full mb-2 w-72 right-0 bg-card border border-border rounded-3xl p-4 shadow-2xl space-y-3">
                    <div className="flex items-center justify-between border-b border-border/50 pb-2">
                      <button type="button" onClick={() => setStartYear((y) => y - 1)} className="p-1.5 rounded-xl bg-secondary cursor-pointer"><ChevronRight className="w-3.5 h-3.5" /></button>
                      <span className="font-mono font-bold text-xs text-primary">{startYear}</span>
                      <button type="button" onClick={() => setStartYear((y) => y + 1)} className="p-1.5 rounded-xl bg-secondary cursor-pointer"><ChevronLeft className="w-3.5 h-3.5" /></button>
                    </div>
                    {startStep === "days" ? (
                      <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto">
                        {daysInStartMonth.map((dayNum) => {
                          const dStr = `${startYear}-${startMonthObj?.num || "01"}-${dayNum}`;
                          return (
                            <button key={dayNum} type="button" onClick={() => { setStartDate(dStr); setShowStartPicker(false); }} className={`p-1.5 rounded-xl text-xs font-mono font-bold cursor-pointer ${startDate === dStr ? "bg-primary text-primary-foreground" : "bg-secondary/60"}`}>{dayNum}</button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {monthsList.map((m) => (
                          <button key={m.num} type="button" onClick={() => { setStartMonthObj(m); setStartStep("days"); setStartDate(`${startYear}-${m.num}`); }} className="p-2 rounded-xl text-xs font-bold bg-secondary/60 cursor-pointer">{m.name}</button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="relative">
              <label className="block font-bold text-muted-foreground mb-1">إلى تاريخ:</label>
              <button
                type="button"
                onClick={() => { setShowEndPicker(!showEndPicker); setEndStep("months"); setShowStartPicker(false); }}
                className="w-full p-3 rounded-2xl border border-border bg-background font-bold flex items-center justify-between cursor-pointer"
              >
                <span className="font-mono">{endDate || "اختر نهاية الفترة..."}</span>
                <Calendar className="w-4 h-4 text-primary" />
              </button>
              <AnimatePresence>
                {showEndPicker && (
                  <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} className="absolute z-[10002] bottom-full mb-2 w-72 left-0 bg-card border border-border rounded-3xl p-4 shadow-2xl space-y-3">
                    <div className="flex items-center justify-between border-b border-border/50 pb-2">
                      <button type="button" onClick={() => setEndYear((y) => y - 1)} className="p-1.5 rounded-xl bg-secondary cursor-pointer"><ChevronRight className="w-3.5 h-3.5" /></button>
                      <span className="font-mono font-bold text-xs text-primary">{endYear}</span>
                      <button type="button" onClick={() => setEndYear((y) => y + 1)} className="p-1.5 rounded-xl bg-secondary cursor-pointer"><ChevronLeft className="w-3.5 h-3.5" /></button>
                    </div>
                    {endStep === "days" ? (
                      <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto">
                        {daysInEndMonth.map((dayNum) => {
                          const dStr = `${endYear}-${endMonthObj?.num || "01"}-${dayNum}`;
                          return (
                            <button key={dayNum} type="button" onClick={() => { setEndDate(dStr); setShowEndPicker(false); }} className={`p-1.5 rounded-xl text-xs font-mono font-bold cursor-pointer ${endDate === dStr ? "bg-primary text-primary-foreground" : "bg-secondary/60"}`}>{dayNum}</button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {monthsList.map((m) => (
                          <button key={m.num} type="button" onClick={() => { setEndMonthObj(m); setEndStep("days"); setEndDate(`${endYear}-${m.num}`); }} className="p-2 rounded-xl text-xs font-bold bg-secondary/60 cursor-pointer">{m.name}</button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>

      {/* 4. كشف حركة الصندوق */}
      <div className="bg-card/90 border border-border rounded-3xl overflow-hidden shadow-sm">
        <div className="p-4 md:p-5 border-b border-border bg-secondary/30 flex items-center justify-between gap-2">
          <h2 className="font-black text-sm md:text-base flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-primary" />
            <span>كشف حركة الصندوق والتصرفات المالية</span>
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingXlsx}
              onClick={handleExportXlsx}
              className="px-3 py-1 rounded-full bg-card hover:bg-secondary text-foreground text-xs font-black border border-border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {exportingXlsx ? <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> : <Download className="w-3.5 h-3.5 text-primary" />}
              <span>تصدير Excel</span>
            </button>
            <span className="text-xs font-black bg-primary/10 text-primary px-3 py-1 rounded-full border border-primary/20">
              {filteredTransactions.length} سجل
            </span>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-xs md:text-sm font-bold">
            لا توجد حركات نقدية مسجلة في هذا النطاق الزمني المحدد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs md:text-sm">
              <thead className="bg-secondary/40 text-muted-foreground border-b border-border text-xs">
                <tr>
                  <th className="p-3.5 font-black">التاريخ والوقت</th>
                  <th className="p-3.5 font-black">التصنيف والدفتر</th>
                  <th className="p-3.5 font-black">البيان / التفاصيل</th>
                  <th className="p-3.5 font-black">المبلغ</th>
                  <th className="p-3.5 font-black text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredTransactions.map((tx, idx) => {
                  const txPeriods = tx.bookPeriods && tx.bookPeriods.length > 0 ? tx.bookPeriods : tx.bookPeriod ? [tx.bookPeriod] : ["general"];
                  const isAutoTx = tx.id?.startsWith("pay_") || tx.id?.startsWith("down_") || tx.id?.startsWith("cost_");
                  return (
                    <tr key={tx.id || idx} className="hover:bg-secondary/20 transition-colors">
                      <td className="p-3.5 text-muted-foreground font-mono font-bold text-xs">{formatDateForDisplay(tx.date)}</td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2.5 py-1 rounded-full text-[11px] font-black border ${tx.type === "inflow" ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" : "bg-secondary text-foreground border-border"}`}>
                            {getCategoryLabel(tx.category)}
                          </span>
                          {!txPeriods.includes("general") &&
                            txPeriods.map((p) => (
                              <span key={p} className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-primary/10 text-primary border border-primary/20">
                                {p === "daily" ? "يومي" : p === "weekly" ? "أسبوعي" : "شهري"}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="p-3.5 font-black text-foreground max-w-[280px] truncate">{tx.description}</td>
                      <td className="p-3.5 font-black text-sm">
                        <MoneyText value={tx.amount} prefix={tx.type === "inflow" ? "+" : "-"} className={tx.type === "inflow" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"} />
                      </td>
                      <td className="p-3.5 text-center">
                        {!isAutoTx ? (
                          <button onClick={() => handleDeleteTx(tx)} className="w-8 h-8 mx-auto rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center cursor-pointer">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground font-bold italic">آلي من العقود</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. نافذة جرد الوردية */}
      {isShiftModalOpen && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-3 md:p-4 backdrop-blur-md">
          <div className="bg-card rounded-3xl w-full max-w-md p-5 md:p-6 shadow-2xl border border-border space-y-4">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <h2 className="text-base md:text-lg font-black text-amber-600 flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5" />
                <span>جرد الوردية وتسليم العهدة</span>
              </h2>
              <button onClick={() => setIsShiftModalOpen(false)} className="p-1.5 hover:bg-secondary rounded-xl cursor-pointer">
                <X className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>

            <form onSubmit={handleSaveShiftSnapshot} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-secondary/50 border border-border space-y-1.5 font-bold">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">المُدوَّر:</span>
                  <MoneyText value={summary.carriedOverBalance} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">مقبوضات الفترة:</span>
                  <MoneyText value={summary.totalInflow} prefix="+" className="text-emerald-600" />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">مصروفات الفترة:</span>
                  <MoneyText value={summary.totalOutflow} prefix="-" className="text-red-600" />
                </div>
                <div className="flex justify-between pt-1.5 border-t border-border text-sm font-black">
                  <span>الرصيد الدفتري:</span>
                  <MoneyText value={summary.netBalance} className="text-primary" />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-muted-foreground">النقد المعدود فعلياً (د.ع)</label>
                <input
                  type="text"
                  required
                  value={formatInputDisplay(countedCash)}
                  onChange={(e) => setCountedCash(parseFormattedNumber(e.target.value))}
                  className="w-full p-3 rounded-2xl border border-border bg-background text-sm font-black font-mono dir-ltr text-right"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-muted-foreground">ملاحظة (اختياري)</label>
                <input
                  type="text"
                  placeholder="مثال: جرد نهاية الوردية..."
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  className="w-full p-3 rounded-2xl border border-border bg-background text-xs font-bold"
                />
              </div>

              <label className="flex items-center gap-2 font-bold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={startNewShift}
                  onChange={(e) => setStartNewShift(e.target.checked)}
                  className="rounded accent-amber-600 w-4 h-4"
                />
                <span>بدء احتساب وردية جديدة من الآن</span>
              </label>

              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setIsShiftModalOpen(false)} className="flex-1 py-3 rounded-2xl border border-border font-bold cursor-pointer">إلغاء</button>
                <button
                  type="button"
                  onClick={() =>
                    handlePrintShiftReport({
                      id: "preview",
                      closedAt: new Date().toISOString(),
                      openingBalance: summary.carriedOverBalance,
                      periodInflow: summary.totalInflow,
                      periodOutflow: summary.totalOutflow,
                      systemClosingBalance: summary.netBalance,
                      countedCash: Number(countedCash) || 0,
                      variance: (Number(countedCash) || 0) - summary.netBalance,
                      note: shiftNote.trim() || undefined,
                    })
                  }
                  className="px-4 py-3 rounded-2xl border border-amber-500/40 text-amber-700 dark:text-amber-300 font-black inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة</span>
                </button>
                <button type="submit" className="flex-1 py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-black cursor-pointer">حفظ الجرد</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. نافذة إضافة حركة */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-3 md:p-4 backdrop-blur-md">
          <div className="bg-card rounded-3xl w-full max-w-md p-5 md:p-6 shadow-2xl border border-border max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4 border-b border-border pb-3.5">
              <h2 className={`text-base md:text-lg font-black flex items-center gap-2 ${modalType === "inflow" ? "text-emerald-600" : "text-red-600"}`}>
                {modalType === "inflow" ? <PlusCircle className="w-5 h-5" /> : <MinusCircle className="w-5 h-5" />}
                <span>{modalType === "inflow" ? "إيداع سيولة / رأس مال" : "تسجيل مصروف / سحب"}</span>
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="p-1.5 hover:bg-secondary rounded-xl cursor-pointer">
                <X className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>

            <form onSubmit={handleSaveTransaction} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">تصنيف الحركة</label>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as any })} className="w-full p-3 rounded-2xl border border-border bg-background text-xs md:text-sm font-bold cursor-pointer">
                  {modalType === "inflow" ? (
                    <>
                      <option value="capital_deposit">إيداع رأس مال للشركة</option>
                      <option value="expense">سيولة إضافية للصندوق</option>
                    </>
                  ) : (
                    <>
                      <option value="expense">مصاريف ونثريات تشغيلية</option>
                      <option value="inventory_purchase">شراء بضاعة ومواد للمخزن</option>
                      <option value="withdrawal">مسحوبات شخصية / توزيع أرباح</option>
                    </>
                  )}
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-black text-muted-foreground flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-primary" />
                  <span>تخصيص لدفتر أو عدة دفاتر:</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-secondary/50 p-1.5 rounded-2xl border border-border/60">
                  {[
                    { id: "general", label: "عامة (كافة الدفاتر)", icon: Layers },
                    { id: "daily", label: "الدفتر اليومي", icon: Sun },
                    { id: "weekly", label: "الدفتر الأسبوعي", icon: CalendarRange },
                    { id: "monthly", label: "الدفتر الشهري", icon: CalendarDays },
                  ].map((periodItem) => {
                    const Icon = periodItem.icon;
                    const isSelected = periodItem.id === "general" ? form.bookPeriods.includes("general") : form.bookPeriods.includes(periodItem.id) && !form.bookPeriods.includes("general");
                    return (
                      <button key={periodItem.id} type="button" onClick={() => toggleFormBookPeriod(periodItem.id)} className={`px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-between gap-2 cursor-pointer ${isSelected ? "bg-theme-gradient text-white" : "text-muted-foreground hover:text-foreground"}`}>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{periodItem.label}</span>
                        </div>
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-bold text-muted-foreground">المبلغ (د.ع)</label>
                  {form.amount !== "" && <span className={`text-[10px] font-black ${modalType === "inflow" ? "text-emerald-500" : "text-red-500"}`}>{formatArabicCurrency(form.amount)}</span>}
                </div>
                <input type="text" required placeholder="أدخل قيمة المبلغ..." value={formatInputDisplay(form.amount)} onChange={(e) => setForm({ ...form, amount: parseFormattedNumber(e.target.value) })} className="w-full p-3 rounded-2xl border border-border bg-background text-sm font-black font-mono dir-ltr text-right" />
                <div className="flex gap-1 pt-0.5 dir-ltr justify-end">
                  <button type="button" onClick={() => addAmount(form.amount, (v) => setForm((p) => ({ ...p, amount: v })), 1000, true)} className="px-2 py-0.5 bg-secondary border border-border rounded-lg text-[10px] font-black cursor-pointer">+000</button>
                  <button type="button" onClick={() => addAmount(form.amount, (v) => setForm((p) => ({ ...p, amount: v })), 100000, false)} className="px-2 py-0.5 bg-secondary border border-border rounded-lg text-[10px] font-black cursor-pointer">+100 ألف</button>
                  <button type="button" onClick={() => addAmount(form.amount, (v) => setForm((p) => ({ ...p, amount: v })), 1000000, true)} className="px-2 py-0.5 bg-secondary border border-border rounded-lg text-[10px] font-black cursor-pointer">+000000</button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">البيان / ملاحظة الحركة</label>
                <input type="text" placeholder="مثال: إيجار المحل، أو شراء بضاعة..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full p-3 rounded-2xl border border-border bg-background text-xs md:text-sm font-bold" />
              </div>

              <div className="pt-2 flex gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 py-3 text-xs md:text-sm font-bold rounded-2xl border border-border cursor-pointer">إلغاء</button>
                <button type="submit" disabled={submitting || !form.amount} className={`flex-1 py-3 text-xs md:text-sm rounded-2xl text-white font-black flex items-center justify-center gap-2 cursor-pointer ${modalType === "inflow" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"}`}>
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>تأكيد الحفظ</span>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
