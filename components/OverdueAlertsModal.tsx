"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  X,
  Search,
  MessageSquare,
  Bell,
  Clock,
  Package,
  Phone,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { auth } from "@/services/firebase";
import { getUserInstallments, getUserPayments } from "@/services/firestore";

interface UpcomingAlert {
  installmentId: string;
  customerId?: string;
  customerName: string;
  phoneNumber: string;
  productName: string;
  searchIndex: string;
  totalOverdueAmount: number;
  unpaidCount: number;
  hasTodayDue: boolean;
  maxDaysOverdue: number;
}

type OverdueFilterType = "all" | "today" | "past";

interface OverdueAlertsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function OverdueAlertsModal({
  isOpen,
  onClose,
}: OverdueAlertsModalProps) {
  const { user, userData } = useAuth() as any;
  const router = useRouter();
  const [overdueAlerts, setOverdueAlerts] = useState<UpcomingAlert[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [modalSearchQuery, setModalSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<OverdueFilterType>("all");

  // تحديد معرّف المالك الفعلي سواء للمالك أو للموظف
  const targetOwnerUid = useMemo(() => {
    if (userData?.role === "employee" && userData?.ownerUid) {
      return String(userData.ownerUid).trim();
    }
    return user?.uid || auth?.currentUser?.uid || null;
  }, [userData?.role, userData?.ownerUid, user?.uid]);

  // إغلاق النافذة عند الضغط على زر Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !targetOwnerUid) return;

    let cancelled = false;

    async function fetchOverdues() {
      setIsLoading(true);
      try {
        const [installments, payments] = await Promise.all([
          getUserInstallments(targetOwnerUid!),
          getUserPayments(targetOwnerUid!),
        ]);

        if (cancelled) return;

        // فهرسة الدفعات بـ Map<installmentId, Set<targetMonth>> لبحث فوري O(1) بدل الحلقات المتداخلة
        const paidTargetsByInst = new Map<string, Set<string>>();
        if (payments && payments.length > 0) {
          for (let i = 0; i < payments.length; i++) {
            const p = payments[i];
            if (!p.installmentId || !p.targetMonth) continue;
            let set = paidTargetsByInst.get(p.installmentId);
            if (!set) {
              set = new Set<string>();
              paidTargetsByInst.set(p.installmentId, set);
            }
            set.add(p.targetMonth);
          }
        }

        const now = new Date();
        const todayMidnight = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate()
        ).getTime();
        const list: UpcomingAlert[] = [];

        if (installments && installments.length > 0) {
          for (let idx = 0; idx < installments.length; idx++) {
            const inst = installments[idx];
            const installmentAmount = Number(inst.monthlyInstallment) || 0;
            const totalMonths = Number(inst.months) || 1;
            const calculatedRemainingDebt = Math.max(0, Number(inst.totalDue) || 0);

            if (!inst.startDate || calculatedRemainingDebt <= 0) continue;

            const [sYear, sMonth, sDay] = inst.startDate.split("-").map(Number);
            if (!sYear || !sMonth || !sDay) continue;

            const paymentSet = inst.id ? paidTargetsByInst.get(inst.id) : undefined;
            const paidMonthsSet =
              inst.paidMonths && inst.paidMonths.length > 0
                ? new Set(inst.paidMonths)
                : undefined;

            let contractOverdueSum = 0;
            let unpaidCount = 0;
            let hasTodayDue = false;
            let maxDaysOverdue = 0;

            for (let m = 0; m < totalMonths; m++) {
              let dueDateOnly: Date;
              if (inst.paymentPeriod === "daily") {
                dueDateOnly = new Date(sYear, sMonth - 1, sDay + m);
              } else if (inst.paymentPeriod === "weekly") {
                dueDateOnly = new Date(sYear, sMonth - 1, sDay + m * 7);
              } else {
                dueDateOnly = new Date(sYear, sMonth - 1 + m, sDay);
              }

              const dueDateMidnight = dueDateOnly.getTime();
              if (dueDateMidnight > todayMidnight) {
                // التواريخ تصاعدية، لذا يمكن التوقف مبكراً عند أول استحقاق مستقبلي
                break;
              }

              const y = dueDateOnly.getFullYear();
              const monthStr = String(dueDateOnly.getMonth() + 1).padStart(2, "0");
              const dayStr = String(dueDateOnly.getDate()).padStart(2, "0");
              const formattedFullDate = `${y}-${monthStr}-${dayStr}`;
              const formattedYearMonth = `${y}-${monthStr}`;

              const isPaid =
                Boolean(
                  paymentSet &&
                    (paymentSet.has(formattedFullDate) ||
                      paymentSet.has(formattedYearMonth))
                ) ||
                Boolean(
                  paidMonthsSet &&
                    (paidMonthsSet.has(formattedFullDate) ||
                      paidMonthsSet.has(formattedYearMonth))
                );

              if (!isPaid) {
                const diffDays = Math.floor(
                  (todayMidnight - dueDateMidnight) / 86400000
                );
                if (diffDays >= 0) {
                  contractOverdueSum += installmentAmount;
                  unpaidCount += 1;
                  if (diffDays === 0) hasTodayDue = true;
                  if (diffDays > maxDaysOverdue) maxDaysOverdue = diffDays;
                }
              }
            }

            if (unpaidCount > 0 && contractOverdueSum > 0) {
              const customerName = inst.customerName || "";
              const phoneNumber = inst.phoneNumber || "";
              const productName = inst.productName || "عقد أجهزة";

              list.push({
                installmentId: inst.id || "",
                customerId: (inst as any).customerId || "",
                customerName,
                phoneNumber,
                productName,
                searchIndex: `${customerName} ${phoneNumber} ${productName}`.toLowerCase(),
                totalOverdueAmount: Math.min(contractOverdueSum, calculatedRemainingDebt),
                unpaidCount,
                hasTodayDue,
                maxDaysOverdue,
              });
            }
          }
        }

        list.sort((a, b) => b.maxDaysOverdue - a.maxDaysOverdue);
        if (!cancelled) {
          setOverdueAlerts(list);
        }
      } catch (err) {
        console.error("خطأ في جلب التنبيهات:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchOverdues();
    return () => {
      cancelled = true;
    };
  }, [targetOwnerUid, isOpen]);

  // 🎯 حساب أرقام الإحصائيات للفلاتر في مرور واحد
  const { countToday, countPast } = useMemo(() => {
    let today = 0;
    let past = 0;
    for (let i = 0; i < overdueAlerts.length; i++) {
      if (overdueAlerts[i].hasTodayDue) today++;
      if (overdueAlerts[i].maxDaysOverdue > 0) past++;
    }
    return { countToday: today, countPast: past };
  }, [overdueAlerts]);

  // 🎯 تطبيق الفلترة بالنوع والبحث
  const modalFilteredAlerts = useMemo(() => {
    const q = modalSearchQuery.trim().toLowerCase();
    return overdueAlerts.filter((a) => {
      if (filterType === "today" && !a.hasTodayDue) return false;
      if (filterType === "past" && a.maxDaysOverdue <= 0) return false;
      if (q && !a.searchIndex.includes(q)) return false;
      return true;
    });
  }, [overdueAlerts, filterType, modalSearchQuery]);

  const handleQuickWhatsApp = (alert: UpcomingAlert) => {
    let cleanPhone = alert.phoneNumber.replace(/[^0-9]/g, "");
    if (cleanPhone.startsWith("0")) cleanPhone = "964" + cleanPhone.slice(1);
    const message = `مرحباً ${alert.customerName}، نود تذكيرك بأن لديك أقساط متأخرة لعقد (${alert.productName}) بإجمالي مبلغ ${Math.round(
      alert.totalOverdueAmount
    ).toLocaleString()} د.ع. يرجى المبادرة بالتسديد.`;
    window.open(
      `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`,
      "_blank"
    );
  };

  const handleOpenCustomerFile = (alert: UpcomingAlert) => {
    onClose();
    const targetId = alert.customerId || alert.installmentId;
    if (targetId) {
      router.push(`/customers/details?id=${encodeURIComponent(targetId)}`);
    } else {
      router.push(`/customers?search=${encodeURIComponent(alert.customerName)}`);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[999999] flex items-center justify-center p-3 sm:p-6 bg-black/65 h-[100dvh] w-screen overflow-hidden"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative mx-auto my-auto bg-card border border-border/80 rounded-3xl w-full sm:max-w-xl md:max-w-2xl max-h-[86vh] flex flex-col shadow-2xl overflow-hidden dir-rtl text-right font-sans"
      >
        {/* شريط علوي رفيع بلون الثيم */}
        <div className="h-1 w-full bg-theme-gradient shrink-0" />

        {/* 1. الترويسة */}
        <div className="px-4 py-3.5 sm:px-5 border-b border-border/60 flex items-center justify-between bg-secondary/25 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary/10 text-theme-primary border border-primary/20 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" strokeWidth={2} />
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-foreground">
                  قائمة المتعثرين والتنبيهات
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-primary/10 text-theme-primary border border-primary/20">
                  {modalFilteredAlerts.length} عقد
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground font-semibold">
                متابعة الأقساط المستحقة والمتأخرة وإرسال تذكير فوري
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-full bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-500 flex items-center justify-center transition-all active:scale-95 cursor-pointer border border-border/60 shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={2.2} />
          </button>
        </div>

        {/* 2. شريط التصفية والبحث */}
        <div className="px-4 py-3 sm:px-5 border-b border-border/50 bg-card/80 shrink-0 space-y-2.5">
          {/* أزرار الفلترة السريعة الموحدة مع الثيم */}
          <div className="grid grid-cols-3 gap-1.5 bg-secondary/55 p-1 rounded-2xl border border-border/50 text-[11px] sm:text-xs font-extrabold">
            <button
              onClick={() => setFilterType("all")}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl transition-all cursor-pointer ${
                filterType === "all"
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-background/50"
              }`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>الكل</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  filterType === "all"
                    ? "bg-white/20 text-white"
                    : "bg-background text-foreground/80"
                }`}
              >
                {overdueAlerts.length}
              </span>
            </button>

            <button
              onClick={() => setFilterType("today")}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl transition-all cursor-pointer ${
                filterType === "today"
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-background/50"
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>مستحق اليوم</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  filterType === "today"
                    ? "bg-white/20 text-white"
                    : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                }`}
              >
                {countToday}
              </span>
            </button>

            <button
              onClick={() => setFilterType("past")}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl transition-all cursor-pointer ${
                filterType === "past"
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-background/50"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
              <span>متأخر سابقاً</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  filterType === "past"
                    ? "bg-white/20 text-white"
                    : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                }`}
              >
                {countPast}
              </span>
            </button>
          </div>

          {/* حقل البحث */}
          <div className="relative">
            <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              placeholder="ابحث باسم الزبون، اسم المنتج أو رقم الهاتف..."
              value={modalSearchQuery}
              onChange={(e) => setModalSearchQuery(e.target.value)}
              className="w-full pr-10 pl-9 py-2.5 bg-secondary/45 hover:bg-secondary/65 focus:bg-background border border-border/60 rounded-2xl text-xs font-bold text-foreground placeholder:text-muted-foreground/80 focus:outline-none focus:border-theme-primary transition-all"
            />
            {modalSearchQuery && (
              <button
                type="button"
                onClick={() => setModalSearchQuery("")}
                aria-label="مسح البحث"
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 3. قائمة الإشعارات والكارتات */}
        <div className="p-4 sm:p-5 space-y-2.5 overflow-y-auto flex-1 min-h-0">
          {isLoading && overdueAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-2 text-primary">
              <Loader2 className="w-7 h-7 animate-spin" />
              <p className="text-xs font-bold text-muted-foreground">
                جاري فحص الأقساط المستحقة...
              </p>
            </div>
          ) : modalFilteredAlerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-secondary/70 border border-border/60 text-muted-foreground flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-theme-primary/70" />
              </div>
              <p className="text-xs font-extrabold text-foreground">
                لا توجد نتائج مطابقة للتصنيف
              </p>
              <p className="text-[11px] text-muted-foreground font-medium">
                جرّب تغيير تبويب التصفية أو مسح نص البحث
              </p>
            </div>
          ) : (
            modalFilteredAlerts.map((alert, index) => (
              <div
                key={alert.installmentId || index}
                onClick={() => handleOpenCustomerFile(alert)}
                className="group p-3.5 rounded-2xl bg-secondary/35 hover:bg-secondary/65 border border-border/60 hover:border-theme-primary/35 transition-colors duration-150 flex flex-col gap-2.5 cursor-pointer"
              >
                {/* الصف العلوي: اسم الزبون + المنتج + شارة الحالة */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <p className="font-black text-xs sm:text-sm text-foreground group-hover:text-theme-primary transition-colors truncate">
                      {alert.customerName}
                    </p>
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-primary/10 text-theme-primary border border-primary/15 truncate max-w-[180px]">
                      <Package className="w-3 h-3 shrink-0" />
                      <span className="truncate">{alert.productName}</span>
                    </span>
                  </div>

                  <span
                    className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                      alert.hasTodayDue
                        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"
                        : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        alert.hasTodayDue ? "bg-amber-500" : "bg-rose-500"
                      }`}
                    />
                    {alert.hasTodayDue
                      ? "مستحق اليوم"
                      : `تأخير ${alert.maxDaysOverdue} أيام`}
                  </span>
                </div>

                {/* الصف السفلي: المبلغ + عدد الأقساط + الهاتف + زر واتساب */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/40">
                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap text-[11px]">
                    <span className="text-rose-600 dark:text-rose-400 font-black text-xs sm:text-[13px]">
                      {Math.round(alert.totalOverdueAmount).toLocaleString()} د.ع
                    </span>

                    <span className="px-2 py-0.5 rounded-md bg-background/80 border border-border/60 text-muted-foreground font-extrabold text-[10px]">
                      {alert.unpaidCount} أقساط
                    </span>

                    <span
                      dir="ltr"
                      className="inline-flex items-center gap-1 text-muted-foreground font-mono font-bold text-[11px]"
                    >
                      <Phone className="w-3 h-3 text-muted-foreground/70" />
                      {alert.phoneNumber}
                    </span>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuickWhatsApp(alert);
                    }}
                    title="إرسال تذكير واتساب"
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold rounded-xl transition-all active:scale-95 shadow-sm shadow-emerald-600/20 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>واتساب</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* 4. تذييل النافذة */}
        <div className="px-4 py-3 sm:px-5 border-t border-border/60 bg-secondary/25 flex items-center justify-between shrink-0">
          <span className="text-[11px] font-bold text-muted-foreground">
            إجمالي النتائج:{" "}
            <strong className="text-foreground">{modalFilteredAlerts.length}</strong>
          </span>
          <button
            onClick={onClose}
            className="px-5 py-1.5 bg-secondary hover:bg-secondary/80 text-foreground font-extrabold text-xs rounded-xl border border-border/70 transition-all active:scale-95 cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
