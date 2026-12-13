"use client";

import { useEffect, useState, useMemo } from "react";
import { useAuth } from "../../components/AuthProvider";
import { addDebt, getUserDebts, deleteDebt, DebtData } from "../../services/firestore";
import { db } from "../../services/firebase";
import { doc, updateDoc } from "firebase/firestore";
import { 
  Plus, Search, Trash2, X, Loader2, Wallet, Phone, 
  CheckCircle2, Sparkles, Calendar, Clock, ToggleLeft, ToggleRight, 
  ChevronRight, ChevronLeft, Pencil, Banknote, History
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { useTheme } from "next-themes";

// 🗣️ دالة تفقيط وتسهيل قراءة المبالغ المالية بالعربية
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

// 🔢 تحويل النص المنسق بالفواصل إلى رقم صافي
const parseFormattedNumber = (val: string): number | "" => {
  const clean = val.replace(/,/g, "").trim();
  if (clean === "" || isNaN(Number(clean))) return "";
  return Number(clean);
};

// 🏷️ تنسيق العرض للمستخدم بالفواصل
const formatInputDisplay = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val))) return "";
  return val.toLocaleString("en-US");
};

// 📅 تاريخ اليوم بصيغة YYYY-MM-DD
const getTodayIsoDate = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

// دالة تنسيق التاريخ للعرض
const formatDateForDisplay = (dateVal: any): string => {
  if (!dateVal) return "";
  try {
    if (typeof dateVal === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateVal.trim())) {
      const [y, m, d] = dateVal.trim().split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString("ar-IQ", {
        year: "numeric",
        month: "numeric",
        day: "numeric",
      });
    }
    let parsed: Date | null = null;
    if (typeof dateVal === "object" && typeof dateVal.toDate === "function") {
      parsed = dateVal.toDate();
    } else if (typeof dateVal === "object" && dateVal.seconds) {
      parsed = new Date(dateVal.seconds * 1000);
    } else {
      parsed = new Date(dateVal);
    }
    if (parsed && !isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("ar-IQ", { year: "numeric", month: "numeric", day: "numeric" });
    }
  } catch (e) {}
  return String(dateVal);
};

// 🧮 استخراج أرقام الدين (الأصلي، المسدد، المتبقي) بتوافق تام مع السجلات القديمة والجديدة
const getDebtBreakdown = (debt: any) => {
  const originalAmount = Number(debt.originalAmount ?? debt.amount) || 0;
  const paidAmount =
    debt.paidAmount !== undefined && debt.paidAmount !== null
      ? Math.max(0, Number(debt.paidAmount) || 0)
      : debt.isPaid
      ? originalAmount
      : 0;
  const remainingAmount = Math.max(0, originalAmount - paidAmount);
  const isFullyPaid = remainingAmount === 0 && originalAmount > 0 ? true : Boolean(debt.isPaid && remainingAmount === 0);
  const isPartiallyPaid = !isFullyPaid && paidAmount > 0;

  return {
    originalAmount,
    paidAmount,
    remainingAmount,
    isFullyPaid,
    isPartiallyPaid,
  };
};

interface PaymentEntry {
  amount: number;
  date: string;
  note?: string;
}

