import {
  collection,
  doc,
  getDoc,
  getDocsFromServer,
  query,
  where,
  writeBatch,
  Timestamp,
} from "firebase/firestore";
import { auth, db } from "@/services/firebase";

const BACKUP_VERSION = 2;
const OAUTH_STATE_KEY = "gdrive_oauth_state";
const OAUTH_STATE_TIME_KEY = "gdrive_oauth_state_time";
const OAUTH_STATE_MAX_AGE_MS = 10 * 60 * 1000;
const MAX_BATCH_BYTES = 4 * 1024 * 1024; // 4MB أمان أقل من حد Firestore البالغ 10MB

const GOOGLE_CLIENT_ID =
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
  "42704920630-fh1e8kni3er2bhc6ejjj2kkhcgi01nvc.apps.googleusercontent.com";

const BACKUP_COLLECTIONS = [
  { name: "installments", ownerField: "userId", maxBatchDocs: 10 },
  { name: "payments", ownerField: "userId", maxBatchDocs: 200 },
  { name: "debts", ownerField: "userId", maxBatchDocs: 200 },
  { name: "treasury_transactions", ownerField: "userId", maxBatchDocs: 200 },
  { name: "inventory", ownerField: "ownerUid", maxBatchDocs: 100 },
  { name: "system_users", ownerField: "ownerUid", maxBatchDocs: 100 },
] as const;

type BackupCollectionName = (typeof BACKUP_COLLECTIONS)[number]["name"];

export interface BackupPayload {
  backupVersion?: number;
  includesAllInventory?: boolean;
  exportDate: string;
  userId?: string;
  installments?: any[];
  payments?: any[];
  debts?: any[];
  treasury_transactions?: any[];
  treasury?: any[];
  inventory?: any[];
  system_users?: any[];
}

export interface DriveStatus {
  connected: boolean;
  email: string | null;
  needsReconnect: boolean;
  lastBackupTime: string | null;
}

// كاش بالذاكرة (RAM) فقط لـ Access Token المؤقت — لا يُحفظ في localStorage أبداً
let memToken: string | null = null;
let memTokenUid: string | null = null;
let memTokenExpiresAt = 0;

// قفل موحّد لمنع تشغيل عمليتي رفع متزامنتين
let activeUploadPromise: Promise<{ ok: boolean; skipped?: boolean; error?: string; dateStr?: string }> | null = null;

export function getBaghdadDateParts(date: Date = new Date()): { dateStr: string; hour: number } {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Baghdad",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  });
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    map[part.type] = part.value;
  }
  const rawHour = Number(map.hour);
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    hour: rawHour === 24 ? 0 : rawHour,
  };
}

export function getLastBackupDateKey(ownerUid: string): string {
  return `last_auto_drive_backup_date_${ownerUid}`;
}

export function getLastBackupTimeKey(ownerUid: string): string {
  return `last_auto_drive_backup_${ownerUid}`;
}

export function getDriveRedirectUri(): string {
  if (typeof window !== "undefined") {
    if (window.location.origin.includes("127.0.0.1:39200")) {
      return "http://127.0.0.1:39200/settings";
    }
    return `${window.location.origin}/settings`;
  }
  return "https://aqsatak-app.vercel.app/settings";
}

function getGoogleApiEndpoint(): string {
  if (typeof window !== "undefined") {
    const isDesktop = window.location.origin.includes("127.0.0.1:39200");
    return isDesktop
      ? "https://aqsatak-app.vercel.app/api/google/refresh"
      : "/api/google/refresh";
  }
  return "/api/google/refresh";
}

export function clearDriveTokenMemory(): void {
  memToken = null;
  memTokenUid = null;
  memTokenExpiresAt = 0;
}

function setDriveTokenMemory(uid: string, token: string, expiresInSeconds = 3500): void {
  memToken = token;
  memTokenUid = uid;
  // هامش أمان دقيقتين قبل الانتهاء الفعلي
  memTokenExpiresAt = Date.now() + Math.max(60, expiresInSeconds - 120) * 1000;
}

