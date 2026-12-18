"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  getBaghdadDateParts,
  getDriveStatus,
  getLastBackupDateKey,
  uploadBackupToDrive,
} from "@/services/driveBackup";

function isEmployeeSessionActive(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw =
      sessionStorage.getItem("active_session") ||
      localStorage.getItem("active_session");
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed?.role === "employee";
  } catch {
    return false;
  }
}

function readLocalStorageSafe(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export default function AutoDriveBackup() {
  const { user, userData } = useAuth() as any;
  const backoffUntilRef = useRef<number>(0);
  const isInFlightRef = useRef<boolean>(false);

  const ownerUid: string | null =
    userData && userData.role !== "employee" && user?.uid ? user.uid : null;

  useEffect(() => {
    // النسخ التلقائي يعمل من جلسة المالك فقط
    if (!ownerUid) return;

    let cancelled = false;
    backoffUntilRef.current = 0;

    const checkAndTriggerBackup = async () => {
      if (cancelled || isInFlightRef.current) return;
      if (isEmployeeSessionActive()) return;
      if (Date.now() < backoffUntilRef.current) return;

      const { dateStr, hour } = getBaghdadDateParts();
      // 🕘 تنفيذ الرفع التلقائي بدءاً من الساعة 9:00 مساءً بتوقيت بغداد
      if (hour < 21) return;

      const lastDateKey = getLastBackupDateKey(ownerUid);
      if (readLocalStorageSafe(lastDateKey) === dateStr) return;

      isInFlightRef.current = true;
      try {
        const status = await getDriveStatus(ownerUid);
        if (cancelled) return;

        if (!status?.connected) {
          // إيقاف الفحص لمدة 15 دقيقة إذا الحساب غير مربوط حتى لا نستهلك قراءات بلا فائدة
          backoffUntilRef.current = Date.now() + 15 * 60 * 1000;
          return;
        }

        const result = await uploadBackupToDrive(ownerUid);
        if (cancelled) return;

        if (result?.ok) {
          try {
            localStorage.setItem(lastDateKey, dateStr);
            localStorage.setItem("last_auto_drive_backup", new Date().toISOString());
          } catch {
            // تجاهل أخطاء التخزين المحلي
          }
          return;
        }

        if (result?.code === "NOT_CONNECTED" || result?.code === "TOKEN_REVOKED") {
          backoffUntilRef.current = Date.now() + 60 * 60 * 1000;
        } else {
          backoffUntilRef.current = Date.now() + 10 * 60 * 1000;
        }
      } catch (error) {
        console.error("خطأ في النسخ التلقائي لـ Google Drive:", error);
        backoffUntilRef.current = Date.now() + 10 * 60 * 1000;
      } finally {
        isInFlightRef.current = false;
      }
    };

    const initialTimeout = setTimeout(() => {
      checkAndTriggerBackup();
    }, 5000);

    let ipcRendererRef: any = null;
    const handleMidnightTrigger = () => {
      backoffUntilRef.current = 0;
      checkAndTriggerBackup();
    };

    if (typeof window !== "undefined" && (window as any).require) {
      try {
        const { ipcRenderer } = (window as any).require("electron");
        ipcRendererRef = ipcRenderer;
        ipcRenderer.on("midnight_trigger", handleMidnightTrigger);
      } catch {}
    }

    const timerInterval = setInterval(() => {
      checkAndTriggerBackup();
    }, 60000);

    return () => {
      cancelled = true;
      clearTimeout(initialTimeout);
      clearInterval(timerInterval);
      if (ipcRendererRef) {
        try {
          ipcRendererRef.removeListener("midnight_trigger", handleMidnightTrigger);
        } catch {}
      }
    };
  }, [ownerUid]);

  return null;
}