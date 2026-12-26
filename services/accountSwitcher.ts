import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
import { clearDriveTokenMemory } from "./driveBackup";

export interface SavedAccount {
  id: string; // owner_${ownerUid} أو emp_${ownerUid}_${empId}
  type: "owner" | "employee";
  ownerUid: string;
  email: string;
  companyName: string;
  displayName: string;
  logoUrl?: string;
  authMethod: "password" | "google";
  employeeData?: Record<string, any>;
  requiresPin?: boolean; // هل يتطلب رمز PIN عند التبديل؟
  lastUsedAt: number;
}

const SAVED_ACCOUNTS_KEY = "aqsatk_saved_accounts";
const AUTH_GUARD_KEY = "aqsatk_auth_guard";
export const SWITCH_REDIRECT_PENDING_KEY = "aqsatk_switch_pending_target";
const MAX_AUTH_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 60_000; // دقيقة واحدة بعد 5 محاولات خاطئة

const BLOCKED_STATUSES = new Set([
  "suspended",
  "disabled",
  "rejected",
  "pending",
  "blocked",
  "banned",
]);

const SENSITIVE_FIELDS = [
  "password",
  "passwordHash",
  "adminPin",
  "encodedCred",
  "accessToken",
  "refreshToken",
];

interface AttemptEntry {
  count: number;
  lockedUntil: number;
}

const memoryAttempts = new Map<string, AttemptEntry>();

export function stripSensitiveUserFields<T extends Record<string, any>>(
  raw: T
): Omit<T, "password" | "passwordHash" | "adminPin" | "encodedCred" | "accessToken" | "refreshToken"> {
  if (!raw || typeof raw !== "object") return raw;
  const copy: Record<string, any> = { ...raw };
  for (const field of SENSITIVE_FIELDS) {
    delete copy[field];
  }
  return copy as Omit<
    T,
    "password" | "passwordHash" | "adminPin" | "encodedCred" | "accessToken" | "refreshToken"
  >;
}

export function isBlockedAccountStatus(status: unknown): boolean {
  const normalized = String(status || "").trim().toLowerCase();
  return BLOCKED_STATUSES.has(normalized);
}

export function sanitizeLogoUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string") return "/logo.png";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "/logo.png";

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "/logo.png";
  }

  return "/logo.png";
}

export function sanitizeThemeName(theme: unknown): string {
  if (typeof theme === "string" && /^[a-z0-9-]+$/i.test(theme.trim())) {
    return theme.trim();
  }
  return "orange";
}

export function safeEqual(a: string, b: string): boolean {
  const strA = String(a);
  const strB = String(b);
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

function readAttemptMap(): Record<string, AttemptEntry> {
  const result: Record<string, AttemptEntry> = {};
  const now = Date.now();

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(AUTH_GUARD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          for (const [key, val] of Object.entries(parsed)) {
            const entry = val as AttemptEntry;
            if (
              entry &&
              typeof entry.count === "number" &&
              typeof entry.lockedUntil === "number" &&
              (entry.lockedUntil > now || entry.count > 0)
            ) {
              result[key] = entry;
            }
          }
        }
      }
    } catch {
      // الاعتماد على الذاكرة في حال تعذر الوصول للتخزين المحلي
    }
  }

  for (const [key, entry] of memoryAttempts.entries()) {
    if (entry.lockedUntil > now || entry.count > 0) {
      result[key] = entry;
    }
  }

  return result;
}

function writeAttemptMap(map: Record<string, AttemptEntry>): void {
  memoryAttempts.clear();
  for (const [key, entry] of Object.entries(map)) {
    memoryAttempts.set(key, entry);
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(AUTH_GUARD_KEY, JSON.stringify(map));
    } catch {
      // تجاهل أخطاء الحصة أو التصفح الخاص
    }
  }
}

export function checkAuthLockout(scopeKey: string): {
  locked: boolean;
  remainingSec: number;
} {
  const map = readAttemptMap();
  const entry = map[scopeKey];
  const now = Date.now();
  if (entry && entry.lockedUntil > now) {
    return {
      locked: true,
      remainingSec: Math.ceil((entry.lockedUntil - now) / 1000),
    };
  }
  return { locked: false, remainingSec: 0 };
}

