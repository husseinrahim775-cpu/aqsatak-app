import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "./firebase";

export interface SavedAccount {
  id: string; // owner_${ownerUid} أو emp_${ownerUid}_${empId}
  type: "owner" | "employee";
  ownerUid: string;
  email: string;
  companyName: string;
  displayName: string;
  logoUrl?: string;
  authMethod: "password" | "google";
  encodedCred?: string;
  employeeData?: any;
  requiresPin?: boolean; // 🔒 هل يتطلب رمز PIN عند التبديل؟
  lastUsedAt: number;
}

const SAVED_ACCOUNTS_KEY = "aqsatk_saved_accounts";

export const encodeCred = (raw: string): string => {
  if (!raw) return "";
  try {
    return btoa(encodeURIComponent(raw));
  } catch {
    return "";
  }
};

export const decodeCred = (encoded?: string): string => {
  if (!encoded) return "";
  try {
    return decodeURIComponent(atob(encoded));
  } catch {
    return "";
  }
};

// دالة لمعرفة هل المالك مفعّل رمز PIN أم لا
export function isOwnerPinEnabled(userData: any): boolean {
  if (!userData) return false;
  if (userData.requireAdminPin === false) return false;
  const pin = String(userData.adminPin || "").trim();
  if (userData.requireAdminPin === true) {
    return pin.length > 0;
  }
  // للحسابات القديمة: إذا ما مغير الرمز الافتراضي يعتبر غير مفعّل
  return pin.length > 0 && pin !== "1234";
}

// تحديث حالة PIN للحساب المحفوظ محلياً فور تغييرها من الإعدادات
export function updateSavedAccountPinState(
  ownerUid: string,
  requiresPin: boolean
): void {
  if (typeof window === "undefined") return;
  const current = getSavedAccounts();
  const updated = current.map((item) =>
    item.ownerUid === ownerUid && item.type === "owner"
      ? { ...item, requiresPin }
      : item
  );
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event("aqsatk_accounts_updated"));
}

export function getSavedAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0));
  } catch {
    return [];
  }
}

export function saveAccountToVault(account: SavedAccount): SavedAccount[] {
  if (typeof window === "undefined") return [];
  const current = getSavedAccounts();
  const existingIndex = current.findIndex((item) => item.id === account.id);

  let customLogo = "";
  let customName = "";
  try {
    const rawSettings = localStorage.getItem(`company_settings_${account.ownerUid}`);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      customLogo = parsed.logoUrl || parsed.logo || "";
      customName = parsed.companyName || "";
    }
  } catch {}

  const existingLogo = existingIndex >= 0 ? current[existingIndex].logoUrl : "";
  const existingName = existingIndex >= 0 ? current[existingIndex].companyName : "";

  const resolvedLogo =
    customLogo ||
    (account.logoUrl && account.logoUrl !== "/logo.png" ? account.logoUrl : "") ||
    existingLogo ||
    account.logoUrl;

  const resolvedName =
    customName ||
    account.companyName ||
    existingName;

  const resolvedRequiresPin =
    account.requiresPin !== undefined
      ? account.requiresPin
      : existingIndex >= 0
      ? current[existingIndex].requiresPin
      : undefined;

  const merged: SavedAccount =
    existingIndex >= 0
      ? {
          ...current[existingIndex],
          ...account,
          encodedCred: account.encodedCred || current[existingIndex].encodedCred,
          logoUrl: resolvedLogo,
          companyName: resolvedName,
          requiresPin: resolvedRequiresPin,
          lastUsedAt: Date.now(),
        }
      : {
          ...account,
          logoUrl: resolvedLogo,
          companyName: resolvedName,
          requiresPin: resolvedRequiresPin,
          lastUsedAt: Date.now(),
        };

  const updated =
    existingIndex >= 0
      ? current.map((item, idx) => (idx === existingIndex ? merged : item))
      : [merged, ...current];

  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event("aqsatk_accounts_updated"));
  return updated;
}

export function removeSavedAccount(accountId: string): SavedAccount[] {
  if (typeof window === "undefined") return [];
  const updated = getSavedAccounts().filter((item) => item.id !== accountId);
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event("aqsatk_accounts_updated"));
  return updated;
}

export function getActiveAccountId(
  currentUid?: string | null,
  userData?: any
): string | null {
  if (!currentUid) return null;
  if (userData?.role === "employee") {
    const empKey = userData.id || userData.username || "emp";
    return `emp_${currentUid}_${empKey}`;
  }
  return `owner_${currentUid}`;
}

export function clearSessionPreservingAccounts() {
  if (typeof window === "undefined") return;
  const savedAccounts = localStorage.getItem(SAVED_ACCOUNTS_KEY);
  const savedTheme = localStorage.getItem("theme");
  sessionStorage.clear();
  localStorage.clear();
  if (savedAccounts) {
    localStorage.setItem(SAVED_ACCOUNTS_KEY, savedAccounts);
  }
  if (savedTheme) {
    localStorage.setItem("theme", savedTheme);
  }
}

