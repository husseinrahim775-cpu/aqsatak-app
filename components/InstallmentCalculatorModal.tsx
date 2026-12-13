"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Calculator,
  X,
  ArrowLeft,
  TrendingUp,
  Clock,
  Percent,
  Banknote,
  Tag,
  Wallet,
  Hash,
  FilePlus2,
  CheckCircle2,
} from "lucide-react";
import { useRouter } from "next/navigation";

interface CalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

// 🗣️ دالة تفقيط وتسهيل قراءة المبالغ المالية العادية (مليون، ألف...)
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

// 🔢 دالة تحويل النص الذي يحتوي فواصل إلى رقم نقي
const parseFormattedNumber = (val: string): number | "" => {
  const clean = val.replace(/,/g, "").trim();
  if (clean === "" || isNaN(Number(clean))) return "";
  return Number(clean);
};

// 🏷️ دالة عرض الرقم المنسق بالفواصل للأدوات
const formatInputDisplay = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val))) return "";
  return val.toLocaleString("en-US");
};

export default function InstallmentCalculatorModal({ isOpen, onClose }: CalculatorModalProps) {
  const router = useRouter();

  // نوع القسط والنمط
  const [period, setPeriod] = useState<"monthly" | "weekly" | "daily">("monthly");
  const [calcMode, setCalcMode] = useState<"byDuration" | "byPayment">("byDuration");

  // المدخلات الأساسية
  const [costPrice, setCostPrice] = useState<number | "">(""); 
  const [downPayment, setDownPayment] = useState<number | "">(""); 
  const [profitRate, setProfitRate] = useState<number | "">(""); 
  const [totalPriceInput, setTotalPriceInput] = useState<number | "">(""); 

  // تحديد آخر حقل تم تعديله لمنع التعارض أثناء الحساب اللحظي ("rate" | "total")
  const [lastEdited, setLastEdited] = useState<"rate" | "total">("rate");
  
  // مدخلات الأقساط
  const [durationCount, setDurationCount] = useState<number | "">(""); 
  const [customPayment, setCustomPayment] = useState<number | "">(""); 

  // إعادة تصفير الحقول عند فتح النافذة
  useEffect(() => {
    if (isOpen) {
      setCostPrice("");
      setDownPayment("");
      setProfitRate("");
      setTotalPriceInput("");
      setDurationCount("");
      setCustomPayment("");
      setLastEdited("rate");
    }
  }, [isOpen]);

  // ➕ إضافة أصفار أو مبالغ سريعة للمدخلات لمنع التكرار والحيرة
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

  // 🔄 معالجة تغيير سعر التكلفة (سعر الشراء)
  const handleCostChange = (val: number | "") => {
    setCostPrice(val);
    const cost = Number(val) || 0;

    if (lastEdited === "rate") {
      const rate = Number(profitRate) || 0;
      const computedTotal = cost > 0 ? Math.round(cost + (cost * rate) / 100) : "";
      setTotalPriceInput(computedTotal);
    } else {
      const total = Number(totalPriceInput) || 0;
      if (cost > 0 && total >= cost) {
        const computedRate = ((total - cost) / cost) * 100;
        setProfitRate(Number(computedRate.toFixed(2)));
      }
    }
  };

  // 📈 معالجة أدخال نسبة الفائدة المباشرة
  const handleProfitRateChange = (val: number | "") => {
    setProfitRate(val);
    setLastEdited("rate");
    const cost = Number(costPrice) || 0;
    const rate = Number(val) || 0;

    if (cost > 0) {
      const computedTotal = Math.round(cost + (cost * rate) / 100);
      setTotalPriceInput(computedTotal);
    }
  };

  // 💵 معالجة أدخال سعر البيع الكلي المباشر
  const handleTotalPriceInputChange = (val: number | "") => {
    setTotalPriceInput(val);
    setLastEdited("total");
    const cost = Number(costPrice) || 0;
    const total = Number(val) || 0;

    if (cost > 0 && total >= cost) {
      const computedRate = ((total - cost) / cost) * 100;
      setProfitRate(Number(computedRate.toFixed(2)));
    } else if (cost > 0 && total < cost) {
      setProfitRate(0);
    }
  };

  // النتائج الحسابية (مطابقة لمنطق صفحة إنشاء العقد وتفاصيل العميل بدقة)
  const [results, setResults] = useState({
    profitAmount: 0,
    totalFinalPrice: 0,
    totalDue: 0,
    periodicPayment: 0,
    calculatedInstallmentsCount: 0,
    fullInstallmentsCount: 0,
    fullInstallmentsSum: 0,
    finalInstallmentAmount: 0,
    hasFinalRemainderInstallment: false,
  });

  useEffect(() => {
    const cost = Number(costPrice) || 0;
    const down = Number(downPayment) || 0;
    const rate = Number(profitRate) || 0;
    let totalFinalPrice = Number(totalPriceInput) || 0;

    if (lastEdited === "rate") {
      const profitAmount = cost > 0 && rate > 0 ? Math.round((cost * rate) / 100) : 0;
      totalFinalPrice = cost + profitAmount;
    }

    const profitAmount = Math.max(0, totalFinalPrice - cost);
    const totalDue = Math.max(0, Math.round(totalFinalPrice - down));

    let periodicPayment = 0;
    let calculatedInstallmentsCount = 0;

    if (calcMode === "byDuration") {
      // المستخدم أدخل عدد الدفعات (أيام / أسابيع / أشهر) -> نقسم المتبقي ونقرّب القسط الدوري ونضبط الدفعة الأخيرة
      const count = Math.max(0, Math.floor(Number(durationCount) || 0));
      calculatedInstallmentsCount = count;
      periodicPayment = count > 0 && totalDue > 0 ? Math.round(totalDue / count) : 0;
    } else {
      // المستخدم أدخل مبلغ القسط الدوري -> نحسب عدد الدفعات بالرفع للأعلى (ceil) مع دفعة أخيرة للمتبقي
      const enteredInstallment = Math.max(0, Math.round(Number(customPayment) || 0));
      if (totalDue > 0 && enteredInstallment > 0) {
        calculatedInstallmentsCount = Math.max(1, Math.ceil(totalDue / enteredInstallment));
        periodicPayment =
          calculatedInstallmentsCount === 1 ? totalDue : enteredInstallment;
      } else {
        calculatedInstallmentsCount = 0;
        periodicPayment = enteredInstallment;
      }
    }

    // حساب عدد الدفعات الكاملة وقيمة الدفعة الأخيرة المتبقية بدقة
    const fullInstallmentsCount =
      calculatedInstallmentsCount > 1 && periodicPayment > 0
        ? Math.min(calculatedInstallmentsCount - 1, Math.floor(totalDue / periodicPayment))
        : 0;
    const fullInstallmentsSum = fullInstallmentsCount * periodicPayment;
    const finalInstallmentAmount =
      calculatedInstallmentsCount > 0 && periodicPayment > 0
        ? Math.max(0, totalDue - fullInstallmentsSum)
        : 0;
    const hasFinalRemainderInstallment =
      calculatedInstallmentsCount > 1 &&
      periodicPayment > 0 &&
      finalInstallmentAmount > 0 &&
      finalInstallmentAmount !== periodicPayment &&
      fullInstallmentsSum + finalInstallmentAmount === totalDue;

    setResults({
      profitAmount,
      totalFinalPrice,
      totalDue,
      periodicPayment,
      calculatedInstallmentsCount,
      fullInstallmentsCount,
      fullInstallmentsSum,
      finalInstallmentAmount,
      hasFinalRemainderInstallment,
    });
  }, [costPrice, downPayment, profitRate, totalPriceInput, durationCount, customPayment, period, calcMode, lastEdited]);

  if (!isOpen) return null;

  const formatNum = (num: number) => {
    return num.toLocaleString("en-US");
  };

  const handleCreateContract = () => {
    let monthsEquivalent = results.calculatedInstallmentsCount;
    if (period === "weekly") monthsEquivalent = Math.ceil(results.calculatedInstallmentsCount / 4);
    if (period === "daily") monthsEquivalent = Math.ceil(results.calculatedInstallmentsCount / 30);

    const query = new URLSearchParams({
      price: String(results.totalFinalPrice),
      down: String(downPayment || 0),
      profit: String(profitRate || 0),
      months: String(monthsEquivalent || 1),
      period: period,
    }).toString();

    onClose();
    router.push(`/customers/new?${query}`);
  };

  const getPeriodUnitText = () => {
    if (period === "daily") return "أيام";
    if (period === "weekly") return "أسابيع";
    return "أشهر";
  };

  const getPeriodSingleText = () => {
    if (period === "daily") return "يومي";
    if (period === "weekly") return "أسبوعي";
    return "شهري";
  };

  const getPeriodLastSingleText = () => {
    if (period === "daily") return "اليوم الأخير";
    if (period === "weekly") return "الأسبوع الأخير";
    return "الشهر الأخير";
  };

  return (
    <AnimatePresence>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[999999] bg-black/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 h-[100dvh] w-screen overflow-hidden print:hidden font-sans"
      >
        <motion.div
          onClick={(e) => e.stopPropagation()}
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="relative mx-auto my-auto bg-card/95 backdrop-blur-2xl border border-border/80 rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden text-right dir-rtl flex flex-col max-h-[90dvh]"
        >
          {/* شريط علوي رفيع بلون الثيم */}
          <div className="h-1 w-full bg-theme-gradient shrink-0" />

          {/* 1. ترويسة الحاسبة */}
          <div className="px-4 py-3.5 sm:px-6 border-b border-border/60 flex items-center justify-between bg-secondary/25 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-primary/10 text-theme-primary border border-primary/20 flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5" strokeWidth={1.9} />
              </div>
              <div className="space-y-0.5">
                <h2 className="text-sm sm:text-base font-black text-foreground">
                  حاسبة الأقساط الذكية
                </h2>
                <p className="text-[11px] text-muted-foreground font-semibold">
                  حساب فوري للأقساط والدفعة الأخيرة والأرباح بدقة
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-9 h-9 rounded-full bg-secondary/70 hover:bg-secondary text-muted-foreground hover:text-foreground border border-border/60 flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" strokeWidth={2.2} />
            </button>
          </div>

          {/* 2. جسم الحاسبة القابل للتمرير */}
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-h-0">
            {/* الصف الأول: نمط الحساب + نظام التقسيط */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              {/* نمط الحساب (7 أعمدة) */}
              <div className="sm:col-span-7 grid grid-cols-2 gap-1 bg-secondary/50 p-1 rounded-2xl border border-border/60 text-[11px] font-extrabold">
                <button
                  type="button"
                  onClick={() => setCalcMode("byDuration")}
                  className={`py-2 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    calcMode === "byDuration"
                      ? "bg-theme-gradient text-white shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>حسب المدة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCalcMode("byPayment")}
                  className={`py-2 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    calcMode === "byPayment"
                      ? "bg-theme-gradient text-white shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>حسب القسط</span>
                </button>
              </div>

              {/* نوع القسط الدوري (5 أعمدة) */}
              <div className="sm:col-span-5 grid grid-cols-3 gap-1 bg-secondary/50 p-1 rounded-2xl border border-border/60 text-[11px] font-extrabold">
                {[
                  { id: "monthly", label: "شهري" },
                  { id: "weekly", label: "أسبوعي" },
                  { id: "daily", label: "يومي" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id as "monthly" | "weekly" | "daily")}
                    className={`py-2 px-1.5 rounded-xl transition-all cursor-pointer ${
                      period === opt.id
                        ? "bg-background text-theme-primary border border-theme-primary/30 shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* الصف الثاني: سعر الشراء + المقدمة (متناظران تماماً) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {/* 1. سعر شراء المنتج */}
              <div className="p-3 rounded-2xl bg-secondary/30 border border-border/60 space-y-2 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1.5">
                  <label className="flex items-center gap-1.5 text-foreground font-extrabold">
                    <Tag className="w-3.5 h-3.5 text-theme-primary shrink-0" strokeWidth={2} />
                    <span>سعر الشراء (التكلفة)</span>
                  </label>
                  {costPrice !== "" && (
                    <span className="text-[10px] font-bold text-theme-primary truncate max-w-[110px]">
                      {formatArabicCurrency(costPrice)}
                    </span>
                  )}
                </div>

                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={formatInputDisplay(costPrice)}
                  onChange={(e) => handleCostChange(parseFormattedNumber(e.target.value))}
                  className="w-full px-3 py-2.5 bg-background border border-border/80 rounded-xl font-black text-sm outline-none focus:border-theme-primary text-foreground dir-ltr text-right font-mono transition-colors"
                />

                <div className="flex items-center gap-1.5 dir-ltr justify-end">
                  <button
                    type="button"
                    onClick={() => addAmount(costPrice, handleCostChange, 1000, true)}
                    className="px-2.5 py-1 bg-background hover:bg-primary/10 border border-border/70 rounded-lg text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    +000 (ألف)
                  </button>
                  <button
                    type="button"
                    onClick={() => addAmount(costPrice, handleCostChange, 1000000, true)}
                    className="px-2.5 py-1 bg-background hover:bg-primary/10 border border-border/70 rounded-lg text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    +000000 (مليون)
                  </button>
                </div>
              </div>

              {/* 2. الدفعة الأولى (المقدمة) */}
              <div className="p-3 rounded-2xl bg-secondary/30 border border-border/60 space-y-2 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1.5">
                  <label className="flex items-center gap-1.5 text-foreground font-extrabold">
                    <Wallet className="w-3.5 h-3.5 text-theme-primary shrink-0" strokeWidth={2} />
                    <span>المقدمة (الدفعة الأولى)</span>
                  </label>
                  {downPayment !== "" && (
                    <span className="text-[10px] font-bold text-theme-primary truncate max-w-[110px]">
                      {formatArabicCurrency(downPayment)}
                    </span>
                  )}
                </div>

                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={formatInputDisplay(downPayment)}
                  onChange={(e) => setDownPayment(parseFormattedNumber(e.target.value))}
                  className="w-full px-3 py-2.5 bg-background border border-border/80 rounded-xl font-black text-sm outline-none focus:border-theme-primary text-foreground dir-ltr text-right font-mono transition-colors"
                />

                <div className="flex items-center gap-1.5 dir-ltr justify-end">
                  <button
                    type="button"
                    onClick={() => addAmount(downPayment, setDownPayment, 1000, true)}
                    className="px-2.5 py-1 bg-background hover:bg-primary/10 border border-border/70 rounded-lg text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    +000 (ألف)
                  </button>
                  <button
                    type="button"
                    onClick={() => addAmount(downPayment, setDownPayment, 100000, false)}
                    className="px-2.5 py-1 bg-background hover:bg-primary/10 border border-border/70 rounded-lg text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    +100 ألف
                  </button>
                </div>
              </div>
            </div>

            {/* الصف الثالث: نسبة الفائدة + سعر البيع الكلي (متناظران تماماً) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {/* 3. نسبة الفائدة / الربح */}
              <div className="p-3 rounded-2xl bg-secondary/30 border border-border/60 space-y-2 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1.5">
                  <label className="flex items-center gap-1.5 text-foreground font-extrabold">
                    <Percent className="w-3.5 h-3.5 text-theme-primary shrink-0" strokeWidth={2} />
                    <span>نسبة الفائدة / الربح (%)</span>
                  </label>
                  <span className="text-[10px] font-bold text-muted-foreground">
                    تلقائي
                  </span>
                </div>

                <input
                  type="number"
                  inputMode="decimal"
                  placeholder="0"
                  value={profitRate}
                  onChange={(e) => handleProfitRateChange(e.target.value === "" ? "" : Number(e.target.value))}
                  className="w-full px-3 py-2.5 bg-background border border-border/80 rounded-xl font-black text-sm outline-none focus:border-theme-primary text-theme-primary dir-ltr text-right font-mono transition-colors"
                />

                <div className="flex items-center gap-1.5 dir-ltr justify-end">
                  {[10, 15, 20, 25].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleProfitRateChange(pct)}
                      className={`px-2 py-1 border rounded-lg text-[10px] font-extrabold transition-colors cursor-pointer ${
                        profitRate === pct
                          ? "bg-primary/15 border-theme-primary/40 text-theme-primary"
                          : "bg-background hover:bg-primary/10 border-border/70 text-muted-foreground hover:text-theme-primary"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. سعر البيع الكلي بالتقسيط */}
              <div className="p-3 rounded-2xl bg-secondary/30 border border-border/60 space-y-2 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-1.5">
                  <label className="flex items-center gap-1.5 text-foreground font-extrabold">
                    <Banknote className="w-3.5 h-3.5 text-theme-primary shrink-0" strokeWidth={2} />
                    <span>سعر البيع الكلي بالتقسيط</span>
                  </label>
                  {totalPriceInput !== "" && (
                    <span className="text-[10px] font-bold text-theme-primary truncate max-w-[110px]">
                      {formatArabicCurrency(totalPriceInput)}
                    </span>
                  )}
                </div>

                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={formatInputDisplay(totalPriceInput)}
                  onChange={(e) => handleTotalPriceInputChange(parseFormattedNumber(e.target.value))}
                  className="w-full px-3 py-2.5 bg-background border border-border/80 rounded-xl font-black text-sm outline-none focus:border-theme-primary text-foreground dir-ltr text-right font-mono transition-colors"
                />

                <div className="flex items-center gap-1.5 dir-ltr justify-end">
                  <button
                    type="button"
                    onClick={() => addAmount(totalPriceInput, handleTotalPriceInputChange, 1000, true)}
                    className="px-2.5 py-1 bg-background hover:bg-primary/10 border border-border/70 rounded-lg text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    +000 (ألف)
                  </button>
                  <button
                    type="button"
                    onClick={() => addAmount(totalPriceInput, handleTotalPriceInputChange, 1000000, true)}
                    className="px-2.5 py-1 bg-background hover:bg-primary/10 border border-border/70 rounded-lg text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    +000000 (مليون)
                  </button>
                </div>
              </div>
            </div>

            {/* الصف الرابع: مدة التقسيط أو مبلغ القسط الدوري (بطاقة كاملة ومتوازنة) */}
            <div className="p-3.5 rounded-2xl bg-secondary/35 border border-border/60 text-xs">
              {calcMode === "byDuration" ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <label className="flex items-center gap-2 text-foreground font-extrabold shrink-0">
                    <Hash className="w-4 h-4 text-theme-primary shrink-0" strokeWidth={2} />
                    <span>مدة التقسيط (بـ {getPeriodUnitText()}):</span>
                  </label>
                  <div className="flex items-center gap-2 flex-1 sm:max-w-xs">
                    <input
                      type="number"
                      min="1"
                      inputMode="numeric"
                      placeholder="0"
                      value={durationCount}
                      onChange={(e) => setDurationCount(e.target.value === "" ? "" : Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 bg-background border border-border/80 rounded-xl font-black text-sm outline-none focus:border-theme-primary text-foreground dir-ltr text-right font-mono transition-colors"
                    />
                    <span className="text-[11px] font-extrabold text-muted-foreground bg-background px-3 py-2.5 rounded-xl border border-border/70 shrink-0">
                      {getPeriodUnitText()}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-foreground font-extrabold">
                      <Banknote className="w-4 h-4 text-theme-primary shrink-0" strokeWidth={2} />
                      <span>مبلغ القسط الـ ({getPeriodSingleText()}) المطلوب:</span>
                    </label>
                    {customPayment !== "" && (
                      <span className="text-[11px] font-bold text-theme-primary">
                        {formatArabicCurrency(customPayment)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={formatInputDisplay(customPayment)}
                      onChange={(e) => setCustomPayment(parseFormattedNumber(e.target.value))}
                      className="flex-1 px-3.5 py-2.5 bg-background border border-border/80 rounded-xl font-black text-sm outline-none focus:border-theme-primary text-theme-primary dir-ltr text-right font-mono transition-colors"
                    />
                    <div className="flex items-center gap-1.5 dir-ltr justify-end shrink-0">
                      <button
                        type="button"
                        onClick={() => addAmount(customPayment, setCustomPayment, 1000, true)}
                        className="px-2.5 py-2 bg-background hover:bg-primary/10 border border-border/70 rounded-xl text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                      >
                        +000 (ألف)
                      </button>
                      <button
                        type="button"
                        onClick={() => addAmount(customPayment, setCustomPayment, 25000, false)}
                        className="px-2.5 py-2 bg-background hover:bg-primary/10 border border-border/70 rounded-xl text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary transition-colors cursor-pointer"
                      >
                        +25 ألف
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 3. بطاقة ملخص النتائج المباشرة */}
            <div className="bg-secondary/40 border border-border/70 p-4 rounded-3xl space-y-3 text-xs">
              {/* النتيجة الرئيسية */}
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-border/60">
                <div className="space-y-0.5">
                  <span className="block font-black text-foreground text-xs sm:text-sm">
                    مبلغ القسط الـ ({getPeriodSingleText()})
                  </span>
                  <span className="block text-[10px] font-semibold text-muted-foreground">
                    {formatArabicCurrency(results.periodicPayment) || "أدخل البيانات أعلاه للحساب"}
                  </span>
                </div>

                <div className="text-left shrink-0">
                  <span className="text-xl sm:text-2xl font-black text-theme-primary font-mono tracking-tight" dir="ltr">
                    {formatNum(results.periodicPayment)}{" "}
                    <span className="text-xs font-sans font-extrabold">د.ع</span>
                  </span>
                </div>
              </div>

              {/* تفصيل الدفعات الكاملة والدفعة الأخيرة المتبقية عند وجود فرق */}
              {results.hasFinalRemainderInstallment && (
                <div className="p-3 rounded-2xl bg-amber-500/8 border border-amber-500/25 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2 text-foreground/85 font-bold">
                    <span>الدفعات الكاملة:</span>
                    <span className="font-mono font-black" dir="ltr">
                      {results.fullInstallmentsCount} {getPeriodUnitText()} × {formatNum(results.periodicPayment)} د.ع
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-amber-700 dark:text-amber-400 font-black pt-1 border-t border-amber-500/15">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {getPeriodLastSingleText()} (#{results.calculatedInstallmentsCount}) المتبقي:
                      </span>
                    </span>
                    <div className="text-left">
                      <span className="font-mono block" dir="ltr">
                        {formatNum(results.finalInstallmentAmount)} د.ع
                      </span>
                      <span className="text-[10px] font-semibold opacity-85 block">
                        {formatArabicCurrency(results.finalInstallmentAmount)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* شبكة التفاصيل الأربعة */}
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-2xl bg-background/80 border border-border/60 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-muted-foreground">عدد الأقساط</span>
                  <span className="font-black text-theme-primary bg-primary/10 border border-primary/20 px-2.5 py-0.5 rounded-full text-[11px]">
                    {results.calculatedInstallmentsCount} {getPeriodUnitText()}
                  </span>
                </div>

                <div className="p-2.5 rounded-2xl bg-background/80 border border-border/60 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-muted-foreground">سعر البيع</span>
                  <span className="font-black text-foreground font-mono text-xs" dir="ltr">
                    {formatNum(results.totalFinalPrice)} د.ع
                  </span>
                </div>

                <div className="p-2.5 rounded-2xl bg-background/80 border border-border/60 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-muted-foreground">المتبقي للتقسيط</span>
                  <span className="font-black text-foreground font-mono text-xs" dir="ltr">
                    {formatNum(results.totalDue)} د.ع
                  </span>
                </div>

                <div className="p-2.5 rounded-2xl bg-emerald-500/8 border border-emerald-500/20 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                    <span>صافي الربح</span>
                  </span>
                  <span className="font-black text-emerald-700 dark:text-emerald-400 font-mono text-xs" dir="ltr">
                    {formatNum(results.profitAmount)} د.ع
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 4. تذييل الحاسبة والأزرار */}
          <div className="px-4 py-3.5 sm:px-6 border-t border-border/60 bg-secondary/25 flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-xs font-extrabold bg-secondary hover:bg-secondary/80 text-foreground border border-border/70 rounded-2xl transition-all active:scale-95 cursor-pointer"
            >
              إغلاق
            </button>

            <button
              type="button"
              onClick={handleCreateContract}
              className="flex-1 py-2.5 px-4 text-xs sm:text-sm bg-theme-gradient text-white font-black rounded-2xl hover:opacity-95 transition-all flex items-center justify-center gap-2 shadow-md shadow-primary/20 active:scale-[0.98] cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>تحويل إلى عقد جديد</span>
              <ArrowLeft className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}