export function recordFailedAuthAttempt(scopeKey: string): {
  locked: boolean;
  remainingSec: number;
  attemptsLeft: number;
} {
  const now = Date.now();
  const map = readAttemptMap();
  const current = map[scopeKey];

  if (current && current.lockedUntil > now) {
    return {
      locked: true,
      remainingSec: Math.ceil((current.lockedUntil - now) / 1000),
      attemptsLeft: 0,
    };
  }

  const nextCount = (current?.count || 0) + 1;
  if (nextCount >= MAX_AUTH_ATTEMPTS) {
    map[scopeKey] = {
      count: 0,
      lockedUntil: now + LOCKOUT_DURATION_MS,
    };
    writeAttemptMap(map);
    return {
      locked: true,
      remainingSec: Math.ceil(LOCKOUT_DURATION_MS / 1000),
      attemptsLeft: 0,
    };
  }

  map[scopeKey] = {
    count: nextCount,
    lockedUntil: 0,
  };
  writeAttemptMap(map);
  return {
    locked: false,
    remainingSec: 0,
    attemptsLeft: MAX_AUTH_ATTEMPTS - nextCount,
  };
}

export function clearFailedAuthAttempts(scopeKey: string): void {
  const map = readAttemptMap();
  if (scopeKey in map) {
    delete map[scopeKey];
    writeAttemptMap(map);
  }
}

export const encodeCred = (_raw: string): string => "";
export const decodeCred = (_encoded?: string): string => "";

export function isOwnerPinEnabled(userData: any): boolean {
  if (!userData) return false;
  if (userData.requireAdminPin === false) return false;
  const pin = String(userData.adminPin || "").trim();
  if (userData.requireAdminPin === true) {
    return pin.length > 0;
  }
  return pin.length > 0 && pin !== "1234";
}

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

function isValidSavedAccount(item: unknown): item is SavedAccount {
  if (!item || typeof item !== "object") return false;
  const obj = item as Record<string, any>;
  return (
    typeof obj.id === "string" &&
    obj.id.length > 0 &&
    typeof obj.ownerUid === "string" &&
    obj.ownerUid.length > 0 &&
    (obj.type === "owner" || obj.type === "employee") &&
    (obj.authMethod === "password" || obj.authMethod === "google") &&
    typeof obj.email === "string" &&
    typeof obj.companyName === "string" &&
    typeof obj.displayName === "string"
  );
}

export function getSavedAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    let needsCleanupWrite = false;
    const cleaned: SavedAccount[] = [];

    for (const rawItem of parsed) {
      if (!isValidSavedAccount(rawItem)) {
        needsCleanupWrite = true;
        continue;
      }

      const rawObj = rawItem as Record<string, any>;
      if ("encodedCred" in rawObj) {
        needsCleanupWrite = true;
      }

      const hadSensitiveEmpFields =
        rawObj.employeeData &&
        typeof rawObj.employeeData === "object" &&
        SENSITIVE_FIELDS.some((field) => field in rawObj.employeeData);

      if (hadSensitiveEmpFields) {
        needsCleanupWrite = true;
      }

      const sanitizedLogo = sanitizeLogoUrl(rawItem.logoUrl);
      if (rawItem.logoUrl && sanitizedLogo !== rawItem.logoUrl) {
        needsCleanupWrite = true;
      }

      const safeAccount: SavedAccount = {
        id: rawItem.id,
        type: rawItem.type,
        ownerUid: rawItem.ownerUid,
        email: rawItem.email,
        companyName: rawItem.companyName,
        displayName: rawItem.displayName,
        logoUrl: sanitizedLogo,
        authMethod: rawItem.authMethod,
        employeeData: rawItem.employeeData
          ? stripSensitiveUserFields(rawItem.employeeData)
          : undefined,
        requiresPin:
          typeof rawItem.requiresPin === "boolean"
            ? rawItem.requiresPin
            : undefined,
        lastUsedAt:
          typeof rawItem.lastUsedAt === "number" ? rawItem.lastUsedAt : 0,
      };

      cleaned.push(safeAccount);
    }

    if (needsCleanupWrite) {
      localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(cleaned));
    }

    return cleaned.sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0));
  } catch {
    return [];
  }
}

