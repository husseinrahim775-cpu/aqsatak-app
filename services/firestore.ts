import { db, auth } from "./firebase";
import {
  collection,
  addDoc,
  getDocs,
  doc,
  getDoc,
  getDocFromCache,
  setDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  updateDoc,
  deleteDoc,
  getDocsFromCache,
  writeBatch,
  increment,
  arrayUnion,
  arrayRemove,
} from "firebase/firestore";

// ==========================================
// ====== الواجهات والمجسمات (Interfaces) ======
// ==========================================

export interface InstallmentData {
  id?: string;
  userId: string;
  customerName: string;
  phoneNumber: string;
  phoneE164?: string;
  address: string;
  guarantorName: string;
  guarantorPhone: string;
  productName: string;
  purchasePrice?: number;
  costPrice?: number;
  productPrice: number;
  downPayment: number;
  profitMargin: number;
  months: number;
  paymentPeriod?: "daily" | "weekly" | "monthly";
  totalDue: number;
  totalProfit: number;
  monthlyInstallment: number;
  startDate?: string;
  nextDueDate?: string;
  isBlacklisted?: boolean;
  blacklistReason?: string;
  publicToken?: string; // 🔑 رمز كشف الحساب الفردي للـ QR
  customerPublicToken?: string; // 🔑 رمز كشف الحساب الشامل لكل أقساط العميل
  createdAt?: any;
  paidMonths?: string[];
  documents?: {
    idCardUrl?: string;
    contractUrl?: string;
    personalPhotoUrl?: string;
    otherDocUrls?: string[];
  };
}

export interface PaymentRecord {
  id?: string;
  installmentId: string;
  userId: string;
  customerName?: string;
  productName?: string;
  amount: number;
  paidAt?: any;
  createdAt?: any;
  targetMonth?: string;
  notes?: string;
  isPenalty?: boolean;
}

export interface PublicStatementPayment {
  amount: number;
  paidAt: string;
  targetMonth: string;
  notes: string;
  isPenalty: boolean;
  productName?: string;
}

export interface PublicScheduleItem {
  index: number;
  dueDate: string;
  amount: number;
  isPaid: boolean;
  paidDate: string;
}

export interface PublicStatementContractItem {
  installmentId: string;
  productName: string;
  productPrice: number;
  downPayment: number;
  totalContractAmount: number;
  totalPaid: number;
  remainingDue: number;
  monthlyInstallment: number;
  nextDueAmount: number;
  months: number;
  paymentPeriod: "daily" | "weekly" | "monthly";
  startDate: string;
  nextDueDate: string;
  paidMonths: string[];
  schedule: PublicScheduleItem[];
  payments: PublicStatementPayment[];
}

export interface PublicStatementData {
  ownerUid?: string;
  token: string;
  statementType?: "single" | "customer";
  installmentId: string;
  companyName: string;
  companyPhone: string;
  companyAddress: string;
  companyLogoUrl: string;
  customerName: string;
  phoneNumber?: string;
  productName: string;
  productPrice: number;
  downPayment: number;
  totalContractAmount: number;
  totalPaid: number;
  remainingDue: number;
  monthlyInstallment: number;
  totalNextDueInstallment?: number;
  months: number;
  paymentPeriod: "daily" | "weekly" | "monthly";
  startDate: string;
  nextDueDate: string;
  paidMonths: string[];
  schedule?: PublicScheduleItem[];
  payments: PublicStatementPayment[];
  contracts?: PublicStatementContractItem[];
  updatedAt: string;
}

export interface DebtData {
  id?: string;
  userId: string;
  customerName: string;
  phoneNumber: string;
  amount: number;
  reason: string;
  isPaid: boolean;
  createdAt: any;
}

export interface InventoryItem {
  id?: string;
  ownerUid?: string;
  title: string;
  category: string;
  price: number;
  costPrice?: number;
  status: "available" | "sold";
  specs?: {
    chassisNumber?: string;
    color?: string;
    modelYear?: string;
    [key: string]: any;
  };
  soldToClientId?: string;
  soldToClientName?: string;
  contractId?: string;
  soldAt?: string;
}

export interface CustomerRiskStatus {
  level: "excellent" | "warning" | "danger";
  label: string;
  color: string;
  isBlacklisted: boolean;
  maxDaysOverdue: number;
}

// Helper لتسهيل القراءة السريعة من الـ Cache
const fetchWithCacheFirst = async (q: any) => {
  try {
    const cacheSnap = await getDocsFromCache(q);
    if (!cacheSnap.empty) {
      return cacheSnap;
    }
  } catch (e) {
    // الكاش غير متوفر
  }
  return await getDocs(q);
};

// قراءة مستند واحد من الكاش المحلي أولاً (<1ms) ثم السيرفر عند الحاجة
const getDocCacheFirst = async (docRef: any) => {
  try {
    const cacheSnap = await getDocFromCache(docRef);
    if (cacheSnap.exists()) {
      return cacheSnap;
    }
  } catch {
    // المستند غير موجود في الكاش بعد
  }
  return await getDoc(docRef);
};

// كاش بالذاكرة لإعدادات الشركة (5 دقائق) لمنع تكرار قراءة users/{uid}
const COMPANY_SETTINGS_TTL_MS = 5 * 60 * 1000;
const companySettingsCache = new Map<
  string,
  { data: CompanySettings | null; fetchedAt: number }
>();

// تشغيل مزامنة كشف الحساب العام بالخلفية بدون تجميد الواجهة + دمج الطلبات المتتالية لنفس العقد
const pendingPublicSyncMap = new Map<string, ReturnType<typeof setTimeout>>();

export const syncPublicStatementInBackground = (
  installmentId: string,
  skipCustomerSync: boolean = false
) => {
  if (!installmentId) return;
  const existingTimer = pendingPublicSyncMap.get(installmentId);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(() => {
    pendingPublicSyncMap.delete(installmentId);
    void syncPublicStatement(installmentId, skipCustomerSync).catch((err) =>
      console.warn("تعذر مزامنة كشف الحساب بالخلفية:", err)
    );
  }, 150);

  pendingPublicSyncMap.set(installmentId, timer);
};

// ==========================================
// ====== 🔗 بوابة استعلام العميل (QR Public Statement) ======
// ==========================================

export const generatePublicToken = (): string => {
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(12);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return (
    Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2)
  )
    .slice(0, 24)
    .padEnd(24, "0");
};

const normalizePaidAtIso = (val: any): string => {
  if (!val) return new Date().toISOString();
  if (typeof val === "string") return val;
  if (typeof val?.toDate === "function") return val.toDate().toISOString();
  if (typeof val?.seconds === "number") return new Date(val.seconds * 1000).toISOString();
  return new Date().toISOString();
};

