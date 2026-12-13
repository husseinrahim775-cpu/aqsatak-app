"use client";

import { useEffect, useState, useMemo } from "react";
import { db } from "@/services/firebase";
import {
  collection,
  getDocs,
  doc,
  updateDoc,
  deleteDoc,
  query,
  setDoc,
  getDoc,
} from "firebase/firestore";
import {
  CheckCircle2,
  XCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  UserCheck,
  ShieldAlert,
  Users,
  Trash2,
  Zap,
  MessageSquare,
  Image as ImageIcon,
  Upload,
  Crown,
  Calendar,
  Search,
  Copy,
  Check,
  Phone,
  Clock,
  SlidersHorizontal,
  Edit3,
  X,
  Download,
  AlertTriangle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";

interface UserAccount {
  id: string;
  email: string;
  name?: string;
  role?: string;
  status: "pending" | "active" | "disabled" | "rejected";
  createdAt?: any;
  subscription?: {
    planType?: "basic" | "plus" | "super";
    period?: string;
    startDate?: string;
    endDate?: string;
    isActive?: boolean;
  };
  phoneNumber?: string;
}

const PLAN_LABELS: Record<string, string> = {
  basic: "الأساسية (Basic)",
  plus: "بلس (Plus)",
  super: "السوبر (Super)",
};

const PLAN_SHORT_LABELS: Record<string, string> = {
  basic: "أساسي",
  plus: "بلس",
  super: "سوبر",
};

const DEFAULT_WA_REMINDER =
  "مرحباً {name}، نود تذكيرك بأن المتبقي على اشتراكك في نظام أقساطك (باقة {plan}) هو {days} يوم، وينتهي بتاريخ {endDate}. يرجى التجديد لضمان استمرار الخدمة.";

export default function AdminDashboardPage() {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // التبويب النشط
  const [activeTab, setActiveTab] = useState<"users" | "branding">("users");

  // البحث والفلترة والترتيب
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "pending" | "expiring" | "disabled"
  >("all");
  const [sortBy, setSortBy] = useState<"newest" | "expiring" | "name">("newest");

  // حالة النسخ السريع
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // حالات تغيير وإدارة الشعار المباشر للنظام
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [globalLogoUrl, setGlobalLogoUrl] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // نافذة تخصيص الاشتراك المتقدمة
  const [subModalUser, setSubModalUser] = useState<UserAccount | null>(null);
  const [modalPlanType, setModalPlanType] = useState<"basic" | "plus" | "super">("plus");
  const [modalDurationMode, setModalDurationMode] = useState<"months" | "days" | "date">("months");
  const [modalMonths, setModalMonths] = useState<number>(1);
  const [modalDays, setModalDays] = useState<number>(30);
  const [modalExactDate, setModalExactDate] = useState<string>("");
  const [extendFromCurrent, setExtendFromCurrent] = useState<boolean>(true);

  // نافذة تعديل بيانات العميل (الاسم والهاتف)
  const [editUserModal, setEditUserModal] = useState<UserAccount | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  // نافذة تخصيص رسالة التذكير بالواتساب
  const [waTemplateModal, setWaTemplateModal] = useState(false);
  const [waReminderTemplate, setWaReminderTemplate] = useState(DEFAULT_WA_REMINDER);

  // مزامنة الثيم وحجم الخط المحفوظين
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedTheme = localStorage.getItem("app_color_theme");
      if (savedTheme) {
        document.documentElement.setAttribute("data-theme", savedTheme);
        document.body.setAttribute("data-theme", savedTheme);
      }
      const savedWaTemplate = localStorage.getItem("admin_wa_reminder_template");
      if (savedWaTemplate) {
        setWaReminderTemplate(savedWaTemplate);
      }
    }
  }, []);

  // جلب كافة الحسابات واللوجو العام من Firestore
  const fetchUsers = async () => {
    setLoading(true);
    try {
      const usersRef = collection(db, "users");
      const q = query(usersRef);
      const querySnapshot = await getDocs(q);

      const userList: UserAccount[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        userList.push({
          id: docSnap.id,
          email: data.email || docSnap.id,
          name: data.name || data.companyName || "",
          role: data.role || "client",
          status: data.status || "pending",
          createdAt: data.createdAt || null,
          subscription: data.subscription || undefined,
          phoneNumber: data.phoneNumber || data.phone || "",
        });
      });

      setUsers(userList);

      const globalSettingsSnap = await getDoc(doc(db, "settings", "global"));
      if (globalSettingsSnap.exists()) {
        setGlobalLogoUrl(globalSettingsSnap.data().systemLogoUrl || "");
      }
    } catch (error) {
      console.error("خطأ في جلب الحسابات:", error);
      toast.error("حدث خطأ أثناء جلب قائمة الحسابات.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  // حساب الأيام المتبقية بدقة
  const getDaysLeft = (account: UserAccount) => {
    if (!account.subscription?.endDate) return 0;
    const subEnd = new Date(account.subscription.endDate);
    if (isNaN(subEnd.getTime())) return 0;
    return Math.ceil((subEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  };

  const isAdminAccount = (account: UserAccount) =>
    account.role === "admin" || account.email.toLowerCase() === "admin@aqsatak.com";

  // نسخ نص مع إشعار
  const handleCopyText = (text: string, key: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`تم نسخ ${label}`);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  // فتح نافذة تخصيص الاشتراك
  const openSubscriptionModal = (account: UserAccount) => {
    const daysLeft = getDaysLeft(account);
    setSubModalUser(account);
    setModalPlanType(account.subscription?.planType || "plus");
    setModalDurationMode("months");
    setModalMonths(1);
    setModalDays(30);
    setExtendFromCurrent(daysLeft > 0);

    const defaultFuture = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    setModalExactDate(defaultFuture.toISOString().slice(0, 10));
  };

  // حساب تاريخ الانتهاء المتوقع في النافذة
  const calculatedModalEndDate = useMemo(() => {
    if (!subModalUser) return new Date();
    const now = new Date();
    const currentEnd =
      subModalUser.subscription?.endDate && extendFromCurrent
        ? new Date(subModalUser.subscription.endDate)
        : now;
    const baseDate = currentEnd > now ? currentEnd : now;

    if (modalDurationMode === "date" && modalExactDate) {
      const parsed = new Date(modalExactDate);
      return isNaN(parsed.getTime()) ? now : parsed;
    }
    if (modalDurationMode === "days") {
      return new Date(baseDate.getTime() + (modalDays || 1) * 24 * 60 * 60 * 1000);
    }
    return new Date(baseDate.getTime() + (modalMonths || 1) * 30 * 24 * 60 * 60 * 1000);
  }, [subModalUser, modalDurationMode, modalMonths, modalDays, modalExactDate, extendFromCurrent]);

  // 👑 تحديث وتحديد باقة الاشتراك
  const handleUpdateSubscription = async (
    userId: string,
    planType: "basic" | "plus" | "super",
    daysOrDate: number | string,
    addOnTopOfExisting = false
  ) => {
    setUpdatingId(userId);
    try {
      const now = new Date();
      let endDate: Date;

      if (typeof daysOrDate === "string") {
        endDate = new Date(daysOrDate);
      } else {
        const targetUser = users.find((u) => u.id === userId);
        const existingEnd =
          addOnTopOfExisting && targetUser?.subscription?.endDate
            ? new Date(targetUser.subscription.endDate)
            : now;
        const baseDate = existingEnd > now ? existingEnd : now;
        endDate = new Date(baseDate.getTime() + daysOrDate * 24 * 60 * 60 * 1000);
      }

      const totalDays = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      const subData = {
        planType,
        period: totalDays >= 350 ? "yearly" : totalDays > 31 ? "custom" : "monthly",
        startDate: now.toISOString(),
        endDate: endDate.toISOString(),
        isActive: true,
      };

      const userRef = doc(db, "users", userId);
      await updateDoc(userRef, {
        subscription: subData,
        status: "active",
        updatedAt: new Date(),
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId ? { ...u, status: "active", subscription: subData as any } : u
        )
      );

      toast.success(
        `تم تفعيل باقة (${PLAN_SHORT_LABELS[planType]}) حتى ${endDate.toLocaleDateString("ar-IQ")} بنجاح!`
      );
      setSubModalUser(null);
    } catch (error) {
      console.error("خطأ في تحديث الاشتراك:", error);
      toast.error("حدث خطأ أثناء تحديد باقة الاشتراك.");
    } finally {
      setUpdatingId(null);
    }
  };

  // تحديث حالة الحساب (تفعيل، إيقاف مؤقت، رفض)
  const handleUpdateStatus = async (
    userId: string,
    newStatus: "active" | "disabled" | "rejected"
  ) => {
    setUpdatingId(userId);
    try {
      const userRef = doc(db, "users", userId);
      await updateDoc(userRef, {
        status: newStatus,
        updatedAt: new Date(),
      });

      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: newStatus } : u))
      );

      const statusLabels = {
        active: "تفعيل",
        disabled: "إيقاف",
        rejected: "رفض",
      };
      toast.success(`تم ${statusLabels[newStatus]} الحساب بنجاح!`);
    } catch (error) {
      console.error("خطأ في تغيير حالة الحساب:", error);
      toast.error("حدث خطأ أثناء تحديث حالة الحساب.");
    } finally {
      setUpdatingId(null);
    }
  };

  // حفظ تعديل اسم وهاتف العميل
  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserModal) return;

    setSavingUserEdit(true);
    try {
      const userRef = doc(db, "users", editUserModal.id);
      await updateDoc(userRef, {
        name: editName.trim(),
        phoneNumber: editPhone.trim(),
        updatedAt: new Date(),
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.id === editUserModal.id
            ? { ...u, name: editName.trim(), phoneNumber: editPhone.trim() }
            : u
        )
      );

      toast.success("تم تحديث بيانات العميل بنجاح!");
      setEditUserModal(null);
    } catch (err) {
      console.error("خطأ في تعديل بيانات العميل:", err);
      toast.error("حدث خطأ أثناء حفظ البيانات.");
    } finally {
      setSavingUserEdit(false);
    }
  };

  // 🗑️ حذف الحساب نهائياً
  const handleDeleteUser = async (userId: string, userEmail: string) => {
    if (!confirm(`هل أنت متأكد من حذف حساب (${userEmail}) نهائياً؟`)) return;

    setUpdatingId(userId);
    try {
      await deleteDoc(doc(db, "users", userId));
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      toast.success(`تم حذف حساب (${userEmail}) نهائياً من قاعدة البيانات.`);
    } catch (error) {
      console.error("خطأ في حذف الحساب:", error);
      toast.error("حدث خطأ أثناء حذف الحساب، يرجى المحاولة لاحقاً.");
    } finally {
      setUpdatingId(null);
    }
  };

  // إرسال تذكير واتساب بصيغة دولية صحيحة
  const handleSendWhatsAppReminder = (account: UserAccount) => {
    const raw = account.phoneNumber?.replace(/[^0-9]/g, "") || "";
    if (!raw) {
      toast.error("لا يوجد رقم هاتف مسجل لهذا العميل. يمكنك إضافته من زر التعديل.");
      setEditUserModal(account);
      setEditName(account.name || "");
      setEditPhone("");
      return;
    }

    let formattedPhone = raw;
    if (formattedPhone.startsWith("00")) formattedPhone = formattedPhone.slice(2);
    if (formattedPhone.startsWith("07") && formattedPhone.length === 11) {
      formattedPhone = "964" + formattedPhone.slice(1);
    }

    const daysLeft = Math.max(0, getDaysLeft(account));
    const planLabel = PLAN_SHORT_LABELS[account.subscription?.planType || "basic"] || "أساسي";
    const endDateStr = account.subscription?.endDate
      ? new Date(account.subscription.endDate).toLocaleDateString("ar-IQ")
      : "غير محدد";

    const msg = waReminderTemplate
      .replace(/\{name\}/g, account.name || "عزيزنا العميل")
      .replace(/\{days\}/g, String(daysLeft))
      .replace(/\{plan\}/g, planLabel)
      .replace(/\{endDate\}/g, endDateStr);

    window.open(`https://wa.me/${formattedPhone}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  // تصدير قائمة المشتركين إلى Excel (CSV)
  const handleExportCSV = () => {
    const headers = ["الاسم", "البريد الإلكتروني", "الهاتف", "الباقة", "الحالة", "الأيام المتبقية", "تاريخ الانتهاء"];
    const rows = filteredUsers.map((u) => {
      const days = isAdminAccount(u) ? "غير محدود" : String(Math.max(0, getDaysLeft(u)));
      const end = u.subscription?.endDate
        ? new Date(u.subscription.endDate).toLocaleDateString("ar-IQ")
        : "-";
      return [
        `"${(u.name || "بدون اسم").replace(/"/g, '""')}"`,
        `"${u.email}"`,
        `"${u.phoneNumber || "-"}"`,
        `"${PLAN_SHORT_LABELS[u.subscription?.planType || "basic"]}"`,
        `"${u.status}"`,
        `"${days}"`,
        `"${end}"`,
      ].join(",");
    });

    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `aqsatk_subscribers_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("تم تصدير قائمة المشتركين بنجاح!");
  };

  // 🖼️ رفع وتغيير الشعار الرسمي
  const handleLogoUpload = async () => {
    if (!logoFile) {
      toast.error("يرجى اختيار صورة الشعار أولاً.");
      return;
    }

    if (logoFile.size > 1 * 1024 * 1024) {
      toast.error("حجم الصورة كبير جداً! يرجى اختيار صورة أقل من 1 ميغابايت.");
      return;
    }

    try {
      setUploadingLogo(true);
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64Image = reader.result as string;
        await setDoc(doc(db, "settings", "global"), { systemLogoUrl: base64Image }, { merge: true });
        setGlobalLogoUrl(base64Image);
        setLogoFile(null);
        toast.success("تم تحديث الشعار الرسمي للموقع بنجاح!");
        setUploadingLogo(false);
      };
      reader.onerror = () => {
        toast.error("حدث خطأ أثناء قراءة ملف الصورة.");
        setUploadingLogo(false);
      };
      reader.readAsDataURL(logoFile);
    } catch (error) {
      console.error("خطأ في رفع اللوجو:", error);
      toast.error("حدث خطأ أثناء حفظ الشعار.");
      setUploadingLogo(false);
    }
  };

  // الإحصائيات
  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.status === "active").length;
    const pending = users.filter((u) => u.status === "pending").length;
    const disabled = users.filter((u) => u.status === "disabled" || u.status === "rejected").length;
    const expiringSoon = users.filter((u) => {
      if (isAdminAccount(u) || u.status !== "active") return false;
      const d = getDaysLeft(u);
      return d > 0 && d <= 7;
    }).length;
    return { total, active, pending, disabled, expiringSoon };
  }, [users]);

  // القائمة المفلترة والمرتبة
  const filteredUsers = useMemo(() => {
    return users
      .filter((u) => {
        const q = searchQuery.trim().toLowerCase();
        const matchesSearch =
          !q ||
          (u.name || "").toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.phoneNumber || "").includes(q);

        if (!matchesSearch) return false;

        if (statusFilter === "active") return u.status === "active";
        if (statusFilter === "pending") return u.status === "pending";
        if (statusFilter === "disabled") return u.status === "disabled" || u.status === "rejected";
        if (statusFilter === "expiring") {
          if (isAdminAccount(u)) return false;
          const d = getDaysLeft(u);
          return d <= 7;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "name") {
          return (a.name || a.email).localeCompare(b.name || b.email, "ar");
        }
        if (sortBy === "expiring") {
          const da = isAdminAccount(a) ? 99999 : getDaysLeft(a);
          const dbVal = isAdminAccount(b) ? 99999 : getDaysLeft(b);
          return da - dbVal;
        }
        const ta = a.createdAt?.seconds ? a.createdAt.seconds : new Date(a.createdAt || 0).getTime() / 1000;
        const tb = b.createdAt?.seconds ? b.createdAt.seconds : new Date(b.createdAt || 0).getTime() / 1000;
        return tb - ta;
      });
  }, [users, searchQuery, statusFilter, sortBy]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="max-w-7xl mx-auto space-y-5 md:space-y-6 pb-12 font-sans dir-rtl text-right relative"
    >
      {/* 1. ترويسة الصفحة الموحدة (مطابقة للإعدادات والداشبورد) */}
      <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 bg-card/85 backdrop-blur-xl p-4 sm:p-5 md:p-6 rounded-3xl border border-border shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5 md:w-6 md:h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl md:text-2xl font-black text-foreground tracking-tight">
              لوحة تحكم الإدارة العليا
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 font-bold">
              إدارة اشتراكات المكاتب، تمديد الباقات، والتنبيهات الفورية للمشتركين.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWaTemplateModal(true)}
            className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-secondary/70 hover:bg-secondary text-foreground border border-border text-xs font-black transition-all cursor-pointer"
          >
            <MessageSquare className="w-4 h-4 text-emerald-500" />
            <span>قالب الواتساب</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={users.length === 0}
            className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-secondary/70 hover:bg-secondary text-foreground border border-border text-xs font-black transition-all disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-primary" />
            <span>تصدير Excel</span>
          </button>

          <button
            type="button"
            onClick={fetchUsers}
            disabled={loading}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-theme-gradient text-white px-5 py-2.5 rounded-2xl font-black text-xs shadow-md shadow-primary/20 hover:opacity-95 transition-all disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span>تحديث القائمة</span>
          </button>
        </div>
      </div>

      {/* 2. شريط التبويبات الموحد */}
      <div className="flex items-center gap-1.5 bg-secondary/60 backdrop-blur-md border border-border p-1.5 rounded-2xl w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setActiveTab("users")}
          className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeTab === "users"
              ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
              : "text-muted-foreground hover:text-foreground hover:bg-card/60"
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>المشتركين والباقات ({users.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("branding")}
          className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeTab === "branding"
              ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
              : "text-muted-foreground hover:text-foreground hover:bg-card/60"
          }`}
        >
          <ImageIcon className="w-4 h-4 shrink-0" />
          <span>الشعار الرسمي للمنصة</span>
        </button>
      </div>

      {/* ============================================================ */}
      {/* التبويب 1: إدارة المشتركين والباقات                          */}
      {/* ============================================================ */}
      {activeTab === "users" && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* بطاقات الإحصائيات التفاعلية (اضغط للفلترة) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4">
            {[
              {
                id: "all",
                label: "إجمالي الحسابات",
                value: stats.total,
                icon: Users,
                iconColor: "text-primary",
                valueColor: "text-foreground",
              },
              {
                id: "active",
                label: "اشتراكات نشطة",
                value: stats.active,
                icon: UserCheck,
                iconColor: "text-emerald-500",
                valueColor: "text-emerald-600 dark:text-emerald-400",
              },
              {
                id: "pending",
                label: "طلبات معلقة",
                value: stats.pending,
                icon: ShieldAlert,
                iconColor: "text-amber-500",
                valueColor: "text-amber-600 dark:text-amber-400",
              },
              {
                id: "expiring",
                label: "ينتهي قريباً (≤7 أيام)",
                value: stats.expiringSoon,
                icon: Clock,
                iconColor: "text-orange-500",
                valueColor: "text-orange-600 dark:text-orange-400",
              },
              {
                id: "disabled",
                label: "موقوفة / مرفوضة",
                value: stats.disabled,
                icon: PauseCircle,
                iconColor: "text-rose-500",
                valueColor: "text-rose-600 dark:text-rose-400",
              },
            ].map((card) => {
              const Icon = card.icon;
              const isSelected = statusFilter === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setStatusFilter(card.id as any)}
                  className={`bg-card/90 backdrop-blur-md border p-4 rounded-3xl shadow-sm text-right transition-all cursor-pointer ${
                    isSelected
                      ? "border-primary ring-2 ring-primary/20 bg-primary/5"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-muted-foreground truncate">
                      {card.label}
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-secondary/60 flex items-center justify-center shrink-0">
                      <Icon className={`w-4 h-4 ${card.iconColor}`} />
                    </div>
                  </div>
                  <div className={`text-2xl font-black mt-2 font-mono ${card.valueColor}`}>
                    {card.value}
                  </div>
                </button>
              );
            })}
          </div>

          {/* شريط البحث والفلترة */}
          <div className="bg-card/90 backdrop-blur-md border border-border p-4 rounded-3xl shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم المكتب، البريد الإلكتروني، أو رقم الهاتف..."
                className="w-full pr-10 pl-8 py-2.5 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="px-3.5 py-2.5 bg-background border border-border rounded-2xl text-xs font-black text-foreground outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
              >
                <option value="newest">الترتيب: الأحدث تسجيلاً</option>
                <option value="expiring">الترتيب: الأقرب انتهاءً</option>
                <option value="name">الترتيب: الأبجدي (أ - ي)</option>
              </select>

              {(statusFilter !== "all" || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setSearchQuery("");
                  }}
                  className="px-3.5 py-2.5 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs font-black hover:bg-rose-500/20 transition-all cursor-pointer"
                >
                  إعادة ضبط الفلتر
                </button>
              )}
            </div>
          </div>

          {/* جدول الحسابات والاشتراكات */}
          <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-border/60 flex flex-wrap justify-between items-center gap-2">
              <h2 className="font-black text-sm md:text-base flex items-center gap-2 text-foreground">
                <Zap className="w-4 h-4 text-primary" />
                <span>قائمة مشتركين النظام ({filteredUsers.length})</span>
              </h2>
              <span className="text-[11px] font-bold text-muted-foreground">
                اضغط على &quot;تخصيص&quot; لتحديد الباقة والمدة بدقة
              </span>
            </div>

            {loading ? (
              <div className="p-12 text-center text-muted-foreground font-bold flex flex-col items-center gap-2">
                <RefreshCw className="w-6 h-6 animate-spin text-primary" />
                <span>جاري تحميل الحسابات والاشتراكات...</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-12 text-center text-muted-foreground font-bold">
                لا توجد حسابات مطابقة لخيارات البحث الحالية.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs whitespace-nowrap">
                  <thead className="bg-secondary/40 border-b border-border text-muted-foreground font-black">
                    <tr>
                      <th className="p-3.5">المكتب / العميل</th>
                      <th className="p-3.5">الباقة</th>
                      <th className="p-3.5">المدة المتبقية</th>
                      <th className="p-3.5">الحالة</th>
                      <th className="p-3.5 text-center">تفعيل سريع وتخصيص</th>
                      <th className="p-3.5 text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-bold">
                    {filteredUsers.map((account) => {
                      const isBusy = updatingId === account.id;
                      const isAccountAdmin = isAdminAccount(account);
                      const daysLeft = getDaysLeft(account);
                      const subEndStr = account.subscription?.endDate
                        ? new Date(account.subscription.endDate).toLocaleDateString("ar-IQ")
                        : null;

                      return (
                        <tr
                          key={account.id}
                          className="hover:bg-secondary/30 transition-colors group"
                        >
                          {/* اسم العميل / البريد / الهاتف */}
                          <td className="p-3.5">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-black text-foreground">
                                  {account.name || "مكتب بدون اسم"}
                                </span>
                                {isAccountAdmin && (
                                  <span className="px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400 text-[9px] font-black border border-purple-500/20 flex items-center gap-1">
                                    <ShieldCheck className="w-3 h-3" /> أدمن
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-mono">
                                <span dir="ltr">{account.email}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      account.email,
                                      `email_${account.id}`,
                                      "البريد الإلكتروني"
                                    )
                                  }
                                  className="text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                                  title="نسخ البريد الإلكتروني"
                                >
                                  {copiedKey === `email_${account.id}` ? (
                                    <Check className="w-3 h-3 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>

                              {account.phoneNumber && (
                                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono">
                                  <Phone className="w-3 h-3 text-primary" />
                                  <span dir="ltr">{account.phoneNumber}</span>
                                </div>
                              )}
                            </div>
                          </td>

                          {/* الباقة الحالية */}
                          <td className="p-3.5">
                            <span className="px-2.5 py-1 rounded-xl bg-primary/10 text-primary font-black text-[10px] border border-primary/20">
                              {PLAN_SHORT_LABELS[account.subscription?.planType || "basic"] || "أساسي"}
                            </span>
                          </td>

                          {/* الأيام المتبقية */}
                          <td className="p-3.5">
                            {isAccountAdmin ? (
                              <span className="px-2.5 py-1 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 font-black text-[10px] border border-purple-500/20">
                                غير محدود
                              </span>
                            ) : (
                              <div className="flex flex-col">
                                {daysLeft > 7 ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-black font-mono">
                                    {daysLeft} يوم متبقي
                                  </span>
                                ) : daysLeft > 0 ? (
                                  <span className="text-amber-600 dark:text-amber-400 font-black font-mono flex items-center gap-1">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    {daysLeft} يوم (قريب)
                                  </span>
                                ) : (
                                  <span className="text-rose-600 dark:text-rose-400 font-black">
                                    منتهي
                                  </span>
                                )}
                                {subEndStr && (
                                  <span className="text-[10px] text-muted-foreground font-mono mt-0.5">
                                    ينتهي: {subEndStr}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* الحالة */}
                          <td className="p-3.5">
                            {account.status === "active" && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                <CheckCircle2 className="w-3.5 h-3.5" /> نشط
                              </span>
                            )}
                            {account.status === "pending" && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                <ShieldAlert className="w-3.5 h-3.5" /> معلق
                              </span>
                            )}
                            {account.status === "disabled" && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                                <PauseCircle className="w-3.5 h-3.5" /> موقوف
                              </span>
                            )}
                            {account.status === "rejected" && (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black bg-secondary text-muted-foreground border border-border">
                                <XCircle className="w-3.5 h-3.5" /> مرفوض
                              </span>
                            )}
                          </td>

                          {/* أزرار التفعيل السريع + زر فتح نافذة التخصيص */}
                          <td className="p-3.5 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleUpdateSubscription(account.id, "basic", 30, true)}
                                className="px-2.5 py-1.5 bg-secondary/70 border border-border hover:border-primary hover:text-primary rounded-xl text-[10px] font-black transition-all cursor-pointer"
                                title="تمديد 30 يوم (أساسي)"
                              >
                                +شهر
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleUpdateSubscription(account.id, "plus", 90, true)}
                                className="px-2.5 py-1.5 bg-secondary/70 border border-border hover:border-primary hover:text-primary rounded-xl text-[10px] font-black transition-all cursor-pointer"
                                title="تمديد 3 أشهر (بلس)"
                              >
                                +3 أشهر
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleUpdateSubscription(account.id, "super", 365, true)}
                                className="px-2.5 py-1.5 bg-secondary/70 border border-border hover:border-primary hover:text-primary rounded-xl text-[10px] font-black transition-all cursor-pointer"
                                title="تمديد سنة كاملة (سوبر)"
                              >
                                +سنة
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openSubscriptionModal(account)}
                                className="px-3 py-1.5 bg-theme-gradient text-white rounded-xl text-[10px] font-black shadow-sm shadow-primary/20 hover:opacity-95 transition-all flex items-center gap-1 cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                <span>تخصيص</span>
                              </button>
                            </div>
                          </td>

                          {/* الإجراءات والتنبيه */}
                          <td className="p-3.5">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* تذكير واتساب */}
                              <button
                                type="button"
                                onClick={() => handleSendWhatsAppReminder(account)}
                                className="w-8 h-8 rounded-xl bg-emerald-500/10 hover:bg-emerald-600 text-emerald-600 hover:text-white border border-emerald-500/20 flex items-center justify-center transition-all cursor-pointer"
                                title="إرسال تذكير بالاشتراك عبر الواتساب"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </button>

                              {/* تعديل الاسم والهاتف */}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditUserModal(account);
                                  setEditName(account.name || "");
                                  setEditPhone(account.phoneNumber || "");
                                }}
                                className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border flex items-center justify-center transition-all cursor-pointer"
                                title="تعديل اسم المكتب أو رقم الهاتف"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>

                              {/* تفعيل / إيقاف */}
                              {account.status !== "active" ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUpdateStatus(account.id, "active")}
                                  className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 border border-emerald-500/20 flex items-center justify-center transition-all cursor-pointer"
                                  title="قبول وتفعيل الحساب"
                                >
                                  <PlayCircle className="w-4 h-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUpdateStatus(account.id, "disabled")}
                                  className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 border border-amber-500/20 flex items-center justify-center transition-all cursor-pointer"
                                  title="إيقاف الاشتراك مؤقتاً"
                                >
                                  <PauseCircle className="w-4 h-4" />
                                </button>
                              )}

                              {/* حذف نهائي */}
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteUser(account.id, account.email)}
                                className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border flex items-center justify-center transition-all cursor-pointer"
                                title="حذف الحساب نهائياً"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* التبويب 2: الشعار الرسمي للمنصة                             */}
      {/* ============================================================ */}
      {activeTab === "branding" && (
        <div className="bg-card/90 backdrop-blur-md border border-border p-5 md:p-6 rounded-3xl space-y-4 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-2 border-b border-border/60 pb-3">
            <ImageIcon className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-black text-foreground">
              تحديث الشعار واللوجو الرسمي للموقع كاملاً
            </h3>
          </div>

          <p className="text-xs text-muted-foreground font-bold">
            اختر صورة جديدة لرفعها لتتحدث تلقائياً كشعار رسمي للنظام لدى كافة المشتركين (الحد الأقصى 1 ميغابايت).
          </p>

          <div className="p-4 bg-secondary/30 border border-border/60 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl border border-border p-1.5 bg-background flex items-center justify-center shrink-0 shadow-sm">
                {globalLogoUrl ? (
                  <img src={globalLogoUrl} alt="Logo" className="w-full h-full object-contain" />
                ) : (
                  <ImageIcon className="w-7 h-7 text-muted-foreground" />
                )}
              </div>
              <div>
                <p className="text-xs font-black text-foreground">الشعار العام الحالي للمنظومة</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {logoFile ? `تم اختيار: ${logoFile.name}` : "لم يتم اختيار ملف جديد بعد"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
              <label className="px-4 py-2.5 bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-2xl text-xs font-black cursor-pointer transition-all flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-primary" />
                <span>اختيار صورة</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleLogoUpload}
                disabled={uploadingLogo || !logoFile}
                className="py-2.5 px-5 bg-theme-gradient text-white text-xs font-black rounded-2xl hover:opacity-95 disabled:opacity-50 shadow-md shadow-primary/20 flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{uploadingLogo ? "جاري الرفع..." : "حفظ الشعار المباشر"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* Modal 1: نافذة تخصيص الاشتراك والمدة المخصصة                 */}
      {/* ============================================================ */}
      <AnimatePresence>
        {subModalUser && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[999] flex items-center justify-center p-4 dir-rtl"
            onClick={() => setSubModalUser(null)}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-card border border-border rounded-3xl p-5 md:p-6 max-w-md w-full space-y-4 shadow-2xl text-right"
            >
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-foreground">تخصيص باقة الاشتراك</h3>
                    <p className="text-[11px] text-muted-foreground font-bold truncate max-w-[230px]">
                      {subModalUser.name || subModalUser.email}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubModalUser(null)}
                  className="p-1.5 rounded-xl bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* اختيار نوع الباقة */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-foreground block">1. اختر نوع الباقة:</label>
                <div className="grid grid-cols-3 gap-2">
                  {(["basic", "plus", "super"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setModalPlanType(p)}
                      className={`p-2.5 rounded-2xl border text-xs font-black transition-all cursor-pointer ${
                        modalPlanType === p
                          ? "bg-theme-gradient text-white border-transparent shadow-sm"
                          : "bg-secondary/40 border-border text-foreground hover:border-primary/40"
                      }`}
                    >
                      {PLAN_SHORT_LABELS[p]}
                    </button>
                  ))}
                </div>
              </div>

              {/* طريقة تحديد المدة */}
              <div className="space-y-2">
                <label className="text-xs font-black text-foreground block">2. طريقة تحديد المدة:</label>
                <div className="grid grid-cols-3 gap-1.5 bg-secondary/50 p-1 rounded-2xl border border-border">
                  {[
                    { id: "months", label: "بالأشهر" },
                    { id: "days", label: "بالأيام" },
                    { id: "date", label: "تاريخ محدد" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setModalDurationMode(m.id as any)}
                      className={`py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                        modalDurationMode === m.id
                          ? "bg-card text-primary shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {modalDurationMode === "months" && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 3, 6, 12].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setModalMonths(m)}
                          className={`py-2 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                            modalMonths === m
                              ? "bg-primary/10 border-primary text-primary"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          {m === 12 ? "سنة" : `${m} شهر`}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={modalMonths}
                      onChange={(e) => setModalMonths(Math.max(1, Number(e.target.value)))}
                      placeholder="عدد الأشهر"
                      className="w-full p-2.5 bg-background border border-border rounded-2xl text-xs font-black text-center font-mono outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                )}

                {modalDurationMode === "days" && (
                  <div className="pt-1">
                    <input
                      type="number"
                      min="1"
                      max="1825"
                      value={modalDays}
                      onChange={(e) => setModalDays(Math.max(1, Number(e.target.value)))}
                      placeholder="عدد الأيام (مثال: 15 أو 45)"
                      className="w-full p-2.5 bg-background border border-border rounded-2xl text-xs font-black text-center font-mono outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                )}

                {modalDurationMode === "date" && (
                  <div className="pt-1">
                    <input
                      type="date"
                      value={modalExactDate}
                      onChange={(e) => setModalExactDate(e.target.value)}
                      className="w-full p-2.5 bg-background border border-border rounded-2xl text-xs font-black text-center font-mono outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                )}
              </div>

              {/* خيار الإضافة فوق المدة المتبقية */}
              {modalDurationMode !== "date" && getDaysLeft(subModalUser) > 0 && (
                <label className="flex items-center justify-between p-3 rounded-2xl bg-secondary/40 border border-border cursor-pointer">
                  <span className="text-xs font-bold text-foreground">
                    إضافة المدة فوق الأيام المتبقية حالياً ({getDaysLeft(subModalUser)} يوم)
                  </span>
                  <input
                    type="checkbox"
                    checked={extendFromCurrent}
                    onChange={(e) => setExtendFromCurrent(e.target.checked)}
                    className="w-4 h-4 accent-primary cursor-pointer"
                  />
                </label>
              )}

              {/* معاينة تاريخ الانتهاء */}
              <div className="p-3 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-primary" />
                  <span>تاريخ الانتهاء الجديد:</span>
                </span>
                <span className="text-xs font-black text-primary font-mono">
                  {calculatedModalEndDate.toLocaleDateString("ar-IQ")}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSubModalUser(null)}
                  className="flex-1 py-2.5 rounded-2xl bg-secondary text-foreground text-xs font-black cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={updatingId === subModalUser.id}
                  onClick={() => {
                    if (modalDurationMode === "date") {
                      handleUpdateSubscription(subModalUser.id, modalPlanType, modalExactDate, false);
                    } else if (modalDurationMode === "days") {
                      handleUpdateSubscription(
                        subModalUser.id,
                        modalPlanType,
                        modalDays,
                        extendFromCurrent
                      );
                    } else {
                      handleUpdateSubscription(
                        subModalUser.id,
                        modalPlanType,
                        modalMonths * 30,
                        extendFromCurrent
                      );
                    }
                  }}
                  className="flex-1 py-2.5 rounded-2xl bg-theme-gradient text-white text-xs font-black shadow-md shadow-primary/20 hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  تأكيد وتفعيل الباقة
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============================================================ */}
      {/* Modal 2: تعديل اسم المكتب ورقم الهاتف                        */}
      {/* ============================================================ */}
      <AnimatePresence>
        {editUserModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[999] flex items-center justify-center p-4 dir-rtl"
            onClick={() => setEditUserModal(null)}
          >
            <motion.form
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveUserEdit}
              className="bg-card border border-border rounded-3xl p-5 md:p-6 max-w-md w-full space-y-4 shadow-2xl text-right"
            >
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-primary" />
                  <span>تعديل بيانات المشترك</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setEditUserModal(null)}
                  className="p-1.5 rounded-xl bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">
                    اسم المكتب / العميل
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="مثال: مكتب النور للتقسيط"
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">
                    رقم الهاتف (للواتساب)
                  </label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="07700000000"
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold font-mono outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditUserModal(null)}
                  className="flex-1 py-2.5 rounded-2xl bg-secondary text-foreground text-xs font-black cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingUserEdit}
                  className="flex-1 py-2.5 rounded-2xl bg-theme-gradient text-white text-xs font-black shadow-md shadow-primary/20 hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {savingUserEdit ? "جاري الحفظ..." : "حفظ التعديلات"}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============================================================ */}
      {/* Modal 3: تخصيص قالب تذكير الواتساب                          */}
      {/* ============================================================ */}
      <AnimatePresence>
        {waTemplateModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[999] flex items-center justify-center p-4 dir-rtl"
            onClick={() => setWaTemplateModal(false)}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-card border border-border rounded-3xl p-5 md:p-6 max-w-md w-full space-y-4 shadow-2xl text-right"
            >
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-emerald-500" />
                  <span>قالب رسالة تذكير الواتساب</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setWaTemplateModal(false)}
                  className="p-1.5 rounded-xl bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <textarea
                rows={4}
                value={waReminderTemplate}
                onChange={(e) => setWaReminderTemplate(e.target.value)}
                className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none resize-none focus:ring-2 focus:ring-primary/30"
              />

              <div className="flex flex-wrap gap-1.5">
                {[
                  { tag: "{name}", label: "اسم العميل" },
                  { tag: "{days}", label: "الأيام المتبقية" },
                  { tag: "{plan}", label: "الباقة" },
                  { tag: "{endDate}", label: "تاريخ الانتهاء" },
                ].map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => setWaReminderTemplate((prev) => `${prev} ${v.tag}`)}
                    className="px-2.5 py-1 rounded-xl bg-secondary hover:bg-primary/10 hover:text-primary border border-border text-[10px] font-black cursor-pointer"
                  >
                    + {v.label} ({v.tag})
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setWaReminderTemplate(DEFAULT_WA_REMINDER)}
                  className="px-3.5 py-2.5 rounded-2xl bg-secondary text-muted-foreground hover:text-foreground text-xs font-black cursor-pointer"
                >
                  استعادة الافتراضي
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem("admin_wa_reminder_template", waReminderTemplate);
                    toast.success("تم حفظ قالب رسالة الواتساب!");
                    setWaTemplateModal(false);
                  }}
                  className="flex-1 py-2.5 rounded-2xl bg-theme-gradient text-white text-xs font-black shadow-md shadow-primary/20 cursor-pointer"
                >
                  حفظ القالب
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}