"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  getPublicStatementByToken,
  PublicStatementData,
} from "@/services/firestore";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar,
  Package,
  Phone,
  MessageSquare,
  Receipt,
  ShieldCheck,
} from "lucide-react";

function StatementContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("k") || "";

  const [statement, setStatement] = useState<PublicStatementData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    async function load() {
      if (!token) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      const data = await getPublicStatementByToken(token);
      if (!data) {
        setNotFound(true);
      } else {
        setStatement(data);
      }
      setLoading(false);
    }
    load();
  }, [token]);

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

  const isCompleted = statement.remainingDue <= 0;
  const todayStr = new Date().toISOString().split("T")[0];
  const isOverdue =
    !isCompleted &&
    Boolean(statement.nextDueDate) &&
    statement.nextDueDate < todayStr;

  const progressPercent =
    statement.totalContractAmount > 0
      ? Math.min(
          100,
          Math.round((statement.totalPaid / statement.totalContractAmount) * 100)
        )
      : 100;

  const periodLabel =
    statement.paymentPeriod === "daily"
      ? "قسط يومي"
      : statement.paymentPeriod === "weekly"
      ? "قسط أسبوعي"
      : "قسط شهري";

  const handleWhatsAppSupport = () => {
    let cleanPhone = (statement.companyPhone || "").replace(/[^0-9]/g, "");
    if (cleanPhone.startsWith("0")) cleanPhone = "964" + cleanPhone.slice(1);
    const text = `مرحباً ${statement.companyName}، أنا الزبون (${statement.customerName}) بخصوص عقد (${statement.productName}).`;
    window.open(
      `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`,
      "_blank"
    );
  };

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full bg-background text-foreground overflow-y-auto py-5 px-3.5 sm:px-6 font-sans"
    >
      <div className="max-w-lg mx-auto space-y-4 pb-10">
        {/* 1. ترويسة المحل / الشركة */}
        <div className="bg-card border border-border rounded-3xl p-4 sm:p-5 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {statement.companyLogoUrl ? (
              <img
                src={statement.companyLogoUrl}
                alt={statement.companyName}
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

        {/* 2. بطاقة ملخص العميل والعقد */}
        <div className="bg-card border border-border rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-3.5">
            <div>
              <span className="text-[10px] font-bold text-muted-foreground">
                كشف حساب الزبون
              </span>
              <h2 className="text-base sm:text-lg font-black text-foreground">
                {statement.customerName}
              </h2>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-primary/10 text-theme-primary text-xs font-extrabold border border-primary/20">
              <Package className="w-3.5 h-3.5" />
              <span>{statement.productName}</span>
            </span>
          </div>

          {/* شريط نسبة التسديد */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-muted-foreground">نسبة التسديد</span>
              <span className="text-theme-primary">{progressPercent}%</span>
            </div>
            <div className="w-full h-2.5 bg-secondary rounded-full overflow-hidden">
              <div
                style={{ width: `${progressPercent}%` }}
                className="h-full bg-theme-gradient rounded-full transition-all duration-500"
              />
            </div>
          </div>

          {/* الأرقام المالية الثلاثة */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="p-3 rounded-2xl bg-secondary/45 border border-border/60 text-center space-y-0.5">
              <span className="block text-[10px] font-bold text-muted-foreground">
                المبلغ الكلي
              </span>
              <span className="block text-xs sm:text-sm font-black text-foreground">
                {Math.round(statement.totalContractAmount).toLocaleString()}
              </span>
              <span className="block text-[9px] text-muted-foreground font-bold">
                د.ع
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-center space-y-0.5">
              <span className="block text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                المسدد
              </span>
              <span className="block text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400">
                {Math.round(statement.totalPaid).toLocaleString()}
              </span>
              <span className="block text-[9px] text-emerald-600/80 font-bold">
                د.ع
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-center space-y-0.5">
              <span className="block text-[10px] font-bold text-rose-700 dark:text-rose-400">
                المتبقي
              </span>
              <span className="block text-xs sm:text-sm font-black text-rose-600 dark:text-rose-400">
                {Math.round(statement.remainingDue).toLocaleString()}
              </span>
              <span className="block text-[9px] text-rose-600/80 font-bold">
                د.ع
              </span>
            </div>
          </div>

          {/* موعد الدفعة القادمة */}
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
                    {isOverdue ? "موعد القسط المستحق" : "موعد الدفعة القادمة"} ({periodLabel})
                  </span>
                  <span className="block text-xs sm:text-sm font-black text-foreground">
                    {statement.nextDueDate || "غير محدد"}
                  </span>
                </div>
              </div>

              <div className="text-left">
                <span className="block text-[10px] font-bold text-muted-foreground">
                  قيمة القسط
                </span>
                <span className="block text-xs sm:text-sm font-black text-theme-primary">
                  {Math.round(statement.monthlyInstallment).toLocaleString()} د.ع
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 3. سجل الدفعات المسددة */}
        <div className="bg-card border border-border rounded-3xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-theme-primary" />
              <h3 className="text-xs sm:text-sm font-black text-foreground">
                سجل الدفعات ({statement.payments.length})
              </h3>
            </div>
            <span className="text-[10px] font-bold text-muted-foreground">
              محدّث تلقائياً
            </span>
          </div>

          {statement.payments.length === 0 ? (
            <p className="text-center text-xs text-muted-foreground py-6 font-medium">
              لا توجد دفعات مسجلة حتى الآن
            </p>
          ) : (
            <div className="space-y-2">
              {statement.payments.map((pay, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-2xl bg-secondary/35 border border-border/50 flex items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <span className="block text-xs font-extrabold text-foreground">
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
                    className={`text-xs sm:text-sm font-black ${
                      pay.isPenalty
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {pay.isPenalty ? "+" : ""}
                    {Math.round(pay.amount).toLocaleString()} د.ع
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4. زر التواصل مع المحل */}
        {statement.companyPhone && (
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