export function saveAccountToVault(
  account: Omit<SavedAccount, "lastUsedAt"> & {
    lastUsedAt?: number;
    encodedCred?: string;
  }
): SavedAccount[] {
  if (typeof window === "undefined") return [];
  const current = getSavedAccounts();
  const existingIndex = current.findIndex((item) => item.id === account.id);

  const { encodedCred: _dropCred, ...safeInput } = account;

  let customLogo = "";
  let customName = "";
  try {
    const rawSettings = localStorage.getItem(
      `company_settings_${safeInput.ownerUid}`
    );
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      if (parsed && typeof parsed === "object") {
        customLogo =
          typeof parsed.logoUrl === "string"
            ? parsed.logoUrl
            : typeof parsed.logo === "string"
            ? parsed.logo
            : "";
        customName =
          typeof parsed.companyName === "string" ? parsed.companyName : "";
      }
    }
  } catch {
    // تجاهل تلف إعدادات الشركة المحلية
  }

  const existingLogo =
    existingIndex >= 0 ? current[existingIndex].logoUrl || "" : "";
  const existingName =
    existingIndex >= 0 ? current[existingIndex].companyName || "" : "";

  const incomingLogo = safeInput.logoUrl
    ? sanitizeLogoUrl(safeInput.logoUrl)
    : "";

  const resolvedLogo = sanitizeLogoUrl(
    customLogo ||
      (incomingLogo && incomingLogo !== "/logo.png" ? incomingLogo : "") ||
      existingLogo ||
      incomingLogo ||
      "/logo.png"
  );

  const resolvedName = (
    customName ||
    safeInput.companyName ||
    existingName ||
    "فرع أقساطك"
  ).trim();

  const resolvedRequiresPin =
    safeInput.requiresPin !== undefined
      ? safeInput.requiresPin
      : existingIndex >= 0
      ? current[existingIndex].requiresPin
      : undefined;

  const resolvedEmployeeData =
    safeInput.employeeData !== undefined
      ? stripSensitiveUserFields(safeInput.employeeData)
      : existingIndex >= 0 && current[existingIndex].employeeData
      ? stripSensitiveUserFields(current[existingIndex].employeeData!)
      : undefined;

  const merged: SavedAccount =
    existingIndex >= 0
      ? {
          ...current[existingIndex],
          ...safeInput,
          employeeData: resolvedEmployeeData,
          logoUrl: resolvedLogo,
          companyName: resolvedName,
          requiresPin: resolvedRequiresPin,
          lastUsedAt: Date.now(),
        }
      : {
          ...safeInput,
          employeeData: resolvedEmployeeData,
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
  const preservedKeys = [
    SAVED_ACCOUNTS_KEY,
    AUTH_GUARD_KEY,
    "theme",
    "app_font_size",
    "app_hardware_settings",
    "app_color_theme",
    "app_whatsapp_template",
  ];
  const preservedEntries: Array<[string, string]> = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (preservedKeys.includes(key) || key.startsWith("company_settings_")) {
      const val = localStorage.getItem(key);
      if (val !== null) {
        preservedEntries.push([key, val]);
      }
    }
  }

  sessionStorage.clear();
  localStorage.clear();

  for (const [key, val] of preservedEntries) {
    localStorage.setItem(key, val);
  }
}

