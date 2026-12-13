"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  getUserInstallments,
  getUserPayments,
  getUserTreasuryTransactions,
  getAvailableInventory,
} from "@/services/firestore";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/services/firebase";

export default function AutoDriveBackup() {
  const { user, userData } = useAuth() as any;
  const isUploadingRef = useRef(false);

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
        return data.accessToken;
      }
      return null;
    } catch (error) {
      console.error("خطأ في تجديد توكن Google Drive:", error);
      return null;
    }
  };

  const performSilentBackup = async (
    ownerUid: string,
    token: string,
    todayDateStr: string,
    hasRetried = false
  ): Promise<void> => {
    if (isUploadingRef.current && !hasRetried) return;
    isUploadingRef.current = true;

    try {
      const [installments, payments, treasury_transactions, inventory] = await Promise.all([
        getUserInstallments(ownerUid),
        getUserPayments(ownerUid),
        getUserTreasuryTransactions(ownerUid),
        getAvailableInventory(),
      ]);

      // إيقاف الرفع إذا كانت جميع القوائم فارغة حتى لا يتم استبدال النسخة السليمة بملف فارغ
      if (
        installments.length === 0 &&
        payments.length === 0 &&
        treasury_transactions.length === 0 &&
        inventory.length === 0
      ) {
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

      const fileName = `aqsatk_backup_${todayDateStr}.json`;
      const fileContent = JSON.stringify(backupData, null, 2);

      const searchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=name='${fileName}'+and+trashed=false`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (searchRes.status === 401 && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await performSilentBackup(ownerUid, newToken, todayDateStr, true);
        }
        localStorage.removeItem("google_drive_access_token");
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
              Authorization: `Bearer ${token}`,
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
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
      }

      if (response.ok) {
        localStorage.setItem("last_auto_drive_backup_date", todayDateStr);
        localStorage.setItem("last_auto_drive_backup", new Date().toISOString());
      } else if (response.status === 401 && !hasRetried) {
        const newToken = await refreshGoogleToken(ownerUid);
        if (newToken) {
          return await performSilentBackup(ownerUid, newToken, todayDateStr, true);
        }
        localStorage.removeItem("google_drive_access_token");
      }
    } catch (error) {
      console.error("فشل الرفع السحابي التلقائي:", error);
    } finally {
      isUploadingRef.current = false;
    }
  };

  useEffect(() => {
    const ownerUid = getOwnerUid();
    if (!ownerUid) return;

    const checkAndTriggerBackup = async () => {
      const now = new Date();
      // 🕘 تنفيذ الرفع التلقائي بدءاً من الساعة 9:00 مساءً (21:00)
      if (now.getHours() < 21) return;

      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      const todayDateStr = `${year}-${month}-${day}`;

      const lastBackupDate = localStorage.getItem("last_auto_drive_backup_date");
      if (lastBackupDate === todayDateStr) return;

      let savedToken = localStorage.getItem("google_drive_access_token");
      if (!savedToken) {
        try {
          const ownerSnap = await getDoc(doc(db, "users", ownerUid));
          if (ownerSnap.exists() && ownerSnap.data()?.gdriveAccessToken) {
            savedToken = ownerSnap.data().gdriveAccessToken;
            localStorage.setItem("google_drive_access_token", savedToken!);
          } else if (ownerSnap.exists() && ownerSnap.data()?.gdriveRefreshToken) {
            savedToken = await refreshGoogleToken(ownerUid);
          }
        } catch (e) {}
      }

      if (!savedToken) return;

      await performSilentBackup(ownerUid, savedToken, todayDateStr);
    };

    const initialTimeout = setTimeout(() => {
      checkAndTriggerBackup();
    }, 5000);

    let ipcRendererRef: any = null;
    const handleMidnightTrigger = () => {
      checkAndTriggerBackup();
    };

    if (typeof window !== "undefined" && (window as any).require) {
      try {
        const { ipcRenderer } = (window as any).require("electron");
        ipcRendererRef = ipcRenderer;
        ipcRenderer.on("midnight_trigger", handleMidnightTrigger);
      } catch (e) {}
    }

    const timerInterval = setInterval(() => {
      checkAndTriggerBackup();
    }, 60000);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(timerInterval);
      if (ipcRendererRef) {
        ipcRendererRef.removeListener("midnight_trigger", handleMidnightTrigger);
      }
    };
  }, [user, userData]);

  return null;
}