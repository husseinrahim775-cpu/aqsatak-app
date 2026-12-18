"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
  getBaghdadDateParts,
  getDriveStatus,
  getLastBackupDateKey,
  uploadBackupToDrive,
} from "@/services/driveBackup";

export default function AutoDriveBackup() {
  const { user, userData } = useAuth() as any;
  const backoffUntilRef = useRef<number>(0);

  const isEmployee = userData?.role === "employee";
  const ownerUid: string | null =
userData && userData.role !== "employee" && user?.uid ? user.uid : null;
  useEffect(() => {
    // النسخ التلقائي يعمل من جلسة المالك فقط
    if (!ownerUid) return;

    backoffUntilRef.current = 0;

    const checkAndTriggerBackup = async () => {
      if (Date.now() < backoffUntilRef.current) return;

      const { dateStr, hour } = getBaghdadDateParts();
      // 🕘 تنفيذ الرفع التلقائي بدءاً من الساعة 9:00 مساءً بتوقيت بغداد
      if (hour < 21) return;

      if (localStorage.getItem(getLastBackupDateKey(ownerUid)) === dateStr) return;

      const status = await getDriveStatus(ownerUid);
      if (!status.connected) {
        // إيقاف الفحص لمدة 15 دقيقة إذا الحساب غير مربوط حتى لا نستهلك قراءات بلا فائدة
        backoffUntilRef.current = Date.now() + 15 * 60 * 1000;
        return;
      }

      const result = await uploadBackupToDrive(ownerUid);
      if (!result.ok) {
        if (result.code === "NOT_CONNECTED" || result.code === "TOKEN_REVOKED") {
          backoffUntilRef.current = Date.now() + 60 * 60 * 1000;
        } else {
          backoffUntilRef.current = Date.now() + 10 * 60 * 1000;
        }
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
      clearTimeout(initialTimeout);
      clearInterval(timerInterval);
      if (ipcRendererRef) {
        ipcRendererRef.removeListener("midnight_trigger", handleMidnightTrigger);
      }
    };
  }, [ownerUid]);

  return null;
}