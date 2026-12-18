"use client";

import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CloudUpload,
  CloudDownload,
  Key,
  Check,
  X,
  Loader2,
  Database,
  Download,
  Upload,
  Clock,
  ShieldCheck,
  Mail,
  AlertCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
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
import { toast } from "sonner";

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MAX_BACKUP_BYTES = 25 * 1024 * 1024; // 25MB
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

// 🔐 نفس قنوات التواصل الموجودة في app/settings/page.tsx لإغلاق النافذة وإرجاع التفويض
const OAUTH_CHANNEL_NAME = "aqsatk_gdrive_oauth_channel";
const OAUTH_PENDING_KEY = "aqsatk_gdrive_oauth_pending";
const OAUTH_RESULT_KEY = "aqsatk_gdrive_oauth_result";
const OAUTH_ACK_KEY = "aqsatk_gdrive_oauth_ack";
const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;

function clearOAuthRelayKeys() {
  try {
    localStorage.removeItem(OAUTH_PENDING_KEY);
    localStorage.removeItem(OAUTH_RESULT_KEY);
    localStorage.removeItem(OAUTH_ACK_KEY);
  } catch {
    // تجاهل أخطاء التخزين المحلي
  }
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

export default function BackupModal({ isOpen, onClose }: BackupModalProps) {
  const { user, userData } = useAuth() as any;
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [uploadingToDrive, setUploadingToDrive] = useState(false);
  const [downloadingFromDrive, setDownloadingFromDrive] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(null);

  // حالات شريط التقدم أثناء الاستعادة
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState(0);
  const [restoreStatusText, setRestoreStatusText] = useState("");

  const isExchangingCodeRef = useRef(false);
  const lastProcessedCodeRef = useRef<string | null>(null);
  const lastProcessedNonceRef = useRef<string | null>(null);
  const startedOAuthFlowRef = useRef(false);
  const processOAuthPayloadRef = useRef<(payload: any) => Promise<void>>(
    async () => {}
  );

  const sessionInfo = readActiveSession();
  const isEmployee =
    userData?.role === "employee" || sessionInfo?.role === "employee";
  const isOwner = Boolean(user && userData && !isEmployee);

  const getOwnerUid = (): string | null => {
    if (isEmployee) {
      if (typeof sessionInfo?.ownerUid === "string" && sessionInfo.ownerUid.trim()) {
        return sessionInfo.ownerUid.trim();
      }
      return typeof userData?.ownerUid === "string" ? userData.ownerUid : null;
    }
    return typeof user?.uid === "string" ? user.uid : null;
  };

  // فحص حالة الربط عبر الخدمة الموحدة وآخر نسخة عند فتح النافذة
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    const loadStatus = async () => {
      try {
        const savedLast = localStorage.getItem("last_auto_drive_backup");
        if (savedLast) {
          try {
            setLastBackupTime(
              new Date(savedLast).toLocaleString("ar-IQ", {
                dateStyle: "medium",
                timeStyle: "short",
              })
            );
          } catch {
            setLastBackupTime(savedLast);
          }
        }
      } catch {
        // تجاهل
      }

      const ownerUid = getOwnerUid();
      if (!isOwner || !ownerUid) return;

      setLoadingStatus(true);
      try {
        const driveStatus = await getDriveStatus(ownerUid);
        if (cancelled) return;
        setIsDriveConnected(Boolean(driveStatus?.connected));
        setNeedsReconnect(Boolean(driveStatus?.needsReconnect));
        setDriveEmail(driveStatus?.email || null);
      } catch (err: any) {
        if (!cancelled) {
          console.error("خطأ في فحص حالة Google Drive:", err?.code || err?.message);
        }
      } finally {
        if (!cancelled) setLoadingStatus(false);
      }
    };

    loadStatus();

    return () => {
      cancelled = true;
    };
  }, [isOpen, user, userData, isOwner]);

  // معالجة كود التفويض أو الإلغاء بأمان عبر الخدمة الموحدة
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

  // الاستماع لرد نافذة الربط عبر القنوات الثلاث (postMessage + BroadcastChannel + localStorage) مع إرسال ACK
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;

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

    return () => {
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
  }, [isOpen]);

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
        const now = new Date();
        const todayDateStr = `${now.getFullYear()}-${String(
          now.getMonth() + 1
        ).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const nowIso = now.toISOString();
        try {
          localStorage.setItem("last_auto_drive_backup_date", todayDateStr);
          localStorage.setItem("last_auto_drive_backup", nowIso);
        } catch {
          // تجاهل
        }
        setLastBackupTime(
          now.toLocaleString("ar-IQ", {
            dateStyle: "medium",
            timeStyle: "short",
          })
        );
        toast.success("تم رفع النسخة الاحتياطية بنجاح على Google Drive!");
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

  const handleExportLocalBackup = async () => {
    const ownerUid = getOwnerUid();
    if (!isOwner || !ownerUid) {
      toast.error("هذه العملية متاحة لحساب المالك فقط.");
      return;
    }
    try {
      setLoadingLocal(true);
      await exportLocalBackup(ownerUid);
      toast.success("تم تحميل النسخة الاحتياطية على جهازك بنجاح!");
    } catch (error: any) {
      console.error("خطأ تصدير:", error?.code || error?.message);
      toast.error(error?.message || "حدث خطأ أثناء تصدير البيانات.");
    } finally {
      setLoadingLocal(false);
    }
  };

  const handleImportLocalBackup = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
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

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] flex items-center justify-center p-4 dir-rtl text-right"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 15 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.92, opacity: 0, y: 15 }}
            transition={{ type: "spring", damping: 25, stiffness: 320 }}
            className="bg-card border border-border rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5 relative overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* ترويسة النافذة */}
            <div className="flex items-center justify-between border-b border-border pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-blue-500/10 text-blue-500 rounded-2xl border border-blue-500/20">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-base text-foreground">
                    النسخ الاحتياطي السحابي
                  </h3>
                  <p className="text-[11px] text-muted-foreground font-bold">
                    مزامنة وحماية بياناتك على Google Drive
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isOwner ? (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>إدارة النسخ الاحتياطي وربط Google Drive متاحة لحساب المالك فقط.</span>
              </div>
            ) : isRestoring ? (
              <div className="py-6 text-center space-y-4">
                <Loader2 className="w-10 h-10 animate-spin text-theme-primary mx-auto" />
                <p className="text-xs font-black text-foreground">
                  {restoreStatusText}
                </p>
                <div className="w-full bg-secondary rounded-full h-3 overflow-hidden border border-border">
                  <div
                    className="bg-theme-gradient h-full transition-all duration-300"
                    style={{ width: `${restoreProgress}%` }}
                  />
                </div>
                <span className="text-xs font-black font-mono text-theme-primary block">
                  {restoreProgress}%
                </span>
              </div>
            ) : (
              <>
                {/* 1. بطاقة حالة الربط مع Google Drive */}
                <div className="p-4 rounded-2xl bg-secondary/30 border border-blue-500/25 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-foreground flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-blue-500" />
                      حالة حساب Google Drive
                    </span>
                    <span
                      className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                        isDriveConnected
                          ? "bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                          : "bg-amber-500/15 text-amber-500 border border-amber-500/30"
                      }`}
                    >
                      {loadingStatus
                        ? "جاري الفحص..."
                        : isDriveConnected
                        ? "مُتصل ونشط"
                        : "غير مربوط"}
                    </span>
                  </div>

                  {needsReconnect && !isDriveConnected && (
                    <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        تم تحديث الحماية، يرجى إعادة ربط Google Drive مرة واحدة.
                      </span>
                    </div>
                  )}

                  {/* عرض الإيميل المربوط بوضوح */}
                  {isDriveConnected && driveEmail && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-background/80 border border-border/80">
                      <span className="text-[11px] font-bold text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Mail className="w-3.5 h-3.5 text-blue-500" />
                        <span>الإيميل المربوط:</span>
                      </span>
                      <span
                        className="text-xs font-black font-mono text-foreground truncate"
                        dir="ltr"
                        title={driveEmail}
                      >
                        {driveEmail}
                      </span>
                    </div>
                  )}

                  {lastBackupTime && (
                    <p className="text-[11px] text-muted-foreground font-bold flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-blue-500" />
                      <span>آخر نسخة مرفوعة: {lastBackupTime}</span>
                    </p>
                  )}

                  {isDriveConnected ? (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 py-2.5 px-3 bg-emerald-600/15 border border-emerald-500/30 text-emerald-500 rounded-xl text-xs font-black flex items-center justify-center gap-1.5">
                        <Check className="w-4 h-4" />
                        <span>الحساب مربوط (رفع تلقائي 9:00 مساءً)</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleDisconnectGoogleDrive}
                        disabled={
                          uploadingToDrive || downloadingFromDrive || isRestoring
                        }
                        className="py-2.5 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                        title="إلغاء الربط"
                      >
                        فصل
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectGoogleDrive}
                      disabled={loadingStatus}
                      className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 cursor-pointer disabled:opacity-50"
                    >
                      <Key className="w-4 h-4" />
                      <span>
                        {needsReconnect
                          ? "إعادة ربط Google Drive الآن"
                          : "ربط حساب Google Drive الآن"}
                      </span>
                    </button>
                  )}
                </div>

                {/* 2. أزرار الرفع والاستعادة من Google Drive */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleUploadToGoogleDrive}
                    disabled={
                      uploadingToDrive ||
                      downloadingFromDrive ||
                      !isDriveConnected ||
                      isRestoring
                    }
                    className="p-4 bg-blue-500/10 hover:bg-blue-500/15 border border-blue-500/30 text-blue-500 rounded-2xl flex flex-col items-center justify-center gap-2 transition-all disabled:opacity-40 cursor-pointer"
                  >
                    {uploadingToDrive ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <CloudUpload className="w-6 h-6" />
                    )}
                    <span className="text-xs font-black">رفع نسخة الآن</span>
                    <span className="text-[10px] text-muted-foreground font-bold">
                      حفظ فوري على السحابة
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadFromGoogleDrive}
                    disabled={
                      downloadingFromDrive ||
                      uploadingToDrive ||
                      !isDriveConnected ||
                      isRestoring
                    }
                    className="p-4 bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 rounded-2xl flex flex-col items-center justify-center gap-2 transition-all disabled:opacity-40 cursor-pointer"
                  >
                    {downloadingFromDrive ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <CloudDownload className="w-6 h-6" />
                    )}
                    <span className="text-xs font-black">استعادة شاملة</span>
                    <span className="text-[10px] text-muted-foreground font-bold">
                      جلب آخر نسخة من Drive
                    </span>
                  </button>
                </div>

                {/* 3. النسخ الاحتياطي المحلي السريع (JSON) */}
                <div className="pt-2 border-t border-border/60 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportLocalBackup}
                    disabled={loadingLocal || isRestoring}
                    className="flex-1 py-2.5 px-3 bg-secondary hover:bg-secondary/80 border border-border rounded-xl text-[11px] font-bold text-foreground flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {loadingLocal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-theme-primary" />
                    )}
                    <span>تحميل ملف JSON</span>
                  </button>

                  <label className="flex-1 py-2.5 px-3 bg-secondary hover:bg-secondary/80 border border-border rounded-xl text-[11px] font-bold text-foreground flex items-center justify-center gap-1.5 transition-colors cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-theme-primary" />
                    <span>استعادة من ملف</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportLocalBackup}
                      disabled={loadingLocal || isRestoring}
                      className="hidden"
                    />
                  </label>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}