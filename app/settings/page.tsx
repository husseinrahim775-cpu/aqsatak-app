"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import packageJson from "@/package.json";
import { useTheme } from "next-themes";
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { 
  Store, 
  Percent, 
  Moon, 
  Sun, 
  Save, 
  CheckCircle2,
  Download,
  Upload,
  MessageSquare,
  Key,
  Database,
  Loader2,
  Bot,
  FileText,
  Phone,
  MapPin,
  UserPlus,
  Shield,
  Trash2,
  Mail,
  Lock,
  UserCheck,
  CloudUpload,
  CloudDownload,
  Check,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Settings,
  Zap,
  ShieldCheck,
  Printer,
  CreditCard,
  Receipt,
  HardDrive,
  Wifi,
  Usb,
  Network,
  Type,
  Palette,
  Bell
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  getUserInstallments, 
  getUserPayments, 
  getUserTreasuryTransactions,
  getAvailableInventory,
  addInstallmentRecord, 
  addPaymentRecord,
  addSystemUser,
  getSystemUsers,
  deleteSystemUser,
  getCompanySettings,
  saveCompanySettings,
  SystemUser
} from "@/services/firestore";
import { updateSavedAccountPinState } from "@/services/accountSwitcher";
import { getAuth, sendPasswordResetEmail } from "firebase/auth";
import { doc, getDoc, setDoc, collection, query, where, getDocs, writeBatch } from "firebase/firestore";
import { db } from "@/services/firebase";
import { toast } from "sonner";
import { requestNotificationPermission } from "@/services/notifications";

// 🎨 قائمة ثيمات كومبو الألوان المخصصة v14 (مع التدرجات الملونة الحقيقية)
const V14_COMBO_THEMES = [
  { 
    id: "orange", 
    name: "ثيم v14 الناري الأصلي", 
    color: "from-orange-500 to-red-500", 
    previewBg: "linear-gradient(135deg, #f97316 0%, #ef4444 100%)",
    desc: "التدرج الناري الأصلي (البرتقالي والأحمر) الخاص ببطاقات السلايد بار والشريط العلوي" 
  },
  { 
    id: "emerald", 
    name: "ثيم v14 الزمردي الملكي", 
    color: "from-emerald-500 to-teal-600", 
    previewBg: "linear-gradient(135deg, #10b981 0%, #0d9488 100%)",
    desc: "تدرج الأخضر الزمردي الفاخر" 
  },
  { 
    id: "blue", 
    name: "ثيم v14 الأزرق النيون", 
    color: "from-blue-500 to-indigo-600", 
    previewBg: "linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%)",
    desc: "تدرج الأزرق الملكي العصري" 
  },
  { 
    id: "purple", 
    name: "ثيم v14 الأرجواني الإمبراطوري", 
    color: "from-purple-500 to-fuchsia-600", 
    previewBg: "linear-gradient(135deg, #a855f7 0%, #c026d3 100%)",
    desc: "تدرج البنفسجي الفاخر عالي التباين" 
  },
  { 
    id: "amber", 
    name: "ثيم v14 الذهبي الدافئ", 
    color: "from-amber-400 to-orange-500", 
    previewBg: "linear-gradient(135deg, #fbbf24 0%, #f97316 100%)",
    desc: "تدرج الذهبي والبرونزي المميز" 
  },
  { 
    id: "rose", 
    name: "ثيم v14 الوردي الحديث", 
    color: "from-rose-500 to-pink-600", 
    previewBg: "linear-gradient(135deg, #f43f5e 0%, #db2777 100%)",
    desc: "تدرج الوردي العصري الجذاب" 
  },
];

