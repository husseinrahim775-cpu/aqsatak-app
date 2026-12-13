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
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import {
  getUserInstallments,
  getUserPayments,
  getUserTreasuryTransactions,
  getAvailableInventory,
} from "@/services/firestore";
import {
  doc,
  getDoc,
  setDoc,
  collection,
  query,
  where,
  getDocs,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import { toast } from "sonner";

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function BackupModal({ isOpen, onClose }: BackupModalProps) {
  const { user, userData } = useAuth() as any;
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [driveEmail, setDriveEmail] = useState<string | null>(null);
  const [uploadingToDrive, setUploadingToDrive] = useState(false);
  const [downloadingFromDrive, setDownloadingFromDrive] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(null);

  // حالات شريط التقدم أثناء الاستعادة
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState(0);
  const [restoreStatusText, setRestoreStatusText] = useState("");

  const isExchangingCodeRef = useRef(false);
  const isEmployee = userData?.role === "employee";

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

  const refreshGoogleToken = async (ownerUid: string): Promise<string | null> => {
    try {
      const ownerSnap = await getDoc(doc(db, "users", ownerUid));
      const refreshToken = ownerSnap.exists()
        ? ownerSnap.data()?.gdriveRefreshToken
        : null;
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

  // 📧 جلب الإيميل المربوط بحساب Google Drive وحفظه
  const fetchAndSaveDriveEmail = async (
    accessToken: string,
    ownerUid: string | null,
    hasRetried = false
  ): Promise<string | null> => {
    try {
      const res = await fetch(
        "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)",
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

  // فحص حالة الربط والإيميل وآخر نسخة عند فتح النافذة
  useEffect(() => {
    if (!isOpen) return;

    const checkConnection = async () => {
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

      let foundEmail = localStorage.getItem("google_drive_email");
      if (foundEmail) {
        setDriveEmail(foundEmail);
      }

      let activeToken = localStorage.getItem("google_drive_access_token");
      if (activeToken) {
        setIsDriveConnected(true);
      }

      const ownerUid = getOwnerUid();
      if (ownerUid) {
        try {
          const snap = await getDoc(doc(db, "users", ownerUid));
          if (snap.exists()) {
            const data = snap.data();
            if (data.gdriveEmail) {
              foundEmail = data.gdriveEmail;
              setDriveEmail(data.gdriveEmail);
              localStorage.setItem("google_drive_email", data.gdriveEmail);
            }
            if (data.gdriveAccessToken) {
              activeToken = data.gdriveAccessToken;
              localStorage.setItem("google_drive_access_token", data.gdriveAccessToken);
              setIsDriveConnected(true);
            } else if (data.gdriveRefreshToken) {
              setIsDriveConnected(true);
              if (!activeToken) {
                activeToken = await refreshGoogleToken(ownerUid);
              }
            }
          }
        } catch (e) {}
      }

      // إذا كان الحساب مربوطاً ولم يُجلب الإيميل بعد، نجلبه تلقائياً
      if (activeToken && !foundEmail) {
        await fetchAndSaveDriveEmail(activeToken, ownerUid);
      }
    };

    checkConnection();
  }, [isOpen, user, userData]);

  // استقبال كود التفويض من نافذة Google المنبثقة
  useEffect(() => {
    if (!isOpen) return;

    const exchangeAuthCodeForTokens = async (
      authCode: string,
      usedRedirectUri?: string
    ) => {
      if (isExchangingCodeRef.current) return;
      isExchangingCodeRef.current = true;

      try {
        const res = await fetch(getGoogleApiEndpoint(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: authCode,
            redirectUri: usedRedirectUri || getDriveRedirectUri(),
          }),
        });

        const data = await res.json();
        if (res.ok && data.accessToken) {
          localStorage.setItem("google_drive_access_token", data.accessToken);
          setIsDriveConnected(true);

          const ownerUid = getOwnerUid();
          if (ownerUid) {
            await setDoc(
              doc(db, "users", ownerUid),
              {
                gdriveAccessToken: data.accessToken,
                ...(data.refreshToken ? { gdriveRefreshToken: data.refreshToken } : {}),
              },
              { merge: true }
            );
          }

          await fetchAndSaveDriveEmail(data.accessToken, ownerUid);
          toast.success("تم ربط حساب Google Drive بنجاح ومزامنته دائمياً!");
        } else {
          toast.error(data.error || "فشل استخراج التوكن من Google");
        }
      } catch (err) {
        toast.error("حدث خطأ أثناء الاتصال بالخادم للتأكيد.");
      } finally {
        isExchangingCodeRef.current = false;
      }
    };

    const handleAuthMessage = async (event: MessageEvent) => {
      if (event.data?.type === "GOOGLE_DRIVE_SUCCESS") {
        setIsDriveConnected(true);
        const ownerUid = getOwnerUid();
        const token = event.data.token || localStorage.getItem("google_drive_access_token");
        if (token) {
          await fetchAndSaveDriveEmail(token, ownerUid);
        }
        toast.success("تم ربط حساب Google Drive بنجاح!");
      }

      if (event.data?.type === "GOOGLE_AUTHORIZATION_CODE") {
        const authCode = event.data.code;
        const usedRedirectUri = event.data.redirectUri || getDriveRedirectUri();
        await exchangeAuthCodeForTokens(authCode, usedRedirectUri);
      }
    };

    window.addEventListener("message", handleAuthMessage);
    return () => window.removeEventListener("message", handleAuthMessage);
  }, [isOpen, user, userData]);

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

  const handleDisconnectGoogleDrive = async () => {
    if (!window.confirm("هل تريد إلغاء ربط حساب Google Drive؟")) return;
    localStorage.removeItem("google_drive_access_token");
    localStorage.removeItem("google_drive_email");
    const ownerUid = getOwnerUid();
    if (ownerUid) {
      await setDoc(
        doc(db, "users", ownerUid),
        { gdriveAccessToken: "", gdriveRefreshToken: "", gdriveEmail: "" },
        { merge: true }
      );
    }
    setIsDriveConnected(false);
    setDriveEmail(null);
    toast.info("تم إلغاء ربط Google Drive.");
  };

  const processBackupJSON = async (content: any) => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) {
      toast.error("تعذر التعرف على حساب المالك.");
      return;
    }

    const hasData =
      (content?.installments?.length || 0) > 0 ||
      (content?.payments?.length || 0) > 0 ||
      (content?.treasury_transactions?.length || 0) > 0 ||
      (content?.inventory?.length || 0) > 0;

    if (!content || !hasData) {
      throw new Error("ملف النسخة الاحتياطية غير صالح أو فارغ ولا يحتوي على سجلات!");
    }

    setIsRestoring(true);
    setRestoreProgress(5);
    setRestoreStatusText("جاري قراءة الملف وتجهيز قاعدة البيانات...");

    try {
      const installments = content.installments || [];
      const payments = content.payments || [];
      const treasury = content.treasury_transactions || content.treasury || [];
      const inventory = content.inventory || [];

      const totalItems =
        installments.length + payments.length + treasury.length + inventory.length;
      let processed = 0;

      const updateProgressStep = (statusLabel: string) => {
        processed++;
        const percent = Math.min(
          95,
          Math.round(5 + (processed / (totalItems || 1)) * 90)
        );
        setRestoreProgress(percent);
        setRestoreStatusText(`${statusLabel} (${processed} من ${totalItems})`);
      };

      setRestoreStatusText("جاري تهيئة قاعدة البيانات...");
      const collectionsToClear = [
        "installments",
        "payments",
        "treasury_transactions",
        "inventory",
      ];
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
        await setDoc(doc(db, "installments", targetId), {
          ...inst,
          userId: ownerUid,
          createdAt: inst.createdAt || new Date().toISOString(),
          startDate: inst.startDate || new Date().toISOString(),
        });
        updateProgressStep("استعادة عقود الأقساط والعملاء");
      }

      for (const pay of payments) {
        const targetId = pay.id || doc(collection(db, "payments")).id;
        await setDoc(doc(db, "payments", targetId), {
          ...pay,
          userId: ownerUid,
          paidAt: pay.paidAt || pay.createdAt || new Date().toISOString(),
        });
        updateProgressStep("استعادة سجل الدفعات");
      }

      for (const tx of treasury) {
        const targetId = tx.id || doc(collection(db, "treasury_transactions")).id;
        await setDoc(doc(db, "treasury_transactions", targetId), {
          ...tx,
          userId: ownerUid,
          date: tx.date || new Date().toISOString(),
        });
        updateProgressStep("استعادة حركات الخزينة");
      }

      for (const inv of inventory) {
        const targetId = inv.id || doc(collection(db, "inventory")).id;
        await setDoc(doc(db, "inventory", targetId), {
          ...inv,
          userId: ownerUid,
        });
        updateProgressStep("استعادة مواد المخزن");
      }

      setRestoreProgress(100);
      setRestoreStatusText("اكتملت عملية الاستعادة بنجاح 100%!");
      toast.success("تم استرجاع كافة البيانات بنجاح تام!");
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

  const handleUploadToGoogleDrive = async (
    hasRetried = false,
    overrideToken?: string
  ) => {
    const ownerUid = getOwnerUid();
    let googleAccessToken =
      overrideToken || localStorage.getItem("google_drive_access_token");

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

    if (!ownerUid || !googleAccessToken) {
      toast.error("يرجى ربط حساب Google Drive أولاً.");
      return;
    }

    try {
      setUploadingToDrive(true);

      const [installments, payments, treasury_transactions, inventory] =
        await Promise.all([
          getUserInstallments(ownerUid),
          getUserPayments(ownerUid),
          getUserTreasuryTransactions(ownerUid),
          getAvailableInventory(),
        ]);

      if (
        installments.length === 0 &&
        payments.length === 0 &&
        treasury_transactions.length === 0 &&
        inventory.length === 0
      ) {
        toast.error("لا توجد بيانات لرفعها أو تعذر الاتصال بقاعدة البيانات.");
        return;
      }

      const backupData = {
        exportDate: new Date().toISOString(),
        userId: ownerUid,
        installments,
        payments,
        treasury_transactions,
        inventory,
      };

      const now = new Date();
      const todayDateStr = `${now.getFullYear()}-${String(
        now.getMonth() + 1
      ).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const fileName = `aqsatk_backup_${todayDateStr}.json`;
      const fileContent = JSON.stringify(backupData, null, 2);

      const searchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=name='${fileName}'+and+trashed=false`,
        { headers: { Authorization: `Bearer ${googleAccessToken}` } }
      );

      if (searchRes.status === 401 && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await handleUploadToGoogleDrive(true, newToken);
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        toast.error("انتهت صلاحية الجلسة، يرجى إعادة الضغط على (ربط الحساب).");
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
        formData.append(
          "metadata",
          new Blob([JSON.stringify(metadata)], { type: "application/json" })
        );
        formData.append(
          "file",
          new Blob([fileContent], { type: "application/json" })
        );

        response = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${googleAccessToken}` },
            body: formData,
          }
        );
      }

      if (response.ok) {
        const nowIso = new Date().toISOString();
        localStorage.setItem("last_auto_drive_backup_date", todayDateStr);
        localStorage.setItem("last_auto_drive_backup", nowIso);
        setLastBackupTime(
          new Date(nowIso).toLocaleString("ar-IQ", {
            dateStyle: "medium",
            timeStyle: "short",
          })
        );
        if (!driveEmail) {
          await fetchAndSaveDriveEmail(googleAccessToken, ownerUid);
        }
        toast.success("تم رفع النسخة الاحتياطية بنجاح على Google Drive!");
      } else if (response.status === 401 && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await handleUploadToGoogleDrive(true, newToken);
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        toast.error("انتهت صلاحية الجلسة، يرجى إعادة ربط الحساب.");
      }
    } catch (error) {
      console.error("خطأ في الرفع:", error);
      toast.error("تعذر الرفع إلى Google Drive.");
    } finally {
      setUploadingToDrive(false);
    }
  };

  const handleDownloadFromGoogleDrive = async (
    tokenParam?: string,
    hasRetried = false
  ) => {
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

    if (
      !hasRetried &&
      !window.confirm(
        "تنبيه هام: هل أنت متأكد من استعادة النسخة الاحتياطية من Google Drive؟ سيتم استبدال البيانات الحالية بالبيانات المسترجعة."
      )
    ) {
      return;
    }

    try {
      setDownloadingFromDrive(true);

      const searchRes = await fetch(
        "https://www.googleapis.com/drive/v3/files?q=name+contains+'aqsatk_backup_'+and+trashed=false&orderBy=createdTime+desc&pageSize=1",
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (searchRes.status === 401 && ownerUid && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await handleDownloadFromGoogleDrive(newToken, true);
        }
        localStorage.removeItem("google_drive_access_token");
        setIsDriveConnected(false);
        toast.error("انتهت صلاحية الجلسة، يرجى إعادة ربط الحساب.");
        return;
      }

      if (!searchRes.ok) throw new Error("فشل البحث عن النسخ الاحتياطية.");

      const searchData = await searchRes.json();
      if (!searchData.files || searchData.files.length === 0) {
        toast.info("لم يتم العثور على نسخ احتياطية سابقة على Google Drive.");
        return;
      }

      const fileId = searchData.files[0].id;
      const fileRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (!fileRes.ok) throw new Error("فشل قراءة الملف من Google Drive.");

      const backupContent = await fileRes.json();
      await processBackupJSON(backupContent);
    } catch (error) {
      console.error("خطأ في الاستعادة:", error);
      toast.error("تعذر استرجاع النسخة الاحتياطية من Google Drive.");
    } finally {
      setDownloadingFromDrive(false);
    }
  };

  const handleExportLocalBackup = async () => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;
    try {
      setLoadingLocal(true);
      const [installments, payments, treasury_transactions, inventory] =
        await Promise.all([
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

      const dataStr =
        "data:text/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(backupData, null, 2));
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute(
        "download",
        `aqsatk_backup_${new Date().toISOString().slice(0, 10)}.json`
      );
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      toast.success("تم تحميل النسخة الاحتياطية على جهازك بنجاح!");
    } catch (error) {
      toast.error("حدث خطأ أثناء تصدير البيانات.");
    } finally {
      setLoadingLocal(false);
    }
  };

  const handleImportLocalBackup = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileReader = new FileReader();
    if (event.target.files && event.target.files[0]) {
      fileReader.readAsText(event.target.files[0], "UTF-8");
      fileReader.onload = async (e) => {
        try {
          const content = JSON.parse(e.target?.result as string);
          await processBackupJSON(content);
        } catch (err: any) {
          toast.error(err?.message || "خطأ في قراءة ملف النسخة الاحتياطية.");
        } finally {
          event.target.value = "";
        }
      };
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

            {/* شريط تقدم الاستعادة إن وجد */}
            {isRestoring ? (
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
                      {isDriveConnected ? "مُتصل ونشط" : "غير مربوط"}
                    </span>
                  </div>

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
                        className="py-2.5 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 rounded-xl text-[11px] font-bold transition-colors cursor-pointer"
                        title="إلغاء الربط"
                      >
                        فصل
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectGoogleDrive}
                      className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-black transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 cursor-pointer"
                    >
                      <Key className="w-4 h-4" />
                      <span>ربط حساب Google Drive الآن</span>
                    </button>
                  )}
                </div>

                {/* 2. أزرار الرفع والاستعادة من Google Drive */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleUploadToGoogleDrive(false)}
                    disabled={
                      uploadingToDrive || downloadingFromDrive || !isDriveConnected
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
                    onClick={() => handleDownloadFromGoogleDrive(undefined, false)}
                    disabled={
                      downloadingFromDrive || uploadingToDrive || !isDriveConnected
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
                    disabled={loadingLocal}
                    className="flex-1 py-2.5 px-3 bg-secondary hover:bg-secondary/80 border border-border rounded-xl text-[11px] font-bold text-foreground flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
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
                      accept=".json"
                      onChange={handleImportLocalBackup}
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