function assertSignedInOwner(ownerUid: string): void {
  if (!auth.currentUser) {
    throw new Error("يرجى تسجيل الدخول أولاً.");
  }
  if (auth.currentUser.uid !== ownerUid) {
    throw new Error("هذه العملية متاحة لحساب المالك فقط.");
  }
}

async function callDriveServerApi(
  ownerUid: string,
  body: Record<string, any>,
  hasRetriedAuth = false
): Promise<{ status: number; ok: boolean; data: any }> {
  assertSignedInOwner(ownerUid);
  const idToken = await auth.currentUser!.getIdToken(hasRetriedAuth);

  const res = await fetch(getGoogleApiEndpoint(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });

  if (res.status === 401 && !hasRetriedAuth) {
    const dataPreview = await res.clone().json().catch(() => null);
    if (dataPreview?.code !== "TOKEN_REVOKED") {
      return callDriveServerApi(ownerUid, body, true);
    }
  }

  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

// ==========================================
// 1. إدارة ربط Google Drive وحماية OAuth state
// ==========================================

function generateOAuthState(): string {
  const bytes = new Uint8Array(24);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

export function consumeDriveOAuthState(receivedState: string | null | undefined): boolean {
  if (typeof window === "undefined") return false;
  const savedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  const savedAt = Number(sessionStorage.getItem(OAUTH_STATE_TIME_KEY) || "0");
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_TIME_KEY);

  if (!receivedState || !savedState) return false;
  if (Date.now() - savedAt > OAUTH_STATE_MAX_AGE_MS) return false;
  return receivedState === savedState;
}

export function openDriveAuthPopup(): void {
  if (typeof window === "undefined") return;
  const state = generateOAuthState();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);
  sessionStorage.setItem(OAUTH_STATE_TIME_KEY, String(Date.now()));

  const redirectUri = getDriveRedirectUri();
  const scope = encodeURIComponent("https://www.googleapis.com/auth/drive.file");

  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth` +
    `?client_id=${encodeURIComponent(GOOGLE_CLIENT_ID)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&response_type=code` +
    `&access_type=offline` +
    `&prompt=consent` +
    `&scope=${scope}` +
    `&state=${encodeURIComponent(state)}`;

  const width = 500;
  const height = 650;
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 2;

  window.open(authUrl, "GoogleDriveAuth", `width=${width},height=${height},top=${top},left=${left}`);
}

export async function getDriveStatus(ownerUid: string): Promise<DriveStatus> {
  const savedLast =
    typeof window !== "undefined" ? localStorage.getItem(getLastBackupTimeKey(ownerUid)) : null;

  try {
    const snap = await getDoc(doc(db, "users", ownerUid));
    if (!snap.exists()) {
      return { connected: false, email: null, needsReconnect: false, lastBackupTime: savedLast };
    }
    const data = snap.data();
    const hasLegacyTokens = Boolean(data.gdriveRefreshToken || data.gdriveAccessToken);
    const connected = data.gdriveConnected === true;

    return {
      connected,
      email: data.gdriveEmail || null,
      needsReconnect: !connected && hasLegacyTokens,
      lastBackupTime: savedLast,
    };
  } catch {
    return { connected: false, email: null, needsReconnect: false, lastBackupTime: savedLast };
  }
}

export async function connectDriveWithCode(
  ownerUid: string,
  code: string,
  redirectUri?: string
): Promise<{ email: string | null }> {
  const { ok, data } = await callDriveServerApi(ownerUid, {
    action: "connect",
    code,
    redirectUri: redirectUri || getDriveRedirectUri(),
  });

  if (!ok || !data.accessToken) {
    throw new Error(data.error || "فشل ربط حساب Google Drive.");
  }

  // تنظيف أي مفتاح قديم متبقي في المتصفح
  if (typeof window !== "undefined") {
    localStorage.removeItem("google_drive_access_token");
  }

  setDriveTokenMemory(ownerUid, data.accessToken, data.expiresIn || 3500);
  return { email: data.email || null };
}

export async function getFreshDriveAccessToken(
  ownerUid: string,
  forceRefresh = false
): Promise<{ token: string | null; code?: string; error?: string }> {
  if (
    !forceRefresh &&
    memToken &&
    memTokenUid === ownerUid &&
    Date.now() < memTokenExpiresAt
  ) {
    return { token: memToken };
  }

  try {
    const { ok, data } = await callDriveServerApi(ownerUid, { action: "refresh" });
    if (ok && data.accessToken) {
      setDriveTokenMemory(ownerUid, data.accessToken, data.expiresIn || 3500);
      return { token: data.accessToken };
    }

    clearDriveTokenMemory();
    return {
      token: null,
      code: data.code,
      error: data.error || "تعذر تجديد صلاحية Google Drive.",
    };
  } catch (err: any) {
    clearDriveTokenMemory();
    return { token: null, error: err?.message || "تعذر الاتصال بالخادم." };
  }
}

export async function disconnectDrive(ownerUid: string): Promise<void> {
  const { ok, data } = await callDriveServerApi(ownerUid, { action: "disconnect" });
  clearDriveTokenMemory();
  if (typeof window !== "undefined") {
    localStorage.removeItem("google_drive_access_token");
    localStorage.removeItem("google_drive_email");
  }
  if (!ok) {
    throw new Error(data.error || "تعذر إلغاء ربط حساب Google Drive.");
  }
}

// ==========================================
// 2. تحويل Firestore Timestamps بأمان
// ==========================================

function serializeFirestoreValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return { __fsType: "Timestamp", seconds: val.seconds, nanoseconds: val.nanoseconds };
  }
  if (
    typeof val === "object" &&
    typeof val.toDate === "function" &&
    typeof val.seconds === "number"
  ) {
    return {
      __fsType: "Timestamp",
      seconds: val.seconds,
      nanoseconds: typeof val.nanoseconds === "number" ? val.nanoseconds : 0,
    };
  }
  if (val instanceof Date) {
    const ts = Timestamp.fromDate(val);
    return { __fsType: "Timestamp", seconds: ts.seconds, nanoseconds: ts.nanoseconds };
  }
  if (Array.isArray(val)) return val.map(serializeFirestoreValue);
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

function deserializeFirestoreValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map(deserializeFirestoreValue);
  if (typeof val === "object") {
    const keys = Object.keys(val);
    if (val.__fsType === "Timestamp" && typeof val.seconds === "number") {
      return new Timestamp(val.seconds, typeof val.nanoseconds === "number" ? val.nanoseconds : 0);
    }
    if (
      keys.length === 2 &&
      typeof val.seconds === "number" &&
      typeof val.nanoseconds === "number"
    ) {
      return new Timestamp(val.seconds, val.nanoseconds);
    }
    if (val.type === "firestore/timestamp/1.0" && typeof val.seconds === "number") {
      return new Timestamp(val.seconds, typeof val.nanoseconds === "number" ? val.nanoseconds : 0);
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = deserializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

function isValidDocId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.trim().length > 0 &&
    !id.includes("/") &&
    id !== "." &&
    id !== ".."
  );
}

// ==========================================
// 3. بناء النسخة الكاملة مباشرة من السيرفر
// ==========================================

export async function buildFullBackupData(ownerUid: string): Promise<BackupPayload> {
  assertSignedInOwner(ownerUid);

  const results = await Promise.all(
    BACKUP_COLLECTIONS.map(async (col) => {
      const q = query(collection(db, col.name), where(col.ownerField, "==", ownerUid));
      // getDocsFromServer يتجاوز الكاش القديم ويفشل بوضوح إذا انقطع الاتصال
      const snap = await getDocsFromServer(q);
      const docs = snap.docs.map((d) => ({
        id: d.id,
        ...serializeFirestoreValue(d.data()),
      }));
      return [col.name, docs] as const;
    })
  );

  const dataMap = Object.fromEntries(results) as Record<BackupCollectionName, any[]>;

  return {
    backupVersion: BACKUP_VERSION,
    includesAllInventory: true,
    exportDate: new Date().toISOString(),
    userId: ownerUid,
    ...dataMap,
  };
}

function hasAnyBackupRecords(content: BackupPayload): boolean {
  const treasury = content.treasury_transactions ?? content.treasury ?? [];
  return (
    (content.installments?.length || 0) > 0 ||
    (content.payments?.length || 0) > 0 ||
    (content.debts?.length || 0) > 0 ||
    treasury.length > 0 ||
    (content.inventory?.length || 0) > 0 ||
    (content.system_users?.length || 0) > 0
  );
}

export function getBackupSummaryText(content: any): string {
  const treasury = content?.treasury_transactions ?? content?.treasury ?? [];
  const parts = [
    `العقود: ${Array.isArray(content?.installments) ? content.installments.length : 0}`,
    `الدفعات: ${Array.isArray(content?.payments) ? content.payments.length : 0}`,
    `الديون: ${Array.isArray(content?.debts) ? content.debts.length : "غير متضمنة (لن تُحذف)"}`,
    `الخزينة: ${Array.isArray(treasury) ? treasury.length : 0}`,
    `المخزن: ${Array.isArray(content?.inventory) ? content.inventory.length : 0}`,
    `الموظفون: ${Array.isArray(content?.system_users) ? content.system_users.length : "غير متضمنين (لن يُحذفوا)"}`,
  ];
  return parts.join("\n• ");
}

// ==========================================
// 4. التصدير المحلي والرفع/التنزيل من Google Drive
// ==========================================

export async function exportLocalBackup(ownerUid: string): Promise<void> {
  const backupData = await buildFullBackupData(ownerUid);
  const { dateStr } = getBaghdadDateParts();
  const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `aqsatk_backup_${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function uploadBackupToDrive(
  ownerUid: string
): Promise<{ ok: boolean; skipped?: boolean; code?: string; error?: string; dateStr?: string }> {
  if (activeUploadPromise) {
    return activeUploadPromise;
  }

  activeUploadPromise = (async () => {
    try {
      assertSignedInOwner(ownerUid);

      const tokenRes = await getFreshDriveAccessToken(ownerUid, false);
      if (!tokenRes.token) {
        return { ok: false, code: tokenRes.code, error: tokenRes.error };
      }

      const backupData = await buildFullBackupData(ownerUid);
      if (!hasAnyBackupRecords(backupData)) {
        return {
          ok: false,
          skipped: true,
          error: "لا توجد بيانات لرفعها حتى لا تُستبدل النسخة السليمة بملف فارغ.",
        };
      }

      const { dateStr } = getBaghdadDateParts();
      const fileName = `aqsatk_backup_${dateStr}.json`;
      const fileContent = JSON.stringify(backupData);

      const executeUpload = async (accessToken: string) => {
        const searchRes = await fetch(
          `https://www.googleapis.com/drive/v3/files?q=name='${fileName}'+and+trashed=false&pageSize=1`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (searchRes.status === 401) return { status: 401, ok: false };
        if (!searchRes.ok) return { status: searchRes.status, ok: false };

        const searchData = await searchRes.json();
        const existingFileId = searchData?.files?.[0]?.id || null;

        if (existingFileId) {
          const patchRes = await fetch(
            `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=media`,
            {
              method: "PATCH",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: fileContent,
            }
          );
          return { status: patchRes.status, ok: patchRes.ok };
        }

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

        const postRes = await fetch(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
            body: formData,
          }
        );
        return { status: postRes.status, ok: postRes.ok };
      };

      let result = await executeUpload(tokenRes.token);

      if (result.status === 401) {
        const retryToken = await getFreshDriveAccessToken(ownerUid, true);
        if (!retryToken.token) {
          return { ok: false, code: retryToken.code, error: retryToken.error };
        }
        result = await executeUpload(retryToken.token);
      }

      if (!result.ok) {
        return { ok: false, error: "تعذر رفع الملف إلى Google Drive." };
      }

      const nowIso = new Date().toISOString();
      if (typeof window !== "undefined") {
        localStorage.setItem(getLastBackupDateKey(ownerUid), dateStr);
        localStorage.setItem(getLastBackupTimeKey(ownerUid), nowIso);
      }

      return { ok: true, dateStr };
    } catch (err: any) {
      return { ok: false, error: err?.message || "حدث خطأ أثناء الرفع إلى Google Drive." };
    } finally {
      activeUploadPromise = null;
    }
  })();

  return activeUploadPromise;
}

export async function downloadLatestBackupFromDrive(
  ownerUid: string
): Promise<BackupPayload> {
  assertSignedInOwner(ownerUid);

  const tokenRes = await getFreshDriveAccessToken(ownerUid, false);
  if (!tokenRes.token) {
    throw new Error(tokenRes.error || "يرجى ربط حساب Google Drive أولاً.");
  }

  const fetchLatest = async (accessToken: string) => {
    const searchRes = await fetch(
      "https://www.googleapis.com/drive/v3/files?q=name+contains+'aqsatk_backup_'+and+trashed=false&orderBy=modifiedTime+desc&pageSize=1",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (searchRes.status === 401) return { status: 401 as const, content: null };
    if (!searchRes.ok) throw new Error("فشل البحث عن النسخ الاحتياطية على Google Drive.");

    const searchData = await searchRes.json();
    const fileId = searchData?.files?.[0]?.id;
    if (!fileId) return { status: 404 as const, content: null };

    const fileRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (fileRes.status === 401) return { status: 401 as const, content: null };
    if (!fileRes.ok) throw new Error("فشل تحميل ملف النسخة الاحتياطية من Google Drive.");

    const content = await fileRes.json();
    return { status: 200 as const, content };
  };

  let res = await fetchLatest(tokenRes.token);
  if (res.status === 401) {
    const retryToken = await getFreshDriveAccessToken(ownerUid, true);
    if (!retryToken.token) {
      throw new Error(retryToken.error || "انتهت صلاحية الربط، يرجى إعادة ربط Google Drive.");
    }
    res = await fetchLatest(retryToken.token);
  }

  if (res.status === 404 || !res.content) {
    throw new Error("NOT_FOUND");
  }

  return res.content as BackupPayload;
}

// ==========================================
// 5. الاستعادة الآمنة (Upsert أولاً، ثم حذف الزائد فقط بعد النجاح)
// ==========================================

export async function restoreBackupJSON(
  ownerUid: string,
  content: any,
  onProgress?: (percent: number, label: string) => void
): Promise<void> {
  assertSignedInOwner(ownerUid);

  if (!content || typeof content !== "object") {
    throw new Error("ملف النسخة الاحتياطية غير صالح.");
  }

  const normalized: Record<BackupCollectionName, any[] | null> = {
    installments: Array.isArray(content.installments) ? content.installments : null,
    payments: Array.isArray(content.payments) ? content.payments : null,
    debts: Array.isArray(content.debts) ? content.debts : null,
    treasury_transactions: Array.isArray(content.treasury_transactions)
      ? content.treasury_transactions
      : Array.isArray(content.treasury)
      ? content.treasury
      : null,
    inventory: Array.isArray(content.inventory) ? content.inventory : null,
    system_users: Array.isArray(content.system_users) ? content.system_users : null,
  };

  const checkKeyType = (rawVal: any, label: string) => {
    if (rawVal !== undefined && rawVal !== null && !Array.isArray(rawVal)) {
      throw new Error(`تنسيق قسم (${label}) داخل الملف غير صالح.`);
    }
  };
  checkKeyType(content.installments, "installments");
  checkKeyType(content.payments, "payments");
  checkKeyType(content.debts, "debts");
  checkKeyType(content.treasury_transactions ?? content.treasury, "treasury_transactions");
  checkKeyType(content.inventory, "inventory");
  checkKeyType(content.system_users, "system_users");

  const totalItems = BACKUP_COLLECTIONS.reduce(
    (sum, col) => sum + (normalized[col.name]?.length || 0),
    0
  );

  if (totalItems === 0) {
    throw new Error("ملف النسخة الاحتياطية فارغ ولا يحتوي على سجلات!");
  }

  const isV2 = Number(content.backupVersion || 0) >= 2;
  const includesAllInventory = isV2 || content.includesAllInventory === true;
  const { dateStr: fallbackDate } = getBaghdadDateParts();

  const colLabels: Record<BackupCollectionName, string> = {
    installments: "استعادة عقود الأقساط والعملاء",
    payments: "استعادة سجل الدفعات والمقبوضات",
    debts: "استعادة الديون الحرة",
    treasury_transactions: "استعادة حركات الخزينة والصندوق",
    inventory: "استعادة مواد المخزن والبضائع",
    system_users: "استعادة حسابات الموظفين",
  };

  onProgress?.(5, "جاري فحص السجلات الحالية وتحضير الاستعادة الآمنة...");

  // 1) جلب المعرّفات الحالية فقط (بدون حذف أي شيء بعد!)
  const existingIdsByCol = {} as Record<BackupCollectionName, string[]>;
  for (const col of BACKUP_COLLECTIONS) {
    if (normalized[col.name] === null) continue;
    const snap = await getDocsFromServer(
      query(collection(db, col.name), where(col.ownerField, "==", ownerUid))
    );
    existingIdsByCol[col.name] = snap.docs.map((d) => d.id);
  }

  // 2) الكتابة والتحديث (Upsert) بدفعات آمنة الحجم
  const incomingIdsByCol = {} as Record<BackupCollectionName, Set<string>>;
  let processed = 0;

  for (const col of BACKUP_COLLECTIONS) {
    const items = normalized[col.name];
    if (items === null) continue;

    incomingIdsByCol[col.name] = new Set<string>();
    let batch = writeBatch(db);
    let batchCount = 0;
    let batchBytes = 0;

    const flushBatch = async () => {
      if (batchCount === 0) return;
      await batch.commit();
      batch = writeBatch(db);
      batchCount = 0;
      batchBytes = 0;
    };

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== "object") continue;

      const targetId = isValidDocId(rawItem.id)
        ? rawItem.id.trim()
        : doc(collection(db, col.name)).id;

      const { id: _ignoredId, ...rest } = deserializeFirestoreValue(rawItem);
      const docPayload: Record<string, any> = {
        ...rest,
        [col.ownerField]: ownerUid,
      };

      if (col.name === "installments") {
        docPayload.createdAt = docPayload.createdAt || new Date().toISOString();
        docPayload.startDate = docPayload.startDate || fallbackDate;
      } else if (col.name === "payments") {
        docPayload.paidAt = docPayload.paidAt || docPayload.createdAt || new Date().toISOString();
      } else if (col.name === "treasury_transactions") {
        docPayload.date = docPayload.date || new Date().toISOString();
      }

      const estimatedBytes = JSON.stringify(rawItem).length;
      if (
        batchCount > 0 &&
        (batchCount >= col.maxBatchDocs || batchBytes + estimatedBytes > MAX_BATCH_BYTES)
      ) {
        await flushBatch();
      }

      batch.set(doc(db, col.name, targetId), docPayload);
      incomingIdsByCol[col.name].add(targetId);
      batchCount++;
      batchBytes += estimatedBytes;
      processed++;

      const percent = Math.min(88, Math.round(5 + (processed / totalItems) * 83));
      onProgress?.(percent, `${colLabels[col.name]} (${processed} من ${totalItems})`);
    }

    await flushBatch();
  }

  // 3) تنظيف السجلات الزائدة غير الموجودة بالنسخة (بعد نجاح كل الكتابات فقط!)
  onProgress?.(92, "جاري مزامنة وحذف السجلات القديمة غير الموجودة بالنسخة...");

  for (const col of BACKUP_COLLECTIONS) {
    const items = normalized[col.name];
    if (items === null) continue;

    // حماية النسخ القديمة: لا تحذف مباعات المخزن لو النسخة قديمة (قبل v2)
    if (col.name === "inventory" && !includesAllInventory) continue;
    // لا تحذف مجموعة بالكامل لو الملف القديم يحتويها كمصفوفة فارغة بالخطأ
    if (!isV2 && items.length === 0) continue;

    const incomingSet = incomingIdsByCol[col.name];
    const staleIds = (existingIdsByCol[col.name] || []).filter((id) => !incomingSet.has(id));

    for (let i = 0; i < staleIds.length; i += 400) {
      const delBatch = writeBatch(db);
      staleIds.slice(i, i + 400).forEach((id) => delBatch.delete(doc(db, col.name, id)));
      await delBatch.commit();
    }
  }

  onProgress?.(100, "اكتملت عملية الاستعادة بنجاح 100%!");
}