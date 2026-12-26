"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useTheme } from "next-themes";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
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
  AlertCircle,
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
  Bell,
  Eye,
  EyeOff,
  FileSpreadsheet,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  addSystemUser,
  getSystemUsers,
  deleteSystemUser,
  getCompanySettings,
  saveCompanySettings,
  SystemUser,
} from "@/services/firestore";
import {
  updateSavedAccountPinState,
  isOwnerPinEnabled,
  sanitizeLogoUrl,
  sanitizeThemeName,
  getSavedAccounts,
  removeSavedAccount,
} from "@/services/accountSwitcher";
import {
  connectDriveWithCode,
  consumeDriveOAuthState,
  disconnectDrive,
  downloadLatestBackupFromDrive,
  exportLocalBackup,
  getBackupSummaryText,
  getDriveRedirectUri,
  getDriveStatus,
  openDriveAuthPopup,
  restoreBackupJSON,
  uploadBackupToDrive,
} from "@/services/driveBackup";
import {
  EmailAuthProvider,
  getAuth,
  linkWithCredential,
  sendPasswordResetEmail,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import { toast } from "sonner";
import { requestNotificationPermission } from "@/services/notifications";

// معرّف السوبر أدمن المطابق لقواعد Firestore (firestore.rules)
const SUPER_ADMIN_UID = "KdyHuAhl2SRkm0zXatSJoy17gl52";

const ALLOWED_FONT_SIZES = new Set(["normal", "medium", "large", "xlarge"] as const);
type FontSizeOption = "normal" | "medium" | "large" | "xlarge";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const MAX_LOGO_BYTES = 500 * 1024; // 500KB حتى يبقى Base64 ضمن حد مستند Firestore (1MB)
const MAX_BACKUP_BYTES = 25 * 1024 * 1024; // 25MB
const SAFE_USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// 🔐 قنوات تواصل آمنة لإغلاق نافذة ربط Google Drive وإرجاع التفويض للنافذة الرئيسية
const OAUTH_CHANNEL_NAME = "aqsatk_gdrive_oauth_channel";
const OAUTH_PENDING_KEY = "aqsatk_gdrive_oauth_pending";
const OAUTH_RESULT_KEY = "aqsatk_gdrive_oauth_result";
const OAUTH_ACK_KEY = "aqsatk_gdrive_oauth_ack";
const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;

// 🎨 قائمة ثيمات كومبو الألوان المخصصة v14
const V14_COMBO_THEMES = [
  {
    id: "orange",
    name: "الناري الأصلي",
    color: "from-orange-500 to-red-500",
    previewBg: "linear-gradient(135deg, #f97316 0%, #ef4444 100%)",
    desc: "التدرج البرتقالي والأحمر الافتراضي",
  },
  {
    id: "emerald",
    name: "الزمردي الملكي",
    color: "from-emerald-500 to-teal-600",
    previewBg: "linear-gradient(135deg, #10b981 0%, #0d9488 100%)",
    desc: "تدرج الأخضر الزمردي الهادئ",
  },
  {
    id: "blue",
    name: "الأزرق النيون",
    color: "from-blue-500 to-indigo-600",
    previewBg: "linear-gradient(135deg, #3b82f6 0%, #4f46e5 100%)",
    desc: "تدرج الأزرق العصري",
  },
  {
    id: "purple",
    name: "الأرجواني الإمبراطوري",
    color: "from-purple-500 to-fuchsia-600",
    previewBg: "linear-gradient(135deg, #a855f7 0%, #c026d3 100%)",
    desc: "تدرج البنفسجي عالي التباين",
  },
  {
    id: "amber",
    name: "الذهبي الدافئ",
    color: "from-amber-400 to-orange-500",
    previewBg: "linear-gradient(135deg, #fbbf24 0%, #f97316 100%)",
    desc: "تدرج الذهبي والبرونزي",
  },
  {
    id: "rose",
    name: "الوردي الحديث",
    color: "from-rose-500 to-pink-600",
    previewBg: "linear-gradient(135deg, #f43f5e 0%, #db2777 100%)",
    desc: "تدرج الوردي الجذاب",
  },
];

function hasOAuthCallbackParams(): boolean {
  if (typeof window === "undefined" || !window.location.search) return false;
  const sp = new URLSearchParams(window.location.search);
  return Boolean(sp.get("code") || (sp.get("error") && sp.get("state")));
}

function readFreshOAuthPending(): boolean {
  try {
    const ts = Number(localStorage.getItem(OAUTH_PENDING_KEY));
    return Number.isFinite(ts) && ts > 0 && Date.now() - ts < OAUTH_PENDING_TTL_MS;
  } catch {
    return false;
  }
}

function clearOAuthRelayKeys() {
  try {
    localStorage.removeItem(OAUTH_PENDING_KEY);
    localStorage.removeItem(OAUTH_RESULT_KEY);
    localStorage.removeItem(OAUTH_ACK_KEY);
  } catch {
    // تجاهل
  }
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeSettingsLogo(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "/logo.png") return "/logo.png";
  const cleaned = sanitizeLogoUrl(trimmed);
  return cleaned === "/logo.png" ? "" : cleaned;
}

function isValidIpv4WithOptionalPort(val: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/.exec(val);
  if (!match) return false;
  for (let i = 1; i <= 4; i++) {
    const octet = Number(match[i]);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return false;
  }
  if (match[5] !== undefined) {
    const port = Number(match[5]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  }
  return true;
}

function isValidPosAddress(val: string): boolean {
  return isValidIpv4WithOptionalPort(val) || /^COM[1-9]\d{0,2}$/i.test(val);
}

function isWeakPin(pin: string): boolean {
  return /^(\d)\1+$/.test(pin) || pin === "1234" || pin === "12345" || pin === "123456";
}

function parseSubscriptionDate(raw: any): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw?.toDate === "function") {
    const d = raw.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof raw === "string" || typeof raw === "number") {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function hasDangerousKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || !value || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKeys(item, depth + 1));
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasDangerousKeys((value as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function readActiveSession(): Record<string, any> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      sessionStorage.getItem("active_session") ||
      localStorage.getItem("active_session");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const EXCEL_MAX_CELL_CHARS = 32767;

function clampExcelText(text: string): string {
  if (text.length <= EXCEL_MAX_CELL_CHARS) return text;
  const suffix = " ...[مقتطع]";
  return text.slice(0, EXCEL_MAX_CELL_CHARS - suffix.length) + suffix;
}

function normalizeExcelCell(val: unknown): string | number | boolean {
  if (val === null || val === undefined) return "";
  if (typeof val === "number" || typeof val === "boolean") return val;
  if (typeof val === "object" && typeof (val as any)?.toDate === "function") {
    const d = (val as any).toDate();
    return d instanceof Date && !Number.isNaN(d.getTime())
      ? clampExcelText(d.toLocaleString("ar-IQ"))
      : "";
  }
  if (typeof val === "object") {
    try {
      return clampExcelText(JSON.stringify(val));
    } catch {
      return clampExcelText(String(val));
    }
  }
  return clampExcelText(String(val));
}

function safeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet";
}

export default function SettingsPage() {
  const { user, userData } = useAuth() as any;
  const { theme, setTheme } = useTheme();
  const [saved, setSaved] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [uploadingToDrive, setUploadingToDrive] = useState(false);
  const [downloadingFromDrive, setDownloadingFromDrive] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const isExchangingCodeRef = useRef(false);
  const lastProcessedCodeRef = useRef<string | null>(null);
  const lastProcessedNonceRef = useRef<string | null>(null);
  const didRelayOAuthRef = useRef(false);
  const startedOAuthFlowRef = useRef(false);
  const isPopupWindowRef = useRef(false);
  const isMountedRef = useRef(true);
  const pendingSameTabAuthRef = useRef<{
    code: string;
    state: string | null;
    redirectUri: string;
  } | null>(null);
  const [sameTabAuthReady, setSameTabAuthReady] = useState(0);
  const [oauthPopupStatus, setOauthPopupStatus] = useState<
    null | "sending" | "closed" | "error"
  >(null);
  const [oauthPopupMessage, setOauthPopupMessage] = useState("");
  const processOAuthPayloadRef = useRef<(payload: any) => Promise<void>>(
    async () => {}
  );

  // 🗂️ التبويب النشط لتنظيم الإعدادات بدون تشويش
  const [activeTab, setActiveTab] = useState<
    "company" | "appearance" | "security" | "system"
  >("appearance");

  // 🔔 حالة إشعارات FCM والتفعيل
  const [isNotifActive, setIsNotifActive] = useState(false);
  const [loadingNotif, setLoadingNotif] = useState(false);

  // 🔒 فحص أمني دقيق للتمييز بين الموظف، صاحب المكتب، والأدمن العام (بدون وميض صلاحيات أثناء التحميل)
  const sessionInfo = readActiveSession();
  const isEmployee =
    userData?.role === "employee" || sessionInfo?.role === "employee";
  const isOwner = Boolean(user && userData && !isEmployee);

  // التحقق من Custom Claim للسوبر أدمن بالإضافة إلى UID المطابق لقواعد Firestore
  const [hasAdminClaim, setHasAdminClaim] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!user || isEmployee) {
      setHasAdminClaim(false);
      return;
    }
    user
      .getIdTokenResult?.()
      .then((res: any) => {
        if (!cancelled) setHasAdminClaim(res?.claims?.admin === true);
      })
      .catch(() => {
        if (!cancelled) setHasAdminClaim(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, isEmployee]);

  const isSystemAdmin = Boolean(
    isOwner && (user?.uid === SUPER_ADMIN_UID || hasAdminClaim)
  );

  // ضبط التبويب الافتراضي بشكل آمن حسب الدور
  const didInitTabRef = useRef(false);
  useEffect(() => {
    if (isEmployee) {
      setActiveTab("appearance");
      didInitTabRef.current = true;
    } else if (isOwner && !didInitTabRef.current) {
      setActiveTab("company");
      didInitTabRef.current = true;
    }
  }, [isEmployee, isOwner]);

  const getOwnerUid = (): string | null => {
    if (isEmployee) {
      if (typeof sessionInfo?.ownerUid === "string" && sessionInfo.ownerUid.trim()) {
        return sessionInfo.ownerUid.trim();
      }
      return typeof userData?.ownerUid === "string" ? userData.ownerUid : null;
    }
    return typeof user?.uid === "string" ? user.uid : null;
  };

  // 1. فحص حالة أذونات الإشعارات عند فتح الصفحة (للأندرويد والويب)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      PushNotifications.checkPermissions()
        .then((res) => {
          if (res?.receive === "granted") {
            setIsNotifActive(true);
          }
        })
        .catch(() => {});
    } else if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") {
        setIsNotifActive(true);
      }
    }
  }, []);

  // 2. دالة تفعيل الإشعارات عند الضغط على الزر
  const handleEnableNotifications = async () => {
    setLoadingNotif(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const permResult = await PushNotifications.requestPermissions();
        if (permResult?.receive === "granted") {
          await PushNotifications.register();
          setIsNotifActive(true);
          toast.success("تم تفعيل إشعارات التطبيق بنجاح!");
        } else {
          toast.error("تم رفض إذن الإشعارات من إعدادات الهاتف.");
        }
        return;
      }

      const token = await requestNotificationPermission();
      if (token) {
        setIsNotifActive(true);
        toast.success("تم تفعيل الإشعارات الفورية بنجاح!");
      } else {
        toast.error("لم يتم منح إذن الإشعارات، يرجى التفعيل من إعدادات المتصفح.");
      }
    } catch {
      toast.error("حدث خطأ أثناء طلب إذن الإشعارات.");
    } finally {
      setLoadingNotif(false);
    }
  };

  // 🔄 حالات نافذة وشريط تقدم الاستعادة التفاعلي
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState(0);
  const [restoreStatusText, setRestoreStatusText] = useState("");

  // 🔤 حالة حجم الخط بالمنظومة
  const [fontSize, setFontSize] = useState<FontSizeOption>("normal");

  // 🎨 حالة كومبو ألوان ثيم النظام المخصص لكل موظف
  const [colorTheme, setColorTheme] = useState<string>("orange");

  // 🎯 اشتراك المالك الرئيسي (يُجلب داخل fetchUsersAndSettings بدون قراءة مكررة)
  const [ownerSubscription, setOwnerSubscription] = useState<any>(null);

  const currentSub = ownerSubscription || userData?.subscription;
  const endDate = parseSubscriptionDate(currentSub?.endDate);
  const daysLeft = endDate
    ? Math.ceil((endDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : 0;

  const planNames: Record<string, string> = {
    basic: "الباقة الأساسية (Basic)",
    plus: "باقة بلس (Plus)",
    super: "الباقة الفائقة (Super)",
  };

  // حالات التحديث التلقائي ورقم الإصدار الحقيقي للديسك توب
  const [updateStatus, setUpdateStatus] = useState<
    "idle" | "checking" | "available" | "downloading" | "ready" | "not_available" | "error"
  >("idle");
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
  const [availablePrinters, setAvailablePrinters] = useState<
    Array<{ name: string; isDefault?: boolean }>
  >([]);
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

  // حالات تغيير كلمة المرور وربط البريد/كلمة المرور لحساب Google والأدمن PIN
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [linkPasswordInput, setLinkPasswordInput] = useState("");
  const [showLinkPassword, setShowLinkPassword] = useState(false);
  const [isLinkingPassword, setIsLinkingPassword] = useState(false);
  const [hasPasswordProvider, setHasPasswordProvider] = useState(false);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [hasSavedPin, setHasSavedPin] = useState(false);
  const [adminPin, setAdminPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);

  // حالات إدارة الموظفين والصلاحيات
  const [usersList, setUsersList] = useState<SystemUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [submittingUser, setSubmittingUser] = useState(false);
  const [showEmpPassword, setShowEmpPassword] = useState(false);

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

  // مزامنة حالة الوضع الليلي مع next-themes
  useEffect(() => {
    if (theme) {
      setIsDarkMode(theme === "dark");
    }
  }, [theme]);

  // مزامنة حالة وجود مزود البريد/كلمة المرور على الحساب الحالي
  useEffect(() => {
    const authInstance = getAuth();
    const current = authInstance.currentUser || user;
    const providers = Array.isArray(current?.providerData)
      ? current.providerData.map((p: any) => p?.providerId)
      : [];
    setHasPasswordProvider(providers.includes("password"));
  }, [user]);

  // 🎨 تغيير وتطبيق كومبو ألوان الثيم مع التعقيم
  const handleColorThemeChange = (selectedThemeId: string) => {
    const safeTheme = sanitizeThemeName(selectedThemeId);
    setColorTheme(safeTheme);

    const employeeKey = userData?.id || user?.uid || userData?.username;
    try {
      if (employeeKey) {
        localStorage.setItem(`user_color_theme_${employeeKey}`, safeTheme);
      }
      localStorage.setItem("app_color_theme", safeTheme);
    } catch {
      // تجاهل أخطاء التخزين المحلي
    }

    document.documentElement.setAttribute("data-theme", safeTheme);
    document.body.setAttribute("data-theme", safeTheme);
    toast.success("تم اختيار وتثبيت كومبو ألوان الثيم بنجاح!");
  };

  // ⚡ تحميل البيانات مرة واحدة بدون قراءات مكررة أو تسريب أسرار للموظف
  const fetchUsersAndSettings = async () => {
    const ownerUid = getOwnerUid();
    if (!ownerUid || !user) {
      setLoadingUsers(false);
      return;
    }

    setLoadingUsers(true);
    try {
      if (isOwner) {
        const list = await getSystemUsers(ownerUid);
        setUsersList(Array.isArray(list) ? list : []);

        const driveStatus = await getDriveStatus(ownerUid);
        setIsDriveConnected(Boolean(driveStatus?.connected));
        setNeedsReconnect(Boolean(driveStatus?.needsReconnect));
        setDriveEmail(driveStatus?.email || null);
      }

      const companyData = await getCompanySettings(ownerUid);
      if (companyData) {
        if (typeof companyData.companyName === "string") {
          setStoreName(companyData.companyName);
        }
        if (typeof companyData.phone === "string") {
          setStorePhone(companyData.phone);
        }
        if (typeof companyData.address === "string") {
          setStoreAddress(companyData.address);
        }
        const rawLogo =
          (companyData as any).logoUrl || (companyData as any).logo || "";
        setStoreLogo(sanitizeSettingsLogo(rawLogo));
        if (typeof companyData.notes === "string") {
          setContractTerms(companyData.notes);
        }
      }

      const userDocRef = doc(db, "users", ownerUid);
      const userDocSnap = await getDoc(userDocRef);
      if (userDocSnap.exists()) {
        const data = userDocSnap.data();
        setOwnerSubscription(data?.subscription || null);

        if (isOwner) {
          const isEnabled = isOwnerPinEnabled(data);
          setPinEnabled(isEnabled);
          setHasSavedPin(isEnabled);
          setAdminPin("");

          if (data.hardwareSettings && typeof data.hardwareSettings === "object") {
            const hw = data.hardwareSettings;
            if (hw.docPrinterConn === "usb" || hw.docPrinterConn === "wifi") {
              setDocPrinterConn(hw.docPrinterConn);
            }
            if (typeof hw.docPrinterName === "string") {
              setDocPrinterName(hw.docPrinterName);
            }
            if (typeof hw.docPrinterIp === "string") {
              setDocPrinterIp(hw.docPrinterIp);
            }

            if (hw.receiptPaperSize === "80mm" || hw.receiptPaperSize === "58mm") {
              setReceiptPaperSize(hw.receiptPaperSize);
            }
            if (hw.receiptConnType === "usb" || hw.receiptConnType === "lan") {
              setReceiptConnType(hw.receiptConnType);
            }
            if (typeof hw.receiptPrinterName === "string") {
              setReceiptPrinterName(hw.receiptPrinterName);
            }
            if (typeof hw.receiptPrinterIp === "string") {
              setReceiptPrinterIp(hw.receiptPrinterIp);
            }

            if (typeof hw.posDeviceType === "string") {
              setPosDeviceType(hw.posDeviceType);
            }
            if (typeof hw.posIpAddress === "string") {
              setPosIpAddress(hw.posIpAddress);
            }
          }
        }
      }
    } catch (err: any) {
      console.error("خطأ في جلب البيانات:", err?.code || err?.message);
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
      const safePrinters = (Array.isArray(printers) ? printers : []).filter(
        (p) => p && typeof p.name === "string"
      );
      setAvailablePrinters(safePrinters);
      if (showToast) {
        toast.success(`تم التحديث: تم العثور على ${safePrinters.length} طابعة.`);
      }
    } catch {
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

        ipcRenderer
          .invoke("get_app_version")
          .then((ver: string) => {
            if (typeof ver === "string" && ver.trim()) setCurrentAppVersion(ver.trim());
          })
          .catch(() => {});

        fetchSystemPrinters(false);

        const handleUpdateStatus = (_: any, data: any) => {
          if (!data || typeof data.status !== "string") return;
          setUpdateStatus(data.status);

          if (data.status === "available" || data.status === "ready") {
            setNewVersion(typeof data.version === "string" ? data.version : "");
          }

          if (data.status === "downloading") {
            const pct = Number(data.percent);
            setDownloadProgress(
              Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0
            );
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
      } catch {
        // ليس داخل بيئة Electron
      }
    }
  }, []);

  const handleCheckForUpdates = () => {
    setUpdateStatus("checking");

    if (typeof window !== "undefined" && (window as any).require) {
      try {
        const { ipcRenderer } = (window as any).require("electron");
        ipcRenderer.send("check_for_updates");
      } catch {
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
      try {
        const { ipcRenderer } = (window as any).require("electron");
        ipcRenderer.send("restart_and_install");
      } catch {
        toast.error("تعذر إعادة تشغيل التطبيق للتحديث.");
      }
    }
  };

  // رفع الشعار مع منع SVG والملفات الكبيرة فوق 500KB
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
      toast.error("يُسمح فقط بصور PNG أو JPG أو WEBP أو GIF (ملفات SVG غير مسموحة).");
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      toast.error("حجم الصورة كبير! يرجى اختيار شعار أقل من 500 كيلوبايت.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const safeLogo = sanitizeSettingsLogo(result);
      if (!safeLogo) {
        toast.error("صيغة ملف الصورة غير صالحة.");
        return;
      }
      setStoreLogo(safeLogo);
      toast.success("تم رفع الشعار بنجاح! اضغط (حفظ الإعدادات) لتطبيقه.");
    };
    reader.onerror = () => {
      toast.error("تعذر قراءة ملف الشعار.");
    };
    reader.readAsDataURL(file);
  };

  // 🔄 استعادة آمنة عبر الخدمة الموحدة مع رسالة تأكيد وملخص المحتوى
  const runSafeRestore = async (content: any, sourceLabel: string) => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }

    if (
      !content ||
      typeof content !== "object" ||
      Array.isArray(content) ||
      hasDangerousKeys(content)
    ) {
      toast.error("بنية ملف النسخة الاحتياطية غير صالحة.");
      return;
    }

    const summary = getBackupSummaryText(content);
    const confirmed = window.confirm(
      `تنبيه هام: هل أنت متأكد من استعادة النسخة من (${sourceLabel})؟\n\nمحتويات النسخة:\n• ${summary}\n\nسيتم تحديث ومزامنة البيانات الحالية بهذه النسخة.`
    );
    if (!confirmed) return;

    setIsRestoring(true);
    setRestoreProgress(5);
    setRestoreStatusText("جاري قراءة الملف وتجهيز الاستعادة...");

    try {
      await restoreBackupJSON(ownerUid, content, (percent, label) => {
        setRestoreProgress(percent);
        setRestoreStatusText(label);
      });
      toast.success("تم استرجاع كافة البيانات بنجاح تام!");
      await fetchUsersAndSettings();
    } catch (err: any) {
      console.error("خطأ أثناء الاستعادة:", err?.code || err?.message);
      toast.error(err?.message || "حدث خطأ أثناء استعادة البيانات.");
    } finally {
      setTimeout(() => {
        setIsRestoring(false);
        setRestoreProgress(0);
      }, 1000);
    }
  };

  // 📊 تصدير بيانات المنظومة إلى ملف Excel (.xlsx) شامل مع ملف كل عميل وأقساطه ودفعاته وتواريخها
  const handleExportExcel = async () => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }

    try {
      setExportingExcel(true);

      const readByFieldSafe = async (
        colName: string,
        field: "userId" | "ownerUid"
      ): Promise<{ rows: Array<Record<string, any> & { id: string }>; denied: boolean }> => {
        try {
          const q = query(collection(db, colName), where(field, "==", ownerUid));
          const snap = await getDocs(q);
          return {
            rows: snap.docs.map((d) => ({
              id: d.id,
              ...((d.data() || {}) as Record<string, any>),
            })),
            denied: false,
          };
        } catch (err: any) {
          if (err?.code === "permission-denied") {
            return { rows: [], denied: true };
          }
          throw err;
        }
      };

      const [
        installmentsRes,
        paymentsRes,
        debtsRes,
        inventoryRes,
        treasuryRes,
        systemUsersRes,
        publicStatementsRes,
        ownerDocSnap,
      ] = await Promise.all([
        readByFieldSafe("installments", "userId"),
        readByFieldSafe("payments", "userId"),
        readByFieldSafe("debts", "userId"),
        readByFieldSafe("inventory", "ownerUid"),
        readByFieldSafe("treasury_transactions", "userId"),
        readByFieldSafe("system_users", "ownerUid"),
        readByFieldSafe("public_statements", "ownerUid"),
        getDoc(doc(db, "users", ownerUid)).catch(() => null),
      ]);

      const installmentsRaw = installmentsRes.rows;
      const paymentsRaw = paymentsRes.rows;
      const debtsRaw = debtsRes.rows;
      const inventoryRaw = inventoryRes.rows;
      const treasuryRaw = treasuryRes.rows;
      const systemUsersRaw = systemUsersRes.rows;
      const publicStatementsRaw = publicStatementsRes.rows;

      const deniedCols = [
        installmentsRes.denied && "installments",
        paymentsRes.denied && "payments",
        debtsRes.denied && "debts",
        inventoryRes.denied && "inventory",
        treasuryRes.denied && "treasury_transactions",
        systemUsersRes.denied && "system_users",
        publicStatementsRes.denied && "public_statements",
      ].filter(Boolean) as string[];

      if (
        deniedCols.length > 0 &&
        installmentsRaw.length === 0 &&
        paymentsRaw.length === 0 &&
        debtsRaw.length === 0 &&
        inventoryRaw.length === 0 &&
        treasuryRaw.length === 0
      ) {
        const permErr: any = new Error(
          `تم رفض صلاحية القراءة من Firestore (${deniedCols.join(", ")}) — تحقق من قواعد الأمان أو تسجيل الدخول.`
        );
        permErr.code = "permission-denied";
        throw permErr;
      }

      const allInstallments = installmentsRaw;
      const allPayments = paymentsRaw;
      const allProducts = inventoryRaw;

      // تجميع ملف كل عميل من installments وربط دفعاته من payments حسب installmentId
      const customerGroups = new Map<string, any[]>();
      for (const inst of allInstallments) {
        const key =
          String(inst.phoneNumber || "").trim() ||
          String(inst.customerName || "").trim() ||
          String(inst.id || "");
        const arr = customerGroups.get(key) || [];
        arr.push(inst);
        customerGroups.set(key, arr);
      }

      const comprehensiveCustomerRows = Array.from(customerGroups.entries()).map(
        ([_key, custInsts], index) => {
          const first = custInsts[0] || {};
          const instIds = new Set(custInsts.map((i) => String(i.id || "")));
          const custPayments = allPayments.filter((p) =>
            instIds.has(String(p.installmentId || ""))
          );

          const totalDueRemaining = custInsts.reduce(
            (sum, i) => sum + (Number(i.totalDue ?? 0) || 0),
            0
          );
          const totalPaidAmount = custPayments
            .filter((p) => !p.isPenalty)
            .reduce((sum, p) => sum + (Number(p.amount ?? 0) || 0), 0);
          const totalPenalties = custPayments
            .filter((p) => p.isPenalty)
            .reduce((sum, p) => sum + (Number(p.amount ?? 0) || 0), 0);

          const phones = Array.from(
            new Set(
              custInsts
                .flatMap((i) => [i.phoneNumber, i.phoneE164, i.guarantorPhone])
                .filter(Boolean)
            )
          ).join(" | ");

          const installmentsSummary = custInsts
            .map((i, idx) => {
              const title = i.productName || `عقد ${idx + 1}`;
              const rem = i.totalDue ?? 0;
              const monthly = i.monthlyInstallment ?? 0;
              const nextDue = i.nextDueDate || "";
              return `[${title} | المتبقي: ${rem} | القسط: ${monthly} | الاستحقاق: ${normalizeExcelCell(nextDue)}]`;
            })
            .join(" ; ");

          const paymentsSummary = custPayments
            .map((p, idx) => {
              const amt = p.amount ?? 0;
              const dt = p.paidAt || p.createdAt || "";
              const kind = p.isPenalty ? "غرامة" : "دفعة";
              const note = p.notes || "";
              return `[${kind} ${idx + 1}: ${amt} | تاريخ: ${normalizeExcelCell(dt)}${note ? ` | ${note}` : ""}]`;
            })
            .join(" ; ");

          return {
            تسلسل: index + 1,
            اسم_العميل: first.customerName || "",
            الهواتف: phones,
            العنوان: first.address || "",
            الكفيل: first.guarantorName || "",
            هاتف_الكفيل: first.guarantorPhone || "",
            عدد_العقود: custInsts.length,
            إجمالي_المتبقي: totalDueRemaining,
            عدد_الدفعات: custPayments.length,
            إجمالي_المدفوع: totalPaidAmount,
            إجمالي_الغرامات: totalPenalties,
            تفاصيل_العقود: installmentsSummary,
            تفاصيل_الدفعات_وتواريخها: paymentsSummary,
          };
        }
      );

      const expensesRaw = debtsRaw;
      const contractsRaw: any[] = [];
      const customersRaw = comprehensiveCustomerRows;

      const sheetsData: Record<
        string,
        Array<Record<string, string | number | boolean>>
      > = {};

      const addRowsToSheet = (sheetName: string, items: any[]) => {
        if (!Array.isArray(items) || items.length === 0) return;
        sheetsData[sheetName] = items.map((raw, idx) => {
          const obj = raw && typeof raw === "object" ? raw : { value: raw };
          const row: Record<string, string | number | boolean> = {
            id: obj.id ?? idx + 1,
          };
          for (const [k, v] of Object.entries(obj)) {
            if (k === "ownerUid" || k === "id") continue;
            row[k] = normalizeExcelCell(v);
          }
          return row;
        });
      };

      if (comprehensiveCustomerRows.length > 0) {
        sheetsData["ملف_العملاء_الشامل"] = comprehensiveCustomerRows;
      }
      addRowsToSheet("العملاء", customersRaw);
      addRowsToSheet("الأقساط", allInstallments);
      addRowsToSheet("الدفعات", allPayments);
      addRowsToSheet("العقود", contractsRaw);
      addRowsToSheet("المخزن", allProducts);
      addRowsToSheet("المصروفات", expensesRaw);
      addRowsToSheet("الخزينة", treasuryRaw);

      if (usersList.length > 0) {
        sheetsData["الموظفون"] = usersList.map((u) => ({
          المعرف: u.id || "",
          الاسم: u.name || "",
          اسم_المستخدم: u.username || "",
          الدور: u.role || "employee",
          مفعل: u.isApproved ? "نعم" : "لا",
        }));
      }

      addRowsToSheet("الديون_الحرة", debtsRaw);
      addRowsToSheet("كشوفات_QR", publicStatementsRaw);
      if (ownerDocSnap && ownerDocSnap.exists()) {
        addRowsToSheet("حساب_المالك", [{ id: ownerDocSnap.id, ...(ownerDocSnap.data() || {}) }]);
      }
      if (systemUsersRaw.length > 0 && !sheetsData["الموظفون"]) {
        addRowsToSheet("الموظفون", systemUsersRaw);
      }

      sheetsData["بيانات_المكتب"] = [
        {
          اسم_المكتب: storeName || "أقساطك",
          الهاتف: storePhone || "",
          العنوان: storeAddress || "",
          تاريخ_التصدير: new Date().toLocaleString("ar-IQ"),
        },
      ];

      const dateStamp = new Date().toISOString().slice(0, 10);
      const sheetEntries = Object.entries(sheetsData);

      const ExcelJSMod: any = await import("exceljs");
      const ExcelJS = ExcelJSMod?.Workbook ? ExcelJSMod : ExcelJSMod?.default;
      const wb = new ExcelJS.Workbook();
      wb.creator = storeName || "Aqsatk";
      wb.created = new Date();

      const palette = [
        { header: "1E3A8A", stripe: "EFF6FF", accent: "DBEAFE" },
        { header: "065F46", stripe: "ECFDF5", accent: "D1FAE5" },
        { header: "9A3412", stripe: "FFF7ED", accent: "FFEDD5" },
        { header: "5B21B6", stripe: "F5F3FF", accent: "EDE9FE" },
        { header: "9F1239", stripe: "FFF1F2", accent: "FFE4E6" },
      ];

      const currencyCols = new Set([
        "إجمالي_المتبقي",
        "إجمالي_المدفوع",
        "إجمالي_الغرامات",
        "totalDue",
        "monthlyInstallment",
        "downPayment",
        "totalAmount",
        "amount",
      ]);
      const phoneCols = new Set(["الهواتف", "هاتف_الكفيل", "phoneNumber", "phoneE164", "guarantorPhone"]);
      const wrapCols = new Set(["العنوان", "تفاصيل_العقود", "تفاصيل_الدفعات_وتواريخها", "notes"]);

      let sheetIdx = 0;
      for (const [sheetTitle, rows] of sheetEntries) {
        const theme = palette[sheetIdx % palette.length];
        sheetIdx++;

        const safeRows = rows.map((row) => {
          const nextRow: Record<string, string | number | boolean> = {};
          for (const [k, v] of Object.entries(row)) {
            nextRow[k] = typeof v === "string" ? clampExcelText(v) : v;
          }
          return nextRow;
        });

        const ws = wb.addWorksheet(safeSheetName(sheetTitle), {
          views: [{ rightToLeft: true, state: "frozen", ySplit: 3 }],
        });

        const headers = Object.keys(safeRows[0] || { id: "" });

        ws.mergeCells(1, 1, 1, Math.max(1, headers.length));
        const titleCell = ws.getCell(1, 1);
        titleCell.value = `${storeName || "أقساطك"} — ${sheetTitle.replace(/_/g, " ")}`;
        titleCell.font = { name: "Calibri", size: 15, bold: true, color: { argb: "FFFFFFFF" } };
        titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${theme.header}` } };
        titleCell.alignment = { horizontal: "right", vertical: "middle" };
        ws.getRow(1).height = 32;

        ws.mergeCells(2, 1, 2, Math.max(1, headers.length));
        const metaCell = ws.getCell(2, 1);
        metaCell.value = `تاريخ التصدير: ${new Date().toLocaleString("ar-IQ")}  |  عدد السجلات: ${safeRows.length}`;
        metaCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF334155" } };
        metaCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${theme.accent}` } };
        metaCell.alignment = { horizontal: "right", vertical: "middle" };
        ws.getRow(2).height = 22;

        const headerRow = ws.getRow(3);
        headerRow.height = 28;
        headers.forEach((h, cIdx) => {
          const cell = headerRow.getCell(cIdx + 1);
          cell.value = h.replace(/_/g, " ");
          cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${theme.header}` } };
          cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
          cell.border = {
            top: { style: "thin", color: { argb: "FFCBD5E1" } },
            bottom: { style: "medium", color: { argb: "FF0F172A" } },
            left: { style: "thin", color: { argb: "FFCBD5E1" } },
            right: { style: "thin", color: { argb: "FFCBD5E1" } },
          };
        });

        ws.autoFilter = {
          from: { row: 3, column: 1 },
          to: { row: 3, column: Math.max(1, headers.length) },
        };

        const colMaxLens = headers.map((h) => Math.max(12, h.replace(/_/g, " ").length + 4));

        safeRows.forEach((row, rIdx) => {
          const excelRow = ws.getRow(rIdx + 4);
          const isEven = rIdx % 2 === 1;
          let maxLines = 1;

          headers.forEach((h, cIdx) => {
            const cell = excelRow.getCell(cIdx + 1);
            let val = row[h];

            if (typeof val === "string" && val.length > EXCEL_MAX_CELL_CHARS) {
              val = clampExcelText(val);
            }

            if (phoneCols.has(h)) {
              cell.value = String(val ?? "");
              cell.numFmt = "@";
              cell.alignment = { horizontal: "center", vertical: "middle" };
            } else if (currencyCols.has(h) && typeof val === "number") {
              cell.value = val;
              cell.numFmt = "#,##0";
              cell.alignment = { horizontal: "right", vertical: "middle" };
              cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF0F172A" } };
            } else if (typeof val === "number") {
              cell.value = val;
              cell.numFmt = "#,##0";
              cell.alignment = { horizontal: "center", vertical: "middle" };
            } else {
              const strVal = String(val ?? "");
              cell.value = strVal;
              const shouldWrap = wrapCols.has(h) || strVal.length > 45;
              cell.alignment = {
                horizontal: "right",
                vertical: "middle",
                wrapText: shouldWrap,
              };
              if (shouldWrap) {
                const lines = strVal.split(" ; ").length;
                maxLines = Math.max(maxLines, Math.min(6, lines));
              }
            }

            if (!cell.font) {
              cell.font = { name: "Calibri", size: 11, color: { argb: "FF1E293B" } };
            }

            if (isEven) {
              cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: `FF${theme.stripe}` },
              };
            }

            cell.border = {
              top: { style: "thin", color: { argb: "FFE2E8F0" } },
              bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
              left: { style: "thin", color: { argb: "FFE2E8F0" } },
              right: { style: "thin", color: { argb: "FFE2E8F0" } },
            };

            const sampleLen = String(cell.value ?? "").length;
            if (!wrapCols.has(h)) {
              colMaxLens[cIdx] = Math.min(36, Math.max(colMaxLens[cIdx], sampleLen + 3));
            }
          });

          excelRow.height = maxLines > 1 ? Math.min(90, maxLines * 18 + 8) : 24;
        });

        headers.forEach((_h, cIdx) => {
          const col = ws.getColumn(cIdx + 1);
          col.width = wrapCols.has(headers[cIdx]) ? 46 : colMaxLens[cIdx];
        });
      }

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `aqsatk-export-${dateStamp}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(
        `تم التصدير: العملاء (${comprehensiveCustomerRows.length})، الأقساط (${allInstallments.length})، الدفعات (${allPayments.length})، المخزن (${allProducts.length}).`
      );
    } catch (error: any) {
      console.error("خطأ تصدير Excel:", error?.code || error?.message);
      toast.error(error?.message || "حدث خطأ أثناء تصدير ملف Excel.");
    } finally {
      setExportingExcel(false);
    }
  };

  // 🛑 الاستعادة من Google Drive عبر الخدمة الموحدة
  const handleDownloadFromGoogleDrive = async () => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }

    try {
      setDownloadingFromDrive(true);
      const backupContent = await downloadLatestBackupFromDrive(ownerUid);
      setDownloadingFromDrive(false);
      await runSafeRestore(backupContent, "Google Drive");
    } catch (error: any) {
      console.error(
        "خطأ في استعادة النسخة من Google Drive:",
        error?.code || error?.message
      );
      if (error?.message === "NOT_FOUND") {
        toast.info("لم يتم العثور على نسخ احتياطية سابقة على Google Drive.");
      } else {
        toast.error(
          error?.message || "تعذر استرجاع النسخة الاحتياطية من Google Drive."
        );
      }
    } finally {
      setDownloadingFromDrive(false);
    }
  };

  // ☁️ الرفع اليدوي لـ Google Drive عبر الخدمة الموحدة
  const handleUploadToGoogleDrive = async () => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }
    if (uploadingToDrive) return;

    try {
      setUploadingToDrive(true);
      const res = await uploadBackupToDrive(ownerUid);
      if (res.ok) {
        toast.success("تم تحديث النسخة الاحتياطية اليومية بنجاح على Google Drive!");
      } else {
        if (res.code === "NOT_CONNECTED" || res.code === "TOKEN_REVOKED") {
          setIsDriveConnected(false);
          setNeedsReconnect(true);
        }
        toast.error(res.error || "تعذر الرفع إلى Google Drive.");
      }
    } catch (error: any) {
      console.error("خطأ في الرفع:", error?.code || error?.message);
      toast.error(error?.message || "تعذر الرفع إلى Google Drive.");
    } finally {
      setUploadingToDrive(false);
    }
  };

  const handleDisconnectGoogleDrive = async () => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) return;
    if (uploadingToDrive || downloadingFromDrive || isRestoring) {
      toast.error("يرجى انتظار انتهاء عملية النسخ أو الاستعادة الحالية.");
      return;
    }
    if (!window.confirm("هل تريد إلغاء ربط حساب Google Drive وإلغاء صلاحية التوكن؟")) {
      return;
    }

    try {
      await disconnectDrive(ownerUid);
      setIsDriveConnected(false);
      setNeedsReconnect(false);
      setDriveEmail(null);
      toast.info("تم إلغاء ربط Google Drive وحذف التوكنات.");
    } catch (err: any) {
      toast.error(err?.message || "حدث خطأ أثناء إلغاء ربط الحساب.");
    }
  };

  const handleFontSizeChange = (size: FontSizeOption) => {
    if (!ALLOWED_FONT_SIZES.has(size)) return;
    setFontSize(size);
    try {
      localStorage.setItem("app_font_size", size);
    } catch {
      // تجاهل أخطاء التخزين
    }

    document.body.classList.remove(
      "text-size-normal",
      "text-size-medium",
      "text-size-large",
      "text-size-xlarge"
    );
    document.body.classList.add(`text-size-${size}`);

    toast.success("تم تغيير حجم الخط بنجاح!");
  };

  // 🔐 معالجة استجابة ربط Google Drive وإغلاق الـ Popup عبر 3 قنوات معاً
  processOAuthPayloadRef.current = async (payload: any) => {
    if (!payload || typeof payload !== "object") return;
    if (typeof payload.nonce === "string") {
      if (lastProcessedNonceRef.current === payload.nonce) return;
      lastProcessedNonceRef.current = payload.nonce;
    }

    if (payload.type === "GOOGLE_AUTHORIZATION_ERROR") {
      if (typeof payload.state === "string") {
        consumeDriveOAuthState(payload.state);
      }
      toast.error("تم إلغاء ربط Google Drive أو رفض الصلاحية.");
      return;
    }
    if (payload.type !== "GOOGLE_AUTHORIZATION_CODE") return;

    const code = payload.code;
    const state = payload.state;
    if (typeof code !== "string" || !code.trim()) return;
    if (lastProcessedCodeRef.current === code.trim()) return;

    if (typeof state !== "string" || !consumeDriveOAuthState(state)) {
      toast.error("تعذر التحقق من أمان جلسة الربط، يرجى المحاولة مجدداً.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("ربط Google Drive متاح لحساب المالك فقط.");
      return;
    }
    if (isExchangingCodeRef.current) return;

    lastProcessedCodeRef.current = code.trim();
    isExchangingCodeRef.current = true;
    try {
      const res = await connectDriveWithCode(
        ownerUid,
        code.trim(),
        typeof payload.redirectUri === "string"
          ? payload.redirectUri
          : getDriveRedirectUri()
      );
      setIsDriveConnected(true);
      setNeedsReconnect(false);
      setDriveEmail(res.email);
      toast.success("تم ربط Google Drive بأمان!");
    } catch (err: any) {
      toast.error(err?.message || "فشل ربط Google Drive.");
    } finally {
      isExchangingCodeRef.current = false;
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    isMountedRef.current = true;

    const handleAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (
        event.data?.type !== "GOOGLE_AUTHORIZATION_CODE" &&
        event.data?.type !== "GOOGLE_AUTHORIZATION_ERROR"
      ) {
        return;
      }
      startedOAuthFlowRef.current = false;
      clearOAuthRelayKeys();
      processOAuthPayloadRef.current(event.data);
    };

    let bc: BroadcastChannel | null = null;
    const handleRelayPayload = (payload: any) => {
      if (!startedOAuthFlowRef.current) return;
      if (!payload || typeof payload !== "object") return;
      if (
        payload.type !== "GOOGLE_AUTHORIZATION_CODE" &&
        payload.type !== "GOOGLE_AUTHORIZATION_ERROR"
      ) {
        return;
      }
      if (
        typeof payload.ts !== "number" ||
        Date.now() - payload.ts > OAUTH_PENDING_TTL_MS
      ) {
        return;
      }

      const nonce = typeof payload.nonce === "string" ? payload.nonce : "";
      if (nonce) {
        try {
          localStorage.setItem(OAUTH_ACK_KEY, nonce);
        } catch {
          // تجاهل
        }
        try {
          bc?.postMessage({ ack: nonce });
        } catch {
          // تجاهل
        }
      }

      startedOAuthFlowRef.current = false;
      try {
        localStorage.removeItem(OAUTH_PENDING_KEY);
        localStorage.removeItem(OAUTH_RESULT_KEY);
      } catch {
        // تجاهل
      }
      processOAuthPayloadRef.current(payload);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== OAUTH_RESULT_KEY || !event.newValue) return;
      try {
        handleRelayPayload(JSON.parse(event.newValue));
      } catch {
        // تجاهل
      }
    };

    window.addEventListener("message", handleAuthMessage);
    window.addEventListener("storage", handleStorage);
    if ("BroadcastChannel" in window) {
      try {
        bc = new BroadcastChannel(OAUTH_CHANNEL_NAME);
        bc.onmessage = (event) => {
          if (event.data?.ack) return;
          handleRelayPayload(event.data);
        };
      } catch {
        bc = null;
      }
    }

    if (window.location.search && !didRelayOAuthRef.current) {
      const sp = new URLSearchParams(window.location.search);
      const authCode = sp.get("code");
      const oauthError = sp.get("error");
      const returnedState = sp.get("state");

      if (authCode || (oauthError && returnedState)) {
        didRelayOAuthRef.current = true;
        const usedRedirectUri = getDriveRedirectUri();
        const basePayload = authCode
          ? {
              type: "GOOGLE_AUTHORIZATION_CODE",
              code: authCode,
              state: returnedState,
              redirectUri: usedRedirectUri,
            }
          : {
              type: "GOOGLE_AUTHORIZATION_ERROR",
              error: oauthError,
              state: returnedState,
            };

        const finishAsPopup = (delayCloseMs = 0) => {
          isPopupWindowRef.current = true;
          window.history.replaceState(null, "", window.location.pathname);
          if (isMountedRef.current) {
            setOauthPopupStatus(authCode ? "closed" : "error");
            setOauthPopupMessage(
              authCode
                ? "تم إرسال التفويض للنافذة الرئيسية. يمكنك إغلاق هذه النافذة."
                : "تم إلغاء ربط Google Drive. يمكنك إغلاق هذه النافذة."
            );
          }
          if (delayCloseMs > 0) {
            window.setTimeout(() => {
              try {
                window.close();
              } catch {
                // تجاهل
              }
            }, delayCloseMs);
          } else {
            try {
              window.close();
            } catch {
              // تجاهل
            }
          }
        };

        if (window.opener && !window.opener.closed) {
          isPopupWindowRef.current = true;
          setOauthPopupStatus("sending");
          setOauthPopupMessage("جاري إكمال ربط Google Drive وإغلاق النافذة...");
          try {
            window.opener.postMessage(basePayload, window.location.origin);
          } catch {
            // تجاهل
          }
          finishAsPopup(80);
        } else if (readFreshOAuthPending()) {
          isPopupWindowRef.current = true;
          setOauthPopupStatus("sending");
          setOauthPopupMessage("جاري إكمال ربط Google Drive...");
          const nonce = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
          const relayPayload = { ...basePayload, nonce, ts: Date.now() };
          let acknowledged = false;
          let fallbackTimerId: number | null = null;
          let relayBc: BroadcastChannel | null = null;

          const cleanupRelay = () => {
            if (fallbackTimerId !== null) {
              window.clearTimeout(fallbackTimerId);
              fallbackTimerId = null;
            }
            window.removeEventListener("storage", onAckStorage);
            if (relayBc) {
              try {
                relayBc.close();
              } catch {
                // تجاهل
              }
              relayBc = null;
            }
          };

          const onAck = () => {
            if (acknowledged) return;
            acknowledged = true;
            cleanupRelay();
            try {
              localStorage.removeItem(OAUTH_ACK_KEY);
            } catch {
              // تجاهل
            }
            finishAsPopup();
          };

          const onAckStorage = (e: StorageEvent) => {
            if (e.key === OAUTH_ACK_KEY && e.newValue === nonce) {
              onAck();
            }
          };

          window.addEventListener("storage", onAckStorage);
          if ("BroadcastChannel" in window) {
            try {
              relayBc = new BroadcastChannel(OAUTH_CHANNEL_NAME);
              relayBc.onmessage = (e) => {
                if (e.data?.ack === nonce) onAck();
              };
              relayBc.postMessage(relayPayload);
            } catch {
              // تجاهل
            }
          }

          try {
            localStorage.setItem(OAUTH_RESULT_KEY, JSON.stringify(relayPayload));
          } catch {
            // تجاهل
          }

          fallbackTimerId = window.setTimeout(() => {
            if (acknowledged) return;
            cleanupRelay();
            clearOAuthRelayKeys();
            isPopupWindowRef.current = false;
            window.history.replaceState(null, "", window.location.pathname);
            if (isMountedRef.current) {
              setOauthPopupStatus(null);
              setOauthPopupMessage("");
            }
            if (oauthError && !authCode) {
              if (typeof returnedState === "string") {
                consumeDriveOAuthState(returnedState);
              }
              toast.error("تم إلغاء ربط Google Drive أو رفض الصلاحية.");
            } else if (authCode) {
              pendingSameTabAuthRef.current = {
                code: authCode,
                state: returnedState,
                redirectUri: usedRedirectUri,
              };
              if (isMountedRef.current) {
                setSameTabAuthReady((n) => n + 1);
              }
            }
          }, 500);
        } else {
          window.history.replaceState(null, "", window.location.pathname);
          if (oauthError && !authCode) {
            if (typeof returnedState === "string") {
              consumeDriveOAuthState(returnedState);
            }
            toast.error("تم إلغاء ربط Google Drive أو رفض الصلاحية.");
          } else if (authCode) {
            pendingSameTabAuthRef.current = {
              code: authCode,
              state: returnedState,
              redirectUri: usedRedirectUri,
            };
            setSameTabAuthReady((n) => n + 1);
          }
        }
      }
    }

    return () => {
      isMountedRef.current = false;
      window.removeEventListener("message", handleAuthMessage);
      window.removeEventListener("storage", handleStorage);
      if (bc) {
        try {
          bc.close();
        } catch {
          // تجاهل
        }
      }
    };
  }, []);

  // 🔒 استرجاع الثيم والمظهر والإعدادات
  useEffect(() => {
    if (typeof window === "undefined") return;

    const employeeKey = userData?.id || user?.uid || userData?.username;
    const savedColorTheme = sanitizeThemeName(
      (employeeKey && localStorage.getItem(`user_color_theme_${employeeKey}`)) ||
        localStorage.getItem("app_color_theme")
    );
    setColorTheme(savedColorTheme);
    document.documentElement.setAttribute("data-theme", savedColorTheme);
    document.body.setAttribute("data-theme", savedColorTheme);

    const savedFontSize = localStorage.getItem("app_font_size") as FontSizeOption | null;
    if (savedFontSize && ALLOWED_FONT_SIZES.has(savedFontSize)) {
      setFontSize(savedFontSize);
      document.body.classList.remove(
        "text-size-normal",
        "text-size-medium",
        "text-size-large",
        "text-size-xlarge"
      );
      document.body.classList.add(`text-size-${savedFontSize}`);
    }

    const savedProfitRate = Number(localStorage.getItem("app_default_profit_rate"));
    if (
      Number.isFinite(savedProfitRate) &&
      savedProfitRate >= 0 &&
      savedProfitRate <= 1000
    ) {
      setDefaultProfitRate(savedProfitRate);
    }

    const savedTemplate = localStorage.getItem("app_whatsapp_template");
    if (savedTemplate) setWhatsappTemplate(savedTemplate);

    const savedTheme = localStorage.getItem("theme");
    if (
      savedTheme === "dark" ||
      document.documentElement.classList.contains("dark")
    ) {
      setIsDarkMode(true);
    }

    if (isOwner) {
      setUseAutoApi(localStorage.getItem("app_wa_use_api") === "true");
      setWaInstanceId(localStorage.getItem("app_wa_instance_id") || "");
      setWaToken(localStorage.getItem("app_wa_token") || "");

      const savedHw = localStorage.getItem("app_hardware_settings");
      if (savedHw) {
        try {
          const parsed = JSON.parse(savedHw);
          if (parsed && typeof parsed === "object") {
            if (parsed.docPrinterConn === "usb" || parsed.docPrinterConn === "wifi") {
              setDocPrinterConn(parsed.docPrinterConn);
            }
            if (typeof parsed.docPrinterName === "string") {
              setDocPrinterName(parsed.docPrinterName);
            }
            if (typeof parsed.docPrinterIp === "string") {
              setDocPrinterIp(parsed.docPrinterIp);
            }

            if (parsed.receiptPaperSize === "80mm" || parsed.receiptPaperSize === "58mm") {
              setReceiptPaperSize(parsed.receiptPaperSize);
            }
            if (parsed.receiptConnType === "usb" || parsed.receiptConnType === "lan") {
              setReceiptConnType(parsed.receiptConnType);
            }
            if (typeof parsed.receiptPrinterName === "string") {
              setReceiptPrinterName(parsed.receiptPrinterName);
            }
            if (typeof parsed.receiptPrinterIp === "string") {
              setReceiptPrinterIp(parsed.receiptPrinterIp);
            }

            if (typeof parsed.posDeviceType === "string") {
              setPosDeviceType(parsed.posDeviceType);
            }
            if (typeof parsed.posIpAddress === "string") {
              setPosIpAddress(parsed.posIpAddress);
            }
          }
        } catch {
          // تجاهل تلف إعدادات الأجهزة المحلية
        }
      }
    } else {
      setUseAutoApi(false);
      setWaInstanceId("");
      setWaToken("");
    }

    if (user && userData && !isPopupWindowRef.current && !hasOAuthCallbackParams()) {
      if (pendingSameTabAuthRef.current) {
        const pending = pendingSameTabAuthRef.current;
        pendingSameTabAuthRef.current = null;
        processOAuthPayloadRef.current({
          type: "GOOGLE_AUTHORIZATION_CODE",
          ...pending,
        }).finally(() => {
          fetchUsersAndSettings();
        });
      } else {
        fetchUsersAndSettings();
      }
    }
  }, [user, userData, isOwner, sameTabAuthReady]);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    setIsDarkMode(nextTheme === "dark");
  };

  // دالة طباعة متصفح آمنة بدون سكريبت مضمّن ومع opener = null
  const openSafePrintWindow = (html: string, features: string): boolean => {
    const printWindow = window.open("", "_blank", features);
    if (!printWindow) {
      toast.error("تعذر فتح نافذة الطباعة، يرجى السماح بالنوافذ المنبثقة.");
      return false;
    }
    printWindow.opener = null;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      try {
        printWindow.print();
        printWindow.close();
      } catch {
        // المستخدم أغلق النافذة يدوياً
      }
    }, 200);
    return true;
  };

  // 🖨️ اختبار الطابعات وأجهزة الدفع الإلكتروني بشكل فعلي وآمن ضد XSS
  const handleTestPrinter = async (type: "doc" | "receipt" | "pos") => {
    if (!isOwner) {
      toast.error("اختبار الأجهزة متاح لحساب المالك فقط.");
      return;
    }

    setTestingHardware(type);
    const safeStore = escapeHtml(storeName.trim() || "أقساطك المنظومة المالية");
    const safeDate = escapeHtml(new Date().toLocaleString("ar-IQ"));
    const safeTime = escapeHtml(new Date().toLocaleTimeString("ar-IQ"));
    const isElectron =
      typeof window !== "undefined" && Boolean((window as any).require);
    const ipcRenderer = isElectron
      ? (window as any).require("electron").ipcRenderer
      : null;

    try {
      if (type === "doc") {
        if (docPrinterConn === "wifi") {
          const cleanIp = docPrinterIp.trim();
          if (!isValidIpv4WithOptionalPort(cleanIp)) {
            toast.error("يرجى إدخال عنوان IP صحيح لطابعة الشبكة (مثال: 192.168.1.200).");
            return;
          }
          if (!ipcRenderer) {
            toast.error("فحص طابعات الشبكة يعمل داخل تطبيق الديسك توب فقط.");
            return;
          }
          const res = await ipcRenderer.invoke("test_network_device", {
            ip: cleanIp,
            defaultPort: 9100,
          });
          if (res?.success) {
            toast.success(`تم الاتصال بطابعة الشبكة (${cleanIp}) بنجاح!`);
          } else {
            toast.error(res?.error || "تعذر الاتصال بطابعة الشبكة.");
          }
          return;
        }

        const safeConn = escapeHtml(docPrinterConn.toUpperCase());
        const safePrinterName = escapeHtml(
          docPrinterName || "طابعة النظام الافتراضية"
        );
        const docHtml = `<!doctype html>
          <html dir="rtl">
            <head>
              <meta charset="utf-8" />
              <title>صفحة اختبار طابعة العقود العامة</title>
              <style>
                body { font-family: sans-serif; text-align: center; padding: 40px; }
                .card { border: 2px dashed #f97316; padding: 20px; border-radius: 15px; }
                h2 { color: #ea580c; }
              </style>
            </head>
            <body>
              <div class="card">
                <h2>${safeStore}</h2>
                <p><strong>اختبار طابعة العقود والمستندات العامة (A4/A5)</strong></p>
                <p>نوع التوصيل: ${safeConn} | اسم الطابعة: ${safePrinterName}</p>
                <hr/>
                <p style="font-size: 12px; color: #666;">تمت عملية الاختبار بنجاح - ${safeDate}</p>
              </div>
            </body>
          </html>`;

        if (ipcRenderer) {
          const res = await ipcRenderer.invoke("print_silent", {
            html: docHtml,
            deviceName: docPrinterName,
          });
          if (res?.success) {
            toast.success("تم إرسال صفحة الاختبار مباشرة للطابعة بنجاح!");
          } else {
            toast.error(`فشلت الطباعة: ${res?.error || "خطأ غير معروف"}`);
          }
        } else if (openSafePrintWindow(docHtml, "width=600,height=600")) {
          toast.success("تم فتح أمر الطباعة التجريبية لطابعة العقود بنجاح!");
        }
      } else if (type === "receipt") {
        if (receiptConnType === "lan") {
          const cleanIp = receiptPrinterIp.trim();
          if (!isValidIpv4WithOptionalPort(cleanIp)) {
            toast.error("يرجى إدخال عنوان IP صحيح لطابعة الوصولات (مثال: 192.168.1.150).");
            return;
          }
          if (!ipcRenderer) {
            toast.error("فحص طابعات LAN يعمل داخل تطبيق الديسك توب فقط.");
            return;
          }
          const res = await ipcRenderer.invoke("test_network_device", {
            ip: cleanIp,
            defaultPort: 9100,
          });
          if (res?.success) {
            toast.success(`طابعة الوصولات الشبكية (${cleanIp}) متصلة وجاهزة!`);
          } else {
            toast.error(res?.error || "تعذر الاتصال بطابعة LAN.");
          }
          return;
        }

        const widthPx = receiptPaperSize === "80mm" ? "280px" : "190px";
        const safePaper = escapeHtml(receiptPaperSize);
        const safeConn = escapeHtml(receiptConnType.toUpperCase());
        const receiptHtml = `<!doctype html>
          <html dir="rtl">
            <head>
              <meta charset="utf-8" />
              <title>وصل اختبار حراري</title>
              <style>
                body { font-family: monospace; width: ${widthPx}; margin: auto; padding: 10px; font-size: 11px; }
                .center { text-align: center; }
                .line { border-bottom: 1px dashed #000; margin: 8px 0; }
              </style>
            </head>
            <body>
              <div class="center">
                <h3>${safeStore}</h3>
                <p>وصل اختبار طابعة حرارية</p>
                <p>القياس: ${safePaper} | المنفذ: ${safeConn}</p>
              </div>
              <div class="line"></div>
              <p>الحالة: متصل وجاهز للطباعة المباشرة</p>
              <p>التاريخ: ${safeTime}</p>
              <div class="line"></div>
              <p class="center">شكراً لاستخدامكم منصة أقساطك</p>
            </body>
          </html>`;

        if (ipcRenderer) {
          const res = await ipcRenderer.invoke("print_silent", {
            html: receiptHtml,
            deviceName: receiptPrinterName,
          });
          if (res?.success) {
            toast.success(`تمت طباعة الوصل الحراري (${receiptPaperSize}) مباشرة بنجاح!`);
          } else {
            toast.error(`فشلت الطباعة: ${res?.error || "خطأ غير معروف"}`);
          }
        } else if (openSafePrintWindow(receiptHtml, "width=350,height=500")) {
          toast.success(`تم إرسال وصل الاختبار الحراري (${receiptPaperSize}) للطباعة بنجاح!`);
        }
      } else if (type === "pos") {
        const cleanPos = posIpAddress.trim();
        if (!cleanPos) {
          toast.error("يرجى إدخال عنوان IP أو رقم منفذ التوصيل الخاص بجهاز الدفع أولاً.");
          return;
        }
        if (!isValidPosAddress(cleanPos)) {
          toast.error("أدخل عنوان IPv4 صحيحاً (مثال: 192.168.1.100) أو منفذ مثل COM3.");
          return;
        }
        if (!ipcRenderer) {
          toast.error("فحص أجهزة POS يعمل داخل تطبيق الديسك توب (.exe) فقط.");
          return;
        }
        if (/^COM[1-9]\d{0,2}$/i.test(cleanPos)) {
          toast.info(`تم التحقق من إعداد المنفذ التسلسلي (${cleanPos.toUpperCase()}) بنجاح.`);
          return;
        }
        const res = await ipcRenderer.invoke("test_network_device", {
          ip: cleanPos,
          defaultPort: 9100,
        });
        if (res?.success) {
          toast.success(`جهاز الدفع الإلكتروني POS على (${cleanPos}) متصل بنجاح!`);
        } else {
          toast.error(res?.error || "تعذر الاتصال بجهاز POS.");
        }
      }
    } catch {
      toast.error("حدث خطأ أثناء اختبار الجهاز، يرجى المحاولة مرة أخرى.");
    } finally {
      setTestingHardware(null);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!isOwner) {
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
      toast.success(
        `تم إرسال رابط إعادة تعيين كلمة المرور إلى البريد الإلكتروني (${user.email}).`
      );
    } catch (error: any) {
      console.error("خطأ في إرسال رابط التعيين:", error?.code || error?.message);
      toast.error("حدث خطأ أثناء إرسال البريد الإلكتروني.");
    } finally {
      setIsSendingReset(false);
    }
  };

  // 🔗 ربط مزود البريد الإلكتروني وكلمة المرور بنفس حساب Google الحالي بدون تغيير UID
  const handleLinkEmailPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) {
      toast.error("عذراً، هذه الخاصية مخصصة للمالك الرئيسي فقط.");
      return;
    }

    const authInstance = getAuth();
    const currentAuthUser = authInstance.currentUser;
    const email = (currentAuthUser?.email || user?.email || "").trim();

    if (!currentAuthUser || !email) {
      toast.error("تعذر العثور على حساب Google النشط حالياً.");
      return;
    }

    const cleanPassword = linkPasswordInput.trim();
    if (cleanPassword.length < 8) {
      toast.error("يرجى إدخال كلمة مرور لا تقل عن 8 أحرف.");
      return;
    }

    try {
      setIsLinkingPassword(true);
      const credential = EmailAuthProvider.credential(email, cleanPassword);
      await linkWithCredential(currentAuthUser, credential);
      setHasPasswordProvider(true);
      setLinkPasswordInput("");
      setShowLinkPassword(false);
      toast.success(
        `تم ربط كلمة المرور بنفس الحساب (${currentAuthUser.uid}) بنجاح!`
      );
    } catch (error: any) {
      console.error("خطأ ربط كلمة المرور:", error?.code || error?.message);
      if (error?.code === "auth/requires-recent-login") {
        toast.error(
          "يتطلب الأمر تسجيل خروج ثم إعادة الدخول بحساب Google ثم المحاولة مجدداً."
        );
      } else if (
        error?.code === "auth/email-already-in-use" ||
        error?.code === "auth/credential-already-in-use"
      ) {
        toast.error(
          "هذا البريد مستخدم بحساب آخر؛ احذف الحساب المكرر من Firebase Console أولاً."
        );
      } else if (error?.code === "auth/provider-already-linked") {
        setHasPasswordProvider(true);
        toast.info("مزود البريد وكلمة المرور مربوط مسبقاً بهذا الحساب.");
      } else {
        toast.error(error?.message || "تعذر ربط كلمة المرور بالحساب الحالي.");
      }
    } finally {
      setIsLinkingPassword(false);
    }
  };

  // 🔐 حفظ وتفعيل أو إيقاف رمز PIN الاختياري للمالك (متطابق مع firestore.rules و accountSwitcher.ts)
  const handleSavePinSettings = async (
    nextEnabled: boolean,
    nextPin: string = adminPin
  ) => {
    if (!isOwner) {
      toast.error("عذراً، تغيير رمز المالك مخصص للمالك الأصلي فقط.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const cleanPin = nextPin.replace(/\D/g, "").trim();

    if (nextEnabled) {
      if (!cleanPin && hasSavedPin) {
        toast.info("رمز PIN مفعّل بالفعل. أدخل رمزاً جديداً إذا أردت تغييره.");
        return;
      }
      if (cleanPin.length < 4 || cleanPin.length > 6) {
        toast.error("يرجى إدخال رمز PIN مكون من 4 إلى 6 أرقام.");
        return;
      }
      if (isWeakPin(cleanPin)) {
        toast.error("يرجى اختيار رمز PIN أقوى وتجنب الرموز السهلة مثل 1234 أو الأرقام المتكررة.");
        return;
      }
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
      setPinEnabled(nextEnabled);
      setHasSavedPin(nextEnabled);
      setAdminPin("");
      updateSavedAccountPinState(ownerUid, nextEnabled);
      toast.success(
        nextEnabled
          ? "تم تفعيل وحفظ رمز PIN الخاص بحساب المالك بنجاح!"
          : "تم إيقاف رمز PIN؛ سيتم التبديل لحساب المالك مباشرة بدون رمز."
      );
    } catch (error: any) {
      console.error("خطأ في حفظ إعدادات رمز PIN المالك:", error?.code || error?.message);
      toast.error("حدث خطأ أثناء حفظ إعدادات الرمز، لم يتم تغيير الإعداد الحالي.");
    } finally {
      setSavingPin(false);
    }
  };

  const handleTogglePinSwitch = () => {
    if (!isOwner || savingPin) return;
    if (pinEnabled) {
      if (!hasSavedPin) {
        setPinEnabled(false);
        setAdminPin("");
        return;
      }
      if (!window.confirm("هل أنت متأكد من إيقاف رمز PIN لحساب المالك؟")) {
        return;
      }
      handleSavePinSettings(false, "");
    } else {
      setPinEnabled(true);
      setAdminPin("");
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) {
      toast.error("عذراً، إدارة وتحديد صلاحيات الموظفين مخصصة للمالك الأصلي فقط.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const cleanName = empForm.name.trim();
    const cleanUsername = empForm.username.trim().toLowerCase();
    const cleanPassword = empForm.password.trim();

    if (cleanName.length < 2) {
      toast.error("يرجى إدخال اسم الموظف بشكل صحيح (حرفان على الأقل).");
      return;
    }
    if (!SAFE_USERNAME_RE.test(cleanUsername)) {
      toast.error(
        "اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً صغيراً أو أرقاماً (بدون مسافات)."
      );
      return;
    }
    if (
      usersList.some(
        (u) => String(u.username || "").trim().toLowerCase() === cleanUsername
      )
    ) {
      toast.error("اسم المستخدم مسجل مسبقاً لموظف آخر.");
      return;
    }
    if (cleanPassword.length < 8) {
      toast.error("كلمة مرور الموظف يجب أن تكون 8 أحرف على الأقل لحماية الحساب.");
      return;
    }

    try {
      setSubmittingUser(true);

      await addSystemUser({
        ownerUid: ownerUid,
        name: cleanName,
        email: `${cleanUsername}@local.app`,
        username: cleanUsername,
        password: cleanPassword,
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
      setShowEmpPassword(false);
      await fetchUsersAndSettings();
    } catch (error: any) {
      console.error("خطأ إضافة موظف:", error?.code || error?.message);
      toast.error("حدث خطأ أثناء إضافة الموظف.");
    } finally {
      setSubmittingUser(false);
    }
  };

  const handleDeleteEmp = async (emp: SystemUser) => {
    if (!isOwner || !emp.id) {
      toast.error("عذراً، حذف حسابات الموظفين مخصص للمالك الأصلي فقط.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!ownerUid || emp.ownerUid !== ownerUid) {
      toast.error("بيانات الموظف غير مطابقة لهذا الفرع.");
      return;
    }

    if (!window.confirm(`هل أنت متأكد من حذف الموظف (${emp.name})؟`)) return;

    try {
      await deleteSystemUser(emp.id);

      const savedList = getSavedAccounts();
      for (const acc of savedList) {
        if (
          acc.type === "employee" &&
          acc.ownerUid === ownerUid &&
          (acc.employeeData?.id === emp.id ||
            acc.id === `emp_${ownerUid}_${emp.id}` ||
            (emp.username && acc.id === `emp_${ownerUid}_${emp.username}`))
        ) {
          removeSavedAccount(acc.id);
        }
      }

      toast.success(`تم حذف الموظف (${emp.name}) وإلغاء صلاحية دخوله.`);
      await fetchUsersAndSettings();
    } catch (error: any) {
      console.error("خطأ أثناء حذف الموظف:", error?.code || error?.message);
      toast.error("حدث خطأ أثناء حذف الموظف.");
    }
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (loadingAction) return;

    if (!isOwner) {
      toast.success("تم حفظ تفضيلاتك الشخصية.");
      return;
    }

    const ownerUid = getOwnerUid();
    if (!ownerUid) {
      toast.error("تعذر التعرف على حساب الشركة المسجل.");
      return;
    }

    if (
      !Number.isFinite(defaultProfitRate) ||
      defaultProfitRate < 0 ||
      defaultProfitRate > 1000
    ) {
      toast.error("يرجى إدخال نسبة ربح منطقية بين 0 و 1000%.");
      return;
    }

    const cleanDocIp = docPrinterIp.trim();
    const cleanReceiptIp = receiptPrinterIp.trim();
    const cleanPosIp = posIpAddress.trim();

    if (docPrinterConn === "wifi" && cleanDocIp && !isValidIpv4WithOptionalPort(cleanDocIp)) {
      toast.error("عنوان IP الخاص بطابعة العقود غير صحيح.");
      return;
    }
    if (
      receiptConnType === "lan" &&
      cleanReceiptIp &&
      !isValidIpv4WithOptionalPort(cleanReceiptIp)
    ) {
      toast.error("عنوان IP الخاص بطابعة الوصولات غير صحيح.");
      return;
    }
    if (cleanPosIp && !isValidPosAddress(cleanPosIp)) {
      toast.error("عنوان جهاز الدفع POS غير صحيح (استخدم IPv4 أو COM3).");
      return;
    }

    const safeLogoToSave = sanitizeSettingsLogo(storeLogo);
    const cleanCompanyName = storeName.trim();
    const cleanPhone = storePhone.trim();
    const cleanAddress = storeAddress.trim();
    const cleanNotes = contractTerms.trim();

    setLoadingAction(true);
    try {
      const sanitizedHardware = {
        docPrinterConn: docPrinterConn,
        docPrinterName: docPrinterName.replace(/[<>]/g, "").trim(),
        docPrinterIp: cleanDocIp,

        receiptPaperSize: receiptPaperSize,
        receiptConnType: receiptConnType,
        receiptPrinterName: receiptPrinterName.replace(/[<>]/g, "").trim(),
        receiptPrinterIp: cleanReceiptIp,

        posDeviceType: posDeviceType.replace(/[<>]/g, "").trim(),
        posIpAddress: cleanPosIp,
      };

      await saveCompanySettings(ownerUid, {
        companyName: cleanCompanyName,
        phone: cleanPhone,
        address: cleanAddress,
        logoUrl: safeLogoToSave,
        notes: cleanNotes,
      });

      await setDoc(
        doc(db, "users", ownerUid),
        { hardwareSettings: sanitizedHardware },
        { merge: true }
      );

      try {
        localStorage.setItem(
          `company_settings_${ownerUid}`,
          JSON.stringify({
            companyName: cleanCompanyName,
            phone: cleanPhone,
            address: cleanAddress,
            logoUrl: safeLogoToSave,
            notes: cleanNotes,
          })
        );
        localStorage.setItem(
          "app_hardware_settings",
          JSON.stringify(sanitizedHardware)
        );
        localStorage.setItem(
          "app_default_profit_rate",
          defaultProfitRate.toString()
        );
        localStorage.setItem("app_wa_use_api", useAutoApi ? "true" : "false");
        localStorage.setItem("app_wa_instance_id", waInstanceId.trim());
        localStorage.setItem("app_wa_token", waToken.trim());
        localStorage.setItem("app_whatsapp_template", whatsappTemplate.trim());
      } catch {
        // الحفظ السحابي نجح؛ تجاهل تجاوز سعة التخزين المحلي إن حدث
      }

      window.dispatchEvent(new Event("aqsatk_company_updated"));

      setSaved(true);
      toast.success("تم حفظ وتحديث الإعدادات بنجاح!");
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      console.error("خطأ في حفظ الإعدادات:", err?.code || err?.message);
      toast.error("حدث خطأ أثناء حفظ تفاصيل الشركة.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleExportBackup = async () => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }
    try {
      setLoadingAction(true);
      await exportLocalBackup(ownerUid);
      toast.success("تم تصدير وتحميل النسخة الاحتياطية بنجاح!");
    } catch (error: any) {
      console.error("خطأ تصدير:", error?.code || error?.message);
      toast.error(error?.message || "حدث خطأ أثناء تصدير البيانات.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleImportBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const ownerUid = getOwnerUid();
    if (!file) return;
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".json")) {
      toast.error("يرجى اختيار ملف بصيغة .json فقط.");
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      toast.error("حجم ملف النسخة الاحتياطية كبير جداً (الحد الأقصى 25MB).");
      return;
    }

    try {
      const text = await file.text();
      const content = JSON.parse(text);
      await runSafeRestore(content, `ملف: ${file.name}`);
    } catch (err: any) {
      console.error("خطأ قراءة النسخة:", err?.code || err?.message);
      toast.error(err?.message || "خطأ في قراءة ملف النسخة الاحتياطية.");
    }
  };

  // 🔗 التوثيق الدائم والآمن عبر خدمة Google Drive الموحدة
  const handleConnectGoogleDrive = () => {
    if (!isOwner || !getOwnerUid()) {
      toast.error("ربط Google Drive متاح لحساب المالك فقط.");
      return;
    }
    startedOAuthFlowRef.current = true;
    lastProcessedCodeRef.current = null;
    lastProcessedNonceRef.current = null;
    try {
      localStorage.setItem(OAUTH_PENDING_KEY, String(Date.now()));
      localStorage.removeItem(OAUTH_RESULT_KEY);
      localStorage.removeItem(OAUTH_ACK_KEY);
    } catch {
      // تجاهل
    }
    openDriveAuthPopup();
  };

  const navTabs = [
    ...(isOwner ? [{ id: "company", label: "المكتب والاشتراك", icon: Store }] : []),
    { id: "appearance", label: "المظهر والتنبيهات", icon: Palette },
    ...(isOwner ? [{ id: "security", label: "الموظفين والأمان", icon: Shield }] : []),
    ...(isOwner ? [{ id: "system", label: "النسخ والأجهزة", icon: Database }] : []),
  ] as const;

  const previewLogoSrc = sanitizeSettingsLogo(storeLogo);

  // شاشة إغلاق خفيفة للنافذة المنبثقة حتى لا تعرض صفحة الإعدادات داخلها أبداً
  if (oauthPopupStatus) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6 dir-rtl">
        <div className="bg-card border border-border rounded-3xl p-8 max-w-sm w-full text-center space-y-4 shadow-xl">
          {oauthPopupStatus === "sending" ? (
            <Loader2 className="w-10 h-10 text-blue-500 animate-spin mx-auto" />
          ) : oauthPopupStatus === "closed" ? (
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          ) : (
            <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          )}
          <h2 className="text-base font-black text-foreground">
            ربط Google Drive
          </h2>
          <p className="text-xs font-bold text-muted-foreground leading-relaxed">
            {oauthPopupMessage}
          </p>
          {oauthPopupStatus !== "sending" && (
            <button
              type="button"
              onClick={() => window.close()}
              className="w-full py-2.5 bg-theme-gradient text-white text-xs font-black rounded-xl cursor-pointer"
            >
              إغلاق النافذة
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="max-w-6xl mx-auto space-y-5 md:space-y-6 pb-12 font-sans dir-rtl text-right relative"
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
              <div className="w-16 h-16 bg-primary/10 text-primary rounded-full flex items-center justify-center mx-auto border border-primary/20">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-black text-foreground">
                  جاري استعادة النسخة الاحتياطية...
                </h3>
                <p className="text-xs text-muted-foreground font-bold leading-relaxed">
                  {restoreStatusText}
                </p>
              </div>

              <div className="space-y-2">
                <div className="w-full bg-secondary rounded-full h-4 overflow-hidden border border-border/80 p-0.5">
                  <div
                    className="bg-theme-gradient h-full rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${restoreProgress}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-xs font-black font-mono px-1">
                  <span className="text-primary">{restoreProgress}%</span>
                  <span className="text-muted-foreground">
                    يرجى الانتظار وعدم إغلاق الصفحة
                  </span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 1. ترويسة الصفحة الموحدة */}
      <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 bg-card/85 backdrop-blur-xl p-4 sm:p-5 md:p-6 rounded-3xl border border-border shadow-sm">
        <div className="flex items-center gap-4">
          <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5 md:w-6 md:h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl md:text-2xl font-black text-foreground tracking-tight">
              إعدادات النظام
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 font-bold">
              إدارة المكتب، المظهر، الصلاحيات، والنسخ الاحتياطي.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleSaveSettings()}
          disabled={loadingAction}
          className="w-full lg:w-auto flex items-center justify-center gap-2 bg-theme-gradient text-white px-5 py-3 rounded-2xl font-black text-xs shadow-md shadow-primary/20 hover:opacity-95 transition-all disabled:opacity-50 cursor-pointer"
        >
          {loadingAction ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          <span>حفظ الإعدادات</span>
        </button>
      </div>

      {saved && (
        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center gap-2 text-xs font-black animate-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>تم حفظ الإعدادات بنجاح!</span>
        </div>
      )}

      {/* 2. شريط التبويبات الموحد */}
      <div className="grid grid-cols-2 sm:flex items-center gap-1.5 bg-secondary/60 backdrop-blur-md border border-border p-1.5 rounded-2xl">
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                isActive
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-card/60"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-5">
        {/* التبويب 1: المكتب والاشتراك (للمالك فقط) */}
        {activeTab === "company" && isOwner && (
          <form
            onSubmit={handleSaveSettings}
            className="space-y-5 animate-in fade-in duration-200"
          >
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-4">
                <div className="flex justify-between items-center border-b border-border/60 pb-3">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-primary" />
                    <h3 className="font-black text-sm text-foreground">حالة الاشتراك</h3>
                  </div>
                  <span className="text-[10px] font-black px-3 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20">
                    {isSystemAdmin
                      ? "وصول غير محدود"
                      : planNames[currentSub?.planType || "basic"] || "الباقة الأساسية"}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 bg-secondary/35 rounded-2xl border border-border/50">
                    <span className="text-[10px] text-muted-foreground font-bold block">
                      الباقة
                    </span>
                    <span className="text-xs font-black text-foreground mt-0.5 block">
                      {isSystemAdmin
                        ? "الباقة الإدارية"
                        : planNames[currentSub?.planType || "basic"] || "الأساسية"}
                    </span>
                  </div>

                  <div className="p-3 bg-secondary/35 rounded-2xl border border-border/50">
                    <span className="text-[10px] text-muted-foreground font-bold block">
                      المدة
                    </span>
                    <span className="text-xs font-black text-foreground mt-0.5 block">
                      {isSystemAdmin
                        ? "دائم"
                        : currentSub?.period === "yearly"
                        ? "سنوي"
                        : "شهري"}
                    </span>
                  </div>

                  <div className="p-3 bg-secondary/35 rounded-2xl border border-border/50">
                    <span className="text-[10px] text-muted-foreground font-bold block">
                      المتبقي
                    </span>
                    {isSystemAdmin ? (
                      <span className="text-xs font-black text-purple-600 dark:text-purple-400 flex items-center gap-1 mt-0.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-purple-500" />
                        غير محدود
                      </span>
                    ) : daysLeft > 0 ? (
                      <span
                        className={`text-xs font-black font-mono mt-0.5 block ${
                          daysLeft <= 7 ? "text-rose-500 animate-pulse" : "text-emerald-500"
                        }`}
                      >
                        {daysLeft} يوم
                      </span>
                    ) : (
                      <span className="text-xs font-black text-rose-500 mt-0.5 block">
                        منتهي
                      </span>
                    )}
                  </div>
                </div>

                {!isSystemAdmin && daysLeft <= 7 && daysLeft > 0 && (
                  <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs font-bold rounded-2xl flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>الاشتراك ينتهي خلال {daysLeft} أيام.</span>
                  </div>
                )}
              </div>

              <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm flex flex-col justify-between space-y-3">
                <div className="flex items-center gap-2 border-b border-border/60 pb-3">
                  <Percent className="w-4 h-4 text-primary" />
                  <h3 className="font-black text-sm text-foreground">
                    نسبة الربح الافتراضية
                  </h3>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground mb-1.5">
                    نسبة الفائدة التلقائية (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step="any"
                    value={defaultProfitRate}
                    onChange={(e) => setDefaultProfitRate(Number(e.target.value))}
                    className="w-full p-3 bg-background border border-border rounded-2xl text-sm font-black dir-ltr text-right focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-border/60 pb-3">
                <Store className="w-4 h-4 text-primary" />
                <h3 className="font-black text-sm text-foreground">
                  بيانات المكتب والعقود
                </h3>
              </div>

              <div className="p-3.5 bg-secondary/30 border border-border/60 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl border border-border bg-background flex items-center justify-center overflow-hidden shrink-0">
                    {previewLogoSrc ? (
                      <img
                        src={previewLogoSrc}
                        alt="شعار المكتب"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <p className="font-black text-xs text-foreground">شعار المكتب</p>
                    <p className="text-[11px] text-muted-foreground">
                      يظهر أعلى العقود والإيصالات المطبوعة (PNG/JPG/WEBP حتى 500KB).
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="px-4 py-2 bg-theme-gradient text-white font-bold text-xs rounded-xl hover:opacity-95 transition-all cursor-pointer shadow-sm flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع شعار</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>

                  {previewLogoSrc && (
                    <button
                      type="button"
                      onClick={() => setStoreLogo("")}
                      className="px-3 py-2 border border-rose-500/30 text-rose-500 hover:bg-rose-500/10 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      إزالة
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">
                    اسم المكتب / الشركة
                  </label>
                  <input
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="مثال: أقساطك للتجارة والتقسيط"
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-primary" /> رقم الهاتف
                  </label>
                  <input
                    type="text"
                    value={storePhone}
                    onChange={(e) => setStorePhone(e.target.value)}
                    placeholder="07700000000"
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-mono"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-primary" /> العنوان
                  </label>
                  <input
                    type="text"
                    value={storeAddress}
                    onChange={(e) => setStoreAddress(e.target.value)}
                    placeholder="مثال: بغداد - المنصور"
                    className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1">
                    حساب المالك
                  </label>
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
                <label className="block text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-primary" /> شروط العقد المطبوع
                </label>
                <textarea
                  rows={3}
                  value={contractTerms}
                  onChange={(e) => setContractTerms(e.target.value)}
                  placeholder="أدخل شروط العقد..."
                  className="w-full p-3 bg-background border border-border rounded-2xl text-xs font-bold outline-none resize-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
              </div>
            </div>
          </form>
        )}

        {/* التبويب 2: المظهر والتنبيهات */}
        {activeTab === "appearance" && (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-primary" />
                  <h3 className="font-black text-sm text-foreground">
                    الألوان والخطوط
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={toggleTheme}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-black transition-all cursor-pointer border ${
                    isDarkMode
                      ? "bg-purple-600 text-white border-purple-500"
                      : "bg-secondary text-foreground border-border"
                  }`}
                >
                  {isDarkMode ? (
                    <Moon className="w-3.5 h-3.5" />
                  ) : (
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span>{isDarkMode ? "الوضع الداكن" : "الوضع النهاري"}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {V14_COMBO_THEMES.map((t) => {
                  const isSelected = colorTheme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleColorThemeChange(t.id)}
                      className={`p-3 rounded-2xl border text-right flex items-center gap-3 transition-all cursor-pointer ${
                        isSelected
                          ? "bg-theme-gradient text-white shadow-md shadow-primary/20 border-transparent"
                          : "bg-secondary/20 text-foreground hover:bg-secondary/60 border-border"
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full shrink-0 border border-white/30 shadow-sm"
                        style={{ background: t.previewBg }}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-center gap-1">
                          <span className="text-xs font-black truncate">{t.name}</span>
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-white shrink-0" />
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-bold block truncate ${
                            isSelected ? "text-white/80" : "text-muted-foreground"
                          }`}
                        >
                          {t.desc}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-border/50 pt-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Type className="w-4 h-4 text-primary" />
                  <span className="text-xs font-black text-foreground">حجم الخط:</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: "normal", label: "عادي (100%)" },
                      { id: "medium", label: "متوسط (110%)" },
                      { id: "large", label: "كبير (120%)" },
                      { id: "xlarge", label: "كبير جداً (130%)" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleFontSizeChange(item.id)}
                      className={`p-2.5 rounded-xl border text-center text-xs transition-all cursor-pointer ${
                        fontSize === item.id
                          ? "bg-primary/10 border-primary text-primary font-black"
                          : "bg-background border-border text-muted-foreground font-bold hover:bg-secondary"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm flex flex-col justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-primary/10 text-primary rounded-xl shrink-0">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-foreground">
                      الإشعارات الفورية (FCM)
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      تنبيهات لحظية عند التسديد أو تسجيل الدخول.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  disabled={loadingNotif || isNotifActive}
                  className="w-full flex items-center justify-center gap-2 bg-theme-gradient text-white px-4 py-3 rounded-2xl text-xs font-black transition-all shadow-sm disabled:opacity-60 cursor-pointer"
                >
                  {isNotifActive ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                      <span>الإشعارات مفعّلة</span>
                    </>
                  ) : (
                    <>
                      <Bell className="w-4 h-4" />
                      <span>{loadingNotif ? "جاري التفعيل..." : "تفعيل الإشعارات"}</span>
                    </>
                  )}
                </button>
              </div>

              <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-emerald-500" />
                    <h3 className="font-black text-sm text-foreground">رسائل الواتساب</h3>
                  </div>

                  {isOwner && (
                    <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                      <Bot className="w-3.5 h-3.5 text-emerald-500" />
                      <span>API تلقائي</span>
                      <input
                        type="checkbox"
                        checked={useAutoApi}
                        onChange={(e) => setUseAutoApi(e.target.checked)}
                        className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
                      />
                    </label>
                  )}
                </div>

                {isOwner && useAutoApi && (
                  <div className="grid grid-cols-2 gap-2 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl">
                    <input
                      type="text"
                      autoComplete="off"
                      value={waInstanceId}
                      onChange={(e) => setWaInstanceId(e.target.value)}
                      placeholder="Instance ID"
                      className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none font-mono"
                      dir="ltr"
                    />
                    <input
                      type="password"
                      autoComplete="off"
                      value={waToken}
                      onChange={(e) => setWaToken(e.target.value)}
                      placeholder="API Token"
                      className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none font-mono"
                      dir="ltr"
                    />
                  </div>
                )}

                <div>
                  <textarea
                    rows={2}
                    value={whatsappTemplate}
                    onChange={(e) => setWhatsappTemplate(e.target.value)}
                    className="w-full p-2.5 bg-background border border-border rounded-2xl text-xs font-bold outline-none resize-none focus:ring-2 focus:ring-primary/30"
                  />
                  <p className="text-[10px] text-muted-foreground mt-1 font-mono">
                    المتغيرات: &#123;name&#125; ، &#123;amount&#125; ، &#123;product&#125;
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* التبويب 3: الموظفين والأمان (للمالك فقط) */}
        {activeTab === "security" && isOwner && (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="font-black text-sm text-foreground flex items-center gap-2">
                    <Key className="w-4 h-4 text-primary" />
                    <span>كلمة مرور الحساب</span>
                  </h3>
                  <p className="text-xs font-mono font-bold text-primary dir-ltr">
                    {user?.email || "غير مسجل"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    إرسال رابط تغيير كلمة المرور إلى بريدك الإلكتروني.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSendPasswordReset}
                  disabled={isSendingReset}
                  className="w-full py-2.5 px-4 bg-theme-gradient text-white text-xs font-black rounded-2xl hover:opacity-95 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isSendingReset ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  <span>إرسال رابط التغيير</span>
                </button>
              </div>

              <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                      <span>رمز PIN لحساب المالك</span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {pinEnabled
                        ? hasSavedPin
                          ? "مفعّل حالياً (اترك الحقل فارغاً للإبقاء عليه أو أدخل رمزاً جديداً)."
                          : "أدخل رمز PIN من 4 إلى 6 أرقام ثم اضغط حفظ لتفعيله."
                        : "متوقف (تبديل مباشر بدون رمز)."}
                    </p>
                  </div>

                  <button
                    type="button"
                    dir="ltr"
                    disabled={savingPin}
                    onClick={handleTogglePinSwitch}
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
                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      value={adminPin}
                      onChange={(e) =>
                        setAdminPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      placeholder={
                        hasSavedPin
                          ? "رمز PIN جديد (4 - 6 أرقام)"
                          : "أدخل رمز PIN (4 - 6 أرقام)"
                      }
                      className="flex-1 p-2.5 border border-border bg-background rounded-xl text-center font-mono text-xs outline-none focus:ring-2 focus:ring-primary font-bold tracking-widest"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => handleSavePinSettings(true, adminPin)}
                      disabled={savingPin}
                      className="px-4 py-2.5 bg-theme-gradient text-white font-black text-xs rounded-xl hover:opacity-95 transition-all disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {savingPin ? <Loader2 className="w-4 h-4 animate-spin" /> : "حفظ"}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* 🔗 إضافة كلمة مرور (إيميل وباسورد) بنفس حساب Google الحالي */}
            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-primary" />
                  <h3 className="font-black text-sm text-foreground">
                    ربط البريد وكلمة المرور بنفس الحساب (Google)
                  </h3>
                </div>
                <span
                  className={`text-[10px] font-black px-2.5 py-1 rounded-xl border ${
                    hasPasswordProvider
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                      : "bg-secondary text-muted-foreground border-border"
                  }`}
                >
                  {hasPasswordProvider ? "مربوط مسبقاً" : "Google فقط"}
                </span>
              </div>

              <form
                onSubmit={handleLinkEmailPassword}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              >
                <div className="relative flex-1">
                  <input
                    type={showLinkPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={linkPasswordInput}
                    onChange={(e) => setLinkPasswordInput(e.target.value)}
                    placeholder="أدخل كلمة مرور (8 أحرف فأكثر) لربطها بنفس UID"
                    className="w-full pl-9 pr-3 p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary font-mono"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLinkPassword((v) => !v)}
                    aria-label="إظهار أو إخفاء كلمة المرور"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showLinkPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isLinkingPassword || !linkPasswordInput.trim()}
                  className="px-5 py-2.5 bg-theme-gradient text-white font-black text-xs rounded-xl hover:opacity-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {isLinkingPassword ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Key className="w-4 h-4" />
                  )}
                  <span>ربط كلمة المرور</span>
                </button>
              </form>
            </div>

            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-primary" />
                  <h3 className="font-black text-sm text-foreground">
                    الموظفين والصلاحيات ({usersList.length})
                  </h3>
                </div>
              </div>

              <form
                onSubmit={handleAddEmployee}
                className="space-y-3 bg-secondary/20 p-4 rounded-2xl border border-border/50"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="اسم الموظف"
                    value={empForm.name}
                    onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                    className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                  />
                  <input
                    type="text"
                    autoComplete="off"
                    placeholder="اسم المستخدم (إنجليزي بدون مسافات)"
                    value={empForm.username}
                    onChange={(e) =>
                      setEmpForm({
                        ...empForm,
                        username: e.target.value.toLowerCase().replace(/\s/g, ""),
                      })
                    }
                    className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary text-left font-mono"
                    dir="ltr"
                  />
                  <div className="relative">
                    <input
                      type={showEmpPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="كلمة المرور (8 أحرف فأكثر)"
                      value={empForm.password}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, password: e.target.value })
                      }
                      className="w-full pl-9 pr-3 p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-primary text-left font-mono"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmpPassword((v) => !v)}
                      aria-label="إظهار أو إخفاء كلمة مرور الموظف"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showEmpPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs font-bold">
                  <label className="flex items-center gap-2 p-2 rounded-xl bg-background border border-border/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={empForm.canManageCustomers}
                      onChange={(e) =>
                        setEmpForm({
                          ...empForm,
                          canManageCustomers: e.target.checked,
                        })
                      }
                      className="rounded w-4 h-4 accent-orange-500"
                    />
                    <span>العملاء والدفعات</span>
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-xl bg-background border border-border/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={empForm.canManageStore}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, canManageStore: e.target.checked })
                      }
                      className="rounded w-4 h-4 accent-orange-500"
                    />
                    <span>المخزن والمبيعات</span>
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-xl bg-background border border-border/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={empForm.canViewDashboard}
                      onChange={(e) =>
                        setEmpForm({
                          ...empForm,
                          canViewDashboard: e.target.checked,
                        })
                      }
                      className="rounded w-4 h-4 accent-orange-500"
                    />
                    <span>لوحة التحكم</span>
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-xl bg-background border border-border/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={empForm.canViewTreasury}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, canViewTreasury: e.target.checked })
                      }
                      className="rounded w-4 h-4 accent-orange-500"
                    />
                    <span>الخزينة والسيولة</span>
                  </label>

                  <label className="flex items-center gap-2 p-2 rounded-xl bg-background border border-border/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={empForm.canDeleteOrEdit}
                      onChange={(e) =>
                        setEmpForm({ ...empForm, canDeleteOrEdit: e.target.checked })
                      }
                      className="rounded w-4 h-4 accent-orange-500"
                    />
                    <span>التعديل والحذف</span>
                  </label>

                  <button
                    type="submit"
                    disabled={
                      submittingUser ||
                      !empForm.name.trim() ||
                      !empForm.username.trim() ||
                      !empForm.password.trim()
                    }
                    className="p-2 bg-theme-gradient text-white font-black rounded-xl text-xs hover:opacity-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {submittingUser ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                    <span>إضافة موظف</span>
                  </button>
                </div>
              </form>

              {loadingUsers ? (
                <div className="text-center py-4 text-primary">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                </div>
              ) : usersList.length === 0 ? (
                <p className="text-xs text-muted-foreground italic text-center py-2">
                  لا يوجد موظفون مسجلون حالياً.
                </p>
              ) : (
                <div className="divide-y divide-border/60 border border-border/80 rounded-2xl overflow-hidden bg-background">
                  {usersList.map((emp) => (
                    <div
                      key={emp.id}
                      className="p-3 flex items-center justify-between hover:bg-secondary/30 transition-colors"
                    >
                      <div>
                        <p className="font-bold text-xs text-foreground flex items-center gap-2">
                          <UserCheck className="w-4 h-4 text-emerald-500" />
                          <span>{emp.name}</span>
                        </p>
                        <p
                          className="text-[10px] text-muted-foreground font-mono mt-0.5"
                          dir="ltr"
                        >
                          {emp.username || emp.email?.split("@")[0]}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteEmp(emp)}
                        className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                        title="حذف الموظف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* التبويب 4: النسخ الاحتياطي، الطابعات، والتحديثات (للمالك فقط) */}
        {activeTab === "system" && isOwner && (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-primary" />
                  <h3 className="font-black text-sm text-foreground">
                    النسخ الاحتياطي و Google Drive
                  </h3>
                </div>
                <span className="text-[10px] font-black px-2.5 py-1 rounded-xl bg-blue-500/10 text-blue-500 border border-blue-500/20">
                  رفع تلقائي 9:00 مساءً
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  disabled={loadingAction}
                  className="p-4 bg-secondary/20 border border-border rounded-2xl hover:border-primary/50 transition-all text-right flex flex-col justify-between space-y-2 group cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-black text-xs text-foreground group-hover:text-primary transition-colors">
                      تصدير نسخة (JSON)
                    </span>
                    <Download className="w-4 h-4 text-primary" />
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    حفظ البيانات في ملف محلي على جهازك.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={exportingExcel || loadingAction}
                  className="p-4 bg-secondary/20 border border-emerald-500/30 rounded-2xl hover:border-emerald-500/60 transition-all text-right flex flex-col justify-between space-y-2 group cursor-pointer disabled:opacity-50"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-black text-xs text-emerald-600 dark:text-emerald-400">
                      {exportingExcel ? "جاري التصدير..." : "تصدير Excel (.xlsx)"}
                    </span>
                    {exportingExcel ? (
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                    ) : (
                      <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    تصدير العملاء والأقساط والمخزن في جداول Excel.
                  </p>
                </button>

                <label className="p-4 bg-secondary/20 border border-border rounded-2xl hover:border-primary/50 transition-all text-right flex flex-col justify-between space-y-2 cursor-pointer group">
                  <div className="flex items-center justify-between w-full">
                    <span className="font-black text-xs text-foreground group-hover:text-primary transition-colors">
                      استعادة من ملف
                    </span>
                    <Upload className="w-4 h-4 text-primary" />
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    استرجاع البيانات من ملف .json محلي (حتى 25MB).
                  </p>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportBackup}
                    disabled={loadingAction || isRestoring}
                    className="hidden"
                  />
                </label>

                <div className="p-4 bg-secondary/20 border border-blue-500/30 rounded-2xl flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between w-full">
                    <span className="font-black text-xs text-blue-500">
                      Google Drive السحابي
                    </span>
                    <CloudUpload className="w-4 h-4 text-blue-500" />
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    رفع سحابي تلقائي يومياً الساعة 9:00 مساءً.
                  </p>

                  <div className="flex flex-col gap-2 pt-1">
                    {needsReconnect && !isDriveConnected && (
                      <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          تم تحديث الحماية، يرجى إعادة ربط Google Drive مرة واحدة.
                        </span>
                      </div>
                    )}

                    {isDriveConnected && driveEmail && (
                      <div
                        className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-background/80 border border-border text-[10px] font-bold"
                        title={driveEmail}
                      >
                        <Mail className="w-3 h-3 text-blue-500 shrink-0" />
                        <span className="font-mono text-foreground truncate" dir="ltr">
                          {driveEmail}
                        </span>
                      </div>
                    )}

                    {isDriveConnected ? (
                      <button
                        type="button"
                        onClick={handleDisconnectGoogleDrive}
                        disabled={
                          uploadingToDrive || downloadingFromDrive || isRestoring
                        }
                        className="w-full py-2 px-3 bg-emerald-600 text-white rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>متصل بنجاح</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleConnectGoogleDrive}
                        className="w-full py-2 px-3 bg-blue-600 text-white rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 shadow-sm cursor-pointer"
                      >
                        <Key className="w-3.5 h-3.5" />
                        <span>
                          {needsReconnect
                            ? "إعادة ربط Google Drive"
                            : "ربط Google Drive"}
                        </span>
                      </button>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleUploadToGoogleDrive}
                        disabled={
                          uploadingToDrive ||
                          loadingAction ||
                          !isDriveConnected ||
                          isRestoring
                        }
                        className="flex-1 py-1.5 px-2 bg-secondary text-foreground border border-border rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {uploadingToDrive ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                        ) : (
                          <CloudUpload className="w-3.5 h-3.5 text-blue-500" />
                        )}
                        <span>رفع الآن</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadFromGoogleDrive}
                        disabled={
                          downloadingFromDrive ||
                          loadingAction ||
                          !isDriveConnected ||
                          isRestoring
                        }
                        className="flex-1 py-1.5 px-2 bg-secondary text-foreground border border-border rounded-xl text-[10px] font-bold transition-all flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {downloadingFromDrive ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                        ) : (
                          <CloudDownload className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                        <span>استعادة</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-primary" />
                  <h3 className="font-black text-sm text-foreground">
                    الطابعات وأجهزة POS
                  </h3>
                </div>
                {isDesktopApp && (
                  <button
                    type="button"
                    onClick={() => fetchSystemPrinters(true)}
                    disabled={loadingPrinters}
                    className="text-xs font-bold text-primary flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingPrinters ? "animate-spin" : ""}`}
                    />
                    <span>تحديث الطابعات</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 bg-secondary/20 rounded-2xl border border-border space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-border/60 pb-2">
                      <Printer className="w-4 h-4 text-primary" />
                      <div>
                        <h4 className="text-xs font-black text-foreground">
                          طابعة العقود (A4/A5)
                        </h4>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDocPrinterConn("usb")}
                        className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                          docPrinterConn === "usb"
                            ? "bg-primary/10 border-primary text-primary"
                            : "bg-background border-border text-muted-foreground"
                        }`}
                      >
                        <Usb className="w-3.5 h-3.5" />
                        <span>USB</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDocPrinterConn("wifi")}
                        className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                          docPrinterConn === "wifi"
                            ? "bg-primary/10 border-primary text-primary"
                            : "bg-background border-border text-muted-foreground"
                        }`}
                      >
                        <Wifi className="w-3.5 h-3.5" />
                        <span>Wi-Fi</span>
                      </button>
                    </div>

                    {docPrinterConn === "usb" ? (
                      <select
                        value={docPrinterName}
                        onChange={(e) => setDocPrinterName(e.target.value)}
                        className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none"
                      >
                        <option value="">-- اختر طابعة --</option>
                        {availablePrinters.map((printer, idx) => (
                          <option key={idx} value={printer.name}>
                            {printer.name} {printer.isDefault ? "(الافتراضية)" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={docPrinterIp}
                        onChange={(e) => setDocPrinterIp(e.target.value)}
                        placeholder="IP: 192.168.1.200"
                        className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold font-mono dir-ltr text-right outline-none"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTestPrinter("doc")}
                    disabled={testingHardware === "doc"}
                    className="w-full py-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {testingHardware === "doc" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Printer className="w-3.5 h-3.5" />
                    )}
                    <span>اختبار الطباعة</span>
                  </button>
                </div>

                <div className="p-4 bg-secondary/20 rounded-2xl border border-border space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-border/60 pb-2">
                      <Receipt className="w-4 h-4 text-emerald-500" />
                      <h4 className="text-xs font-black text-foreground">
                        طابعة الوصولات الحرارية
                      </h4>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReceiptPaperSize("80mm")}
                        className={`p-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          receiptPaperSize === "80mm"
                            ? "bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                            : "bg-background border-border text-muted-foreground"
                        }`}
                      >
                        80mm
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
                        58mm
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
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
                        <span>USB</span>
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
                        <span>LAN</span>
                      </button>
                    </div>

                    {receiptConnType === "usb" ? (
                      <select
                        value={receiptPrinterName}
                        onChange={(e) => setReceiptPrinterName(e.target.value)}
                        className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none"
                      >
                        <option value="">-- اختر طابعة --</option>
                        {availablePrinters.map((printer, idx) => (
                          <option key={idx} value={printer.name}>
                            {printer.name} {printer.isDefault ? "(الافتراضية)" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={receiptPrinterIp}
                        onChange={(e) => setReceiptPrinterIp(e.target.value)}
                        placeholder="IP: 192.168.1.150"
                        className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold font-mono dir-ltr text-right outline-none"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTestPrinter("receipt")}
                    disabled={testingHardware === "receipt"}
                    className="w-full py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {testingHardware === "receipt" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Receipt className="w-3.5 h-3.5" />
                    )}
                    <span>اختبار ({receiptPaperSize})</span>
                  </button>
                </div>

                <div className="p-4 bg-secondary/20 rounded-2xl border border-border space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-border/60 pb-2">
                      <CreditCard className="w-4 h-4 text-purple-500" />
                      <h4 className="text-xs font-black text-foreground">
                        جهاز الدفع POS
                      </h4>
                    </div>

                    <select
                      value={posDeviceType}
                      onChange={(e) => setPosDeviceType(e.target.value)}
                      className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold outline-none"
                    >
                      <option value="">-- اختر جهاز الدفع --</option>
                      <option value="qi_card">كي كارد (Qi Card POS)</option>
                      <option value="zain_cash">زين كاش (ZainCash POS)</option>
                      <option value="neo_pay">NeoPay Terminal</option>
                      <option value="custom_ip">ربط IP مباشر</option>
                    </select>

                    <input
                      type="text"
                      value={posIpAddress}
                      onChange={(e) => setPosIpAddress(e.target.value)}
                      placeholder="192.168.1.100 أو COM3"
                      className="w-full p-2.5 bg-background border border-border rounded-xl text-xs font-bold font-mono dir-ltr text-right outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTestPrinter("pos")}
                    disabled={testingHardware === "pos"}
                    className="w-full py-2 bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {testingHardware === "pos" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CreditCard className="w-3.5 h-3.5" />
                    )}
                    <span>فحص الاتصال</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-card/90 backdrop-blur-md border border-border rounded-3xl p-5 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-primary/10 text-primary rounded-xl">
                    <RefreshCw
                      className={`w-4 h-4 ${
                        updateStatus === "checking" ? "animate-spin" : ""
                      }`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-sm text-foreground">
                        تحديثات النظام
                      </h3>
                      <span className="text-[10px] bg-primary/10 text-primary border border-primary/20 px-2 py-0.5 rounded-full font-bold dir-ltr">
                        v{currentAppVersion}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      التحقق من توفر إصدارات جديدة للتطبيق.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCheckForUpdates}
                  disabled={updateStatus === "checking" || updateStatus === "downloading"}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-theme-gradient text-white text-xs font-black rounded-xl hover:opacity-95 transition-all disabled:opacity-50 cursor-pointer"
                >
                  <span>
                    {updateStatus === "checking" ? "جاري الفحص..." : "فحص التحديثات"}
                  </span>
                </button>
              </div>

              {updateStatus === "downloading" && (
                <div className="space-y-1.5 p-3 bg-blue-500/10 border border-blue-500/20 rounded-2xl">
                  <div className="flex justify-between items-center text-xs text-blue-600 font-bold">
                    <span>جاري تنزيل التحديث ({newVersion})...</span>
                    <span dir="ltr">{downloadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-200/50 dark:bg-blue-950 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300"
                      style={{ width: `${downloadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {updateStatus === "ready" && (
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl">
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold">
                      الإصدار الجديد ({newVersion}) جاهز للتثبيت.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRestartAndInstall}
                    className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all w-full sm:w-auto justify-center cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>إعادة التشغيل والتثبيت</span>
                  </button>
                </div>
              )}

              {updateStatus === "not_available" && (
                <p className="text-xs text-emerald-600 font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> التطبيق محدث لأحدث إصدار.
                </p>
              )}

              {updateStatus === "error" && (
                <p className="text-xs text-rose-500 font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" /> تعذر الاتصال بخادم التحديثات.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}