const buildContractSummaryForPublic = (
  instData: InstallmentData,
  installmentId: string,
  rawPayments: PaymentRecord[]
): PublicStatementContractItem => {
  const sortedPayments = [...rawPayments].sort((a, b) => {
    const dateA = a.paidAt ? new Date(normalizePaidAtIso(a.paidAt)).getTime() : 0;
    const dateB = b.paidAt ? new Date(normalizePaidAtIso(b.paidAt)).getTime() : 0;
    return dateB - dateA;
  });

  const nonPenaltyChronological = [...rawPayments]
    .filter((p) => !p.isPenalty)
    .sort((a, b) => {
      const dateA = a.paidAt ? new Date(normalizePaidAtIso(a.paidAt)).getTime() : 0;
      const dateB = b.paidAt ? new Date(normalizePaidAtIso(b.paidAt)).getTime() : 0;
      return dateA - dateB;
    });

  const totalPaid = nonPenaltyChronological.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );

  const remainingDue = Math.max(0, Number(instData.totalDue || 0));
  const totalContractAmount = totalPaid + remainingDue;
  const paidMonths = instData.paidMonths || [];
  const totalMonths = Math.max(1, Number(instData.months) || 1);
  const baseInstallment = Math.round(Number(instData.monthlyInstallment) || 0);

  const schedule: PublicScheduleItem[] = [];
  const usedPaymentIds = new Set<string>();
  let accumulated = 0;

  if (instData.startDate) {
    const [sYear, sMonth, sDay] = instData.startDate.split("-").map(Number);

    for (let m = 0; m < totalMonths; m++) {
      let dueDateOnly: Date;
      if (instData.paymentPeriod === "daily") {
        dueDateOnly = new Date(sYear, sMonth - 1, sDay + m);
      } else if (instData.paymentPeriod === "weekly") {
        dueDateOnly = new Date(sYear, sMonth - 1, sDay + m * 7);
      } else {
        const totalM = sMonth - 1 + m;
        const tYear = sYear + Math.floor(totalM / 12);
        const tMonth = ((totalM % 12) + 12) % 12;
        const maxDay = new Date(tYear, tMonth + 1, 0).getDate();
        dueDateOnly = new Date(tYear, tMonth, Math.min(sDay || 1, maxDay));
      }

      const y = dueDateOnly.getFullYear();
      const monthStr = String(dueDateOnly.getMonth() + 1).padStart(2, "0");
      const dayStr = String(dueDateOnly.getDate()).padStart(2, "0");
      const formattedFullDate = `${y}-${monthStr}-${dayStr}`;
      const formattedYearMonth = `${y}-${monthStr}`;

      const matched =
        nonPenaltyChronological.find((p, idx) => {
          const key = p.id || `p-${idx}`;
          if (usedPaymentIds.has(key)) return false;
          return p.targetMonth === formattedFullDate || p.targetMonth === formattedYearMonth;
        }) ||
        (instData.paymentPeriod !== "daily" && instData.paymentPeriod !== "weekly"
          ? nonPenaltyChronological.find((p, idx) => {
              const key = p.id || `p-${idx}`;
              if (usedPaymentIds.has(key)) return false;
              return Boolean(p.targetMonth && p.targetMonth.startsWith(formattedYearMonth));
            })
          : undefined) ||
        nonPenaltyChronological.find((p, idx) => {
          const key = p.id || `p-${idx}`;
          if (usedPaymentIds.has(key)) return false;
          return !p.targetMonth;
        });

      if (matched) {
        usedPaymentIds.add(matched.id || `p-${nonPenaltyChronological.indexOf(matched)}`);
      }

      const isPaid =
        Boolean(matched) ||
        paidMonths.includes(formattedFullDate) ||
        paidMonths.includes(formattedYearMonth);

      const isLast = m === totalMonths - 1;
      let rowAmount = baseInstallment;

      if (matched) {
        rowAmount = Math.round(Number(matched.amount) || baseInstallment);
      } else if (totalContractAmount > 0) {
        const left = Math.max(0, Math.round(totalContractAmount - accumulated));
        if (left <= 0 && !isPaid) continue;
        rowAmount = isLast ? left : Math.min(baseInstallment || left, left);
      }

      accumulated += rowAmount;

      schedule.push({
        index: schedule.length + 1,
        dueDate: formattedFullDate,
        amount: rowAmount,
        isPaid,
        paidDate: matched ? normalizePaidAtIso(matched.paidAt).split("T")[0] : "",
      });
    }
  }

  let computedNextDueDate = instData.nextDueDate || "";
  let computedNextDueAmount =
    remainingDue > 0 ? Math.min(baseInstallment || remainingDue, remainingDue) : 0;

  if (remainingDue <= 0) {
    computedNextDueDate = "";
    computedNextDueAmount = 0;
  } else {
    const firstUnpaid = schedule.find((row) => !row.isPaid);
    if (firstUnpaid) {
      computedNextDueDate = firstUnpaid.dueDate;
      computedNextDueAmount =
        firstUnpaid.amount > 0 ? Math.min(firstUnpaid.amount, remainingDue) : computedNextDueAmount;
    }
  }

  const safePayments: PublicStatementPayment[] = sortedPayments.map((p) => ({
    amount: Number(p.amount || 0),
    paidAt: normalizePaidAtIso(p.paidAt),
    targetMonth: p.targetMonth || "",
    notes: p.notes || "",
    isPenalty: Boolean(p.isPenalty),
    productName: instData.productName || "عقد تقسيط",
  }));

  return {
    installmentId,
    productName: instData.productName || "عقد تقسيط",
    productPrice: Number(instData.productPrice || 0),
    downPayment: Number(instData.downPayment || 0),
    totalContractAmount,
    totalPaid,
    remainingDue,
    monthlyInstallment: baseInstallment,
    nextDueAmount: computedNextDueAmount,
    months: totalMonths,
    paymentPeriod: instData.paymentPeriod || "monthly",
    startDate: instData.startDate || "",
    nextDueDate: computedNextDueDate,
    paidMonths,
    schedule,
    payments: safePayments,
  };
};

/**
 * مزامنة كشف الحساب الشامل لكل أقساط العميل مع مستند public_statements/{customerToken}
 */