export async function fetchBranchMetadata(
  ownerUid: string,
  fallbackEmail?: string
): Promise<{
  companyName: string;
  logoUrl: string;
  requiresPin: boolean | undefined;
}> {
  let companyName = fallbackEmail ? fallbackEmail.split("@")[0] : "فرع أقساطك";
  let logoUrl = "/logo.png";
  let requiresPin: boolean | undefined = undefined;

  try {
    const compSnap = await getDoc(doc(db, "company_settings", ownerUid));
    if (compSnap.exists()) {
      const data = compSnap.data();
      if (typeof data.companyName === "string" && data.companyName.trim()) {
        companyName = data.companyName.trim();
      }
      if (data.logoUrl || data.logo) {
        logoUrl = sanitizeLogoUrl(data.logoUrl || data.logo);
      }
    }

    if (logoUrl === "/logo.png") {
      const globalSnap = await getDoc(doc(db, "settings", "global"));
      if (globalSnap.exists() && globalSnap.data()?.systemLogoUrl) {
        logoUrl = sanitizeLogoUrl(globalSnap.data().systemLogoUrl);
      }
    }
  } catch {
    // استخدام القيم الافتراضية للاسم والشعار في حال تعذر الجلب
  }

  try {
    const userSnap = await getDoc(doc(db, "users", ownerUid));
    if (userSnap.exists()) {
      requiresPin = isOwnerPinEnabled(userSnap.data());
    }
  } catch {
    // إبقاء requiresPin غير محدد حتى لا نستبدل قيمة محفوظة صحيحة
  }

  return { companyName, logoUrl, requiresPin };
}

function mapFirebaseSwitchError(err: any): string {
  const code = String(err?.code || "");
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found" ||
    code === "auth/invalid-email"
  ) {
    return "البريد الإلكتروني أو كلمة المرور الخاصة بالشركة غير صحيحة.";
  }
  if (code === "auth/too-many-requests") {
    return "تم إيقاف المحاولات مؤقتاً لكثرة المحاولات الخاطئة، يرجى الانتظار والمحاولة لاحقاً.";
  }
  if (code === "auth/popup-closed-by-user") {
    return "تم إلغاء تسجيل الدخول بحساب Google.";
  }
  if (code === "auth/network-request-failed") {
    return "تعذر الاتصال بالشبكة، تحقق من الإنترنت وأعد المحاولة.";
  }
  return err?.message || "تعذر التبديل إلى الحساب المحفوظ.";
}

export async function completePendingSwitchRedirect(
  redirectUserUid: string
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const raw = sessionStorage.getItem(SWITCH_REDIRECT_PENDING_KEY);
  if (!raw) return false;

  sessionStorage.removeItem(SWITCH_REDIRECT_PENDING_KEY);

  let pending: {
    accountId?: string;
    ownerUid?: string;
    type?: "owner" | "employee";
    ownerPin?: string;
  } | null = null;

  try {
    pending = JSON.parse(raw);
  } catch {
    return false;
  }

  if (!pending?.accountId || !pending?.ownerUid) return false;

  if (redirectUserUid !== pending.ownerUid) {
    await signOut(auth).catch(() => {});
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");
    throw new Error("الحساب المختار في Google لا يطابق هذا الفرع.");
  }

  const target = getSavedAccounts().find((a) => a.id === pending!.accountId);
  if (!target) return false;

  await switchToSavedAccount(target, pending.ownerPin || undefined);
  return true;
}