export default function DebtsPage() {
  const { user } = useAuth();
  const { theme } = useTheme();

  const [debts, setDebts] = useState<DebtData[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "unpaid" | "partial" | "paid">("all");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // 📅 حالات تاريخ السداد لإضافة دين جديد
  const [hasDueDate, setHasDueDate] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonthObj, setSelectedMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`
  });
  const [datePickerStep, setDatePickerStep] = useState<"months" | "days">("months");

  const [formData, setFormData] = useState({
    customerName: "",
    phoneNumber: "",
    amount: "" as number | "",
    reason: "",
    dueDate: "",
  });

  // 💵 حالات نافذة تسديد دفعة (كلي أو جزئي + تاريخ التسديد)
  const [payingDebt, setPayingDebt] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState<number | "">("");
  const [payDate, setPayDate] = useState<string>(getTodayIsoDate());
  const [payNote, setPayNote] = useState<string>("");
  const [isPayingSaving, setIsPayingSaving] = useState(false);
  const [showPayDatePicker, setShowPayDatePicker] = useState(false);
  const [payYear, setPayYear] = useState(new Date().getFullYear());
  const [payMonthObj, setPayMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`
  });
  const [payDateStep, setPayDateStep] = useState<"months" | "days">("months");

  // ✏️ حالات نافذة تعديل كارت الزبون بالكامل
  const [editingDebt, setEditingDebt] = useState<any | null>(null);
  const [isEditSaving, setIsEditSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    customerName: "",
    phoneNumber: "",
    originalAmount: "" as number | "",
    paidAmount: "" as number | "",
    remainingAmount: "" as number | "",
    reason: "",
    hasDueDate: false,
    dueDate: "",
    hasPaidDate: false,
    lastPaidDate: "",
  });
  const [showEditDuePicker, setShowEditDuePicker] = useState(false);
  const [editDueYear, setEditDueYear] = useState(new Date().getFullYear());
  const [editDueMonthObj, setEditDueMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`
  });
  const [editDueStep, setEditDueStep] = useState<"months" | "days">("months");

  const [showEditPaidPicker, setShowEditPaidPicker] = useState(false);
  const [editPaidYear, setEditPaidYear] = useState(new Date().getFullYear());
  const [editPaidMonthObj, setEditPaidMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`
  });
  const [editPaidStep, setEditPaidStep] = useState<"months" | "days">("months");

  // ➕ إضافة أصفار أو مبالغ سريعة للمدخلات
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

  const getDaysForMonth = (year: number, monthNum?: string) => {
    if (!monthNum) return [];
    const monthIndex = parseInt(monthNum, 10) - 1;
    const count = new Date(year, monthIndex + 1, 0).getDate();
    const daysArr = [];
    for (let i = 1; i <= count; i++) {
      daysArr.push(String(i).padStart(2, "0"));
    }
    return daysArr;
  };

  const daysInSelectedMonth = useMemo(() => getDaysForMonth(selectedYear, selectedMonthObj?.num), [selectedYear, selectedMonthObj]);
  const daysInPayMonth = useMemo(() => getDaysForMonth(payYear, payMonthObj?.num), [payYear, payMonthObj]);
  const daysInEditDueMonth = useMemo(() => getDaysForMonth(editDueYear, editDueMonthObj?.num), [editDueYear, editDueMonthObj]);
  const daysInEditPaidMonth = useMemo(() => getDaysForMonth(editPaidYear, editPaidMonthObj?.num), [editPaidYear, editPaidMonthObj]);

  const fetchDebts = async () => {
    if (user?.uid) {
      try {
        const data = await getUserDebts(user.uid);
        setDebts(data || []);
      } catch (error) {
        console.error("خطأ في جلب الديون:", error);
        toast.error("حدث خطأ أثناء تحميل سجل الديون.");
      }
    }
  };

  useEffect(() => {
    fetchDebts();
  }, [user]);

  // ➕ إضافة دين جديد
  const handleAddDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !formData.customerName || !formData.amount) {
      toast.error("يرجى كتابة اسم العميل والمبلغ المطلوب.");
      return;
    }

    try {
      setIsSaving(true);
      const totalAmt = Number(formData.amount);
      await addDebt({
        userId: user.uid,
        customerName: formData.customerName,
        phoneNumber: formData.phoneNumber,
        amount: totalAmt,
        originalAmount: totalAmt,
        paidAmount: 0,
        remainingAmount: totalAmt,
        reason: formData.reason || "دين عام",
        isPaid: false,
        createdAt: new Date().toISOString(),
        dueDate: hasDueDate && formData.dueDate ? formData.dueDate : null,
        lastPaidDate: null,
        paymentHistory: [],
      } as any);
      
      toast.success("تم تسجيل الدين الجديد بنجاح!");
      await fetchDebts();
      setIsModalOpen(false);
      setFormData({ customerName: "", phoneNumber: "", amount: "", reason: "", dueDate: "" });
      setHasDueDate(false);
    } catch (error) {
      console.error("خطأ في إضافة الدين:", error);
      toast.error("حدث خطأ أثناء إضافة الدين.");
    } finally {
      setIsSaving(false);
    }
  };

  // 💵 فتح نافذة تسديد دفعة لكارت الزبون
  const handleOpenPayModal = (debt: any) => {
    const { remainingAmount } = getDebtBreakdown(debt);
    setPayingDebt(debt);
    setPayAmount(remainingAmount > 0 ? remainingAmount : "");
    setPayDate(getTodayIsoDate());
    setPayNote("");
    setShowPayDatePicker(false);
    setPayDateStep("months");
  };

  // 💵 حفظ الدفعة (كاملة أو جزئية) وتحديث المسدد والباقي وتاريخ التسديد
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingDebt?.id) return;

    const paymentVal = Number(payAmount) || 0;
    if (paymentVal <= 0) {
      toast.error("يرجى إدخال مبلغ تسديد صحيح أكبر من الصفر.");
      return;
    }

    const { originalAmount, paidAmount, remainingAmount } = getDebtBreakdown(payingDebt);

    if (paymentVal > remainingAmount) {
      toast.error(`المبلغ المدخل أكبر من المتبقي على العميل (${remainingAmount.toLocaleString("en-US")} د.ع).`);
      return;
    }

    try {
      setIsPayingSaving(true);
      const newPaidAmount = paidAmount + paymentVal;
      const newRemainingAmount = Math.max(0, originalAmount - newPaidAmount);
      const isNowFullyPaid = newRemainingAmount === 0;
      const chosenDate = payDate || getTodayIsoDate();

      const existingHistory: PaymentEntry[] = Array.isArray(payingDebt.paymentHistory)
        ? payingDebt.paymentHistory
        : [];

      const updatedHistory: PaymentEntry[] = [
        ...existingHistory,
        {
          amount: paymentVal,
          date: chosenDate,
          ...(payNote.trim() ? { note: payNote.trim() } : {}),
        },
      ];

      await updateDoc(doc(db, "debts", payingDebt.id), {
        originalAmount,
        paidAmount: newPaidAmount,
        remainingAmount: newRemainingAmount,
        amount: newRemainingAmount,
        isPaid: isNowFullyPaid,
        lastPaidDate: chosenDate,
        paymentHistory: updatedHistory,
      });

      toast.success(
        isNowFullyPaid
          ? `تم تسديد كامل الدين للعميل (${payingDebt.customerName}) بنجاح!`
          : `تم تسجيل دفعة (${paymentVal.toLocaleString("en-US")} د.ع) والمتبقي ${newRemainingAmount.toLocaleString("en-US")} د.ع`
      );
      setPayingDebt(null);
      await fetchDebts();
    } catch (error) {
      console.error("خطأ أثناء تسجيل الدفعة:", error);
      toast.error("حدث خطأ أثناء حفظ عملية التسديد.");
    } finally {
      setIsPayingSaving(false);
    }
  };

  // ✏️ فتح نافذة تعديل كارت الزبون
  const handleOpenEditModal = (debt: any) => {
    const { originalAmount, paidAmount, remainingAmount } = getDebtBreakdown(debt);
    setEditingDebt(debt);
    setEditForm({
      customerName: debt.customerName || "",
      phoneNumber: debt.phoneNumber || "",
      originalAmount,
      paidAmount,
      remainingAmount,
      reason: debt.reason || "",
      hasDueDate: Boolean(debt.dueDate),
      dueDate: debt.dueDate || "",
      hasPaidDate: Boolean(debt.lastPaidDate),
      lastPaidDate: debt.lastPaidDate || "",
    });
    setShowEditDuePicker(false);
    setShowEditPaidPicker(false);
  };

  // 🔄 مزامنة الإجمالي والمسدد والمتبقي داخل نموذج التعديل
  const handleEditOriginalChange = (val: number | "") => {
    const orig = Number(val) || 0;
    const paid = Number(editForm.paidAmount) || 0;
    const rem = Math.max(0, orig - paid);
    setEditForm((prev) => ({
      ...prev,
      originalAmount: val,
      remainingAmount: val === "" ? "" : rem,
    }));
  };

  const handleEditPaidChange = (val: number | "") => {
    const orig = Number(editForm.originalAmount) || 0;
    const paid = Math.min(orig, Math.max(0, Number(val) || 0));
    const rem = Math.max(0, orig - paid);
    setEditForm((prev) => ({
      ...prev,
      paidAmount: val === "" ? "" : paid,
      remainingAmount: val === "" ? orig : rem,
    }));
  };

  const handleEditRemainingChange = (val: number | "") => {
    const orig = Number(editForm.originalAmount) || 0;
    const rem = Math.min(orig, Math.max(0, Number(val) || 0));
    const paid = Math.max(0, orig - rem);
    setEditForm((prev) => ({
      ...prev,
      remainingAmount: val === "" ? "" : rem,
      paidAmount: val === "" ? orig : paid,
    }));
  };

  // 💾 حفظ التعديلات على كارت الزبون
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDebt?.id || !editForm.customerName.trim()) {
      toast.error("يرجى إدخال اسم العميل.");
      return;
    }

    const orig = Math.max(0, Number(editForm.originalAmount) || 0);
    const paid = Math.min(orig, Math.max(0, Number(editForm.paidAmount) || 0));
    const rem = Math.max(0, orig - paid);
    const isNowFullyPaid = rem === 0 && orig > 0;

    try {
      setIsEditSaving(true);
      await updateDoc(doc(db, "debts", editingDebt.id), {
        customerName: editForm.customerName.trim(),
        phoneNumber: editForm.phoneNumber.trim(),
        originalAmount: orig,
        paidAmount: paid,
        remainingAmount: rem,
        amount: rem,
        isPaid: isNowFullyPaid,
        reason: editForm.reason.trim() || "دين عام",
        dueDate: editForm.hasDueDate && editForm.dueDate ? editForm.dueDate : null,
        lastPaidDate:
          editForm.hasPaidDate && editForm.lastPaidDate
            ? editForm.lastPaidDate
            : paid > 0
            ? editingDebt.lastPaidDate || getTodayIsoDate()
            : null,
      });

      toast.success("تم تعديل بيانات كارت الزبون بنجاح!");
      setEditingDebt(null);
      await fetchDebts();
    } catch (error) {
      console.error("خطأ أثناء تعديل الكارت:", error);
      toast.error("حدث خطأ أثناء حفظ التعديلات.");
    } finally {
      setIsEditSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`هل أنت متأكد من حذف دين العميل (${name})؟`)) return;
    try {
      await deleteDebt(id);
      toast.success(`تم حذف دين العميل (${name}) بنجاح.`);
      await fetchDebts();
    } catch (error) {
      console.error("خطأ أثناء حذف الدين:", error);
      toast.error("حدث خطأ أثناء حذف الدين.");
    }
  };

  const filteredDebts = useMemo(() => {
    return debts.filter((d) => {
      const matchesSearch =
        d.customerName?.toLowerCase().includes(search.toLowerCase()) ||
        (d.phoneNumber && d.phoneNumber.includes(search));

      if (!matchesSearch) return false;

      const { isFullyPaid, isPartiallyPaid } = getDebtBreakdown(d);
      if (statusFilter === "paid") return isFullyPaid;
      if (statusFilter === "partial") return isPartiallyPaid;
      if (statusFilter === "unpaid") return !isFullyPaid && !isPartiallyPaid;
      return true;
    });
  }, [debts, search, statusFilter]);

  const { totalUnpaid, totalCollected } = useMemo(() => {
    let unpaid = 0;
    let collected = 0;
    debts.forEach((d) => {
      const { paidAmount, remainingAmount } = getDebtBreakdown(d);
      unpaid += remainingAmount;
      collected += paidAmount;
    });
    return { totalUnpaid: unpaid, totalCollected: collected };
  }, [debts]);

  const payingBreakdown = payingDebt ? getDebtBreakdown(payingDebt) : null;
  const previewNewPaid = payingBreakdown ? payingBreakdown.paidAmount + (Number(payAmount) || 0) : 0;
  const previewNewRemaining = payingBreakdown
    ? Math.max(0, payingBreakdown.originalAmount - previewNewPaid)
    : 0;

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="space-y-4 md:space-y-6 pb-12 max-w-[1440px] mx-auto font-sans dir-rtl text-right"
    >
      {/* 1. ترويسة الصفحة الموحدة مع العملاء والمخزن */}
      <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 bg-card/85 backdrop-blur-xl p-4 sm:p-5 md:p-6 rounded-3xl border border-border shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5 md:w-6 md:h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl md:text-2xl font-black text-foreground tracking-tight">
              سجل الديون الحرة والمعلقة
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted-foreground font-bold">
              <span>
                إجمالي المتبقي بالسوق:{" "}
                <span className="font-black text-rose-500 text-xs sm:text-sm dir-ltr inline-block font-mono">
                  {totalUnpaid.toLocaleString("en-US")} د.ع
                </span>
              </span>
              {totalCollected > 0 && (
                <span>
                  • إجمالي المسدد:{" "}
                  <span className="font-black text-emerald-500 text-xs sm:text-sm dir-ltr inline-block font-mono">
                    {totalCollected.toLocaleString("en-US")} د.ع
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full lg:w-auto">
          <motion.button
            whileHover={{ scale: 1.015 }}
            whileTap={{ scale: 0.985 }}
            onClick={() => setIsModalOpen(true)}
            className="w-full lg:w-auto flex items-center justify-center gap-2 bg-theme-gradient text-white px-5 py-3 rounded-2xl font-black text-xs shadow-md shadow-primary/20 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>إضافة دين جديد</span>
          </motion.button>
        </div>
      </div>

      {/* 2. شريط البحث والفلترة الموحد مع العملاء */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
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
            { id: "unpaid", label: "غير مسدد" },
            { id: "partial", label: "مسدد جزئياً" },
            { id: "paid", label: "مسدد بالكامل" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as any)}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                statusFilter === tab.id
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. شبكة بطاقات الديون بنفس تنسيق وترتيب بطاقات العملاء */}
      {filteredDebts.length === 0 ? (
        <div className="bg-card/80 border border-border rounded-3xl p-10 text-center space-y-2">
          <Wallet className="w-10 h-10 text-muted-foreground/40 mx-auto" />
          <p className="text-sm font-black text-foreground">لا توجد ديون مطابقة</p>
          <p className="text-xs text-muted-foreground">جرّب تغيير البحث أو إضافة دين جديد</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
          {filteredDebts.map((debt: any) => {
            const { originalAmount, paidAmount, remainingAmount, isFullyPaid, isPartiallyPaid } = getDebtBreakdown(debt);
            const historyList: PaymentEntry[] = Array.isArray(debt.paymentHistory) ? debt.paymentHistory : [];

            return (
              <motion.div 
                key={debt.id} 
                whileHover={{ y: -3 }}
                transition={{ duration: 0.2 }}
                className={`bg-card/90 backdrop-blur-md border rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-sm hover:shadow-md transition-all relative group ${
                  isFullyPaid 
                    ? "border-emerald-500/30 hover:border-emerald-500/50" 
                    : isPartiallyPaid
                    ? "border-amber-500/35 hover:border-primary/40"
                    : "border-border hover:border-primary/40"
                }`}
              >
                <div className="space-y-3.5">
                  {/* رأس البطاقة: الاسم والهاتف + شارة الحالة */}
                  <div className="flex justify-between items-start gap-2.5">
                    <div className="min-w-0 flex-1">
                      <h3 className={`font-black text-base truncate ${isFullyPaid ? "line-through text-muted-foreground" : "text-foreground"}`}>
                        {debt.customerName}
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1 font-mono inline-flex items-center gap-1.5" dir="ltr">
                        <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span>{debt.phoneNumber || "بدون رقم"}</span>
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {isFullyPaid ? (
                        <span className="inline-flex items-center gap-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3" /> مسدد بالكامل
                        </span>
                      ) : isPartiallyPaid ? (
                        <span className="inline-flex items-center gap-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                          <Clock className="w-3 h-3" /> مسدد جزئياً
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                          <Clock className="w-3 h-3" /> غير مسدد
                        </span>
                      )}
                    </div>
                  </div>

                  {/* شريط الأدوات السريع بأيقونات وأزرار مطابقة لصفحة العملاء */}
                  <div className="flex items-center justify-between gap-1.5 pt-2.5 border-t border-border/60">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(debt)}
                        className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                        title="تعديل بيانات الدين"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(debt.id!, debt.customerName)}
                        className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                        title="حذف الدين"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {!isFullyPaid ? (
                      <button
                        type="button"
                        onClick={() => handleOpenPayModal(debt)}
                        className="inline-flex items-center gap-1.5 text-xs bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground px-3.5 py-1.5 rounded-xl font-black border border-primary/20 transition-all shrink-0 cursor-pointer"
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>تسديد دفعة</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3.5 py-1.5 rounded-xl font-black border border-emerald-500/20 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>خالص</span>
                      </span>
                    )}
                  </div>

                  {/* الملخص المالي السريع (الإجمالي / المسدد / المتبقي) */}
                  <div className="grid grid-cols-3 gap-2 bg-secondary/40 p-3 rounded-2xl border border-border/50 text-center">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold text-muted-foreground block">إجمالي الدين</span>
                      <span className="font-black text-xs text-foreground font-mono" dir="ltr">
                        {originalAmount.toLocaleString("en-US")} د.ع
                      </span>
                    </div>

                    <div className="space-y-0.5 border-r border-border/60 pr-1.5">
                      <span className="text-[10px] font-bold text-muted-foreground block">المسدد</span>
                      <span className="font-black text-xs text-emerald-600 dark:text-emerald-400 font-mono" dir="ltr">
                        {paidAmount.toLocaleString("en-US")} د.ع
                      </span>
                    </div>

                    <div className="space-y-0.5 border-r border-border/60 pr-1.5">
                      <span className="text-[10px] font-bold text-muted-foreground block">المتبقي</span>
                      {isFullyPaid ? (
                        <span className="font-black text-xs text-emerald-600 dark:text-emerald-400 font-mono" dir="ltr">
                          0 د.ع
                        </span>
                      ) : (
                        <span className="font-black text-xs text-rose-600 dark:text-rose-400 font-mono" dir="ltr">
                          {remainingAmount.toLocaleString("en-US")} د.ع
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* التفاصيل والتواريخ وسجل الدفعات */}
                <div className="space-y-1.5 pt-2 border-t border-border/40 text-xs text-muted-foreground">
                  <div className="truncate">
                    <span className="font-bold text-foreground">التفاصيل:</span>{" "}
                    <span className="font-medium">{debt.reason}</span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    {debt.createdAt && (
                      <span className="inline-flex items-center gap-1 text-muted-foreground font-mono font-bold">
                        <Clock className="w-3 h-3 text-primary shrink-0" />
                        <span>التاريخ: {formatDateForDisplay(debt.createdAt)}</span>
                      </span>
                    )}
                    {debt.dueDate && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-mono font-black">
                        <Calendar className="w-3 h-3 shrink-0" />
                        <span>الاستحقاق: {formatDateForDisplay(debt.dueDate)}</span>
                      </span>
                    )}
                    {debt.lastPaidDate && (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono font-black">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>آخر تسديد: {formatDateForDisplay(debt.lastPaidDate)}</span>
                      </span>
                    )}
                  </div>

                  {historyList.length > 0 && (
                    <div className="pt-1.5 mt-1 border-t border-border/40 space-y-1">
                      <span className="text-[10px] font-black text-foreground flex items-center gap-1">
                        <History className="w-3 h-3 text-primary" />
                        سجل الدفعات ({historyList.length}):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {historyList.map((entry, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                          >
                            {Number(entry.amount).toLocaleString("en-US")} د.ع ({formatDateForDisplay(entry.date)})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* 4. نافذة إضافة دين جديد Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 10 }}
              className="bg-card rounded-3xl w-full max-w-md p-6 shadow-2xl border border-border space-y-4"
            >
              <div className="flex justify-between items-center border-b border-border pb-3">
                <h2 className="text-base font-black text-foreground flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <span>تسجيل دين جديد</span>
                </h2>
                <button onClick={() => setIsModalOpen(false)} className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer">
                  <X className="w-5 h-5 text-muted-foreground" />
                </button>
              </div>
              
              <form onSubmit={handleAddDebt} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">اسم العميل *</label>
                  <input
                    required
                    type="text"
                    value={formData.customerName}
                    onChange={(e) => setFormData({...formData, customerName: e.target.value})}
                    className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
                  />
                </div>

                {/* مبلغ الدين */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="block text-xs font-bold text-muted-foreground">المبلغ (د.ع) *</label>
                    {formData.amount !== "" && (
                      <span className="text-[10px] font-black text-rose-500 animate-pulse">
                        {formatArabicCurrency(formData.amount)}
                      </span>
                    )}
                  </div>
                  <input
                    required
                    type="text"
                    value={formatInputDisplay(formData.amount)}
                    onChange={(e) => setFormData({...formData, amount: parseFormattedNumber(e.target.value)})}
                    className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-black dir-ltr text-right focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none font-mono transition-all"
                  />
                  <div className="flex gap-1 pt-0.5 dir-ltr justify-end">
                    <button 
                      type="button" 
                      onClick={() => addAmount(formData.amount, (v) => setFormData((prev) => ({ ...prev, amount: v })), 1000, true)}
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                    >
                      +000 (ألف)
                    </button>
                    <button 
                      type="button" 
                      onClick={() => addAmount(formData.amount, (v) => setFormData((prev) => ({ ...prev, amount: v })), 25000, false)}
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                    >
                      +25 ألف
                    </button>
                    <button 
                      type="button" 
                      onClick={() => addAmount(formData.amount, (v) => setFormData((prev) => ({ ...prev, amount: v })), 1000000, true)}
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                    >
                      +000000 (مليون)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">السبب / التفاصيل</label>
                  <input
                    type="text"
                    placeholder="مثال: باقي حساب شاشة، سلفة، الخ..."
                    value={formData.reason}
                    onChange={(e) => setFormData({...formData, reason: e.target.value})}
                    className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">رقم الهاتف (اختياري)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formData.phoneNumber}
                    onChange={(e) => setFormData({...formData, phoneNumber: e.target.value})}
                    className="w-full px-4 py-3 rounded-2xl border border-border bg-background text-xs font-bold text-left focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none font-mono transition-all"
                  />
                </div>

                {/* 📅 زر تفعيل/إيقاف تحديد موعد الاستحقاق والسداد */}
                <div className="pt-1">
                  <div className="flex items-center justify-between border-b border-border/60 pb-2">
                    <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-primary" />
                      تحديد تاريخ استحقاق السداد
                    </span>
                    <button
                      type="button"
                      onClick={() => setHasDueDate(!hasDueDate)}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all border cursor-pointer ${
                        hasDueDate
                          ? "bg-primary/10 text-primary border-primary/30"
                          : "bg-secondary text-muted-foreground border-border"
                      }`}
                    >
                      {hasDueDate ? (
                        <>
                          <ToggleRight className="w-5 h-5 text-primary" />
                          <span>مفعل</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="w-5 h-5 text-muted-foreground" />
                          <span>معطل</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* التقويم المنبثق للأعلى عند التفعيل */}
                  {hasDueDate && (
                    <div className="relative mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDatePicker(!showDatePicker);
                          setDatePickerStep("months");
                        }}
                        className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                      >
                        <span className={formData.dueDate ? "text-foreground font-mono font-bold" : "text-muted-foreground"}>
                          {formData.dueDate ? formData.dueDate : `اختر تاريخ استحقاق الدين...`}
                        </span>
                        <Calendar className="w-4 h-4 text-primary" />
                      </button>

                      <AnimatePresence>
                        {showDatePicker && (
                          <motion.div
                            initial={{ opacity: 0, y: -10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, scale: 0.95 }}
                            className="absolute bottom-full mb-2 right-0 z-[99999] w-full bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                          >
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedYear((y) => y - 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                                
                                <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                                  <span>{selectedYear}</span>
                                  {selectedMonthObj && datePickerStep === "days" && (
                                    <span>- {selectedMonthObj.num}</span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setSelectedYear((y) => y + 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {datePickerStep === "days" ? (
                                <div className="space-y-2">
                                  <div className="flex justify-between items-center px-1 text-[11px]">
                                    <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                    <button
                                      type="button"
                                      onClick={() => setDatePickerStep("months")}
                                      className="text-primary hover:underline font-bold text-[10px] cursor-pointer"
                                    >
                                      تغيير الشهر ({selectedMonthObj?.name || "اختر"})
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto pt-1">
                                    {daysInSelectedMonth.map((dayNum) => {
                                      const dateString = `${selectedYear}-${selectedMonthObj?.num || "01"}-${dayNum}`;
                                      const isSelected = formData.dueDate === dateString;
                                      return (
                                        <button
                                          key={dayNum}
                                          type="button"
                                          onClick={() => {
                                            setFormData((prev) => ({ ...prev, dueDate: dateString }));
                                            setShowDatePicker(false);
                                          }}
                                          className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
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
                                        setSelectedMonthObj(m);
                                        setDatePickerStep("days");
                                      }}
                                      className="p-2 rounded-xl text-xs font-bold transition-all bg-secondary/50 hover:bg-primary/10 text-foreground hover:text-primary cursor-pointer"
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
                  )}
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 py-3 text-xs font-black rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || !formData.customerName || !formData.amount}
                    className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                  >
                    {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : "حفظ الدين"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5. نافذة تسديد دفعة (كلي أو جزئي + اختيار تاريخ التسديد) */}
      <AnimatePresence>
        {payingDebt && payingBreakdown && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 10 }}
              className="bg-card rounded-3xl w-full max-w-md p-6 shadow-2xl border border-border space-y-4"
            >
              <div className="flex justify-between items-center border-b border-border pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                    <Banknote className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-base font-black text-foreground">تسديد دفعة دين</h2>
                    <p className="text-[11px] font-bold text-muted-foreground">
                      العميل: <span className="text-foreground">{payingDebt.customerName}</span>
                    </p>
                  </div>
                </div>
                <button onClick={() => setPayingDebt(null)} className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer">
                  <X className="w-5 h-5 text-muted-foreground" />
                </button>
              </div>

              {/* ملخص الرصيد الحالي */}
              <div className="grid grid-cols-3 gap-2 text-center bg-secondary/40 p-3 rounded-2xl border border-border/60">
                <div>
                  <span className="block text-[10px] font-bold text-muted-foreground">الإجمالي</span>
                  <span className="block text-xs font-black font-mono text-foreground">
                    {payingBreakdown.originalAmount.toLocaleString("en-US")}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-emerald-500">المسدد سابقاً</span>
                  <span className="block text-xs font-black font-mono text-emerald-500">
                    {payingBreakdown.paidAmount.toLocaleString("en-US")}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-bold text-rose-500">المتبقي حالياً</span>
                  <span className="block text-xs font-black font-mono text-rose-500">
                    {payingBreakdown.remainingAmount.toLocaleString("en-US")}
                  </span>
                </div>
              </div>

              <form onSubmit={handleConfirmPayment} className="space-y-3.5">
                {/* مبلغ الدفعة */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="block text-xs font-bold text-muted-foreground">مبلغ الدفعة المسددة الآن (د.ع) *</label>
                    {payAmount !== "" && (
                      <span className="text-[10px] font-black text-emerald-500 animate-pulse">
                        {formatArabicCurrency(payAmount)}
                      </span>
                    )}
                  </div>
                  <input
                    required
                    type="text"
                    placeholder="اكتب المبلغ المسدد..."
                    value={formatInputDisplay(payAmount)}
                    onChange={(e) => setPayAmount(parseFormattedNumber(e.target.value))}
                    className="w-full px-4 py-3 rounded-2xl border border-primary/40 bg-background text-sm font-black dir-ltr text-right text-primary focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none font-mono transition-all"
                  />
                  <div className="flex flex-wrap gap-1 pt-0.5 dir-ltr justify-end">
                    <button
                      type="button"
                      onClick={() => setPayAmount(payingBreakdown.remainingAmount)}
                      className="px-2.5 py-0.5 bg-primary/15 hover:bg-primary/25 border border-primary/30 rounded-lg text-[10px] font-black text-primary transition-all cursor-pointer"
                    >
                      تسديد كامل المتبقي
                    </button>
                    <button
                      type="button"
                      onClick={() => addAmount(payAmount, setPayAmount, 1000, true)}
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                    >
                      +000 (ألف)
                    </button>
                    <button
                      type="button"
                      onClick={() => addAmount(payAmount, setPayAmount, 25000, false)}
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/20 border border-border rounded-lg text-[10px] font-black text-muted-foreground hover:text-primary transition-all cursor-pointer"
                    >
                      +25 ألف
                    </button>
                  </div>
                </div>

                {/* 📅 اختيار تاريخ التسديد */}
                <div className="relative">
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    <span>تاريخ التسديد *</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPayDatePicker(!showPayDatePicker);
                      setPayDateStep("months");
                    }}
                    className="w-full p-3 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                  >
                    <span className="text-foreground font-mono font-bold">
                      {payDate || getTodayIsoDate()}
                    </span>
                    <Calendar className="w-4 h-4 text-primary" />
                  </button>

                  <AnimatePresence>
                    {showPayDatePicker && (
                      <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        className="absolute bottom-full mb-2 right-0 z-[99999] w-full bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between border-b border-border/50 pb-2">
                            <button
                              type="button"
                              onClick={() => setPayYear((y) => y - 1)}
                              className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>

                            <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                              <span>{payYear}</span>
                              {payMonthObj && payDateStep === "days" && (
                                <span>- {payMonthObj.num}</span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setPayYear((y) => y + 1)}
                              className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-primary font-bold text-xs cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {payDateStep === "days" ? (
                            <div className="space-y-2">
                              <div className="flex justify-between items-center px-1 text-[11px]">
                                <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                <button
                                  type="button"
                                  onClick={() => setPayDateStep("months")}
                                  className="text-primary hover:underline font-bold text-[10px] cursor-pointer"
                                >
                                  تغيير الشهر ({payMonthObj?.name || "اختر"})
                                </button>
                              </div>
                              <div className="grid grid-cols-6 gap-1.5 max-h-40 overflow-y-auto pt-1">
                                {daysInPayMonth.map((dayNum) => {
                                  const dateString = `${payYear}-${payMonthObj?.num || "01"}-${dayNum}`;
                                  const isSelected = payDate === dateString;
                                  return (
                                    <button
                                      key={dayNum}
                                      type="button"
                                      onClick={() => {
                                        setPayDate(dateString);
                                        setShowPayDatePicker(false);
                                      }}
                                      className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                        isSelected
                                          ? "bg-primary text-primary-foreground shadow-md"
                                          : "bg-secondary/50 hover:bg-primary/15 text-foreground hover:text-primary"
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
                                    setPayMonthObj(m);
                                    setPayDateStep("days");
                                  }}
                                  className="p-2 rounded-xl text-xs font-bold transition-all bg-secondary/50 hover:bg-primary/15 text-foreground hover:text-primary cursor-pointer"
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

                {/* معاينة الحساب بعد الدفعة */}
                <div className="bg-primary/10 border border-primary/20 rounded-2xl p-3 text-xs space-y-1">
                  <div className="flex justify-between font-bold">
                    <span className="text-muted-foreground">إجمالي المسدد سيصبح:</span>
                    <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">
                      {previewNewPaid.toLocaleString("en-US")} د.ع
                    </span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span className="text-muted-foreground">المتبقي الجديد على العميل:</span>
                    <span className={`font-mono font-black ${previewNewRemaining === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}`}>
                      {previewNewRemaining.toLocaleString("en-US")} د.ع {previewNewRemaining === 0 ? "(مسدد بالكامل)" : ""}
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setPayingDebt(null)}
                    className="flex-1 py-3 text-xs font-black rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isPayingSaving || !payAmount || Number(payAmount) <= 0}
                    className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                  >
                    {isPayingSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : "تأكيد التسديد"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 6. نافذة تعديل كارت الزبون بالكامل (تعديل المبالغ + الباقي + التواريخ) */}
      <AnimatePresence>
        {editingDebt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ scale: 0.95, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 10 }}
              className="bg-card rounded-3xl w-full max-w-md p-6 shadow-2xl border border-border space-y-3.5 my-auto"
            >
              <div className="flex justify-between items-center border-b border-border pb-3">
                <h2 className="text-base font-black text-foreground flex items-center gap-2">
                  <span className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                    <Pencil className="w-4 h-4" />
                  </span>
                  <span>تعديل كارت الدين</span>
                </h2>
                <button onClick={() => setEditingDebt(null)} className="p-1.5 hover:bg-secondary rounded-xl transition-colors cursor-pointer">
                  <X className="w-5 h-5 text-muted-foreground" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1">اسم العميل *</label>
                    <input
                      required
                      type="text"
                      value={editForm.customerName}
                      onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1">رقم الهاتف</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editForm.phoneNumber}
                      onChange={(e) => setEditForm({ ...editForm, phoneNumber: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold text-left focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none font-mono transition-all"
                    />
                  </div>
                </div>

                {/* إجمالي الدين الأصلي */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-bold text-muted-foreground">إجمالي الدين الأصلي (د.ع) *</label>
                    {editForm.originalAmount !== "" && (
                      <span className="text-[10px] font-black text-primary">
                        {formatArabicCurrency(editForm.originalAmount)}
                      </span>
                    )}
                  </div>
                  <input
                    required
                    type="text"
                    value={formatInputDisplay(editForm.originalAmount)}
                    onChange={(e) => handleEditOriginalChange(parseFormattedNumber(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-xs font-black dir-ltr text-right focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none font-mono transition-all"
                  />
                </div>

                {/* المسدد و المتبقي (متزامنان تلقائياً) */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1">المبلغ المسدد (د.ع)</label>
                    <input
                      type="text"
                      value={formatInputDisplay(editForm.paidAmount)}
                      onChange={(e) => handleEditPaidChange(parseFormattedNumber(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-emerald-500/30 bg-background text-xs font-black dir-ltr text-right text-emerald-600 dark:text-emerald-400 focus:ring-2 focus:ring-emerald-500 outline-none font-mono transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-rose-600 dark:text-rose-400 mb-1">المبلغ المتبقي (د.ع)</label>
                    <input
                      type="text"
                      value={formatInputDisplay(editForm.remainingAmount)}
                      onChange={(e) => handleEditRemainingChange(parseFormattedNumber(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-rose-500/30 bg-background text-xs font-black dir-ltr text-right text-rose-600 dark:text-rose-400 focus:ring-2 focus:ring-rose-500 outline-none font-mono transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">السبب / التفاصيل</label>
                  <input
                    type="text"
                    value={editForm.reason}
                    onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition-all"
                  />
                </div>

                {/* تاريخ التسديد */}
                <div className="pt-1">
                  <div className="flex items-center justify-between border-b border-border/60 pb-2">
                    <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      تاريخ التسديد
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !editForm.hasPaidDate;
                        setEditForm((prev) => ({
                          ...prev,
                          hasPaidDate: next,
                          lastPaidDate: next && !prev.lastPaidDate ? getTodayIsoDate() : prev.lastPaidDate,
                        }));
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all border cursor-pointer ${
                        editForm.hasPaidDate
                          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          : "bg-secondary text-muted-foreground border-border"
                      }`}
                    >
                      {editForm.hasPaidDate ? (
                        <>
                          <ToggleRight className="w-5 h-5 text-emerald-500" />
                          <span>مفعل</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="w-5 h-5 text-muted-foreground" />
                          <span>معطل</span>
                        </>
                      )}
                    </button>
                  </div>

                  {editForm.hasPaidDate && (
                    <div className="relative mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEditPaidPicker(!showEditPaidPicker);
                          setEditPaidStep("months");
                          setShowEditDuePicker(false);
                        }}
                        className="w-full p-2.5 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-emerald-500/50 transition-all shadow-sm cursor-pointer"
                      >
                        <span className="text-foreground font-mono font-bold">
                          {editForm.lastPaidDate || "اختر تاريخ التسديد..."}
                        </span>
                        <Calendar className="w-4 h-4 text-emerald-500" />
                      </button>

                      <AnimatePresence>
                        {showEditPaidPicker && (
                          <motion.div
                            initial={{ opacity: 0, y: -10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, scale: 0.95 }}
                            className="absolute bottom-full mb-2 right-0 z-[99999] w-full bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                          >
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                <button
                                  type="button"
                                  onClick={() => setEditPaidYear((y) => y - 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground font-bold text-xs cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                                <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                                  <span>{editPaidYear}</span>
                                  {editPaidMonthObj && editPaidStep === "days" && <span>- {editPaidMonthObj.num}</span>}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setEditPaidYear((y) => y + 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground font-bold text-xs cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {editPaidStep === "days" ? (
                                <div className="space-y-2">
                                  <div className="flex justify-between items-center px-1 text-[11px]">
                                    <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                    <button
                                      type="button"
                                      onClick={() => setEditPaidStep("months")}
                                      className="text-primary hover:underline font-bold text-[10px] cursor-pointer"
                                    >
                                      تغيير الشهر ({editPaidMonthObj?.name})
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-6 gap-1.5 max-h-36 overflow-y-auto pt-1">
                                    {daysInEditPaidMonth.map((dayNum) => {
                                      const dateString = `${editPaidYear}-${editPaidMonthObj?.num || "01"}-${dayNum}`;
                                      const isSelected = editForm.lastPaidDate === dateString;
                                      return (
                                        <button
                                          key={dayNum}
                                          type="button"
                                          onClick={() => {
                                            setEditForm((prev) => ({ ...prev, lastPaidDate: dateString }));
                                            setShowEditPaidPicker(false);
                                          }}
                                          className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                            isSelected
                                              ? "bg-emerald-600 text-white"
                                              : "bg-secondary/50 hover:bg-emerald-500/15 text-foreground"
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
                                        setEditPaidMonthObj(m);
                                        setEditPaidStep("days");
                                      }}
                                      className="p-2 rounded-xl text-xs font-bold bg-secondary/50 hover:bg-emerald-500/15 text-foreground cursor-pointer"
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
                  )}
                </div>

                {/* تاريخ الاستحقاق */}
                <div className="pt-1">
                  <div className="flex items-center justify-between border-b border-border/60 pb-2">
                    <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-primary" />
                      تاريخ استحقاق السداد
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditForm((prev) => ({ ...prev, hasDueDate: !prev.hasDueDate }))}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all border cursor-pointer ${
                        editForm.hasDueDate
                          ? "bg-primary/10 text-primary border-primary/30"
                          : "bg-secondary text-muted-foreground border-border"
                      }`}
                    >
                      {editForm.hasDueDate ? (
                        <>
                          <ToggleRight className="w-5 h-5 text-primary" />
                          <span>مفعل</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="w-5 h-5 text-muted-foreground" />
                          <span>معطل</span>
                        </>
                      )}
                    </button>
                  </div>

                  {editForm.hasDueDate && (
                    <div className="relative mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEditDuePicker(!showEditDuePicker);
                          setEditDueStep("months");
                          setShowEditPaidPicker(false);
                        }}
                        className="w-full p-2.5 rounded-2xl border border-border bg-background text-foreground text-xs font-bold flex items-center justify-between hover:border-primary/50 transition-all shadow-sm cursor-pointer"
                      >
                        <span className="text-foreground font-mono font-bold">
                          {editForm.dueDate || "اختر تاريخ الاستحقاق..."}
                        </span>
                        <Calendar className="w-4 h-4 text-primary" />
                      </button>

                      <AnimatePresence>
                        {showEditDuePicker && (
                          <motion.div
                            initial={{ opacity: 0, y: -10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, scale: 0.95 }}
                            className="absolute bottom-full mb-2 right-0 z-[99999] w-full bg-card border border-border rounded-3xl p-4 shadow-2xl backdrop-blur-xl space-y-3"
                          >
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                                <button
                                  type="button"
                                  onClick={() => setEditDueYear((y) => y - 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground font-bold text-xs cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                                <div className="flex items-center gap-1 font-mono font-bold text-xs text-primary">
                                  <span>{editDueYear}</span>
                                  {editDueMonthObj && editDueStep === "days" && <span>- {editDueMonthObj.num}</span>}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setEditDueYear((y) => y + 1)}
                                  className="p-1.5 rounded-xl bg-secondary hover:bg-primary/10 text-foreground font-bold text-xs cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {editDueStep === "days" ? (
                                <div className="space-y-2">
                                  <div className="flex justify-between items-center px-1 text-[11px]">
                                    <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                                    <button
                                      type="button"
                                      onClick={() => setEditDueStep("months")}
                                      className="text-primary hover:underline font-bold text-[10px] cursor-pointer"
                                    >
                                      تغيير الشهر ({editDueMonthObj?.name})
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-6 gap-1.5 max-h-36 overflow-y-auto pt-1">
                                    {daysInEditDueMonth.map((dayNum) => {
                                      const dateString = `${editDueYear}-${editDueMonthObj?.num || "01"}-${dayNum}`;
                                      const isSelected = editForm.dueDate === dateString;
                                      return (
                                        <button
                                          key={dayNum}
                                          type="button"
                                          onClick={() => {
                                            setEditForm((prev) => ({ ...prev, dueDate: dateString }));
                                            setShowEditDuePicker(false);
                                          }}
                                          className={`p-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                                            isSelected
                                              ? "bg-primary text-primary-foreground"
                                              : "bg-secondary/50 hover:bg-primary/10 text-foreground"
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
                                        setEditDueMonthObj(m);
                                        setEditDueStep("days");
                                      }}
                                      className="p-2 rounded-xl text-xs font-bold bg-secondary/50 hover:bg-primary/10 text-foreground cursor-pointer"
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
                  )}
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setEditingDebt(null)}
                    className="flex-1 py-3 text-xs font-black rounded-2xl border border-border hover:bg-secondary transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isEditSaving}
                    className="flex-1 py-3 text-xs rounded-2xl bg-theme-gradient text-white font-black hover:opacity-95 transition-opacity flex justify-center items-center gap-2 disabled:opacity-50 shadow-md shadow-primary/20 cursor-pointer"
                  >
                    {isEditSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : "حفظ التعديلات"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}