export const syncCustomerPublicStatement = async (
  userId: string,
  phoneNumber: string,
  customerName?: string,
  forceCreateToken: boolean = false,
  preloadedCompanySettings?: CompanySettings | null
): Promise<string | null> => {
  try {
    if (!userId) return null;
    const cleanPhone = (phoneNumber || "").trim();
    const cleanName = (customerName || "").trim();
    if (!cleanPhone && !cleanName) return null;

    // جلب عقود هذا العميل فقط بدل تحميل كل عقود النظام
    const instQuery = cleanPhone
      ? query(
          collection(db, "installments"),
          where("userId", "==", userId),
          where("phoneNumber", "==", cleanPhone)
        )
      : query(
          collection(db, "installments"),
          where("userId", "==", userId),
          where("customerName", "==", cleanName)
        );

    const customerInstSnap = await getDocs(instQuery);

    const customerInstallments: InstallmentData[] = [];
    customerInstSnap.forEach((docSnap) => {
      customerInstallments.push({ id: docSnap.id, ...docSnap.data() } as InstallmentData);
    });

    if (customerInstallments.length === 0) return null;

    let customerToken =
      customerInstallments.find((i) => i.customerPublicToken)?.customerPublicToken || "";

    if (!customerToken && !forceCreateToken) {
      return null;
    }

    if (!customerToken) {
      customerToken = generatePublicToken();
    }

    // ترتيب العقود زمنياً حسب تاريخ البدء
    customerInstallments.sort((a, b) => {
      const tA = a.startDate ? new Date(a.startDate).getTime() : 0;
      const tB = b.startDate ? new Date(b.startDate).getTime() : 0;
      return tA - tB;
    });

    // جلب دفعات عقود هذا العميل فقط بالتوازي بدل تحميل كل دفعات النظام
    const [companySettings, paymentSnaps] = await Promise.all([
      preloadedCompanySettings !== undefined
        ? Promise.resolve(preloadedCompanySettings)
        : getCompanySettings(userId),
      Promise.all(
        customerInstallments
          .filter((inst) => Boolean(inst.id))
          .map((inst) =>
            getDocs(
              query(
                collection(db, "payments"),
                where("userId", "==", userId),
                where("installmentId", "==", inst.id!)
              )
            )
          )
      ),
    ]);

    const paymentsByInstId = new Map<string, PaymentRecord[]>();
    paymentSnaps.forEach((snap) => {
      snap.forEach((docSnap) => {
        const p = { id: docSnap.id, ...docSnap.data() } as PaymentRecord;
        const list = paymentsByInstId.get(p.installmentId) || [];
        list.push(p);
        paymentsByInstId.set(p.installmentId, list);
      });
    });

    const contracts: PublicStatementContractItem[] = customerInstallments.map((inst) => {
      const instPayments = paymentsByInstId.get(inst.id!) || [];
      return buildContractSummaryForPublic(inst, inst.id!, instPayments);
    });

    const totalProductPrice = contracts.reduce((s, c) => s + c.productPrice, 0);
    const totalDownPayment = contracts.reduce((s, c) => s + c.downPayment, 0);
    const totalContractAmount = contracts.reduce((s, c) => s + c.totalContractAmount, 0);
    const totalPaid = contracts.reduce((s, c) => s + c.totalPaid, 0);
    const remainingDue = contracts.reduce((s, c) => s + c.remainingDue, 0);
    const totalNextDueInstallment = contracts.reduce((s, c) => s + c.nextDueAmount, 0);

    const activeDates = contracts
      .filter((c) => c.remainingDue > 0 && c.nextDueDate)
      .map((c) => c.nextDueDate)
      .sort();
    const earliestNextDueDate = activeDates[0] || "";

    const mergedPayments: PublicStatementPayment[] = contracts
      .flatMap((c) => c.payments)
      .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());

    const primaryContract = contracts.find((c) => c.remainingDue > 0) || contracts[0];
    const resolvedName =
      customerInstallments[customerInstallments.length - 1]?.customerName ||
      cleanName ||
      "عميل";

    const publicPayload: PublicStatementData = {
      ownerUid: userId,
      token: customerToken,
      statementType: "customer",
      installmentId: primaryContract?.installmentId || "",
      companyName: companySettings?.companyName || "أقساطك",
      companyPhone: companySettings?.phone || "",
      companyAddress: companySettings?.address || "",
      companyLogoUrl: companySettings?.logoUrl || "",
      customerName: resolvedName,
      productName:
        contracts.length > 1
          ? `ملف العميل (${contracts.length} أقساط)`
          : primaryContract?.productName || "عقد تقسيط",
      productPrice: totalProductPrice,
      downPayment: totalDownPayment,
      totalContractAmount,
      totalPaid,
      remainingDue,
      monthlyInstallment: totalNextDueInstallment,
      totalNextDueInstallment,
      months: primaryContract?.months || 1,
      paymentPeriod: primaryContract?.paymentPeriod || "monthly",
      startDate: primaryContract?.startDate || "",
      nextDueDate: earliestNextDueDate,
      paidMonths: [],
      payments: mergedPayments,
      contracts,
      updatedAt: new Date().toISOString(),
    };

    // حفظ الكشف وربط الرمز بجميع عقود العميل في Batch واحد
    const batch = writeBatch(db);
    batch.set(doc(db, "public_statements", customerToken), publicPayload);

    customerInstallments.forEach((inst) => {
      if (inst.id && inst.customerPublicToken !== customerToken) {
        batch.update(doc(db, "installments", inst.id), {
          customerPublicToken: customerToken,
        });
      }
    });

    await batch.commit();

    return customerToken;
  } catch (error) {
    console.warn("تعذر مزامنة كشف الحساب الشامل للعميل:", error);
    return null;
  }
};

/**
 * مزامنة بيانات العقد الفردي الآمنة مع مستند public_statements/{token}
 */
export const syncPublicStatement = async (
  installmentId: string,
  skipCustomerSync: boolean = false
): Promise<string | null> => {
  try {
    const instRef = doc(db, "installments", installmentId);
    const instSnap = await getDoc(instRef);
    if (!instSnap.exists()) return null;

    const instData = instSnap.data() as InstallmentData;
    const ownerUid = instData.userId || "";
    if (!ownerUid) return null;

    const hadToken = Boolean(instData.publicToken);
    const token = instData.publicToken || generatePublicToken();

    const [companySettings, paymentsSnap] = await Promise.all([
      getCompanySettings(ownerUid),
      getDocs(
        query(
          collection(db, "payments"),
          where("userId", "==", ownerUid),
          where("installmentId", "==", installmentId)
        )
      ),
    ]);

    const rawPayments: PaymentRecord[] = [];
    paymentsSnap.forEach((docSnap) => {
      rawPayments.push({ id: docSnap.id, ...docSnap.data() } as PaymentRecord);
    });

    const contractSummary = buildContractSummaryForPublic(
      instData,
      installmentId,
      rawPayments
    );

    const publicPayload: PublicStatementData = {
      ownerUid,
      token,
      statementType: "single",
      installmentId,
      companyName: companySettings?.companyName || "أقساطك",
      companyPhone: companySettings?.phone || "",
      companyAddress: companySettings?.address || "",
      companyLogoUrl: companySettings?.logoUrl || "",
      customerName: instData.customerName || "",
      productName: contractSummary.productName,
      productPrice: contractSummary.productPrice,
      downPayment: contractSummary.downPayment,
      totalContractAmount: contractSummary.totalContractAmount,
      totalPaid: contractSummary.totalPaid,
      remainingDue: contractSummary.remainingDue,
      monthlyInstallment: contractSummary.monthlyInstallment,
      totalNextDueInstallment: contractSummary.nextDueAmount,
      months: contractSummary.months,
      paymentPeriod: contractSummary.paymentPeriod,
      startDate: contractSummary.startDate,
      nextDueDate: contractSummary.nextDueDate,
      paidMonths: contractSummary.paidMonths,
      schedule: contractSummary.schedule,
      payments: contractSummary.payments,
      updatedAt: new Date().toISOString(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, "public_statements", token), publicPayload);
    if (!hadToken) {
      batch.update(instRef, { publicToken: token });
    }
    await batch.commit();

    // تحديث كشف الحساب الشامل تلقائياً إذا كان مفعّلاً مسبقاً لهذا العميل (مع تمرير إعدادات الشركة الجاهزة)
    if (!skipCustomerSync && ownerUid && (instData.phoneNumber || instData.customerName)) {
      await syncCustomerPublicStatement(
        ownerUid,
        instData.phoneNumber,
        instData.customerName,
        false,
        companySettings
      );
    }

    return token;
  } catch (error) {
    console.warn("تعذر مزامنة كشف الحساب العام:", error);
    return null;
  }
};

/**
 * ضمان وجود رمز QR لعقد محدد وإرجاع الرمز
 */
export const ensureContractPublicToken = async (installmentId: string): Promise<string | null> => {
  return await syncPublicStatement(installmentId);
};

/**
 * ضمان وجود رمز QR شامل لكل أقساط العميل وإرجاع الرمز
 */
export const ensureCustomerPublicToken = async (
  userId: string,
  phoneNumber: string,
  customerName?: string
): Promise<string | null> => {
  return await syncCustomerPublicStatement(userId, phoneNumber, customerName, true);
};

/**
 * جلب كشف حساب العميل العام بواسطة الرمز (بدون تسجيل دخول)
 */