export async function switchToSavedAccount(
  target: SavedAccount,
  ownerPin?: string,
  companyPassword?: string
): Promise<void> {
  if (typeof window === "undefined") return;
  if (!isValidSavedAccount(target)) {
    throw new Error("بيانات الحساب المحفوظ غير صالحة.");
  }

  const previousUser = auth.currentUser;
  const isSameFirebaseCompany = previousUser?.uid === target.ownerUid;
  let didSwitchFirebaseAuth = false;
  let shouldForceSignOutOnError = false;
  let isRedirectingToGoogle = false;

  if (!isSameFirebaseCompany && target.authMethod === "password") {
    const pwdLock = checkAuthLockout(`company_pwd_${target.ownerUid}`);
    if (pwdLock.locked) {
      throw new Error(
        `تم إيقاف المحاولات مؤقتاً. أعد المحاولة بعد ${pwdLock.remainingSec} ثانية.`
      );
    }
    if (!companyPassword || !companyPassword.length) {
      throw new Error("PASSWORD_REQUIRED");
    }
  }

  if (target.type === "owner" && target.requiresPin === true) {
    const pinLock = checkAuthLockout(`owner_pin_${target.ownerUid}`);
    if (pinLock.locked) {
      throw new Error(
        `تم إيقاف محاولات رمز PIN مؤقتاً. أعد المحاولة بعد ${pinLock.remainingSec} ثانية.`
      );
    }
    if (!ownerPin || !String(ownerPin).trim()) {
      throw new Error("PIN_REQUIRED");
    }
  }

  sessionStorage.setItem("switching_account", "true");

  try {
    if (!isSameFirebaseCompany) {
      if (target.authMethod === "password") {
        try {
          await signInWithEmailAndPassword(
            auth,
            target.email.trim().toLowerCase(),
            companyPassword!
          );
          clearFailedAuthAttempts(`company_pwd_${target.ownerUid}`);
          didSwitchFirebaseAuth = true;
        } catch (authErr: any) {
          const code = String(authErr?.code || "");
          if (
            code === "auth/invalid-credential" ||
            code === "auth/wrong-password" ||
            code === "auth/user-not-found"
          ) {
            const state = recordFailedAuthAttempt(
              `company_pwd_${target.ownerUid}`
            );
            if (state.locked) {
              throw new Error(
                `تم إيقاف المحاولات مؤقتاً بعد محاولات متكررة. انتظر ${state.remainingSec} ثانية.`
              );
            }
          }
          throw new Error(mapFirebaseSwitchError(authErr));
        }
      } else {
        const provider = new GoogleAuthProvider();
        if (target.email) {
          provider.setCustomParameters({ login_hint: target.email });
        }
        try {
          const popupRes = await signInWithPopup(auth, provider);
          didSwitchFirebaseAuth = true;
          if (popupRes.user.uid !== target.ownerUid) {
            shouldForceSignOutOnError = true;
            throw new Error("الحساب المختار في Google لا يطابق هذا الفرع.");
          }
        } catch (popupErr: any) {
          const code = String(popupErr?.code || "");
          if (code === "auth/popup-closed-by-user") {
            throw new Error(mapFirebaseSwitchError(popupErr));
          }
          if (
            code === "auth/popup-blocked" ||
            code === "auth/cancelled-popup-request" ||
            code === "auth/operation-not-supported-in-this-environment" ||
            code === "auth/web-storage-unsupported" ||
            code === "auth/internal-error" ||
            !code
          ) {
            sessionStorage.setItem(
              SWITCH_REDIRECT_PENDING_KEY,
              JSON.stringify({
                accountId: target.id,
                ownerUid: target.ownerUid,
                type: target.type,
                ownerPin: ownerPin || "",
              })
            );
            sessionStorage.setItem("aqsatak_google_redirect_pending", "true");
            isRedirectingToGoogle = true;
            await signInWithRedirect(auth, provider);
            return;
          }
          throw new Error(mapFirebaseSwitchError(popupErr));
        }
      }
    }

    if (!auth.currentUser || auth.currentUser.uid !== target.ownerUid) {
      shouldForceSignOutOnError = true;
      throw new Error("تعذر التحقق من هوية الفرع الحالي.");
    }

    const userDocSnap = await getDoc(doc(db, "users", target.ownerUid));
    if (!userDocSnap.exists()) {
      shouldForceSignOutOnError = true;
      throw new Error("بيانات حساب هذا الفرع غير مكتملة أو لم يتم تفعيلها بعد.");
    }

    const uData = userDocSnap.data();
    if (isBlockedAccountStatus(uData.status)) {
      shouldForceSignOutOnError = true;
      throw new Error("حساب هذا الفرع موقوف أو قيد التفعيل حالياً.");
    }

    if (target.type === "owner") {
      const pinRequired = isOwnerPinEnabled(uData);
      if (pinRequired !== target.requiresPin) {
        updateSavedAccountPinState(target.ownerUid, pinRequired);
      }

      if (pinRequired) {
        const lockKey = `owner_pin_${target.ownerUid}`;
        const lockState = checkAuthLockout(lockKey);
        if (lockState.locked) {
          shouldForceSignOutOnError = !isSameFirebaseCompany;
          throw new Error(
            `تم إيقاف محاولات رمز PIN مؤقتاً. أعد المحاولة بعد ${lockState.remainingSec} ثانية.`
          );
        }

        const enteredPin = String(ownerPin || "").trim();
        if (!enteredPin) {
          shouldForceSignOutOnError = !isSameFirebaseCompany;
          throw new Error("PIN_REQUIRED");
        }

        const validPin = String(uData.adminPin || "").trim();
        if (!validPin || !safeEqual(enteredPin, validPin)) {
          const attempt = recordFailedAuthAttempt(lockKey);
          shouldForceSignOutOnError = !isSameFirebaseCompany;
          if (attempt.locked) {
            throw new Error(
              `تم إيقاف محاولات رمز PIN مؤقتاً. انتظر ${attempt.remainingSec} ثانية.`
            );
          }
          throw new Error(
            `رمز PIN الخاص بالمالك غير صحيح! (المحاولات المتبقية: ${attempt.attemptsLeft})`
          );
        }

        clearFailedAuthAttempts(lockKey);
      }

      if (!isSameFirebaseCompany) {
        clearDriveTokenMemory();
        localStorage.removeItem("google_drive_access_token");
        localStorage.removeItem("google_drive_email");
        localStorage.removeItem("last_auto_drive_backup_date");
        localStorage.removeItem("last_auto_drive_backup");
      }

      const sessionData = JSON.stringify({
        role: "admin",
        name: target.displayName || "مدير النظام",
      });
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);
      saveAccountToVault({ ...target, requiresPin: pinRequired });

      window.location.href = "/dashboard";
    } else {
      const empId = String(target.employeeData?.id || "").trim();
      if (!empId) {
        throw new Error("يرجى تسجيل الدخول بحساب الموظف يدوياً لتحديث بياناته.");
      }

      const empSnap = await getDoc(doc(db, "system_users", empId));
      if (!empSnap.exists()) {
        removeSavedAccount(target.id);
        throw new Error("حساب الموظف غير موجود أو تم حذفه من قبل مدير النظام.");
      }

      const empData = empSnap.data();
      if (empData.ownerUid !== target.ownerUid) {
        throw new Error("بيانات الموظف غير مطابقة لهذا الفرع.");
      }

      if (
        isBlockedAccountStatus(empData.status) ||
        empData.isActive === false ||
        empData.disabled === true
      ) {
        throw new Error("حساب الموظف موقوف أو معطل حالياً.");
      }

      if (!isSameFirebaseCompany) {
        clearDriveTokenMemory();
        localStorage.removeItem("google_drive_access_token");
        localStorage.removeItem("google_drive_email");
        localStorage.removeItem("last_auto_drive_backup_date");
        localStorage.removeItem("last_auto_drive_backup");
      }

      const safeEmp = {
        ...stripSensitiveUserFields(empData),
        id: empSnap.id,
        role: "employee",
      };

      const empKey = safeEmp.id || (safeEmp as Record<string, any>).username;
      const empTheme = sanitizeThemeName(
        (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) ||
          localStorage.getItem("app_color_theme")
      );
      localStorage.setItem("app_color_theme", empTheme);

      const sessionData = JSON.stringify(safeEmp);
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);
      saveAccountToVault({
        ...target,
        displayName: (safeEmp as Record<string, any>).name || target.displayName,
        employeeData: safeEmp,
      });

      const perms = (safeEmp as Record<string, any>).permissions || {};
      let targetRoute = "/customers";
      if (perms.canViewDashboard) targetRoute = "/dashboard";
      else if (perms.canManageStore) targetRoute = "/inventory";
      else if (perms.canManageCustomers) targetRoute = "/customers";
      else if (perms.canViewTreasury) targetRoute = "/treasury";

      window.location.href = targetRoute;
    }
  } catch (err: any) {
    if (shouldForceSignOutOnError || (didSwitchFirebaseAuth && !isSameFirebaseCompany)) {
      try {
        await signOut(auth);
      } catch {
        // تجاهل أخطاء الخروج الاحتياطي
      }
      sessionStorage.removeItem("active_session");
      localStorage.removeItem("active_session");
      localStorage.removeItem("current_employee");
    }
    throw err;
  } finally {
    if (!isRedirectingToGoogle) {
      sessionStorage.removeItem("switching_account");
    }
  }
}