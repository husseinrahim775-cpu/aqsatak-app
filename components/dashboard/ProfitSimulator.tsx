"use client";

import { useState, useMemo, useEffect } from "react";
import { motion } from "framer-motion";
import { Calculator, TrendingUp, Calendar, CalendarRange, Coins, RotateCcw } from "lucide-react";
import AnimatedNumber from "@/components/dashboard/AnimatedNumber";

interface ProfitSimulatorProps {
  initialCapital: number;
  currentCapital: number;
  defaultProfitMargin: number;
  monthlyCashFlow: number;
}

export default function ProfitSimulator({
  initialCapital = 1000000,
  defaultProfitMargin = 30,
}: ProfitSimulatorProps) {
  const [investment, setInvestment] = useState<number>(initialCapital || 1000000);
  const [profitMargin, setProfitMargin] = useState<number>(defaultProfitMargin || 30);
  const [reinvestRate, setReinvestRate] = useState<number>(100);
  const [isManualCapital, setIsManualCapital] = useState<boolean>(false);

  // مزامنة رأس المال ونسبة الربح تلقائياً عند تحميل البيانات أو تغيير فلتر نظام الفصل
  useEffect(() => {
    if (!isManualCapital && initialCapital > 0) {
      setInvestment(initialCapital);
    }
  }, [initialCapital, isManualCapital]);

  useEffect(() => {
    if (defaultProfitMargin > 0) {
      setProfitMargin(defaultProfitMargin);
    }
  }, [defaultProfitMargin]);

  // سقف ديناميكي للشريط يتوسع تلقائياً بلا أي حد أقصى
  const dynamicSliderMax = useMemo(() => {
    return Math.max(500_000_000, (initialCapital || 0) * 2, investment);
  }, [initialCapital, investment]);

  const handleCapitalInputChange = (rawValue: string) => {
    const digitsOnly = rawValue.replace(/[^\d]/g, "");
    const numericVal = digitsOnly ? Number(digitsOnly) : 0;
    setIsManualCapital(true);
    setInvestment(numericVal);
  };

  const handleResetCapital = () => {
    setIsManualCapital(false);
    setInvestment(initialCapital || 1000000);
  };

  const projections = useMemo(() => {
    const marginRatio = profitMargin / 100;
    const reinvestRatio = reinvestRate / 100;

    // نمو تراكمي على مدى 6، 12، 24 شهراً
    const calcCapital = (months: number) => {
      let current = investment;
      for (let i = 0; i < months; i++) {
        const monthlyProfit = current * (marginRatio / 12);
        current += monthlyProfit * reinvestRatio;
      }
      return Math.round(current);
    };

    const capital6M = calcCapital(6);
    const capital12M = calcCapital(12);
    const capital24M = calcCapital(24);

    return {
      months6: capital6M,
      months12: capital12M,
      months24: capital24M,
      profit12M: capital12M - investment,
    };
  }, [investment, profitMargin, reinvestRate]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 md:p-6 shadow-sm space-y-5 relative overflow-hidden"
    >
      {/* الترويسة الموحدة */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-border/60 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-extrabold text-base md:text-lg text-foreground">
              محاكي الأرباح التراكمية المستقبلي
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              توقع نمو رأس المال المستثمر بناءً على إعادة الاستثمار ونسبة الربح.
            </p>
          </div>
        </div>

        <div className="px-3.5 py-2 rounded-2xl bg-primary/10 text-primary border border-primary/20 text-xs font-black flex items-center gap-1.5">
          <TrendingUp className="w-4 h-4" />
          <span>
            عائد سنوي متوقع: +<AnimatedNumber value={projections.profit12M} suffix="د.ع" />
          </span>
        </div>
      </div>

      {/* أشرطة وحقول التحكم التفاعلية */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-secondary/40 p-4 rounded-2xl border border-border/60">
        {/* 1. رأس المال (حاوية Flexbox تمنع التداخل نهائياً) */}
        <div className="space-y-2">
          <div className="flex justify-between items-center text-xs font-bold gap-2">
            <span className="text-muted-foreground">رأس المال بالتقسيط:</span>
            {isManualCapital && initialCapital > 0 && (
              <button
                type="button"
                onClick={handleResetCapital}
                title="إرجاع لرأس المال الفعلي"
                className="inline-flex items-center gap-1 text-[10px] font-black text-primary hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>الفعلي</span>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-background border border-border focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition-all">
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={investment > 0 ? investment.toLocaleString("en-US") : ""}
              onChange={(e) => handleCapitalInputChange(e.target.value)}
              placeholder="0"
              className="w-full min-w-0 bg-transparent outline-none text-xs font-mono font-black text-primary text-right"
            />
            <span className="text-[10px] font-black text-muted-foreground bg-secondary/80 px-2 py-0.5 rounded-md shrink-0 select-none">
              د.ع
            </span>
          </div>

          <input
            type="range"
            min={100000}
            max={dynamicSliderMax}
            step={100000}
            value={Math.min(investment, dynamicSliderMax)}
            onChange={(e) => {
              setIsManualCapital(true);
              setInvestment(Number(e.target.value));
            }}
            className="w-full accent-primary cursor-pointer h-1.5 bg-secondary rounded-lg"
          />
        </div>

        {/* 2. هامش الربح السنوي */}
        <div className="flex flex-col justify-between space-y-2">
          <div className="flex justify-between items-center text-xs font-bold">
            <span className="text-muted-foreground">هامش الربح السنوي:</span>
            <span className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary font-mono font-black">
              {profitMargin}%
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            step={1}
            value={profitMargin}
            onChange={(e) => setProfitMargin(Number(e.target.value))}
            className="w-full accent-primary cursor-pointer h-1.5 bg-secondary rounded-lg"
          />
        </div>

        {/* 3. نسبة إعادة تدوير الأرباح */}
        <div className="flex flex-col justify-between space-y-2">
          <div className="flex justify-between items-center text-xs font-bold">
            <span className="text-muted-foreground">نسبة إعادة تدوير الأرباح:</span>
            <span className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary font-mono font-black">
              {reinvestRate}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={reinvestRate}
            onChange={(e) => setReinvestRate(Number(e.target.value))}
            className="w-full accent-primary cursor-pointer h-1.5 bg-secondary rounded-lg"
          />
        </div>
      </div>

      {/* كروت نتائج النمو التراكمي */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-4">
        {/* بعد 6 أشهر */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-4 bg-card border border-border hover:border-primary/40 rounded-2xl space-y-1.5 shadow-sm text-right transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-muted-foreground">بعد 6 أشهر</span>
            <Calendar className="w-4 h-4 text-primary" />
          </div>
          <p className="text-lg font-black text-foreground">
            <AnimatedNumber value={projections.months6} suffix="د.ع" />
          </p>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
            +<AnimatedNumber value={Math.max(0, projections.months6 - investment)} suffix="د.ع" /> أرباح
          </span>
        </motion.div>

        {/* بعد 12 شهراً */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-4 bg-primary/5 border-2 border-primary/30 rounded-2xl space-y-1.5 shadow-sm text-right"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-primary">بعد 12 شهراً (سنة)</span>
            <Coins className="w-4 h-4 text-primary" />
          </div>
          <p className="text-xl font-black text-primary">
            <AnimatedNumber value={projections.months12} suffix="د.ع" />
          </p>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
            +<AnimatedNumber value={Math.max(0, projections.profit12M)} suffix="د.ع" /> أرباح صافية
          </span>
        </motion.div>

        {/* بعد 24 شهراً */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-4 bg-card border border-border hover:border-primary/40 rounded-2xl space-y-1.5 shadow-sm text-right transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-muted-foreground">بعد 24 شهراً (سنتين)</span>
            <CalendarRange className="w-4 h-4 text-primary" />
          </div>
          <p className="text-lg font-black text-foreground">
            <AnimatedNumber value={projections.months24} suffix="د.ع" />
          </p>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
            +<AnimatedNumber value={Math.max(0, projections.months24 - investment)} suffix="د.ع" /> أرباح
          </span>
        </motion.div>
      </div>
    </motion.div>
  );
}