export const getPublicStatementByToken = async (token: string): Promise<PublicStatementData | null> => {
  const cleanToken = (token || "").trim();
  if (!cleanToken || cleanToken.length < 10 || cleanToken.includes("/")) return null;
  try {
    const docRef = doc(db, "public_statements", cleanToken);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return docSnap.data() as PublicStatementData;
    }
    return null;
  } catch (error) {
    console.error("خطأ في جلب كشف الحساب:", error);
    return null;
  }
};

// ==========================================
// ====== ☁️ دالة الرفع السلس والتلقائي لـ Google Drive ======
// ==========================================

export const triggerSilentDriveBackup = async (_ownerUid: string) => {
  if (typeof window !== "undefined") {
    localStorage.removeItem("google_drive_access_token");
    localStorage.removeItem("last_auto_drive_backup_date");
  }
};

// ==========================================
// ====== 📸 0. تحويل وضغط الصور مجاناً (Base64) ======
// ==========================================

export const compressAndConvertToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const MAX_WIDTH = 800;

        let width = img.width;
        let height = img.height;

        if (width > MAX_WIDTH) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0, width, height);

        const compressedBase64 = canvas.toDataURL("image/jpeg", 0.6);
        resolve(compressedBase64);
      };
      img.onerror = (error) => reject(error);
    };
    reader.onerror = (error) => reject(error);
  });
};