export async function fetchBranchMetadata(
  ownerUid: string,
  fallbackEmail?: string
): Promise<{ companyName: string; logoUrl: string; requiresPin: boolean }> {
  let companyName = fallbackEmail ? fallbackEmail.split("@")[0] : "فرع أقساطك";
  let logoUrl = "/logo.png";
  let requiresPin = false;

  try {
    const compSnap = await getDoc(doc(db, "company_settings", ownerUid));
    if (compSnap.exists()) {
      const data = compSnap.data();
      if (data.companyName) companyName = data.companyName;
      if (data.logoUrl || data.logo) logoUrl = data.logoUrl || data.logo;
    }

    if (logoUrl === "/logo.png") {
      const globalSnap = await getDoc(doc(db, "settings", "global"));
      if (globalSnap.exists() && globalSnap.data()?.systemLogoUrl) {
        logoUrl = globalSnap.data().systemLogoUrl;
      }
    }

    const userSnap = await getDoc(doc(db, "users", ownerUid));
    if (userSnap.exists()) {
      requiresPin = isOwnerPinEnabled(userSnap.data());
    }
  } catch {
    // استخدام القيم الافتراضية في حال عدم توفر الاتصال
  }

  return { companyName, logoUrl, requiresPin };
}

export async function switchToSavedAccount(
  target: SavedAccount,
  ownerPin?: string
): Promise<void> {
  if (typeof window === "undefined") return;

  const previousUser = auth.currentUser;
  const previousActiveSession = sessionStorage.getItem("active_session");
  const isSameFirebaseCompany = previousUser?.uid === target.ownerUid;

  sessionStorage.setItem("switching_account", "true");

  try {
    // 1. إذا كان الحساب يتبع لفرع / شركة مختلفة، ننظف مفاتيح Drive العامة ونسجل الدخول إلى Firebase أولاً
    if (!isSameFirebaseCompany) {
      localStorage.removeItem("google_drive_access_token");
      localStorage.removeItem("google_drive_email");
      localStorage.removeItem("last_auto_drive_backup_date");
      localStorage.removeItem("last_auto_drive_backup");

      if (target.authMethod === "password" && target.encodedCred) {
        const plainPass = decodeCred(target.encodedCred);
        await signInWithEmailAndPassword(auth, target.email, plainPass);
      } else {
        const provider = new GoogleAuthProvider();
        if (target.email) {
          provider.setCustomParameters({ login_hint: target.email });
        }
        const popupRes = await signInWithPopup(auth, provider);
        if (popupRes.user.uid !== target.ownerUid) {
          throw new Error("الحساب المختار في Google لا يطابق هذا الفرع.");
        }
      }
    }

    // 2. التحقق من حالة الشركة في Firestore
    let pinRequired = Boolean(target.requiresPin);
    const userDocSnap = await getDoc(doc(db, "users", target.ownerUid));
    if (userDocSnap.exists()) {
      const uData = userDocSnap.data();
      if (
        uData.status === "suspended" ||
        uData.status === "rejected" ||
        uData.status === "pending"
      ) {
        throw new Error("حساب هذا الفرع موقوف أو قيد التفعيل حالياً.");
      }

      // 3. التحقق من رمز PIN فقط إذا كان المالك مفعّله من الإعدادات
      if (target.type === "owner") {
        pinRequired = isOwnerPinEnabled(uData);
        if (pinRequired) {
          if (!ownerPin || !String(ownerPin).trim()) {
            throw new Error("PIN_REQUIRED");
          }
          const validPin = String(uData.adminPin).trim();
          if (String(ownerPin).trim() !== validPin) {
            throw new Error("رمز PIN الخاص بالمالك غير صحيح!");
          }
        }
      }
    }

    // 4. تطبيق الجلسة والثيم الخاص بالحساب المختار
    if (target.type === "owner") {
      const sessionData = JSON.stringify({
        role: "admin",
        name: target.displayName || "مدير النظام",
      });
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);
      saveAccountToVault({ ...target, requiresPin: pinRequired });

      sessionStorage.removeItem("switching_account");
      window.location.href = "/dashboard";
    } else {
      const empObj = target.employeeData || {
        role: "employee",
        name: target.displayName,
        ownerUid: target.ownerUid,
      };
      const empKey = empObj.id || empObj.username;
      const empTheme =
        (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) ||
        localStorage.getItem("app_color_theme") ||
        "orange";
      localStorage.setItem("app_color_theme", empTheme);

      const sessionData = JSON.stringify(empObj);
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);
      saveAccountToVault(target);

      const perms = empObj.permissions || {};
      let targetRoute = "/customers";
      if (perms.canViewDashboard) targetRoute = "/dashboard";
      else if (perms.canManageStore) targetRoute = "/inventory";
      else if (perms.canManageCustomers) targetRoute = "/customers";
      else if (perms.canViewTreasury) targetRoute = "/treasury";

      sessionStorage.removeItem("switching_account");
      window.location.href = targetRoute;
    }
  } catch (err: any) {
    // في حال فشل PIN أو التبديل لفرع آخر، نعيد الجلسة السابقة إن أمكن
    if (!isSameFirebaseCompany && previousUser?.email) {
      const allAccounts = getSavedAccounts();
      const prevSaved = allAccounts.find(
        (a) =>
          a.ownerUid === previousUser.uid &&
          a.authMethod === "password" &&
          a.encodedCred
      );
      if (prevSaved) {
        try {
          await signInWithEmailAndPassword(
            auth,
            prevSaved.email,
            decodeCred(prevSaved.encodedCred)
          );
          if (previousActiveSession) {
            sessionStorage.setItem("active_session", previousActiveSession);
          }
        } catch {}
      }
    }
    sessionStorage.removeItem("switching_account");
    throw err;
  }
}