export default function SettingsPage() {
  const { user, userData } = useAuth() as any;
  const { theme, setTheme } = useTheme();
  const [saved, setSaved] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [uploadingToDrive, setUploadingToDrive] = useState(false);
  const [downloadingFromDrive, setDownloadingFromDrive] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const isExchangingCodeRef = useRef(false);

  // 🔔 حالة إشعارات FCM والتفعيل
  const [isNotifActive, setIsNotifActive] = useState(false);
  const [loadingNotif, setLoadingNotif] = useState(false);

  // 1. فحص حالة الأذونات عند فتح الصفحة (للأندرويد والويب)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      PushNotifications.checkPermissions().then((res) => {
        if (res.receive === 'granted') {
          setIsNotifActive(true);
        }
      });
    } else if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") {
        setIsNotifActive(true);
      }
    }
  }, []);

  // 2. دالة تفعيل الإشعارات عند الضغط على الزر
  const handleEnableNotifications = async () => {
    setLoadingNotif(true);

    // 📱 في حال كان التطبيق يعمل على أندرويد (Capacitor Native)
    if (Capacitor.isNativePlatform()) {
      try {
        const permResult = await PushNotifications.requestPermissions();
        if (permResult.receive === 'granted') {
          await PushNotifications.register();
          setIsNotifActive(true);
          toast.success("تم تفعيل إشعارات التطبيق بنجاح!");
        } else {
          toast.error("تم رفض إذن الإشعارات من إعدادات الهاتف.");
        }
      } catch (e) {
        toast.error("حدث خطأ أثناء طلب إذن الإشعارات.");
      } finally {
        setLoadingNotif(false);
      }
      return;
    }

    // 🌐 في حال كان التطبيق يعمل على المتصفح العادي
    const token = await requestNotificationPermission();
    setLoadingNotif(false);

    if (token) {
      setIsNotifActive(true);
      toast.success("تم تفعيل الإشعارات الفورية بنجاح!");
    } else {
      toast.error("لم يتم منح إذن الإشعارات، يرجى التفعيل من إعدادات المتصفح.");
    }
  };

  // 🔄 حالات نافذة وشريط تقدم الاستعادة التفاعلي
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState(0);
  const [restoreStatusText, setRestoreStatusText] = useState("");

  // 🔤 حالة حجم الخط بالمنظومة
  const [fontSize, setFontSize] = useState<"normal" | "medium" | "large" | "xlarge">("normal");

  // 🎨 حالة كومبو ألوان ثيم النظام المخصص لكل موظف
  const [colorTheme, setColorTheme] = useState<string>("orange");

  // إيميل الأدمن الرئيسي
  const ADMIN_EMAIL = "admin@aqsatak.com";
  
  // 🔒 فحص أمني دقيق للتمييز بين الموظف، صاحب المكتب، والأدمن العام للنظام
  const isEmployee = userData?.role === "employee";
  const isSystemAdmin = userData?.role === "admin" || user?.email === ADMIN_EMAIL;
  const isOwner = !isEmployee;

  // 🗂️ حالة التحكم بالبطاقات المطوية
  const [openSections, setOpenSections] = useState<{ [key: string]: boolean }>({
    subscriptionInfo: false,
    updates: false,
    security: false,
    employees: false,
    company: false,
    hardware: false,
    whatsapp: false,
    financial: false,
    appearance: false,
    backup: false,
  });

  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getOwnerUid = () => {
    if (isEmployee) {
      const activeSession = sessionStorage.getItem("active_session");
      if (activeSession) {
        try {
          const parsed = JSON.parse(activeSession);
          if (parsed.ownerUid) return parsed.ownerUid;
        } catch (e) {}
      }
      return userData?.ownerUid || null;
    }
    return user?.uid || null;
  };

  const getDriveRedirectUri = () => {
    if (typeof window !== "undefined") {
      if (window.location.origin.includes("127.0.0.1:39200")) {
        return "http://127.0.0.1:39200/settings";
      }
      return `${window.location.origin}/settings`;
    }
    return "http://127.0.0.1:39200/settings";
  };

  const getGoogleApiEndpoint = () => {
    if (typeof window !== "undefined") {
      const isDesktop =
        window.location.origin.includes("127.0.0.1:39200") ||
        window.location.protocol === "file:";
      return isDesktop
        ? "https://aqsatak-app.vercel.app/api/google/refresh"
        : "/api/google/refresh";
    }
    return "/api/google/refresh";
  };

  // 🔄 دالة تجديد توكن Google Drive تلقائياً عبر Refresh Token دون إنهاء الجلسة
  const refreshGoogleToken = async (ownerUid: string): Promise<string | null> => {
    try {
      const ownerSnap = await getDoc(doc(db, "users", ownerUid));
      const refreshToken = ownerSnap.exists() ? ownerSnap.data()?.gdriveRefreshToken : null;
      if (!refreshToken) return null;

      const res = await fetch(getGoogleApiEndpoint(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });

      if (!res.ok) return null;

      const data = await res.json();
      if (data.accessToken) {
        localStorage.setItem("google_drive_access_token", data.accessToken);
        await setDoc(
          doc(db, "users", ownerUid),
          {
            gdriveAccessToken: data.accessToken,
            ...(data.refreshToken ? { gdriveRefreshToken: data.refreshToken } : {}),
          },
          { merge: true }
        );
        setIsDriveConnected(true);
        return data.accessToken;
      }
      return null;
    } catch (error) {
      console.error("خطأ في تجديد توكن Google Drive:", error);
      return null;
    }
  };

  // 📧 جلب البريد الإلكتروني المربوط بحساب Google Drive وحفظه
  const fetchAndSaveDriveEmail = async (
    accessToken: string,
    ownerUid: string | null,
    hasRetried = false
  ): Promise<string | null> => {
    try {
      const res = await fetch(
        "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)",
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (res.status === 401 && ownerUid && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await fetchAndSaveDriveEmail(newToken, ownerUid, true);
        }
        return null;
      }

      if (res.ok) {
        const data = await res.json();
        const email = data?.user?.emailAddress;
        if (email) {
          setDriveEmail(email);
          localStorage.setItem("google_drive_email", email);
          if (ownerUid) {
            await setDoc(
              doc(db, "users", ownerUid),
              { gdriveEmail: email },
              { merge: true }
            );
          }
          return email;
        }
      }
    } catch (e) {
      console.error("تعذر جلب بريد Google Drive:", e);
    }
    return null;
  };

  // 🎯 جلب اشتراك المالك الرئيسي سواء كان المستخدم هو المالك أو موظف لديه
  const [ownerSubscription, setOwnerSubscription] = useState<any>(null);

  useEffect(() => {
    const fetchOwnerSubData = async () => {
      const ownerUid = getOwnerUid();
      if (ownerUid) {
        try {
          const ownerDocRef = doc(db, "users", ownerUid);
          const ownerDocSnap = await getDoc(ownerDocRef);
          if (ownerDocSnap.exists()) {
            setOwnerSubscription(ownerDocSnap.data()?.subscription || null);
          }
        } catch (e) {
          console.error("خطأ في قراءة اشتراك المالك الرئيسي:", e);
        }
      }
    };
    fetchOwnerSubData();
  }, [user, userData]);

  // 📐 حساب الأيام المتبقية والباقة للحساب المسجل بشكل دقيق عبر اشتراك المالك
  const currentSub = ownerSubscription || userData?.subscription;
  const endDate = currentSub?.endDate ? new Date(currentSub.endDate) : null;
  const daysLeft = endDate ? Math.ceil((endDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : 0;

  const planNames: Record<string, string> = {
    basic: "الباقة الأساسية (Basic)",
    plus: "باقة بلس (Plus)",
    super: "الباقة الفائقة (Super)",
  };

  // حالات التحديث التلقائي ورقم الإصدار الحقيقي للديسك توب
  const [updateStatus, setUpdateStatus] = useState<"idle" | "checking" | "available" | "downloading" | "ready" | "not_available" | "error">("idle");
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [newVersion, setNewVersion] = useState("");
  const [currentAppVersion, setCurrentAppVersion] = useState("1.0.1");

  // حالات الإعدادات العامة
  const [storeName, setStoreName] = useState("");
  const [storePhone, setStorePhone] = useState("");
  const [storeAddress, setStoreAddress] = useState("");
  const [storeLogo, setStoreLogo] = useState("");
  const [contractTerms, setContractTerms] = useState(
    "1. يتعهد الطرف الثاني بتسديد أقساطه المستحقة في مواعيدها المحدد أعلاه دون تأخير.\n2. في حال التأخير عن التسديد، يحق للطرف الأول اتخاذ الإجراءات القانونية المترتبة على ذلك.\n3. يعتبر هذا العقد وثيقة رسمية ملزمة للطرفين وللكفيل الضامن."
  );

  const [defaultProfitRate, setDefaultProfitRate] = useState<number>(35);

  // 🔌 حالات إعدادات الأجهزة والمكتشفات تلقائياً
  const [availablePrinters, setAvailablePrinters] = useState<Array<{ name: string; isDefault?: boolean }>>([]);
  const [isDesktopApp, setIsDesktopApp] = useState(false);
  const [loadingPrinters, setLoadingPrinters] = useState(false);

  const [docPrinterConn, setDocPrinterConn] = useState<"usb" | "wifi">("usb");
  const [docPrinterName, setDocPrinterName] = useState("");
  const [docPrinterIp, setDocPrinterIp] = useState("");

  const [receiptPaperSize, setReceiptPaperSize] = useState<"80mm" | "58mm">("80mm");
  const [receiptConnType, setReceiptConnType] = useState<"usb" | "lan">("usb");
  const [receiptPrinterName, setReceiptPrinterName] = useState("");
  const [receiptPrinterIp, setReceiptPrinterIp] = useState("");

  const [posDeviceType, setPosDeviceType] = useState("");
  const [posIpAddress, setPosIpAddress] = useState("");

  const [testingHardware, setTestingHardware] = useState<string | null>(null);

  // إعدادات الواتساب وقوالب الرسائل
  const [useAutoApi, setUseAutoApi] = useState(false);
  const [waInstanceId, setWaInstanceId] = useState("");
  const [waToken, setWaToken] = useState("");
  const [whatsappTemplate, setWhatsappTemplate] = useState(
    "مرحباً {name}، نود تذكيرك بحلول موعد قسط مبلغ {amount} د.ع الخاص بمنتج ({product}). يرجى التسديد في أقرب وقت."
  );
  const [isDarkMode, setIsDarkMode] = useState(false);

  // حالات تغيير كلمة المرور والأدمن PIN الاختياري
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [adminPin, setAdminPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);

  // حالات إدارة الموظفين والصلاحيات
  const [usersList, setUsersList] = useState<SystemUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [submittingUser, setSubmittingUser] = useState(false);

  // نموذج إضافة الموظف
  const [empForm, setEmpForm] = useState({
    name: "",
    username: "",
    password: "",
    canViewDashboard: false,
    canManageCustomers: true,
    canViewTreasury: false,
    canManageStore: true,
    canDeleteOrEdit: false,
  });

  // 🎨 تغيير وتطبيق كومبو ألوان الثيم
  const handleColorThemeChange = (selectedThemeId: string) => {
    setColorTheme(selectedThemeId);
    
    const employeeKey = userData?.id || user?.uid || userData?.username;
    if (employeeKey) {
      localStorage.setItem(`user_color_theme_${employeeKey}`, selectedThemeId);
    }
    localStorage.setItem("app_color_theme", selectedThemeId);
    
    document.documentElement.setAttribute("data-theme", selectedThemeId);
    document.body.setAttribute("data-theme", selectedThemeId);
    toast.success("تم اختيار وتثبيت كومبو ألوان الثيم بنجاح!");
  };

  // ⚡ تحميل البيانات واسترجاع إعدادات الثيم والخطوط والتوكن من Firestore
  const fetchUsersAndSettings = async () => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) {
      setLoadingUsers(false);
      return;
    }

    setLoadingUsers(true);
    try {
      if (isOwner) {
        const list = await getSystemUsers(ownerUid);
        setUsersList(list || []);
      }

      const companyData = await getCompanySettings(ownerUid);
      if (companyData) {
        if (companyData.companyName) setStoreName(companyData.companyName);
        if (companyData.phone) setStorePhone(companyData.phone);
        if (companyData.address) setStoreAddress(companyData.address);
        if ((companyData as any).logoUrl || (companyData as any).logo) {
          setStoreLogo((companyData as any).logoUrl || (companyData as any).logo);
        }
        if (companyData.notes) setContractTerms(companyData.notes);
      }

      const userDocRef = doc(db, "users", ownerUid);
      const userDocSnap = await getDoc(userDocRef);
      if (userDocSnap.exists()) {
        const data = userDocSnap.data();
        const hasCustomPin = Boolean(
          data.adminPin &&
            String(data.adminPin).trim() !== "" &&
            String(data.adminPin).trim() !== "1234"
        );
        const isEnabled =
          data.requireAdminPin !== undefined
            ? Boolean(data.requireAdminPin)
            : hasCustomPin;
        setPinEnabled(isEnabled);
        setAdminPin(isEnabled ? String(data.adminPin || "") : "");

        let foundEmail = data.gdriveEmail || localStorage.getItem("google_drive_email");
        if (foundEmail) {
          setDriveEmail(foundEmail);
          localStorage.setItem("google_drive_email", foundEmail);
        }

        // 🔄 استرجاع توكن Google Drive الدائم من Firestore للحفاظ عليه حتى عند تسجيل الخروج
        if (data.gdriveAccessToken) {
          localStorage.setItem("google_drive_access_token", data.gdriveAccessToken);
          setIsDriveConnected(true);
          if (!foundEmail) {
            fetchAndSaveDriveEmail(data.gdriveAccessToken, ownerUid);
          }
        } else if (data.gdriveRefreshToken) {
          setIsDriveConnected(true);
          if (!foundEmail) {
            refreshGoogleToken(ownerUid).then((newTok) => {
              if (newTok) fetchAndSaveDriveEmail(newTok, ownerUid);
            });
          }
        }

        if (data.hardwareSettings) {
          const hw = data.hardwareSettings;
          if (hw.docPrinterConn) setDocPrinterConn(hw.docPrinterConn);
          if (hw.docPrinterName) setDocPrinterName(hw.docPrinterName);
          if (hw.docPrinterIp) setDocPrinterIp(hw.docPrinterIp);

          if (hw.receiptPaperSize) setReceiptPaperSize(hw.receiptPaperSize);
          if (hw.receiptConnType) setReceiptConnType(hw.receiptConnType);
          if (hw.receiptPrinterName) setReceiptPrinterName(hw.receiptPrinterName);
          if (hw.receiptPrinterIp) setReceiptPrinterIp(hw.receiptPrinterIp);

          if (hw.posDeviceType) setPosDeviceType(hw.posDeviceType);
          if (hw.posIpAddress) setPosIpAddress(hw.posIpAddress);
        }
      }
    } catch (err) {
      console.error("خطأ في جلب البيانات:", err);
    } finally {
      setLoadingUsers(false);
    }
  };

  // 🖨️ دالة جلب وتحديث الطابعات الحقيقية المعرّفة في الويندوز
  const fetchSystemPrinters = async (showToast = false) => {
    if (typeof window === "undefined" || !(window as any).require) return;
    try {
      setLoadingPrinters(true);
      const { ipcRenderer } = (window as any).require("electron");
      const printers = await ipcRenderer.invoke("get_system_printers");
      setAvailablePrinters(printers || []);
      if (showToast) {
        toast.success(`تم التحديث: تم العثور على ${printers?.length || 0} طابعة.`);
      }
    } catch (e) {
      if (showToast) toast.error("تعذر قراءة الطابعات من النظام.");
    } finally {
      setLoadingPrinters(false);
    }
  };

  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).require) {
      try {
        const { ipcRenderer } = (window as any).require("electron");
        setIsDesktopApp(true);

        ipcRenderer.invoke("get_app_version").then((ver: string) => {
          if (ver) setCurrentAppVersion(ver);
        }).catch(() => {});

        fetchSystemPrinters(false);

        const handleUpdateStatus = (_: any, data: any) => {
          setUpdateStatus(data.status);

          if (data.status === "available" || data.status === "ready") {
            setNewVersion(data.version || "");
          }

          if (data.status === "downloading") {
            setDownloadProgress(data.percent || 0);
          }

          if (data.status === "not_available") {
            toast.info("أنظمة أقساطك محدثة لأحدث إصدار بالفعل!");
          }

          if (data.status === "error") {
            toast.error(data.error || "تعذر الفحص، تأكد من الاتصال بالإنترنت.");
          }
        };

        ipcRenderer.on("update_status", handleUpdateStatus);

        return () => {
          ipcRenderer.removeListener("update_status", handleUpdateStatus);
        };
      } catch (e) {
        console.log("Not running in Electron desktop environment");
      }
    }
  }, []);

  const handleCheckForUpdates = () => {
    setUpdateStatus("checking");

    if (typeof window !== "undefined" && (window as any).require) {
      try {
        const { ipcRenderer } = (window as any).require("electron");
        ipcRenderer.send("check_for_updates");
      } catch (e) {
        setUpdateStatus("idle");
        toast.error("حدث خطأ أثناء الاتصال بأداة التحديث.");
      }
    } else {
      setUpdateStatus("idle");
      toast.error("هذه الميزة تعمل فقط بداخل تطبيق الديسك توب المثبت.");
    }
  };

  const handleRestartAndInstall = () => {
    if (typeof window !== "undefined" && (window as any).require) {
      const { ipcRenderer } = (window as any).require("electron");
      ipcRenderer.send("restart_and_install");
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error("حجم الصورة كبير جداً! يرجى اختيار صورة أقل من 2 ميغابايت.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setStoreLogo(reader.result as string);
      toast.success("تم رفع الشعار بنجاح! اضغط (حفظ وتحديث الإعدادات) لتطبيقه.");
    };
    reader.readAsDataURL(file);
  };

  // 🔄 دالة استعادة النسخة الاحتياطية الشاملة
  const processBackupJSON = async (content: any) => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) {
      toast.error("تعذر التعرف على حساب المالك.");
      return;
    }

    if (!content || (!content.installments && !content.payments)) {
      throw new Error("ملف النسخة الاحتياطية غير صالح أو خالي من البيانات!");
    }

    setIsRestoring(true);
    setRestoreProgress(5);
    setRestoreStatusText("جاري قراءة الملف وتجهيز قاعدة البيانات...");

    try {
      const installments = content.installments || [];
      const payments = content.payments || [];
      const treasury = content.treasury_transactions || content.treasury || [];
      const inventory = content.inventory || [];

      const totalItems = installments.length + payments.length + treasury.length + inventory.length;
      let processed = 0;

      const updateProgressStep = (statusLabel: string) => {
        processed++;
        const percent = Math.min(95, Math.round(5 + (processed / (totalItems || 1)) * 90));
        setRestoreProgress(percent);
        setRestoreStatusText(`${statusLabel} (${processed} من ${totalItems})`);
      };

      setRestoreStatusText("جاري تهيئة قاعدة البيانات وتنظيف السجلات التالفة...");
      const collectionsToClear = ["installments", "payments", "treasury_transactions", "inventory"];
      for (const colName of collectionsToClear) {
        const q = query(collection(db, colName), where("userId", "==", ownerUid));
        const snap = await getDocs(q);
        const docs = snap.docs;

        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(db);
          docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }

      for (const inst of installments) {
        const targetId = inst.id || doc(collection(db, "installments")).id;
        const instRef = doc(db, "installments", targetId);
        await setDoc(instRef, {
          ...inst,
          userId: ownerUid,
          createdAt: inst.createdAt || new Date().toISOString(),
          startDate: inst.startDate || new Date().toISOString(),
        });
        updateProgressStep("استعادة عقود الأقساط والعملاء");
      }

      for (const pay of payments) {
        const targetId = pay.id || doc(collection(db, "payments")).id;
        const payRef = doc(db, "payments", targetId);
        await setDoc(payRef, {
          ...pay,
          userId: ownerUid,
          paidAt: pay.paidAt || pay.createdAt || new Date().toISOString(),
        });
        updateProgressStep("استعادة سجل الدفعات والمقبوضات");
      }

      for (const tx of treasury) {
        const targetId = tx.id || doc(collection(db, "treasury_transactions")).id;
        const txRef = doc(db, "treasury_transactions", targetId);
        await setDoc(txRef, {
          ...tx,
          userId: ownerUid,
          date: tx.date || new Date().toISOString(),
        });
        updateProgressStep("استعادة حركات الخزينة والصندوق");
      }

      for (const inv of inventory) {
        const targetId = inv.id || doc(collection(db, "inventory")).id;
        const invRef = doc(db, "inventory", targetId);
        await setDoc(invRef, {
          ...inv,
          userId: ownerUid,
        });
        updateProgressStep("استعادة مواد المخزن والبضائع");
      }

      setRestoreProgress(100);
      setRestoreStatusText("اكتملت عملية الاستعادة بنجاح 100%!");
      toast.success("تم استرجاع كافة العقود والتسديدات والتواريخ بنجاح تام!");
      await fetchUsersAndSettings();
    } catch (err: any) {
      console.error("خطأ أثناء الاستعادة:", err);
      toast.error(err.message || "حدث خطأ أثناء استعادة البيانات.");
    } finally {
      setTimeout(() => {
        setIsRestoring(false);
        setRestoreProgress(0);
      }, 1000);
    }
  };

  // 🛑 الاستعادة اليدوية فقط بضغط المستخدم مع دعم التجديد التلقائي للتوكن
  const handleDownloadFromGoogleDrive = async (tokenParam?: string, isSilent = false, hasRetried = false) => {
    let token = tokenParam || localStorage.getItem("google_drive_access_token");
    const ownerUid = getOwnerUid();

    if (!token && ownerUid) {
      try {
        const ownerSnap = await getDoc(doc(db, "users", ownerUid));
        if (ownerSnap.exists() && ownerSnap.data()?.gdriveAccessToken) {
          token = ownerSnap.data().gdriveAccessToken;
          localStorage.setItem("google_drive_access_token", token!);
          setIsDriveConnected(true);
        } else if (ownerSnap.exists() && ownerSnap.data()?.gdriveRefreshToken) {
          token = await refreshGoogleToken(ownerUid);
        }
      } catch (e) {}
    }

    if (!token) {
      toast.error("يرجى ربط حساب Google Drive أولاً.");
      return;
    }

    if (!isSilent && !hasRetried && !window.confirm("تنبيه هام: هل أنت متأكد من استعادة النسخة الاحتياطية من Google Drive؟ سيتم استبدال البيانات الحالية بالبيانات المسترجعة.")) {
      return;
    }

    try {
      if (!isSilent) setDownloadingFromDrive(true);

      const searchRes = await fetch(
        "https://www.googleapis.com/drive/v3/files?q=name+contains+'aqsatk_backup_'&orderBy=createdTime+desc&pageSize=1",
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (searchRes.status === 401 && ownerUid && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await handleDownloadFromGoogleDrive(newToken, isSilent, true);
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        if (!isSilent) toast.error("انتهت صلاحية الجلسة، يرجى إعادة الضغط على (ربط الحساب).");
        return;
      }

      if (!searchRes.ok) throw new Error("فشل البحث عن النسخ الاحتياطية.");

      const searchData = await searchRes.json();
      if (!searchData.files || searchData.files.length === 0) {
        if (!isSilent) toast.info("لم يتم العثور على نسخ احتياطية سابقة على Google Drive.");
        return;
      }

      const fileId = searchData.files[0].id;
      const fileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (fileRes.status === 401 && ownerUid && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await handleDownloadFromGoogleDrive(newToken, isSilent, true);
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        if (!isSilent) toast.error("انتهت صلاحية الجلسة، يرجى إعادة الضغط على (ربط الحساب).");
        return;
      }

      if (!fileRes.ok) throw new Error("فشل قراءة الملف من Google Drive.");

      const backupContent = await fileRes.json();
      await processBackupJSON(backupContent);
    } catch (error) {
      console.error("خطأ في استعادة النسخة من Google Drive:", error);
      if (!isSilent) toast.error("تعذر استرجاع النسخة الاحتياطية من Google Drive.");
    } finally {
      if (!isSilent) setDownloadingFromDrive(false);
    }
  };

  // ☁️ الرفع المباشر والتلقائي لـ Google Drive مع التجديد التلقائي للتوكن والحفظ في Firestore
  const handleUploadToGoogleDrive = async (isSilent = false, hasRetried = false, overrideToken?: string) => {
    const ownerUid = getOwnerUid();
    let googleAccessToken = overrideToken || localStorage.getItem("google_drive_access_token");

    if (!googleAccessToken && ownerUid) {
      try {
        const ownerSnap = await getDoc(doc(db, "users", ownerUid));
        if (ownerSnap.exists() && ownerSnap.data()?.gdriveAccessToken) {
          googleAccessToken = ownerSnap.data().gdriveAccessToken;
          localStorage.setItem("google_drive_access_token", googleAccessToken!);
          setIsDriveConnected(true);
        } else if (ownerSnap.exists() && ownerSnap.data()?.gdriveRefreshToken) {
          googleAccessToken = await refreshGoogleToken(ownerUid);
        }
      } catch (e) {}
    }

    if (!ownerUid || !googleAccessToken) return;
    if (uploadingToDrive && !hasRetried) return;

    try {
      if (!isSilent) setUploadingToDrive(true);

      const [installments, payments, treasury_transactions, inventory] = await Promise.all([
        getUserInstallments(ownerUid).catch(() => []),
        getUserPayments(ownerUid).catch(() => []),
        getUserTreasuryTransactions(ownerUid).catch(() => []),
        getAvailableInventory().catch(() => []),
      ]);

      const backupData = {
        exportDate: new Date().toISOString(),
        userId: ownerUid,
        installments,
        payments,
        treasury_transactions,
        inventory,
      };

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      const todayDateStr = `${year}-${month}-${day}`;

      const fileName = `aqsatk_backup_${todayDateStr}.json`;
      const fileContent = JSON.stringify(backupData, null, 2);

      const searchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=name='${fileName}'+and+trashed=false`,
        { headers: { Authorization: `Bearer ${googleAccessToken}` } }
      );

      if (searchRes.status === 401 && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await handleUploadToGoogleDrive(isSilent, true, newToken);
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        if (!isSilent) toast.error("انتهت صلاحية الجلسة، يرجى إعادة الضغط على (ربط الحساب).");
        return;
      }

      let existingFileId = null;
      if (searchRes.ok) {
        const searchData = await searchRes.json();
        if (searchData.files && searchData.files.length > 0) {
          existingFileId = searchData.files[0].id;
        }
      }

      let response;

      if (existingFileId) {
        response = await fetch(
          `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=media`,
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${googleAccessToken}`,
              "Content-Type": "application/json",
            },
            body: fileContent,
          }
        );
      } else {
        const metadata = { name: fileName, mimeType: "application/json" };
        const formData = new FormData();
        formData.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
        formData.append("file", new Blob([fileContent], { type: "application/json" }));

        response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
          method: "POST",
          headers: { Authorization: `Bearer ${googleAccessToken}` },
          body: formData,
        });
      }

      if (response.ok) {
        localStorage.setItem("last_auto_drive_backup_date", todayDateStr);
        localStorage.setItem("last_auto_drive_backup", new Date().toISOString());
        if (!driveEmail) {
          fetchAndSaveDriveEmail(googleAccessToken, ownerUid);
        }
        if (!isSilent) toast.success("تم تحديث النسخة الاحتياطية اليومية بنجاح على Google Drive!");
      } else if (response.status === 401) {
        if (!hasRetried) {
          const newToken = await refreshGoogleToken(ownerUid);
          if (newToken) {
            return await handleUploadToGoogleDrive(isSilent, true, newToken);
          }
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        if (!isSilent) toast.error("انتهت صلاحية الجلسة، يرجى إعادة الضغط على (ربط الحساب).");
      }
    } catch (error) {
      console.error("خطأ في الرفع:", error);
      if (!isSilent) toast.error("تعذر الرفع إلى Google Drive.");
    } finally {
      if (!isSilent) setUploadingToDrive(false);
    }
  };

  const handleFontSizeChange = (size: "normal" | "medium" | "large" | "xlarge") => {
    setFontSize(size);
    localStorage.setItem("app_font_size", size);

    document.body.classList.remove("text-size-normal", "text-size-medium", "text-size-large", "text-size-xlarge");
    document.body.classList.add(`text-size-${size}`);

    toast.success("تم تغيير حجم الخط بنجاح!");
  };

  useEffect(() => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const checkAndTriggerNightlyBackup = async () => {
      let savedToken = localStorage.getItem("google_drive_access_token");

      if (!savedToken) {
        try {
          const ownerSnap = await getDoc(doc(db, "users", ownerUid));
          if (ownerSnap.exists() && ownerSnap.data()?.gdriveAccessToken) {
            savedToken = ownerSnap.data().gdriveAccessToken;
            localStorage.setItem("google_drive_access_token", savedToken!);
            setIsDriveConnected(true);
          } else if (ownerSnap.exists() && ownerSnap.data()?.gdriveRefreshToken) {
            savedToken = await refreshGoogleToken(ownerUid);
          }
        } catch (e) {}
      }

      if (!savedToken) return;

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      const todayDateStr = `${year}-${month}-${day}`;

      const lastBackupDate = localStorage.getItem("last_auto_drive_backup_date");

      if (lastBackupDate !== todayDateStr) {
        console.log("🚀 جاري الرفع الآلي للنسخة اليومية الجديدة إلى Google Drive...");
        await handleUploadToGoogleDrive(true);
      }
    };

    checkAndTriggerNightlyBackup();

    let ipcRendererRef: any = null;
    const handleMidnightTrigger = () => {
      checkAndTriggerNightlyBackup();
    };

    if (typeof window !== "undefined" && (window as any).require) {
      try {
        const { ipcRenderer } = (window as any).require("electron");
        ipcRendererRef = ipcRenderer;
        ipcRenderer.on("midnight_trigger", handleMidnightTrigger);
      } catch (e) {}
    }

    const timerInterval = setInterval(() => {
      checkAndTriggerNightlyBackup();
    }, 60000);

    return () => {
      clearInterval(timerInterval);
      if (ipcRendererRef) {
        ipcRendererRef.removeListener("midnight_trigger", handleMidnightTrigger);
      }
    };
  }, [user, userData]);

  // 🔒 استرجاع التوكن والثيم والمظهر فور تحميل الصفحة ومعالجة توكن الـ Authorization Code
  useEffect(() => {
    if (typeof window !== "undefined") {
      const employeeKey = userData?.id || user?.uid || userData?.username;
      
      const savedColorTheme = (employeeKey && localStorage.getItem(`user_color_theme_${employeeKey}`)) || localStorage.getItem("app_color_theme");
      if (savedColorTheme) {
        setColorTheme(savedColorTheme);
        document.documentElement.setAttribute("data-theme", savedColorTheme);
        document.body.setAttribute("data-theme", savedColorTheme);
      }

      const exchangeAuthCodeForTokens = async (authCode: string, usedRedirectUri?: string) => {
        if (isExchangingCodeRef.current) return;
        isExchangingCodeRef.current = true;

        try {
          const res = await fetch(getGoogleApiEndpoint(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
              code: authCode, 
              redirectUri: usedRedirectUri || getDriveRedirectUri() 
            }),
          });

          const data = await res.json();
          if (res.ok && data.accessToken) {
            localStorage.setItem("google_drive_access_token", data.accessToken);
            setIsDriveConnected(true);

            const ownerUid = getOwnerUid();
            if (ownerUid) {
              await setDoc(doc(db, "users", ownerUid), { 
                gdriveAccessToken: data.accessToken,
                ...(data.refreshToken ? { gdriveRefreshToken: data.refreshToken } : {})
              }, { merge: true });
            }

            await fetchAndSaveDriveEmail(data.accessToken, ownerUid);
            toast.success("تم تسجيل الدخول وربط Google Drive بنجاح ومزامنته دائمياً!");
          } else {
            toast.error(data.error || "فشل استخراج التوكن من Google");
          }
        } catch (err) {
          toast.error("حدث خطأ أثناء الاتصال بالخادم للتأكيد.");
        } finally {
          isExchangingCodeRef.current = false;
        }
      };

      // 🔍 1. قراءة الـ Token المباشر المرتجع في الـ Hash للتطبيق المحلي (EXE / Localhost)
      if (window.location.hash && window.location.hash.includes("access_token")) {
        const hashParams = new URLSearchParams(window.location.hash.replace("#", "?"));
        const accessToken = hashParams.get("access_token");

        if (accessToken) {
          localStorage.setItem("google_drive_access_token", accessToken);
          setIsDriveConnected(true);
          
          const ownerUid = getOwnerUid();
          if (ownerUid) {
            setDoc(doc(db, "users", ownerUid), { gdriveAccessToken: accessToken }, { merge: true });
          }
          fetchAndSaveDriveEmail(accessToken, ownerUid);

          // 🛑 إغلاق النافذة المنبثقة فوراً وإرسال إشارة للنافذة الرئيسية
          if (window.opener) {
            try {
              window.opener.postMessage({ type: "GOOGLE_DRIVE_SUCCESS", token: accessToken }, "*");
            } catch (e) {}
            window.close();
            return;
          }

          toast.success("تم ربط حساب Google Drive بنجاح ومزامنته مع التطبيق!");
          window.history.replaceState(null, "", window.location.pathname);
        }
      }

      // 🔍 2. قراءة الـ Authorization Code المرتجع في الرابط (?code=...) وإغلاق النافذة المنبثقة فوراً
      if (window.location.search && window.location.search.includes("code=")) {
        const searchParams = new URLSearchParams(window.location.search);
        const authCode = searchParams.get("code");
        const usedRedirectUri = getDriveRedirectUri();

        if (authCode) {
          if (window.opener) {
            try {
              window.opener.postMessage(
                { type: "GOOGLE_AUTHORIZATION_CODE", code: authCode, redirectUri: usedRedirectUri },
                "*"
              );
            } catch (e) {}
            window.close();
            return;
          }

          window.history.replaceState(null, "", window.location.pathname);
          exchangeAuthCodeForTokens(authCode, usedRedirectUri);
        }
      }

      // 📩 استقبال إشارة النجاح من النافذة المنبثقة لإنعاش الشاشة الرئيسية
      const handleAuthMessage = async (event: MessageEvent) => {
        if (event.data?.type === "GOOGLE_DRIVE_SUCCESS") {
          setIsDriveConnected(true);
          const ownerUid = getOwnerUid();
          const token = event.data.token || localStorage.getItem("google_drive_access_token");
          if (token) {
            await fetchAndSaveDriveEmail(token, ownerUid);
          }
          toast.success("تم ربط حساب Google Drive بنجاح ومزامنته مع التطبيق!");
        }

        // 📩 استقبال الـ Code المرتجع من النافذة المنبثقة واستبداله بتوكن دائم
        if (event.data?.type === "GOOGLE_AUTHORIZATION_CODE") {
          const authCode = event.data.code;
          const usedRedirectUri = event.data.redirectUri || getDriveRedirectUri();
          await exchangeAuthCodeForTokens(authCode, usedRedirectUri);
        }
      };
      window.addEventListener("message", handleAuthMessage);

      const savedEmail = localStorage.getItem("google_drive_email");
      if (savedEmail) {
        setDriveEmail(savedEmail);
      }

      const savedToken = localStorage.getItem("google_drive_access_token");
      if (savedToken) {
        setIsDriveConnected(true);
      }

      const savedFontSize = localStorage.getItem("app_font_size") as any;
      if (savedFontSize) {
        setFontSize(savedFontSize);
        document.body.classList.remove("text-size-normal", "text-size-medium", "text-size-large", "text-size-xlarge");
        document.body.classList.add(`text-size-${savedFontSize}`);
      }

      const savedProfitRate = localStorage.getItem("app_default_profit_rate");
      const savedAutoApi = localStorage.getItem("app_wa_use_api") === "true";
      const savedInstance = localStorage.getItem("app_wa_instance_id");
      const savedTokenSetting = localStorage.getItem("app_wa_token");
      const savedTemplate = localStorage.getItem("app_whatsapp_template");
      const savedTheme = localStorage.getItem("theme");

      const savedHw = localStorage.getItem("app_hardware_settings");
      if (savedHw) {
        try {
          const parsed = JSON.parse(savedHw);
          if (parsed.docPrinterConn) setDocPrinterConn(parsed.docPrinterConn);
          if (parsed.docPrinterName) setDocPrinterName(parsed.docPrinterName);
          if (parsed.docPrinterIp) setDocPrinterIp(parsed.docPrinterIp);

          if (parsed.receiptPaperSize) setReceiptPaperSize(parsed.receiptPaperSize);
          if (parsed.receiptConnType) setReceiptConnType(parsed.receiptConnType);
          if (parsed.receiptPrinterName) setReceiptPrinterName(parsed.receiptPrinterName);
          if (parsed.receiptPrinterIp) setReceiptPrinterIp(parsed.receiptPrinterIp);

          if (parsed.posDeviceType) setPosDeviceType(parsed.posDeviceType);
          if (parsed.posIpAddress) setPosIpAddress(parsed.posIpAddress);
        } catch (e) {}
      }

      if (savedProfitRate) setDefaultProfitRate(Number(savedProfitRate));
      setUseAutoApi(savedAutoApi);
      if (savedInstance) setWaInstanceId(savedInstance);
      if (savedTokenSetting) setWaToken(savedTokenSetting);
      if (savedTemplate) setWhatsappTemplate(savedTemplate);
      if (savedTheme === "dark" || document.documentElement.classList.contains("dark")) {
        setIsDarkMode(true);
      }

      fetchUsersAndSettings();

      return () => {
        window.removeEventListener("message", handleAuthMessage);
      };
    }
  }, [user, userData]);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    setIsDarkMode(nextTheme === "dark");
  };

  // 🖨️ اختبار الطابعات وأجهزة الدفع الإلكتروني بشكل فعلي
  const handleTestPrinter = async (type: "doc" | "receipt" | "pos") => {
    setTestingHardware(type);
    const cleanStore = storeName.replace(/</g, "&lt;").replace(/>/g, "&gt;") || "أقساطك المنظومة المالية";
    const isElectron = typeof window !== "undefined" && Boolean((window as any).require);
    const ipcRenderer = isElectron ? (window as any).require("electron").ipcRenderer : null;

    try {
      if (type === "doc") {
        if (docPrinterConn === "wifi") {
          if (!ipcRenderer) {
            toast.error("فحص طابعات الشبكة يعمل داخل تطبيق الديسك توب فقط.");
            return;
          }
          const res = await ipcRenderer.invoke("test_network_device", { ip: docPrinterIp, defaultPort: 9100 });
          if (res.success) {
            toast.success(`تم الاتصال بطابعة الشبكة (${docPrinterIp}) بنجاح!`);
          } else {
            toast.error(res.error);
          }
          return;
        }

        const docHtml = `
          <html dir="rtl">
            <head>
              <title>صفحة اختبار طابعة العقود العامة</title>
              <style>
                body { font-family: sans-serif; text-align: center; padding: 40px; }
                .card { border: 2px dashed #f97316; padding: 20px; border-radius: 15px; }
                h2 { color: #ea580c; }
              </style>
            </head>
            <body>
              <div class="card">
                <h2>${cleanStore}</h2>
                <p><strong>اختبار طابعة العقود والمستندات العامّة (A4/A5)</strong></p>
                <p>نوع التوصيل: ${docPrinterConn.toUpperCase()} | اسم الطابعة: ${docPrinterName || "طابعة النظام الافتراضية"}</p>
                <hr/>
                <p style="font-size: 12px; color: #666;">تمت عملية الاختبار بنجاح - ${new Date().toLocaleString('ar-IQ')}</p>
              </div>
            </body>
          </html>
        `;

        if (ipcRenderer) {
          const res = await ipcRenderer.invoke("print_silent", { html: docHtml, deviceName: docPrinterName });
          if (res.success) {
            toast.success("تم إرسال صفحة الاختبار مباشرة للطابعة بنجاح!");
          } else {
            toast.error(`فشلت الطباعة: ${res.error}`);
          }
        } else {
          const printWindow = window.open("", "_blank", "width=600,height=600");
          if (printWindow) {
            printWindow.document.write(`${docHtml}<script>window.onload = function() { window.print(); window.close(); }</script>`);
            printWindow.document.close();
          }
          toast.success("تم فتح أمر الطباعة التجريبية لطابعة العقود بنجاح!");
        }
      } else if (type === "receipt") {
        if (receiptConnType === "lan") {
          if (!ipcRenderer) {
            toast.error("فحص طابعات LAN يعمل داخل تطبيق الديسك توب فقط.");
            return;
          }
          const res = await ipcRenderer.invoke("test_network_device", { ip: receiptPrinterIp, defaultPort: 9100 });
          if (res.success) {
            toast.success(`طابعة الوصولات الشبكية (${receiptPrinterIp}) متصلة وجاهزة!`);
          } else {
            toast.error(res.error);
          }
          return;
        }

        const receiptHtml = `
          <html dir="rtl">
            <head>
              <title>وصل اختبار حراري</title>
              <style>
                body { font-family: monospace; width: ${receiptPaperSize === "80mm" ? "280px" : "190px"}; margin: auto; padding: 10px; font-size: 11px; }
                .center { text-align: center; }
                .line { border-bottom: 1px dashed #000; margin: 8px 0; }
              </style>
            </head>
            <body>
              <div class="center">
                <h3>${cleanStore}</h3>
                <p>وصل اختبار طابعة حرارية</p>
                <p>القياس: ${receiptPaperSize} | المنفذ: ${receiptConnType.toUpperCase()}</p>
              </div>
              <div class="line"></div>
              <p>الحالة: متصل وجاهز للطباعة المباشرة</p>
              <p>التاريخ: ${new Date().toLocaleTimeString('ar-IQ')}</p>
              <div class="line"></div>
              <p class="center">شكراً لاستخدامكم منصة أقساطك</p>
            </body>
          </html>
        `;

        if (ipcRenderer) {
          const res = await ipcRenderer.invoke("print_silent", { html: receiptHtml, deviceName: receiptPrinterName });
          if (res.success) {
            toast.success(`تمت طباعة الوصل الحراري (${receiptPaperSize}) مباشرة بنجاح!`);
          } else {
            toast.error(`فشلت الطباعة: ${res.error}`);
          }
        } else {
          const printWindow = window.open("", "_blank", "width=350,height=500");
          if (printWindow) {
            printWindow.document.write(`${receiptHtml}<script>window.onload = function() { window.print(); window.close(); }</script>`);
            printWindow.document.close();
          }
          toast.success(`تم إرسال وصل الاختبار الحراري (${receiptPaperSize}) للطباعة بنجاح!`);
        }
      } else if (type === "pos") {
        if (!posIpAddress.trim()) {
          toast.error("يرجى إدخال عنوان IP أو رقم منفذ التوصيل الخاص بجهاز الدفع أولاً.");
          return;
        }
        if (!ipcRenderer) {
          toast.error("فحص أجهزة POS يعمل داخل تطبيق الديسك توب (.exe) فقط.");
          return;
        }
        if (posIpAddress.trim().toUpperCase().startsWith("COM")) {
          toast.info(`تم التحقق من إعداد المنفذ التسلسلي (${posIpAddress.trim().toUpperCase()}) بنجاح.`);
          return;
        }
        const res = await ipcRenderer.invoke("test_network_device", { ip: posIpAddress, defaultPort: 9100 });
        if (res.success) {
          toast.success(`جهاز الدفع الإلكتروني POS على (${posIpAddress}) متصل بنجاح!`);
        } else {
          toast.error(res.error);
        }
      }
    } finally {
      setTestingHardware(null);
    }
  };

  const handleSendPasswordReset = async () => {
    if (isEmployee) {
      toast.error("عذراً، هذه الخاصية مخصصة للمالك الرئيسي فقط.");
      return;
    }

    if (!user?.email) {
      toast.error("تعذر العثور على البريد الإلكتروني للحساب الحالي.");
      return;
    }

    try {
      setIsSendingReset(true);
      const authInstance = getAuth();
      await sendPasswordResetEmail(authInstance, user.email);
      toast.success(`تم إرسال رابط إعادة تعيين كلمة المرور إلى البريد الإلكتروني (${user.email}).`);
    } catch (error: any) {
      console.error("خطأ في إرسال رابط التعيين:", error);
      toast.error("حدث خطأ أثناء إرسال البريد الإلكتروني.");
    } finally {
      setIsSendingReset(false);
    }
  };

  // 🔐 حفظ وتفعيل أو إيقاف رمز PIN الاختياري للمالك
  const handleSavePinSettings = async (
    nextEnabled: boolean = pinEnabled,
    nextPin: string = adminPin
  ) => {
    if (isEmployee) {
      toast.error("عذراً، تغيير رمز المالك مخصص للمالك الأصلي فقط.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const cleanPin = nextPin.replace(/\D/g, "").trim();
    if (nextEnabled && cleanPin.length < 4) {
      toast.error("يرجى إدخال رمز PIN مكون من 4 أرقام على الأقل.");
      return;
    }

    try {
      setSavingPin(true);
      await setDoc(
        doc(db, "users", ownerUid),
        {
          requireAdminPin: nextEnabled,
          adminPin: nextEnabled ? cleanPin : "",
        },
        { merge: true }
      );
      updateSavedAccountPinState(ownerUid, nextEnabled);
      toast.success(
        nextEnabled
          ? "تم تفعيل وحفظ رمز PIN الخاص بحساب المالك بنجاح!"
          : "تم إيقاف رمز PIN؛ سيتم التبديل لحساب المالك مباشرة بدون رمز."
      );
    } catch (error) {
      console.error("خطأ في حفظ إعدادات رمز PIN المالك:", error);
      toast.error("حدث خطأ أثناء حفظ إعدادات الرمز.");
    } finally {
      setSavingPin(false);
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEmployee) {
      toast.error("عذراً، إدارة وتحديد صلاحيات الموظفين مخصصة للمالك الأصلي فقط.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!ownerUid || !empForm.name || !empForm.username || !empForm.password) return;

    try {
      setSubmittingUser(true);
      const cleanUsername = empForm.username.trim().toLowerCase();

      await addSystemUser({
        ownerUid: ownerUid,
        name: empForm.name,
        email: `${cleanUsername}@local.app`,
        username: cleanUsername,
        password: empForm.password,
        role: "employee" as const,
        isApproved: true,
        permissions: {
          canViewDashboard: empForm.canViewDashboard,
          canManageCustomers: empForm.canManageCustomers,
          canViewTreasury: empForm.canViewTreasury,
          canManageStore: empForm.canManageStore,
          canDeleteOrEdit: empForm.canDeleteOrEdit,
        },
        createdAt: new Date().toISOString(),
      });

      toast.success("تم إنشاء حساب الموظف بنجاح!");
      setEmpForm({
        name: "",
        username: "",
        password: "",
        canViewDashboard: false,
        canManageCustomers: true,
        canViewTreasury: false,
        canManageStore: true,
        canDeleteOrEdit: false,
      });
      await fetchUsersAndSettings();
    } catch (error: any) {
      console.error(error);
      toast.error("حدث خطأ أثناء إضافة الموظف.");
    } finally {
      setSubmittingUser(false);
    }
  };

  const handleDeleteEmp = async (id: string, name: string) => {
    if (isEmployee) {
      toast.error("عذراً، حذف حسابات الموظفين مخصص للمالك الأصلي فقط.");
      return;
    }

    try {
      await deleteSystemUser(id);
      toast.success(`تم حذف الموظف (${name}) وإلغاء صلاحية دخوله.`);
      await fetchUsersAndSettings();
    } catch (error) {
      console.error("خطأ أثناء حذف الموظف:", error);
      toast.error("حدث خطأ أثناء حذف الموظف.");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const ownerUid = getOwnerUid();

    if (!ownerUid) {
      toast.error("تعذر التعرف على حساب الشركة المسجل.");
      return;
    }

    setLoadingAction(true);
    try {
      const sanitizedHardware = {
        docPrinterConn: docPrinterConn,
        docPrinterName: docPrinterName.replace(/[<>]/g, "").trim(),
        docPrinterIp: docPrinterIp.replace(/[^\d.:]/g, "").trim(),

        receiptPaperSize: receiptPaperSize,
        receiptConnType: receiptConnType,
        receiptPrinterName: receiptPrinterName.replace(/[<>]/g, "").trim(),
        receiptPrinterIp: receiptPrinterIp.replace(/[^\d.:]/g, "").trim(),

        posDeviceType: posDeviceType.replace(/[<>]/g, "").trim(),
        posIpAddress: posIpAddress.replace(/[^a-zA-Z0-9.:]/g, "").trim(),
      };

      await saveCompanySettings(ownerUid, {
        companyName: storeName,
        phone: storePhone,
        address: storeAddress,
        logoUrl: storeLogo,
        notes: contractTerms,
      });

      await setDoc(doc(db, "users", ownerUid), { hardwareSettings: sanitizedHardware }, { merge: true });

      localStorage.setItem(`company_settings_${ownerUid}`, JSON.stringify({
        companyName: storeName,
        phone: storePhone,
        address: storeAddress,
        logoUrl: storeLogo,
        notes: contractTerms,
      }));
      window.dispatchEvent(new Event("aqsatk_company_updated"));

      localStorage.setItem("app_hardware_settings", JSON.stringify(sanitizedHardware));
      localStorage.setItem("app_default_profit_rate", defaultProfitRate.toString());
      localStorage.setItem("app_wa_use_api", useAutoApi ? "true" : "false");
      localStorage.setItem("app_wa_instance_id", waInstanceId);
      localStorage.setItem("app_wa_token", waToken);
      localStorage.setItem("app_whatsapp_template", whatsappTemplate);

      setSaved(true);
      toast.success("تم حفظ وتحديث إعدادات الشركة والأجهزة بنجاح!");
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      console.error("خطأ في حفظ الإعدادات:", err);
      toast.error("حدث خطأ أثناء حفظ تفاصيل الشركة.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleExportBackup = async () => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;
    try {
      setLoadingAction(true);
      const [installments, payments, treasury_transactions, inventory] = await Promise.all([
        getUserInstallments(ownerUid).catch(() => []),
        getUserPayments(ownerUid).catch(() => []),
        getUserTreasuryTransactions(ownerUid).catch(() => []),
        getAvailableInventory().catch(() => []),
      ]);

      const backupData = {
        exportDate: new Date().toISOString(),
        userId: ownerUid,
        installments,
        payments,
        treasury_transactions,
        inventory,
      };

      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData, null, 2));
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `aqsatk_backup_${new Date().toISOString().slice(0, 10)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      toast.success("تم تصدير وتحميل النسخة الاحتياطية بنجاح!");
    } catch (error) {
      console.error(error);
      toast.error("حدث خطأ أثناء تصدير البيانات.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleImportBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    if (event.target.files && event.target.files[0]) {
      fileReader.readAsText(event.target.files[0], "UTF-8");
      fileReader.onload = async (e) => {
        try {
          const content = JSON.parse(e.target?.result as string);
          await processBackupJSON(content);
        } catch (err) {
          console.error(err);
          toast.error("خطأ في قراءة ملف النسخة الاحتياطية.");
        } finally {
          event.target.value = "";
        }
      };
    }
  };

  // 🔗 التوثيق الدائم عبر Authorization Code + Refresh Token على نفس مسار التطبيق لمنع فتح صفحة تسجيل الدخول وإغلاق النافذة تلقائياً
  const handleConnectGoogleDrive = () => {
    const CLIENT_ID =
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
      "42704920630-fh1e8kni3er2bhc6ejjj2kkhcgi01nvc.apps.googleusercontent.com";
    const REDIRECT_URI = getDriveRedirectUri();
    const SCOPE = encodeURIComponent("https://www.googleapis.com/auth/drive.file");

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(
      REDIRECT_URI
    )}&response_type=code&access_type=offline&prompt=consent&scope=${SCOPE}`;

    const width = 500;
    const height = 650;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;

    window.open(
      authUrl,
      "GoogleDriveAuth",
      `width=${width},height=${height},top=${top},left=${left}`
    );
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="max-w-4xl mx-auto space-y-5 md:space-y-6 pb-12 font-sans dir-rtl text-right relative"
    >
      {/* 🚀 0. نافذة منبثقة تفاعلية لعرض نسبة شريط تقدم استعادة النسخة الاحتياطية */}
      <AnimatePresence>
        {isRestoring && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 backdrop-blur-md z-[999] flex items-center justify-center p-4 dir-rtl"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-card border border-border rounded-3xl p-6 md:p-8 max-w-md w-full text-center space-y-5 shadow-2xl"
            >
              <div className="w-16 h-16 bg-theme-primary/10 text-theme-primary rounded-full flex items-center justify-center mx-auto border border-theme-primary/20">
                <Loader2 className="w-8 h-8 animate-spin text-theme-primary" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-black text-foreground">جاري استعادة النسخة الاحتياطية...</h3>
                <p className="text-xs text-muted-foreground font-bold leading-relaxed">{restoreStatusText}</p>
              </div>

              {/* شريط التقدم المئوي */}
              <div className="space-y-2">
                <div className="w-full bg-secondary rounded-full h-4 overflow-hidden border border-border/80 p-0.5">
                  <div 
                    className="bg-theme-gradient h-full rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${restoreProgress}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-xs font-black font-mono px-1">
                  <span className="text-theme-primary">{restoreProgress}%</span>
                  <span className="text-muted-foreground">يرجى الانتظار وعدم إغلاق الصفحة</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 1. ترويسة الصفحة المودرن */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card/80 backdrop-blur-xl p-5 md:p-6 rounded-3xl border border-border shadow-sm">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-foreground tracking-tight flex items-center gap-2.5">
            <Settings className="w-6 h-6 text-theme-primary" />
            إعدادات النظام والأجهزة
          </h1>
          <p className="text-xs text-muted-foreground mt-1">تخصيص تفاصيل المكتب، كومبو ثيمات الألوان الاحترافية v14، التحديثات، والخطوط.</p>
        </div>

        <button
          onClick={() => handleSaveSettings({ preventDefault: () => {} } as any)}
          disabled={loadingAction}
          className="w-full sm:w-auto flex items-center justify-center gap-2 bg-theme-gradient text-white px-5 py-3 rounded-2xl font-bold text-xs md:text-sm shadow-md shadow-primary/20 hover:opacity-95 transition-all disabled:opacity-50 cursor-pointer"
        >
          {loadingAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>حفظ التعديلات العامة</span>
        </button>
      </div>

      {saved && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center gap-2.5 text-xs font-black animate-in slide-in-from-top-2">
          <CheckCircle2 className="w-5 h-5" />
          <span>تم حفظ الإعدادات وتحديث بيانات الشعار والأجهزة بنجاح!</span>
        </div>
      )}

      {/* 🎯 كارت متابعة تفاصيل الاشتراك الحالي وحساب الأيام المتبقية */}
      <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex justify-between items-center border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-theme-primary" />
            <h3 className="font-black text-sm text-foreground">حالة اشتراك الحساب المسجل</h3>
          </div>
          <span className="text-[10px] font-black px-3 py-1 rounded-xl bg-theme-primary/10 text-theme-primary border border-theme-primary/20">
            {isSystemAdmin ? "وصول غير محدود" : (planNames[currentSub?.planType || "basic"] || "الباقة الأساسية")}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-4 bg-secondary/30 rounded-2xl border border-border/50">
            <span className="text-[10px] text-muted-foreground font-bold block">نوع الباقة المخصصة</span>
            <span className="text-xs font-black text-foreground">
              {isSystemAdmin ? "الباقة الإدارية الشاملة" : (planNames[currentSub?.planType || "basic"] || "الباقة الأساسية (Basic)")}
            </span>
          </div>

          <div className="p-4 bg-secondary/30 rounded-2xl border border-border/50">
            <span className="text-[10px] text-muted-foreground font-bold block">فترة الاشتراك</span>
            <span className="text-xs font-black text-foreground">
              {isSystemAdmin ? "دائم / غير محدود" : (currentSub?.period === "yearly" ? "سنوي" : "شهري")}
            </span>
          </div>

          <div className="p-4 bg-secondary/30 rounded-2xl border border-border/50">
            <span className="text-[10px] text-muted-foreground font-bold block">المدة المتبقية</span>
            {isSystemAdmin ? (
              <span className="text-xs font-black text-purple-600 dark:text-purple-400 flex items-center gap-1">
                <ShieldCheck className="w-4 h-4 text-purple-500" />
                غير محدود (أدمن)
              </span>
            ) : daysLeft > 0 ? (
              <span className={`text-xs font-black font-mono ${daysLeft <= 7 ? "text-rose-500 animate-pulse" : "text-emerald-500"}`}>
                {daysLeft} يوم متبقي
              </span>
            ) : (
              <span className="text-xs font-black text-rose-500">
                منتهي (يرجى التواصل للتجديد)
              </span>
            )}
          </div>
        </div>

        {!isSystemAdmin && daysLeft <= 7 && daysLeft > 0 && (
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-bold rounded-2xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>تنبيّه: اشتراك المنظومة الحسابية على وشك الانتهاء خلال {daysLeft} أيام!</span>
          </div>
        )}
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-4">
        
        {/* 🔔 قسم تفعيل الإشعارات الفورية للمتصفح والدعم اللحظي */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-border/60 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-theme-primary/10 text-theme-primary rounded-xl">
                <Bell className="w-5 h-5 text-theme-primary" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-foreground">الإشعارات الفورية والتنبيهات (FCM)</h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">تلقي تنبيهات لحظية على الجهاز فور تسديد قسط جديد أو تسجيل عملية دخول.</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleEnableNotifications}
              disabled={loadingNotif || isNotifActive}
              className="flex items-center gap-2 bg-theme-gradient text-white px-5 py-2.5 rounded-2xl text-xs font-bold transition-all shadow-md disabled:opacity-60 cursor-pointer"
            >
              {isNotifActive ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  <span>الإشعارات مفعّلة</span>
                </>
              ) : (
                <>
                  <Bell className="w-4 h-4" />
                  <span>{loadingNotif ? "جاري التفعيل..." : "تفعيل الإشعارات الفورية"}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 🚀 1. قسم التحديثات الذكية */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => toggleSection("updates")}
            className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
              <div className="p-2 bg-theme-primary/10 text-theme-primary rounded-xl">
                <RefreshCw className={`w-4 h-4 ${updateStatus === "checking" ? "animate-spin" : ""}`} />
              </div>
              <span>تحديثات النظام وإصدار التطبيق</span>
              <span className="text-[10px] bg-theme-primary/10 text-theme-primary border border-theme-primary/20 px-2.5 py-0.5 rounded-full font-bold dir-ltr">
                v{currentAppVersion}
              </span>
            </div>

            {openSections.updates ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>

          <AnimatePresence>
            {openSections.updates && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="p-5 border-t border-border space-y-4"
              >
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h4 className="font-bold text-xs md:text-sm text-foreground">البحث الآلي عن التحديثات المباشرة</h4>
                    <p className="text-[11px] text-muted-foreground mt-0.5">افحص وجود إصدار جديد من أداة أقساطك الديسك توب لضمان أعلى أداء.</p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCheckForUpdates}
                    disabled={updateStatus === "checking" || updateStatus === "downloading"}
                    className="flex items-center gap-2 px-4 py-2.5 bg-theme-gradient text-white text-xs font-bold rounded-2xl hover:opacity-95 transition-all disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    {updateStatus === "checking" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    <span>{updateStatus === "checking" ? "جاري الفحص..." : "فحص التحديثات الآن"}</span>
                  </button>
                </div>

                {updateStatus === "downloading" && (
                  <div className="space-y-2 p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-2xl">
                    <div className="flex justify-between items-center text-xs text-blue-600 font-bold">
                      <span>جاري تنزيل التحديث الجديد ({newVersion})...</span>
                      <span dir="ltr">{downloadProgress}%</span>
                    </div>
                    <div className="w-full bg-blue-200/50 dark:bg-blue-950 rounded-full h-2 overflow-hidden">
                      <div className="bg-blue-600 h-full transition-all duration-300" style={{ width: `${downloadProgress}%` }} />
                    </div>
                  </div>
                )}

                {updateStatus === "ready" && (
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl">
                    <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span className="text-xs font-bold">تم تنزيل الإصدار الجديد ({newVersion}) وجاهز للتثبيت!</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRestartAndInstall}
                      className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm w-full sm:w-auto justify-center cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>إعادة التشغيل والتثبيت الآن</span>
                    </button>
                  </div>
                )}

                {updateStatus === "not_available" && (
                  <p className="text-xs text-emerald-600 font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> تطبيقك يعمل بأحدث إصدار متوفر.
                  </p>
                )}

                {updateStatus === "error" && (
                  <p className="text-xs text-rose-500 font-bold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4" /> تعذر الاتصال بخادم التحديثات. تحقق من شبكة الإنترنت.
                  </p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 🔤 2. قسم المظهر، اختيار كومبو ألوان ثيمات v14 وتكبير الخطوط */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => toggleSection("appearance")}
            className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
              <div className="p-2 bg-amber-500/10 text-amber-500 rounded-xl">
                <Palette className="w-4 h-4" />
              </div>
              <span>مظهر النظام، كومبو ألوان ثيمات v14 الاحترافية وحجم الخطوط</span>
            </div>

            {openSections.appearance ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>

          <AnimatePresence>
            {openSections.appearance && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="p-5 border-t border-border space-y-6"
              >
                {/* 🎨 اختيار كومبو ألوان ثيمات v14 الاحترافية */}
                <div className="space-y-3">
                  <div>
                    <h4 className="font-bold text-xs text-foreground flex items-center gap-2">
                      <Palette className="w-4 h-4 text-theme-primary" />
                      <span>اختيار ثيم كومبو الألوان v14 (Combo Color Themes):</span>
                    </h4>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      اختر ثيم الألوان المفضل لك، يحفظ تلقائياً لحساب الموظف دون التأثير على الوضع النهاري/الداكن.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {V14_COMBO_THEMES.map((t) => {
                      const isSelected = colorTheme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleColorThemeChange(t.id)}
                          className={`p-3.5 rounded-2xl border text-right flex items-start gap-3 transition-all duration-300 relative ${
                            isSelected
                              ? "bg-theme-gradient text-white shadow-lg shadow-primary/25 border-transparent"
                              : "text-foreground/70 hover:bg-secondary hover:text-theme-primary border-border"
                          }`}
                        >
                          <span 
                            className="w-6 h-6 rounded-full shrink-0 mt-0.5 border border-white/30 shadow-md transition-transform hover:scale-110" 
                            style={{ background: t.previewBg }}
                          />
                          <div className="flex-1">
                            <div className="flex justify-between items-center">
                              <span className="text-xs font-black">{t.name}</span>
                              {isSelected && <Check className="w-4 h-4 text-white" />}
                            </div>
                            <span className={`text-[10px] font-bold block mt-0.5 ${isSelected ? "text-white/80" : "text-muted-foreground"}`}>
                              {t.desc}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 🔤 قسم تخصيص حجم الخط المفضل */}
                <div className="border-t border-border/50 pt-5 space-y-3">
                  <div>
                    <h4 className="font-bold text-xs text-foreground flex items-center gap-2">
                      <Type className="w-4 h-4 text-theme-primary" />
                      <span>اختر حجم الخط المناسب لك في الشاشة:</span>
                    </h4>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      يمكنك تكبير أو تصغير الخطوط بسهولة لتوضيح القراءة في الجداول والعقود بدون زوم للشاشة.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleFontSizeChange("normal")}
                      className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                        fontSize === "normal"
                          ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-black shadow-sm"
                          : "bg-background border-border text-muted-foreground font-bold hover:bg-secondary"
                      }`}
                    >
                      <span className="block text-xs">عادي (100%)</span>
                      <span className="text-[10px] opacity-75">القياسي</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleFontSizeChange("medium")}
                      className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                        fontSize === "medium"
                          ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-black shadow-sm"
                          : "bg-background border-border text-muted-foreground font-bold hover:bg-secondary"
                      }`}
                    >
                      <span className="block text-sm">متوسط (110%)</span>
                      <span className="text-[10px] opacity-75">مريح للقراءة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleFontSizeChange("large")}
                      className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                        fontSize === "large"
                          ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-black shadow-sm"
                          : "bg-background border-border text-muted-foreground font-bold hover:bg-secondary"
                      }`}
                    >
                      <span className="block text-base">كبير (120%)</span>
                      <span className="text-[10px] opacity-75">واضح جداً</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleFontSizeChange("xlarge")}
                      className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                        fontSize === "xlarge"
                          ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-black shadow-sm"
                          : "bg-background border-border text-muted-foreground font-bold hover:bg-secondary"
                      }`}
                    >
                      <span className="block text-lg">كبير جداً (130%)</span>
                      <span className="text-[10px] opacity-75">أقصى وضوح</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-secondary/30 rounded-2xl border border-border/50 space-y-2">
                  <span className="text-[10px] font-bold text-muted-foreground block">معاينة حية لخط العقد المختار:</span>
                  <p className="font-bold text-foreground">
                    اسم العميل: محمد علي أحمد • المبلغ المتبقي: <span className="text-theme-primary font-mono">250,000 د.ع</span>
                  </p>
                </div>

                <div className="pt-2 border-t border-border/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {isDarkMode ? <Moon className="w-4 h-4 text-purple-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
                    <span className="text-xs font-bold text-foreground">التحويل بين الوضع النهاري والداكن</span>
                  </div>

                  <button
                    type="button"
                    onClick={toggleTheme}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer ${
                      isDarkMode 
                        ? "bg-purple-600 text-white" 
                        : "bg-secondary text-foreground border border-border"
                    }`}
                  >
                    {isDarkMode ? "الوضع الداكن" : "الوضع النهاري"}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 🔒 3. قسم أمان حساب الشركة ورمز PIN السريع للمالك */}
        {!isEmployee && (
          <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
            <button
              type="button"
              onClick={() => toggleSection("security")}
              className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
                <div className="p-2 bg-purple-500/10 text-purple-500 rounded-xl">
                  <Key className="w-4 h-4" />
                </div>
                <span>أمان حساب الشركة ورمز PIN السريع للمالك</span>
              </div>

              {openSections.security ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
            </button>

            <AnimatePresence>
              {openSections.security && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="p-5 border-t border-border space-y-4"
                >
                  <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-theme-primary/5 border border-theme-primary/20 p-4 rounded-2xl">
                    <div className="space-y-1">
                      <p className="font-bold text-xs text-foreground flex items-center gap-2">
                        <Mail className="w-4 h-4 text-theme-primary" />
                        <span>البريد الإلكتروني الحالي لمالك المنظومة:</span>
                      </p>
                      <p className="text-xs font-mono font-bold text-theme-primary dir-ltr">{user?.email || "غير مسجل"}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        إرسال رابط استعادة وتغيير كلمة السر الرسمية للشركة إلى صندوق الجيميل الخاص بك.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleSendPasswordReset}
                      disabled={isSendingReset}
                      className="px-4 py-2.5 bg-theme-gradient text-white text-xs font-bold rounded-2xl hover:opacity-95 transition-all shadow-sm flex items-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      {isSendingReset ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                      <span>إرسال رابط التغيير للجيميل</span>
                    </button>
                  </div>

                  {/* 🔐 تفعيل / إيقاف وتعيين رمز PIN الاختياري للمالك */}
                  <div className="pt-2 space-y-3 bg-secondary/30 p-4 rounded-2xl border border-border/50">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-foreground">
                          حماية حساب المالك برمز PIN عند التبديل:
                        </p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {pinEnabled
                            ? "مفعّل: يُطلب رمز PIN عند التبديل من حساب موظف أو فرع آخر إلى المالك."
                            : "متوقف: يتم التبديل إلى حساب المالك مباشرة بدون طلب رمز."}
                        </p>
                      </div>

                      <button
                        type="button"
                        dir="ltr"
                        disabled={savingPin}
                        onClick={() => {
                          const nextState = !pinEnabled;
                          setPinEnabled(nextState);
                          if (!nextState) {
                            setAdminPin("");
                            handleSavePinSettings(false, "");
                          }
                        }}
                        aria-label="تفعيل أو إيقاف رمز PIN للمالك"
                        className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                          pinEnabled ? "bg-emerald-500" : "bg-muted-foreground/30"
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            pinEnabled ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>

                    {pinEnabled && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-border/50">
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          value={adminPin}
                          onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, ""))}
                          placeholder="أدخل رمز PIN (4 - 6 أرقام)"
                          className="flex-1 p-2.5 border border-border bg-background rounded-2xl text-center font-mono text-xs outline-none focus:ring-2 focus:ring-primary font-bold tracking-widest"
                          dir="ltr"
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePinSettings(true, adminPin)}
                          disabled={savingPin}
                          className="px-5 py-2.5 bg-theme-gradient text-white font-bold text-xs rounded-2xl hover:opacity-95 transition-all shadow-sm disabled:opacity-50 cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
                        >
                          {savingPin ? <Loader2 className="w-4 h-4 animate-spin" /> : "حفظ الرمز"}
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 👥 4. قسم إضافة وتحديد صلاحيات الموظفين */}
        {!isEmployee && (
          <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
            <button
              type="button"
              onClick={() => toggleSection("employees")}
              className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
                <div className="p-2 bg-blue-500/10 text-blue-500 rounded-xl">
                  <UserPlus className="w-4 h-4" />
                </div>
                <span>إدارة الموظفين وتحديد صلاحيات النظام ({usersList.length})</span>
              </div>

              {openSections.employees ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
            </button>

            <AnimatePresence>
              {openSections.employees && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="p-5 border-t border-border space-y-4"
                >
                  <div className="space-y-4 bg-secondary/20 p-4 rounded-2xl border border-border/50">
                    <h4 className="font-bold text-xs text-foreground">إضافة موظف أو كادر جديد للمكتب:</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">اسم الموظف الثلاثي</label>
                        <input
                          type="text"
                          placeholder="مثال: أحمد علي"
                          value={empForm.name}
                          onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                          className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">اسم المستخدم (Username)</label>
                        <input
                          type="text"
                          placeholder="مثال: ahmed123"
                          value={empForm.username}
                          onChange={(e) => setEmpForm({ ...empForm, username: e.target.value })}
                          className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary text-left font-mono"
                          dir="ltr"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">رمز السر الخاص به</label>
                        <input
                          type="text"
                          placeholder="11223344"
                          value={empForm.password}
                          onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
                          className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary text-left font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-muted-foreground mb-2">تحديد الصلاحيات المسموح بها للموظف:</label>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 text-xs font-bold">
                        <label className="flex items-center gap-2 p-2.5 rounded-2xl bg-background border border-border/80 cursor-pointer hover:border-theme-primary transition-colors">
                          <input
                            type="checkbox"
                            checked={empForm.canManageCustomers}
                            onChange={(e) => setEmpForm({ ...empForm, canManageCustomers: e.target.checked })}
                            className="rounded text-theme-primary focus:ring-primary w-4 h-4 accent-orange-500"
                          />
                          <span>تسجيل عملاء وتلقي دفعات</span>
                        </label>

                        <label className="flex items-center gap-2 p-2.5 rounded-2xl bg-background border border-border/80 cursor-pointer hover:border-theme-primary transition-colors">
                          <input
                            type="checkbox"
                            checked={empForm.canManageStore}
                            onChange={(e) => setEmpForm({ ...empForm, canManageStore: e.target.checked })}
                            className="rounded text-theme-primary focus:ring-primary w-4 h-4 accent-orange-500"
                          />
                          <span>إدارة المخزن والمبيعات</span>
                        </label>

                        <label className="flex items-center gap-2 p-2.5 rounded-2xl bg-background border border-border/80 cursor-pointer hover:border-theme-primary transition-colors">
                          <input
                            type="checkbox"
                            checked={empForm.canViewDashboard}
                            onChange={(e) => setEmpForm({ ...empForm, canViewDashboard: e.target.checked })}
                            className="rounded text-theme-primary focus:ring-primary w-4 h-4 accent-orange-500"
                          />
                          <span>عرض الداشبورد والمالية</span>
                        </label>

                        <label className="flex items-center gap-2 p-2.5 rounded-2xl bg-background border border-border/80 cursor-pointer hover:border-theme-primary transition-colors">
                          <input
                            type="checkbox"
                            checked={empForm.canViewTreasury}
                            onChange={(e) => setEmpForm({ ...empForm, canViewTreasury: e.target.checked })}
                            className="rounded text-theme-primary focus:ring-primary w-4 h-4 accent-orange-500"
                          />
                          <span>عرض الخزينة والسيولة</span>
                        </label>

                        <label className="flex items-center gap-2 p-2.5 rounded-2xl bg-background border border-border/80 cursor-pointer hover:border-theme-primary transition-colors">
                          <input
                            type="checkbox"
                            checked={empForm.canDeleteOrEdit}
                            onChange={(e) => setEmpForm({ ...empForm, canDeleteOrEdit: e.target.checked })}
                            className="rounded text-theme-primary focus:ring-primary w-4 h-4 accent-orange-500"
                          />
                          <span>تعديل وحذف العقود والمالية</span>
                        </label>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddEmployee}
                      disabled={submittingUser || !empForm.name || !empForm.username}
                      className="px-5 py-2.5 bg-theme-gradient text-white font-bold rounded-2xl text-xs hover:opacity-95 transition-all flex items-center gap-2 disabled:opacity-50 shadow-sm cursor-pointer"
                    >
                      {submittingUser ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                      <span>تأكيد وحفظ الموظف</span>
                    </button>
                  </div>

                  <div className="pt-2 space-y-2">
                    <h4 className="font-bold text-xs text-muted-foreground flex items-center gap-1.5">
                      <Shield className="w-4 h-4 text-theme-primary" />
                      <span>قائمة الكادر والموظفين المسجلين:</span>
                    </h4>

                    {loadingUsers ? (
                      <div className="text-center py-4 text-theme-primary">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                      </div>
                    ) : usersList.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic py-2">لا يوجد موظفين مسجلين في الوقت الحالي.</p>
                    ) : (
                      <div className="divide-y divide-border/60 border border-border/80 rounded-2xl overflow-hidden bg-background">
                        {usersList.map((emp) => (
                          <div key={emp.id} className="p-3 flex items-center justify-between hover:bg-secondary/30 transition-colors">
                            <div>
                              <p className="font-bold text-xs text-foreground flex items-center gap-2">
                                <UserCheck className="w-4 h-4 text-emerald-500" />
                                <span>{emp.name}</span>
                              </p>
                              <p className="text-[10px] text-muted-foreground font-mono mt-0.5" dir="ltr">
                                المستخدم: <strong className="text-theme-primary">{emp.username || emp.email.split('@')[0]}</strong> • الرمز: {emp.password}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => emp.id && handleDeleteEmp(emp.id, emp.name)}
                              className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer"
                              title="حذف الموظف"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* 🏢 5. تفاصيل الشركة والشعار وعقود الطباعة الرسمية Card */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => toggleSection("company")}
            className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
              <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-xl">
                <Store className="w-4 h-4" />
              </div>
              <span>بيانات الشركة والشعار وعقود الطباعة الرسمية</span>
            </div>

            {openSections.company ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>

          <AnimatePresence>
            {openSections.company && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="p-5 border-t border-border space-y-4"
              >
                <div className="p-4 bg-secondary/30 border border-border/60 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-2xl border border-border bg-background flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                      {storeLogo ? (
                        <img src={storeLogo} alt="شعار المكتب" className="w-full h-full object-contain" />
                      ) : (
                        <ImageIcon className="w-8 h-8 text-muted-foreground" />
                      )}
                    </div>
                    <div>
                      <p className="font-bold text-xs text-foreground">شعار / لوجو المكتب الخاص بك</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        سيظهر بوضوح أعلى العقود، الكشوفات، والإيصالات المطبوعة.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="px-4 py-2.5 bg-theme-gradient text-white font-bold text-xs rounded-2xl hover:opacity-95 transition-all cursor-pointer shadow-sm flex items-center gap-1.5">
                      <Upload className="w-4 h-4" />
                      <span>رفع شعار جديد</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>

                    {storeLogo && (
                      <button
                        type="button"
                        onClick={() => setStoreLogo("")}
                        className="px-3 py-2.5 border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 rounded-2xl text-xs font-bold transition-colors cursor-pointer"
                      >
                        إزالة
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">اسم المكتب / الشركة البائعة</label>
                    <input
                      type="text"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="مثال: أقساطك للتجارة والتقسيط"
                      className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5 flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-theme-primary" /> رقم هاتف المكتب الرئيسي
                    </label>
                    <input
                      type="text"
                      value={storePhone}
                      onChange={(e) => setStorePhone(e.target.value)}
                      placeholder="07700000000"
                      className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary font-mono"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-theme-primary" /> عنوان الفرع الرئيسي
                    </label>
                    <input
                      type="text"
                      value={storeAddress}
                      onChange={(e) => setStoreAddress(e.target.value)}
                      placeholder="مثال: بغداد - المنصور"
                      className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-muted-foreground mb-1.5">حساب المالك الحسابي</label>
                    <input
                      type="text"
                      disabled
                      value={user?.email || "المستخدم الحالي"}
                      className="w-full p-3 bg-secondary/40 border border-border rounded-2xl text-xs font-bold text-muted-foreground cursor-not-allowed font-mono"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-theme-primary" /> شروط وتعهدات العقد المطبوع
                  </label>
                  <textarea
                    rows={4}
                    value={contractTerms}
                    onChange={(e) => setContractTerms(e.target.value)}
                    placeholder="أدخل الشروط والأحكام التي تظهر بأسفل العقد..."
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none resize-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 🖨️ 6. قسم ربط الأجهزة الملحقة والطابعات Card */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => toggleSection("hardware")}
            className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
              <div className="p-2 bg-blue-500/10 text-blue-500 rounded-xl">
                <HardDrive className="w-4 h-4" />
              </div>
              <span>ربط الأجهزة الملحقة، الطابعات، وأجهزة POS</span>
            </div>

            {openSections.hardware ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>

          <AnimatePresence>
            {openSections.hardware && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="p-5 border-t border-border space-y-5"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                  {/* 1. طابعة العقود العامة */}
                  <div className="p-4 bg-secondary/20 rounded-2xl border border-border space-y-3.5">
                    <div className="flex items-center gap-2.5 border-b border-border/60 pb-2.5">
                      <div className="p-2 rounded-xl bg-theme-primary/10 text-theme-primary">
                        <Printer className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-foreground">طابعة العقود والمستندات</h4>
                        <span className="text-[10px] text-muted-foreground font-bold">ورق قياسي A4 / A5</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-muted-foreground">طريقة توصيل الطابعة:</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDocPrinterConn("usb")}
                          className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            docPrinterConn === "usb"
                              ? "bg-theme-primary/10 border-theme-primary text-theme-primary"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          <Usb className="w-3.5 h-3.5" />
                          <span>USB Direct</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDocPrinterConn("wifi")}
                          className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            docPrinterConn === "wifi"
                              ? "bg-theme-primary/10 border-theme-primary text-theme-primary"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          <Wifi className="w-3.5 h-3.5" />
                          <span>Wi-Fi / شبكة</span>
                        </button>
                      </div>
                    </div>

                    {docPrinterConn === "usb" ? (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] font-bold text-muted-foreground">اختر الطابعة المربوطة بالجهاز:</label>
                          {isDesktopApp && (
                            <button
                              type="button"
                              onClick={() => fetchSystemPrinters(true)}
                              disabled={loadingPrinters}
                              className="text-[10px] font-bold text-theme-primary flex items-center gap-1 hover:underline cursor-pointer"
                            >
                              <RefreshCw className={`w-3 h-3 ${loadingPrinters ? "animate-spin" : ""}`} />
                              <span>تحديث الطابعات</span>
                            </button>
                          )}
                        </div>
                        <select
                          value={docPrinterName}
                          onChange={(e) => setDocPrinterName(e.target.value)}
                          className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                        >
                          <option value="">-- اختر طابعة من النظام --</option>
                          {availablePrinters.map((printer, idx) => (
                            <option key={idx} value={printer.name}>
                              {printer.name} {printer.isDefault ? "(الافتراضية)" : ""}
                            </option>
                          ))}
                        </select>
                        {!isDesktopApp ? (
                          <p className="text-[10px] text-amber-500 font-bold mt-1">
                            * افتح النظام من تطبيق سطح المكتب (.exe) لإظهار طابعات الويندوز الحقيقية.
                          </p>
                        ) : availablePrinters.length === 0 ? (
                          <p className="text-[10px] text-rose-500 font-bold mt-1">
                            * لم يتم العثور على طابعات معرّفة. تأكد من توصيل الكيبل ثم اضغط (تحديث الطابعات).
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">عنوان IP الخاص بالطابعة:</label>
                        <input
                          type="text"
                          value={docPrinterIp}
                          onChange={(e) => setDocPrinterIp(e.target.value)}
                          placeholder="192.168.1.200"
                          className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold font-mono dir-ltr text-right outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleTestPrinter("doc")}
                      disabled={testingHardware === "doc"}
                      className="w-full py-2.5 bg-theme-primary/10 hover:bg-theme-primary/20 text-theme-primary border border-theme-primary/30 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {testingHardware === "doc" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                      <span>طباعة صفحة اختبار A4</span>
                    </button>
                  </div>

                  {/* 2. طابعة الوصولات الإيصالية الحرارية */}
                  <div className="p-4 bg-secondary/20 rounded-2xl border border-border space-y-3.5">
                    <div className="flex items-center gap-2.5 border-b border-border/60 pb-2.5">
                      <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500">
                        <Receipt className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-foreground">طابعة الوصولات الحرارية</h4>
                        <span className="text-[10px] text-muted-foreground font-bold">ورق إيصالات (80mm / 58mm)</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-muted-foreground">قياس بكرة الورق الحراري:</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setReceiptPaperSize("80mm")}
                          className={`p-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            receiptPaperSize === "80mm"
                              ? "bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          قياس 80 مم (عريض)
                        </button>

                        <button
                          type="button"
                          onClick={() => setReceiptPaperSize("58mm")}
                          className={`p-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            receiptPaperSize === "58mm"
                              ? "bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          قياس 58 مم (صغير)
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] font-bold text-muted-foreground">منفذ توصيل طابعة POS:</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setReceiptConnType("usb")}
                          className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            receiptConnType === "usb"
                              ? "bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          <Usb className="w-3.5 h-3.5" />
                          <span>USB Direct</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setReceiptConnType("lan")}
                          className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            receiptConnType === "lan"
                              ? "bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                              : "bg-background border-border text-muted-foreground"
                          }`}
                        >
                          <Network className="w-3.5 h-3.5" />
                          <span>LAN / Ethernet</span>
                        </button>
                      </div>
                    </div>

                    {receiptConnType === "usb" ? (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] font-bold text-muted-foreground">اختر طابعة الوصولات المربوطة:</label>
                          {isDesktopApp && (
                            <button
                              type="button"
                              onClick={() => fetchSystemPrinters(true)}
                              disabled={loadingPrinters}
                              className="text-[10px] font-bold text-emerald-500 flex items-center gap-1 hover:underline cursor-pointer"
                            >
                              <RefreshCw className={`w-3 h-3 ${loadingPrinters ? "animate-spin" : ""}`} />
                              <span>تحديث الطابعات</span>
                            </button>
                          )}
                        </div>
                        <select
                          value={receiptPrinterName}
                          onChange={(e) => setReceiptPrinterName(e.target.value)}
                          className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                          <option value="">-- اختر طابعة من النظام --</option>
                          {availablePrinters.map((printer, idx) => (
                            <option key={idx} value={printer.name}>
                              {printer.name} {printer.isDefault ? "(الافتراضية)" : ""}
                            </option>
                          ))}
                        </select>
                        {!isDesktopApp ? (
                          <p className="text-[10px] text-amber-500 font-bold mt-1">
                            * افتح النظام من تطبيق سطح المكتب (.exe) لإظهار طابعات الويندوز الحقيقية.
                          </p>
                        ) : availablePrinters.length === 0 ? (
                          <p className="text-[10px] text-rose-500 font-bold mt-1">
                            * لم يتم العثور على طابعات معرّفة. تأكد من توصيل الكيبل ثم اضغط (تحديث الطابعات).
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">عنوان IP الشبكي (LAN):</label>
                        <input
                          type="text"
                          value={receiptPrinterIp}
                          onChange={(e) => setReceiptPrinterIp(e.target.value)}
                          placeholder="192.168.1.150"
                          className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold font-mono dir-ltr text-right outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleTestPrinter("receipt")}
                      disabled={testingHardware === "receipt"}
                      className="w-full py-2.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {testingHardware === "receipt" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Receipt className="w-4 h-4" />}
                      <span>طباعة وصل اختبار ({receiptPaperSize})</span>
                    </button>
                  </div>

                  {/* 3. جهاز الدفع الإلكتروني POS */}
                  <div className="p-4 bg-secondary/20 rounded-2xl border border-border space-y-3.5">
                    <div className="flex items-center gap-2.5 border-b border-border/60 pb-2.5">
                      <div className="p-2 rounded-xl bg-purple-500/10 text-purple-500">
                        <CreditCard className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-foreground">جهاز الدفع الإلكتروني</h4>
                        <span className="text-[10px] text-muted-foreground font-bold">Qi Card / POS Terminals</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-muted-foreground mb-1">اختر نوع الجهاز والمزود:</label>
                      <select
                        value={posDeviceType}
                        onChange={(e) => setPosDeviceType(e.target.value)}
                        className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-purple-500"
                      >
                        <option value="">-- اختر جهاز الدفع --</option>
                        <option value="qi_card">جهاز كي كارد (Qi Card POS)</option>
                        <option value="zain_cash">جهاز زين كاش (ZainCash POS)</option>
                        <option value="neo_pay">جهاز NeoPay Terminal</option>
                        <option value="custom_ip">ربط مباشر عبر IP (Network POS)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-muted-foreground mb-1">عنوان IP أو رقم منفذ التوصيل:</label>
                      <input
                        type="text"
                        value={posIpAddress}
                        onChange={(e) => setPosIpAddress(e.target.value)}
                        placeholder="192.168.1.100 أو COM3"
                        className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold font-mono dir-ltr text-right outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>

                    <div className="pt-7">
                      <button
                        type="button"
                        onClick={() => handleTestPrinter("pos")}
                        disabled={testingHardware === "pos"}
                        className="w-full py-2.5 bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {testingHardware === "pos" ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                        <span>اختبار إشارة جهاز الدفع</span>
                      </button>
                    </div>
                  </div>

                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 💬 7. قسم ربط الواتساب والإشعارات الآلية Card */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => toggleSection("whatsapp")}
            className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
              <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-xl">
                <MessageSquare className="w-4 h-4" />
              </div>
              <span>تذكير الأقساط عبر الواتساب و ربط API التلقائي</span>
            </div>

            {openSections.whatsapp ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>

          <AnimatePresence>
            {openSections.whatsapp && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="p-5 border-t border-border space-y-4"
              >
                <div className="flex items-center justify-between p-3.5 bg-secondary/30 rounded-2xl border border-border/60">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-emerald-500" />
                    <span className="text-xs font-bold text-foreground">تفعيل إرسال الرسائل تلقائياً عبر API</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={useAutoApi}
                    onChange={(e) => setUseAutoApi(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600 accent-emerald-500 cursor-pointer"
                  />
                </div>

                {useAutoApi && (
                  <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl space-y-3">
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                      ✓ يتم الإرسال المباشر للرسالة بالخلفية لخدمة UltraMsg دون الحاجة لفتح تطبيق الواتساب.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">Instance ID / Account ID</label>
                        <input
                          type="text"
                          value={waInstanceId}
                          onChange={(e) => setWaInstanceId(e.target.value)}
                          placeholder="مثال: instance12345"
                          className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-muted-foreground mb-1">API Token / Access Key</label>
                        <input
                          type="password"
                          value={waToken}
                          onChange={(e) => setWaToken(e.target.value)}
                          placeholder="أدخل الـ Token"
                          className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">قالب نص رسالة التذكير بالأقساط</label>
                  <textarea
                    rows={3}
                    value={whatsappTemplate}
                    onChange={(e) => setWhatsappTemplate(e.target.value)}
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none resize-none focus:ring-2 focus:ring-primary"
                  />
                  <p className="text-[10px] text-muted-foreground mt-1 font-mono">
                    المتغيرات المتاحة: &#123;name&#125; اسم العميل، &#123;amount&#125; القسط، &#123;product&#125; المنتج.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 📊 8. قسم النسبة المالية الافتراضية */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-theme-primary border-b border-border/60 pb-2.5">
            <Percent className="w-4 h-4" />
            <h3 className="font-extrabold text-xs">النسبة المالية الافتراضية</h3>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-muted-foreground mb-1">نسبة الربح الافتراضية (%)</label>
            <input
              type="number"
              value={defaultProfitRate}
              onChange={(e) => setDefaultProfitRate(Number(e.target.value))}
              className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-black dir-ltr text-right focus:ring-2 focus:ring-primary outline-none font-mono"
            />
          </div>
        </div>

        {/* 💾 9. قسم النسخ الاحتياطي و Google Drive Card */}
        <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl overflow-hidden shadow-sm transition-all">
          <button
            type="button"
            onClick={() => toggleSection("backup")}
            className="w-full p-4 md:p-5 flex items-center justify-between bg-secondary/30 hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 font-extrabold text-sm text-foreground">
              <div className="p-2 bg-blue-500/10 text-blue-500 rounded-xl">
                <Database className="w-4 h-4" />
              </div>
              <span>إدارة النسخ الاحتياطية والتزامن السحابي Google Drive</span>
            </div>

            {openSections.backup ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </button>

          <AnimatePresence>
            {openSections.backup && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="p-5 border-t border-border space-y-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    disabled={loadingAction}
                    className="p-4 bg-secondary/20 border border-border rounded-2xl hover:border-theme-primary/50 transition-all text-right flex flex-col justify-between space-y-2 group cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-bold text-xs text-foreground group-hover:text-theme-primary transition-colors">تصدير نسخة (JSON)</span>
                      <Download className="w-4 h-4 text-theme-primary" />
                    </div>
                    <p className="text-[10px] text-muted-foreground">حفظ كامل بياناتك وسجلاتك في ملف خارجي آمن.</p>
                  </button>

                  <label className="p-4 bg-secondary/20 border border-border rounded-2xl hover:border-theme-primary/50 transition-all text-right flex flex-col justify-between space-y-2 cursor-pointer group">
                    <div className="flex items-center justify-between w-full">
                      <span className="font-bold text-xs text-foreground group-hover:text-theme-primary transition-colors">استعادة نسخة محليّة</span>
                      <Upload className="w-4 h-4 text-theme-primary" />
                    </div>
                    <p className="text-[10px] text-muted-foreground">قراءة واسترجاع السجلات من ملف .json محلي.</p>
                    <input type="file" accept=".json" onChange={handleImportBackup} disabled={loadingAction || isRestoring} className="hidden" />
                  </label>

                  <div className="p-4 bg-secondary/20 border border-blue-500/30 rounded-2xl flex flex-col justify-between space-y-2.5">
                    <div className="flex items-center justify-between w-full">
                      <span className="font-bold text-xs text-blue-500">تزامن Google Drive الأوتوماتيكي</span>
                      <CloudUpload className="w-4 h-4 text-blue-500" />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      رفع سحابي تلقائي مبرمج يومياً الساعة 12:00 ليلاً.
                    </p>

                    <div className="flex flex-col gap-2 pt-1">
                      {isDriveConnected && driveEmail && (
                        <div
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-background/80 border border-border text-[10px] font-bold"
                          title={driveEmail}
                        >
                          <span className="text-muted-foreground flex items-center gap-1 shrink-0">
                            <Mail className="w-3 h-3 text-blue-500" />
                            <span>الإيميل:</span>
                          </span>
                          <span className="font-mono text-foreground truncate" dir="ltr">
                            {driveEmail}
                          </span>
                        </div>
                      )}

                      {isDriveConnected ? (
                        <button
                          type="button"
                          onClick={() => {
                            localStorage.removeItem("google_drive_access_token");
                            localStorage.removeItem("google_drive_email");
                            const ownerUid = getOwnerUid();
                            if (ownerUid) {
                              setDoc(doc(db, "users", ownerUid), { gdriveAccessToken: "", gdriveRefreshToken: "", gdriveEmail: "" }, { merge: true });
                            }
                            setIsDriveConnected(false);
                            setDriveEmail(null);
                            toast.info("تم إلغاء ربط Google Drive.");
                          }}
                          className="w-full py-2 px-3 bg-emerald-600 text-white rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Google Drive مُتصل بنجاح</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleConnectGoogleDrive}
                          className="w-full py-2 px-3 bg-blue-600 text-white rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 shadow-sm cursor-pointer"
                        >
                          <Key className="w-3.5 h-3.5" />
                          <span>ربط حساب Google Drive</span>
                        </button>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUploadToGoogleDrive(false)}
                          disabled={uploadingToDrive || loadingAction || !isDriveConnected || isRestoring}
                          className="flex-1 py-1.5 px-2 bg-secondary text-foreground border border-border rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          {uploadingToDrive ? <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" /> : <CloudUpload className="w-3.5 h-3.5 text-blue-500" />}
                          <span>رفع سحابي الآن</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownloadFromGoogleDrive(undefined, false)}
                          disabled={downloadingFromDrive || loadingAction || !isDriveConnected || isRestoring}
                          className="flex-1 py-1.5 px-2 bg-secondary text-foreground border border-border rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          {downloadingFromDrive ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" /> : <CloudDownload className="w-3.5 h-3.5 text-emerald-500" />}
                          <span>استعادة شاملة</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

      </form>
    </motion.div>
  );
}