export const updateContractDocuments = async (
  installmentId: string,
  updatedDocuments: {
    idCardUrl?: string;
    contractUrl?: string;
    personalPhotoUrl?: string;
  }
) => {
  try {
    const instRef = doc(db, "installments", installmentId);
    await updateDoc(instRef, {
      documents: updatedDocuments,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    console.error("خطأ في تحديث صور المستندات:", error);
    throw error;
  }
};

// ==========================================
// ====== 🚦 1. نظام التقييم والحظر الآلي (V14 Engine) ======
// ==========================================

export const calculateCustomerRisk = (
  installments: InstallmentData[],
  payments: PaymentRecord[],
  isManualBlacklisted: boolean = false,
  _blacklistReason?: string
): CustomerRiskStatus => {
  if (isManualBlacklisted || installments.some((i) => i.isBlacklisted)) {
    return {
      level: "danger",
      label: "🔴 محظور (القائمة السوداء)",
      color: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20 font-bold",
      isBlacklisted: true,
      maxDaysOverdue: 999,
    };
  }

  // فهرسة الدفعات مرة واحدة O(M) بدل الفلترة المتكررة داخل كل عقد O(N*M)
  const paidByInstId = new Map<string, number>();
  for (let i = 0; i < payments.length; i++) {
    const p = payments[i];
    if (!p.installmentId) continue;
    paidByInstId.set(
      p.installmentId,
      (paidByInstId.get(p.installmentId) || 0) + Number(p.amount || 0)
    );
  }

  const now = new Date();
  let maxDaysOverdue = 0;

  installments.forEach((inst) => {
    const paidSum = inst.id ? paidByInstId.get(inst.id) || 0 : 0;
    const remaining = Number(inst.totalDue || 0) - paidSum;

    if (remaining > 0 && inst.nextDueDate) {
      const dueDate = new Date(inst.nextDueDate);
      if (now > dueDate) {
        const diffDays = Math.floor((now.getTime() - dueDate.getTime()) / (1000 * 3600 * 24));
        if (diffDays > maxDaysOverdue) maxDaysOverdue = diffDays;
      }
    }
  });

  if (maxDaysOverdue > 30) {
    return {
      level: "danger",
      label: `🔴 عميل خطر (متأخر ${maxDaysOverdue} يوم)`,
      color: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20 font-bold",
      isBlacklisted: false,
      maxDaysOverdue,
    };
  } else if (maxDaysOverdue > 5) {
    return {
      level: "warning",
      label: `🟡 عميل متلكئ (متأخر ${maxDaysOverdue} أيام)`,
      color: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 font-bold",
      isBlacklisted: false,
      maxDaysOverdue,
    };
  }

  return {
    level: "excellent",
    label: "🟢 عميل ممتاز (التزام تام)",
    color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 font-bold",
    isBlacklisted: false,
    maxDaysOverdue: 0,
  };
};

export const toggleCustomerBlacklist = async (
  userId: string,
  phoneNumber: string,
  isBlacklisted: boolean,
  reason?: string
) => {
  try {
    const installments = await getInstallmentsByPhone(userId, phoneNumber);
    const batch = writeBatch(db);
    installments.forEach((inst) => {
      if (!inst.id) return;
      batch.update(doc(db, "installments", inst.id), {
        isBlacklisted,
        blacklistReason: reason || "",
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    triggerSilentDriveBackup(userId);
    return true;
  } catch (error) {
    console.error("خطأ في تحديث القائمة السوداء:", error);
    throw error;
  }
};

export const checkCustomerBlacklistStatus = async (userId: string, phoneNumber: string) => {
  try {
    const installments = await getInstallmentsByPhone(userId, phoneNumber);
    const isBlacklisted = installments.some((i) => i.isBlacklisted);
    const blacklistReason = installments.find((i) => i.isBlacklisted)?.blacklistReason || "";

    return {
      isBlacklisted,
      blacklistReason,
      previousContractsCount: installments.length,
    };
  } catch (error) {
    console.error("خطأ في فحص القائمة السوداء للعميل:", error);
    return { isBlacklisted: false, blacklistReason: "", previousContractsCount: 0 };
  }
};

// ==========================================
// ====== 2. إدارة الأقساط والعملاء ======
// ==========================================

export const addInstallmentRecord = async (
  data: Omit<InstallmentData, "id" | "createdAt">,
  options?: { inventoryItemId?: string }
) => {
  try {
    const publicToken = data.publicToken || generatePublicToken();
    const instRef = doc(collection(db, "installments"));

    const batch = writeBatch(db);
    batch.set(instRef, {
      ...data,
      publicToken,
      paidMonths: [],
      isBlacklisted: data.isBlacklisted || false,
      createdAt: serverTimestamp(),
    });

    // دمج ربط مادة المخزن بنفس الطلب الذري إن وُجدت
    if (options?.inventoryItemId) {
      const itemRef = doc(db, "inventory", options.inventoryItemId);
      batch.update(itemRef, {
        status: "sold",
        soldToClientId: instRef.id,
        soldToClientName: data.customerName,
        contractId: instRef.id,
        soldAt: new Date().toISOString().split("T")[0],
      });
    }

    await batch.commit();

    // مزامنة كشف الحساب العام بالخلفية بدون تعطيل الواجهة
    syncPublicStatementInBackground(instRef.id);
    triggerSilentDriveBackup(data.userId);
    return { success: true, id: instRef.id, publicToken };
  } catch (error) {
    console.error("خطأ في حفظ القسط:", error);
    return { success: false, id: null, error };
  }
};

export const getUserInstallments = async (userId: string) => {
  try {
    const q = query(collection(db, "installments"), where("userId", "==", userId));
    const querySnapshot = await fetchWithCacheFirst(q);
    const installments: InstallmentData[] = [];

    querySnapshot.forEach((docSnap: any) => {
      installments.push({
        id: docSnap.id,
        ...docSnap.data(),
      } as InstallmentData);
    });

    return installments;
  } catch (error) {
    console.error("خطأ في جلب بيانات الأقساط:", error);
    return [];
  }
};

export const getInstallmentById = async (id: string) => {
  try {
    const docRef = doc(db, "installments", id);
    const docSnap = await getDocCacheFirst(docRef);
    if (docSnap.exists()) {
      const rawData = (docSnap.data() ?? {}) as Record<string, unknown>;
      return { id: docSnap.id, ...rawData } as InstallmentData;
    }
    return null;
  } catch (error) {
    console.error("خطأ في جلب تفاصيل القسط:", error);
    throw error;
  }
};

export const updateInstallment = async (
  installmentId: string,
  updatedData: Partial<InstallmentData>,
  options?: { skipSync?: boolean }
) => {
  try {
    const docRef = doc(db, "installments", installmentId);
    await updateDoc(docRef, {
      ...updatedData,
      updatedAt: serverTimestamp(),
    });

    if (!options?.skipSync) {
      syncPublicStatementInBackground(installmentId);
    }
    if (updatedData.userId) triggerSilentDriveBackup(updatedData.userId);
    return true;
  } catch (error) {
    console.error("خطأ في تحديث بيانات العميل/القسط:", error);
    throw error;
  }
};

export const deleteInstallment = async (installmentId: string) => {
  try {
    const currentUid = auth.currentUser?.uid;
    if (!currentUid) {
      throw new Error("يجب تسجيل الدخول أولاً");
    }

    const docRef = doc(db, "installments", installmentId);
    const invQuery = query(
      collection(db, "inventory"),
      where("ownerUid", "==", currentUid),
      where("contractId", "==", installmentId)
    );

    // 1. جلب المواد المرتبطة وبيانات القسط بالتوازي
    const [querySnapshot, docSnap] = await Promise.all([
      getDocs(invQuery),
      getDocCacheFirst(docRef),
    ]);

    const prevData = docSnap.exists() ? (docSnap.data() as InstallmentData) : null;
    const userId = prevData?.userId || currentUid;
    const publicToken = prevData?.publicToken || null;
    const customerPublicToken = prevData?.customerPublicToken || null;

    // 2. تجهيز عمليات تنظيف الكشوفات العامة قبل حذف القسط (متوافقة مع قواعد الكشوفات القديمة وآمنة مع .catch)
    const cleanupTasks: Promise<any>[] = [];
    if (publicToken) {
      cleanupTasks.push(deleteDoc(doc(db, "public_statements", publicToken)).catch(() => {}));
    }

    let hasOtherCustomerContracts = false;
    if (customerPublicToken) {
      const cleanPhone = (prevData?.phoneNumber || "").trim();
      const cleanName = (prevData?.customerName || "").trim();

      if (cleanPhone || cleanName) {
        const custQuery = cleanPhone
          ? query(
              collection(db, "installments"),
              where("userId", "==", currentUid),
              where("phoneNumber", "==", cleanPhone)
            )
          : query(
              collection(db, "installments"),
              where("userId", "==", currentUid),
              where("customerName", "==", cleanName)
            );
        const custInstSnap = await getDocs(custQuery);

        let firstOtherContractId = "";
        custInstSnap.forEach((snap) => {
          if (snap.id !== installmentId && !firstOtherContractId) {
            firstOtherContractId = snap.id;
          }
        });

        hasOtherCustomerContracts = Boolean(firstOtherContractId);

        if (!hasOtherCustomerContracts) {
          cleanupTasks.push(
            deleteDoc(doc(db, "public_statements", customerPublicToken)).catch(() => {})
          );
        } else {
          cleanupTasks.push(
            updateDoc(doc(db, "public_statements", customerPublicToken), {
              ownerUid: currentUid,
              installmentId: firstOtherContractId,
            }).catch(() => {})
          );
        }
      } else {
        cleanupTasks.push(
          deleteDoc(doc(db, "public_statements", customerPublicToken)).catch(() => {})
        );
      }
    }

    if (cleanupTasks.length > 0) {
      await Promise.all(cleanupTasks);
    }

    // 3. فك ربط مواد المخزن وحذف مستند القسط في Batch واحد
    const batch = writeBatch(db);
    querySnapshot.docs.forEach((invDoc) => {
      batch.update(doc(db, "inventory", invDoc.id), {
        status: "available",
        soldToClientId: "",
        soldToClientName: "",
        contractId: "",
        soldAt: "",
      });
    });
    batch.delete(docRef);
    await batch.commit();

    // 4. إعادة مزامنة الكشف الشامل بالخلفية إذا بقيت للعميل عقود أخرى
    if (hasOtherCustomerContracts && customerPublicToken) {
      void syncCustomerPublicStatement(
        userId,
        prevData?.phoneNumber || "",
        prevData?.customerName || "",
        false
      ).catch((err) => console.warn("تعذر مزامنة الكشف الشامل بعد الحذف:", err));
    }

    triggerSilentDriveBackup(userId);
    return true;
  } catch (error) {
    console.error("خطأ في حذف القسط وإرجاع المادة للمخزن:", error);
    throw error;
  }
};

export const getInstallmentsByPhone = async (userId: string, phoneNumber: string) => {
  try {
    const q = query(
      collection(db, "installments"),
      where("userId", "==", userId),
      where("phoneNumber", "==", phoneNumber)
    );
    const querySnapshot = await fetchWithCacheFirst(q);
    const list: InstallmentData[] = [];
    querySnapshot.forEach((docSnap: any) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as InstallmentData);
    });
    return list;
  } catch (error) {
    console.error("خطأ في جلب أقساط العميل:", error);
    return [];
  }
};

// ==========================================
// ====== 3. سجل المقبوضات والدفعات ======
// ==========================================

export const addPaymentRecord = async (
  data: Omit<PaymentRecord, "id">,
  options?: { currentTotalDue?: number; skipSync?: boolean }
) => {
  try {
    const paymentPayload: any = {
      ...data,
      paidAt: data.paidAt || new Date().toISOString(),
      createdAt: serverTimestamp(),
    };

    if (paymentPayload.targetMonth === undefined) delete paymentPayload.targetMonth;
    if (paymentPayload.notes === undefined) delete paymentPayload.notes;

    const batch = writeBatch(db);
    const paymentRef = doc(collection(db, "payments"));
    batch.set(paymentRef, paymentPayload);

    if (data.installmentId && data.amount) {
      const instRef = doc(db, "installments", data.installmentId);
      let currentTotalDue = options?.currentTotalDue;

      if (currentTotalDue === undefined) {
        const instSnap = await getDocCacheFirst(instRef);
        if (instSnap.exists()) {
          const instData = (instSnap.data() ?? {}) as { totalDue?: number };
          currentTotalDue = Number(instData.totalDue || 0);
        }
      }

      const instUpdate: Record<string, any> =
        currentTotalDue !== undefined && data.amount >= currentTotalDue
          ? { totalDue: 0 }
          : { totalDue: increment(-data.amount) };

      if (data.targetMonth) {
        instUpdate.paidMonths = arrayUnion(data.targetMonth);
      }

      batch.update(instRef, instUpdate);
    }

    await batch.commit();

    if (data.installmentId && !options?.skipSync) {
      syncPublicStatementInBackground(data.installmentId);
    }

    triggerSilentDriveBackup(data.userId);
    return { success: true, id: paymentRef.id };
  } catch (error) {
    console.error("خطأ في إضافة الدفعة وتحديث القسط:", error);
    return { success: false, error };
  }
};

/**
 * تسديد دفعات متعددة في طلب Batch واحد (للتسديد الجماعي وتسديد الفترات)
 */
export const addBatchPaymentRecords = async (
  records: Omit<PaymentRecord, "id">[],
  options?: { currentTotalDueByInstId?: Record<string, number> }
) => {
  if (!records || records.length === 0) {
    return { success: true, ids: [] as string[], createdPayments: [] as PaymentRecord[] };
  }

  try {
    const createdIds: string[] = [];
    const createdPayments: PaymentRecord[] = [];
    const perInstTotals = new Map<string, { amount: number; months: Set<string> }>();

    const CHUNK_SIZE = 400;
    for (let start = 0; start < records.length; start += CHUNK_SIZE) {
      const chunk = records.slice(start, start + CHUNK_SIZE);
      const batch = writeBatch(db);

      chunk.forEach((data) => {
        const paidAt = data.paidAt || new Date().toISOString();
        const paymentPayload: any = {
          ...data,
          paidAt,
          createdAt: serverTimestamp(),
        };
        if (paymentPayload.targetMonth === undefined) delete paymentPayload.targetMonth;
        if (paymentPayload.notes === undefined) delete paymentPayload.notes;

        const paymentRef = doc(collection(db, "payments"));
        batch.set(paymentRef, paymentPayload);
        createdIds.push(paymentRef.id);
        createdPayments.push({ ...data, id: paymentRef.id, paidAt });

        if (data.installmentId && data.amount) {
          const entry = perInstTotals.get(data.installmentId) || {
            amount: 0,
            months: new Set<string>(),
          };
          entry.amount += Number(data.amount) || 0;
          if (data.targetMonth) entry.months.add(data.targetMonth);
          perInstTotals.set(data.installmentId, entry);
        }
      });

      if (start + CHUNK_SIZE >= records.length) {
        for (const [instId, summary] of perInstTotals.entries()) {
          const instRef = doc(db, "installments", instId);
          let currentTotalDue = options?.currentTotalDueByInstId?.[instId];

          if (currentTotalDue === undefined) {
            const snap = await getDocCacheFirst(instRef);
            if (snap.exists()) {
              const snapData = (snap.data() ?? {}) as { totalDue?: number };
              currentTotalDue = Number(snapData.totalDue || 0);
            }
          }

          const instUpdate: Record<string, any> =
            currentTotalDue !== undefined && summary.amount >= currentTotalDue
              ? { totalDue: 0 }
              : { totalDue: increment(-summary.amount) };

          if (summary.months.size > 0) {
            instUpdate.paidMonths = arrayUnion(...Array.from(summary.months));
          }

          batch.update(instRef, instUpdate);
        }
      }

      await batch.commit();
    }

    perInstTotals.forEach((_, instId) => {
      syncPublicStatementInBackground(instId);
    });

    const firstUserId = records[0]?.userId;
    if (firstUserId) triggerSilentDriveBackup(firstUserId);

    return { success: true, ids: createdIds, createdPayments };
  } catch (error) {
    console.error("خطأ في التسديد الجماعي للدفعات:", error);
    return { success: false, ids: [] as string[], createdPayments: [] as PaymentRecord[], error };
  }
};

/**
 * جلب دفعات عقود محددة فقط (لتسريع صفحة تفاصيل العميل بدل سحب كل دفعات النظام)
 */
export const getPaymentsByInstallmentIds = async (
  userId: string,
  installmentIds: string[]
): Promise<PaymentRecord[]> => {
  try {
    const uniqueIds = Array.from(new Set(installmentIds.filter(Boolean)));
    if (!userId || uniqueIds.length === 0) return [];

    const snaps = await Promise.all(
      uniqueIds.map((instId) =>
        fetchWithCacheFirst(
          query(
            collection(db, "payments"),
            where("userId", "==", userId),
            where("installmentId", "==", instId)
          )
        )
      )
    );

    const payments: PaymentRecord[] = [];
    snaps.forEach((snap: any) => {
      snap.forEach((docSnap: any) => {
        payments.push({ id: docSnap.id, ...docSnap.data() } as PaymentRecord);
      });
    });

    return payments;
  } catch (error) {
    console.error("خطأ في جلب دفعات العميل:", error);
    return [];
  }
};

export const recordPayment = async (installmentId: string, userId: string, amount: number) => {
  return addPaymentRecord({
    installmentId,
    userId,
    amount,
  });
};

export const getUserPayments = async (userId: string) => {
  try {
    const q = query(collection(db, "payments"), where("userId", "==", userId));
    const querySnapshot = await fetchWithCacheFirst(q);
    const payments: PaymentRecord[] = [];
    querySnapshot.forEach((docSnap: any) => {
      payments.push({ id: docSnap.id, ...docSnap.data() } as PaymentRecord);
    });
    return payments;
  } catch (error) {
    console.error("خطأ في جلب السجلات:", error);
    return [];
  }
};

export const updatePaymentRecord = async (
  paymentId: string,
  installmentId: string,
  oldAmount: number,
  newAmount: number,
  updatedData: Partial<PaymentRecord>
) => {
  try {
    const cleanData = { ...updatedData };
    if (cleanData.targetMonth === undefined) delete cleanData.targetMonth;
    if (cleanData.notes === undefined) delete cleanData.notes;

    const batch = writeBatch(db);
    const paymentRef = doc(db, "payments", paymentId);
    batch.update(paymentRef, {
      ...cleanData,
      updatedAt: serverTimestamp(),
    });

    if (oldAmount !== newAmount && installmentId) {
      const instRef = doc(db, "installments", installmentId);
      const diff = oldAmount - newAmount;
      if (diff < 0) {
        const instSnap = await getDocCacheFirst(instRef);
        const instData = (instSnap.data() ?? {}) as { totalDue?: number };
        const currentTotalDue = instSnap.exists() ? Number(instData.totalDue || 0) : 0;
        const newTotalDue = Math.max(0, currentTotalDue + diff);
        batch.update(instRef, { totalDue: newTotalDue });
      } else {
        batch.update(instRef, { totalDue: increment(diff) });
      }
    }

    await batch.commit();

    if (installmentId) {
      syncPublicStatementInBackground(installmentId);
    }

    if (updatedData.userId) triggerSilentDriveBackup(updatedData.userId);
    return true;
  } catch (error) {
    console.error("خطأ في تعديل الدفعة:", error);
    throw error;
  }
};

export const deletePaymentRecord = async (
  paymentId: string,
  installmentId: string,
  amount: number
) => {
  try {
    const paymentRef = doc(db, "payments", paymentId);
    const paymentSnap = await getDocCacheFirst(paymentRef);
    let targetMonthToRemove = "";
    let isPenaltyRecord = false;
    let userId = "";

    if (paymentSnap.exists()) {
      const data = (paymentSnap.data() ?? {}) as {
        targetMonth?: string;
        isPenalty?: boolean;
        userId?: string;
      };
      targetMonthToRemove = data.targetMonth || "";
      isPenaltyRecord = Boolean(data.isPenalty);
      userId = data.userId || "";
    }

    const batch = writeBatch(db);
    batch.delete(paymentRef);

    if (installmentId) {
      const instRef = doc(db, "installments", installmentId);
      const instUpdate: Record<string, any> = {};

      if (isPenaltyRecord) {
        const instSnap = await getDocCacheFirst(instRef);
        const instData = (instSnap.data() ?? {}) as { totalDue?: number };
        const currentTotalDue = instSnap.exists() ? Number(instData.totalDue || 0) : 0;
        instUpdate.totalDue = Math.max(0, currentTotalDue - amount);
      } else {
        instUpdate.totalDue = increment(amount);
      }

      if (targetMonthToRemove) {
        instUpdate.paidMonths = arrayRemove(targetMonthToRemove);
      }

      batch.update(instRef, instUpdate);
    }

    await batch.commit();

    if (installmentId) {
      syncPublicStatementInBackground(installmentId);
    }

    if (userId) triggerSilentDriveBackup(userId);
    return true;
  } catch (error) {
    console.error("خطأ في حذف الدفعة/الغرامة:", error);
    throw error;
  }
};

/**
 * حذف جماعي للدفعات في Batch واحد
 */
export const deleteBatchPaymentRecords = async (paymentsToDelete: PaymentRecord[]) => {
  const validPayments = paymentsToDelete.filter((p) => Boolean(p.id));
  if (validPayments.length === 0) return true;

  try {
    const perInst = new Map<
      string,
      { delta: number; monthsToRemove: Set<string>; userId: string }
    >();

    const CHUNK_SIZE = 400;
    for (let start = 0; start < validPayments.length; start += CHUNK_SIZE) {
      const chunk = validPayments.slice(start, start + CHUNK_SIZE);
      const batch = writeBatch(db);

      chunk.forEach((p) => {
        batch.delete(doc(db, "payments", p.id!));
        if (p.installmentId) {
          const entry = perInst.get(p.installmentId) || {
            delta: 0,
            monthsToRemove: new Set<string>(),
            userId: p.userId || "",
          };
          entry.delta += p.isPenalty ? -(Number(p.amount) || 0) : Number(p.amount) || 0;
          if (p.targetMonth) entry.monthsToRemove.add(p.targetMonth);
          perInst.set(p.installmentId, entry);
        }
      });

      if (start + CHUNK_SIZE >= validPayments.length) {
        for (const [instId, summary] of perInst.entries()) {
          const instRef = doc(db, "installments", instId);
          const instUpdate: Record<string, any> = {};

          if (summary.delta < 0) {
            const snap = await getDocCacheFirst(instRef);
            const snapData = (snap.data() ?? {}) as { totalDue?: number };
            const cur = snap.exists() ? Number(snapData.totalDue || 0) : 0;
            instUpdate.totalDue = Math.max(0, cur + summary.delta);
          } else if (summary.delta > 0) {
            instUpdate.totalDue = increment(summary.delta);
          }

          if (summary.monthsToRemove.size > 0) {
            instUpdate.paidMonths = arrayRemove(...Array.from(summary.monthsToRemove));
          }

          if (Object.keys(instUpdate).length > 0) {
            batch.update(instRef, instUpdate);
          }
        }
      }

      await batch.commit();
    }

    perInst.forEach((_, instId) => {
      syncPublicStatementInBackground(instId);
    });

    const firstUserId = validPayments[0]?.userId;
    if (firstUserId) triggerSilentDriveBackup(firstUserId);
    return true;
  } catch (error) {
    console.error("خطأ في الحذف الجماعي للدفعات:", error);
    throw error;
  }
};

export const addPenaltyRecord = async (
  installmentId: string,
  userId: string,
  amount: number,
  notes: string
) => {
  try {
    const batch = writeBatch(db);
    const paymentRef = doc(collection(db, "payments"));
    batch.set(paymentRef, {
      installmentId,
      userId,
      amount,
      notes,
      isPenalty: true,
      paidAt: new Date().toISOString(),
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, "installments", installmentId), {
      totalDue: increment(amount),
    });

    await batch.commit();

    syncPublicStatementInBackground(installmentId);
    triggerSilentDriveBackup(userId);
    return { success: true, id: paymentRef.id };
  } catch (error) {
    console.error("خطأ في تسجيل الغرامة:", error);
    throw error;
  }
};

// ==========================================
// ====== 4. قسم الديون الحرة ======
// ==========================================

export const addDebt = async (debtData: Omit<DebtData, "id" | "createdAt">) => {
  try {
    const docRef = await addDoc(collection(db, "debts"), {
      ...debtData,
      createdAt: serverTimestamp(),
    });

    triggerSilentDriveBackup(debtData.userId);
    return docRef.id;
  } catch (error) {
    console.error("خطأ في إضافة الدين:", error);
    throw error;
  }
};

export const getUserDebts = async (userId: string) => {
  try {
    const q = query(
      collection(db, "debts"),
      where("userId", "==", userId),
      orderBy("createdAt", "desc")
    );
    const querySnapshot = await fetchWithCacheFirst(q);
    return querySnapshot.docs.map((docSnap: any) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as DebtData[];
  } catch (error) {
    console.error("خطأ في جلب الديون:", error);
    return [];
  }
};

export const toggleDebtStatus = async (debtId: string, currentStatus: boolean) => {
  try {
    const debtRef = doc(db, "debts", debtId);
    await updateDoc(debtRef, {
      isPaid: !currentStatus,
    });

    const userId = auth.currentUser?.uid || "";
    if (userId) {
      triggerSilentDriveBackup(userId);
    }
    return true;
  } catch (error) {
    console.error("خطأ في تحديث حالة الدين:", error);
    throw error;
  }
};

export const deleteDebt = async (debtId: string) => {
  try {
    const debtRef = doc(db, "debts", debtId);
    await deleteDoc(debtRef);

    const userId = auth.currentUser?.uid || "";
    if (userId) triggerSilentDriveBackup(userId);
    return true;
  } catch (error) {
    console.error("خطأ في حذف الدين:", error);
    throw error;
  }
};

// ==========================================
// ====== 5. قسم المخزن والمنتجات ======
// ==========================================

export const addInventoryItem = async (item: Omit<InventoryItem, "id">) => {
  const user = auth.currentUser;
  if (!user) throw new Error("غير مصرح - لم يتم تسجيل الدخول");

  const docRef = await addDoc(collection(db, "inventory"), {
    ...item,
    ownerUid: user.uid,
    status: "available",
    createdAt: serverTimestamp(),
  });

  triggerSilentDriveBackup(user.uid);
  return docRef.id;
};

export const updateInventoryItem = async (itemId: string, updatedData: Partial<InventoryItem>) => {
  try {
    const itemRef = doc(db, "inventory", itemId);
    await updateDoc(itemRef, {
      ...updatedData,
      updatedAt: serverTimestamp(),
    });

    const user = auth.currentUser;
    if (user) triggerSilentDriveBackup(user.uid);
    return true;
  } catch (error) {
    console.error("خطأ في تعديل المنتج:", error);
    throw error;
  }
};

export const deleteInventoryItem = async (itemId: string) => {
  try {
    const itemRef = doc(db, "inventory", itemId);
    await deleteDoc(itemRef);

    const user = auth.currentUser;
    if (user) triggerSilentDriveBackup(user.uid);
    return true;
  } catch (error) {
    console.error("خطأ في حذف المنتج:", error);
    throw error;
  }
};

export const getAvailableInventory = async (): Promise<InventoryItem[]> => {
  const user = auth.currentUser;
  if (!user) return [];

  const q = query(
    collection(db, "inventory"),
    where("ownerUid", "==", user.uid),
    where("status", "==", "available")
  );
  const snapshot = await fetchWithCacheFirst(q);
  return snapshot.docs.map((docSnap: any) => ({ id: docSnap.id, ...docSnap.data() } as InventoryItem));
};

export const getSoldInventory = async (): Promise<InventoryItem[]> => {
  const user = auth.currentUser;
  if (!user) return [];

  const q = query(
    collection(db, "inventory"),
    where("ownerUid", "==", user.uid),
    where("status", "==", "sold")
  );
  const snapshot = await fetchWithCacheFirst(q);
  return snapshot.docs.map((docSnap: any) => ({ id: docSnap.id, ...docSnap.data() } as InventoryItem));
};

export const bindProductToContract = async (
  itemId: string,
  clientId: string,
  clientName: string,
  contractId: string
) => {
  const itemRef = doc(db, "inventory", itemId);
  await updateDoc(itemRef, {
    status: "sold",
    soldToClientId: clientId,
    soldToClientName: clientName,
    contractId: contractId,
    soldAt: new Date().toISOString().split("T")[0],
  });

  const user = auth.currentUser;
  if (user) triggerSilentDriveBackup(user.uid);
};

export const unbindProductFromContract = async (itemId: string) => {
  try {
    const itemRef = doc(db, "inventory", itemId);
    await updateDoc(itemRef, {
      status: "available",
      soldToClientId: "",
      soldToClientName: "",
      contractId: "",
      soldAt: "",
    });

    const user = auth.currentUser;
    if (user) triggerSilentDriveBackup(user.uid);
    return true;
  } catch (error) {
    console.error("خطأ في إلغاء ربط المادة وإرجاعها للمخزن:", error);
    throw error;
  }
};

// ==========================================
// 🏦 6. الخزينة والصندوق (Treasury)
// ==========================================

export interface TreasuryTransaction {
  id?: string;
  userId: string;
  type: "inflow" | "outflow";
  category:
    | "installment_payment"
    | "down_payment"
    | "capital_deposit"
    | "inventory_purchase"
    | "expense"
    | "withdrawal";
  amount: number;
  description: string;
  date: string;
  relatedId?: string;
}

export const addTreasuryTransaction = async (transaction: Omit<TreasuryTransaction, "id">) => {
  try {
    const docRef = await addDoc(collection(db, "treasury_transactions"), {
      ...transaction,
      createdAt: new Date().toISOString(),
    });

    triggerSilentDriveBackup(transaction.userId);
    return docRef.id;
  } catch (error) {
    console.error("خطأ في إضافة حركة الخزينة:", error);
    throw error;
  }
};

export const getUserTreasuryTransactions = async (
  userId: string
): Promise<TreasuryTransaction[]> => {
  try {
    const q = query(
      collection(db, "treasury_transactions"),
      where("userId", "==", userId)
    );
    const querySnapshot = await fetchWithCacheFirst(q);
    const list: TreasuryTransaction[] = [];
    querySnapshot.forEach((docSnap: any) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as TreasuryTransaction);
    });
    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  } catch (error) {
    console.error("خطأ في جلب حركات الخزينة:", error);
    return [];
  }
};

export const deleteTreasuryTransaction = async (id: string) => {
  try {
    const txRef = doc(db, "treasury_transactions", id);
    await deleteDoc(txRef);

    const userId = auth.currentUser?.uid || "";
    if (userId) triggerSilentDriveBackup(userId);
  } catch (error) {
    console.error("خطأ في حذف حركة الخزينة:", error);
    throw error;
  }
};

// ==========================================
// 👥 7. الموظفين والصلاحيات
// ==========================================

export type UserRole = "admin" | "employee";

export interface SystemUser {
  id?: string;
  ownerUid: string;
  name: string;
  email: string;
  username?: string;
  password?: string;
  role: UserRole;
  isApproved?: boolean;
  permissions: {
    canViewDashboard: boolean;
    canManageCustomers: boolean;
    canViewTreasury: boolean;
    canManageStore: boolean;
    canDeleteOrEdit: boolean;
  };
  createdAt: string;
}

export const addSystemUser = async (userObj: Omit<SystemUser, "id">) => {
  try {
    const docRef = await addDoc(collection(db, "system_users"), {
      ...userObj,
      isApproved: userObj.isApproved ?? true,
      createdAt: new Date().toISOString(),
    });
    return docRef.id;
  } catch (error) {
    console.error("خطأ في إضافة الموظف:", error);
    throw error;
  }
};

export const getSystemUsers = async (ownerUid: string): Promise<SystemUser[]> => {
  try {
    const q = query(
      collection(db, "system_users"),
      where("ownerUid", "==", ownerUid)
    );
    const snapshot = await fetchWithCacheFirst(q);
    const list: SystemUser[] = [];
    snapshot.forEach((docSnap: any) => {
      list.push({ id: docSnap.id, ...docSnap.data() } as SystemUser);
    });
    return list;
  } catch (error) {
    console.error("خطأ في جلب قائمة الموظفين:", error);
    return [];
  }
};

export const deleteSystemUser = async (id: string) => {
  try {
    await deleteDoc(doc(db, "system_users", id));
  } catch (error) {
    console.error("خطأ في حذف الموظف:", error);
    throw error;
  }
};

// ==========================================
// ⚙️ 8. إعدادات الطباعة ومعلومات الشركة
// ==========================================

export interface CompanySettings {
  companyName: string;
  phone: string;
  address: string;
  logoUrl?: string;
  notes?: string;
}

export const getCompanySettings = async (
  ownerUid: string,
  forceRefresh: boolean = false
): Promise<CompanySettings | null> => {
  try {
    const cached = companySettingsCache.get(ownerUid);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < COMPANY_SETTINGS_TTL_MS) {
      return cached.data;
    }

    const docRef = doc(db, "users", ownerUid);
    const docSnap = await getDoc(docRef);
    let result: CompanySettings | null = null;
    if (docSnap.exists()) {
      const data = docSnap.data();
      result = {
        companyName: data.companyName || "",
        phone: data.phone || "",
        address: data.address || "",
        logoUrl: data.logoUrl || "",
        notes: data.notes || "",
      };
    }

    companySettingsCache.set(ownerUid, { data: result, fetchedAt: Date.now() });
    return result;
  } catch (error) {
    console.error("خطأ في جلب إعدادات الشركة:", error);
    return null;
  }
};

export const saveCompanySettings = async (ownerUid: string, settings: CompanySettings) => {
  try {
    const docRef = doc(db, "users", ownerUid);
    const payload: CompanySettings = {
      companyName: settings.companyName,
      phone: settings.phone,
      address: settings.address,
      logoUrl: settings.logoUrl || "",
      notes: settings.notes || "",
    };
    await updateDoc(docRef, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    companySettingsCache.set(ownerUid, { data: payload, fetchedAt: Date.now() });
    return true;
  } catch (error) {
    console.error("خطأ في حفظ إعدادات الشركة:", error);
    throw error;
  }
};

export const clearUserTreasuryData = async (ownerUid: string) => {
  try {
    const qTreasury = query(
      collection(db, "treasury_transactions"),
      where("userId", "==", ownerUid)
    );
    const treasurySnap = await getDocs(qTreasury);
    const docs = treasurySnap.docs;

    for (let i = 0; i < docs.length; i += 450) {
      const batch = writeBatch(db);
      docs.slice(i, i + 450).forEach((docSnap) => {
        batch.delete(doc(db, "treasury_transactions", docSnap.id));
      });
      await batch.commit();
    }

    triggerSilentDriveBackup(ownerUid);
    return true;
  } catch (error) {
    console.error("خطأ في مسح حركات الخزينة اليدوية:", error);
    throw error;
  }
};
