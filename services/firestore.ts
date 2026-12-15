import { db, auth } from "./firebase";
import { 
  collection, 
  addDoc, 
  getDocs, 
  doc, 
  getDoc, 
  setDoc,
  query, 
  where, 
  orderBy, 
  serverTimestamp,
  updateDoc,
  deleteDoc,
  getDocsFromCache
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

// ==========================================
// ====== 🔗 بوابة استعلام العميل (QR Public Statement) ======
// ==========================================

export const generatePublicToken = (): string => {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return (
    Math.random().toString(36).substring(2, 14) +
    Math.random().toString(36).substring(2, 14)
  );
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
  let computedNextDueAmount = remainingDue > 0 ? Math.min(baseInstallment || remainingDue, remainingDue) : 0;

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
  forceCreateToken: boolean = false
): Promise<string | null> => {
  try {
    if (!userId) return null;
    const cleanPhone = (phoneNumber || "").trim();
    const cleanName = (customerName || "").trim();
    if (!cleanPhone && !cleanName) return null;

    const allUserInstSnap = await getDocs(
      query(collection(db, "installments"), where("userId", "==", userId))
    );

    const customerInstallments: InstallmentData[] = [];
    allUserInstSnap.forEach((docSnap) => {
      const data = { id: docSnap.id, ...docSnap.data() } as InstallmentData;
      const matches = cleanPhone
        ? (data.phoneNumber || "").trim() === cleanPhone
        : (data.customerName || "").trim() === cleanName;
      if (matches) {
        customerInstallments.push(data);
      }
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

    // ربط نفس الرمز الشامل بجميع عقود العميل لضمان بقائه محدثاً دائماً
    const tokenUpdates = customerInstallments
      .filter((inst) => inst.id && inst.customerPublicToken !== customerToken)
      .map((inst) =>
        updateDoc(doc(db, "installments", inst.id!), {
          customerPublicToken: customerToken,
        })
      );
    if (tokenUpdates.length > 0) {
      await Promise.all(tokenUpdates);
    }

    // ترتيب العقود زمنياً حسب تاريخ البدء
    customerInstallments.sort((a, b) => {
      const tA = a.startDate ? new Date(a.startDate).getTime() : 0;
      const tB = b.startDate ? new Date(b.startDate).getTime() : 0;
      return tA - tB;
    });

    const [companySettings, allPaymentsSnap] = await Promise.all([
      getCompanySettings(userId),
      getDocs(query(collection(db, "payments"), where("userId", "==", userId))),
    ]);

    const instIdsSet = new Set(customerInstallments.map((i) => i.id).filter(Boolean));
    const allCustomerPayments: PaymentRecord[] = [];
    allPaymentsSnap.forEach((docSnap) => {
      const p = { id: docSnap.id, ...docSnap.data() } as PaymentRecord;
      if (instIdsSet.has(p.installmentId)) {
        allCustomerPayments.push(p);
      }
    });

    const contracts: PublicStatementContractItem[] = customerInstallments.map((inst) => {
      const instPayments = allCustomerPayments.filter((p) => p.installmentId === inst.id);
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
      token: customerToken,
      statementType: "customer",
      installmentId: primaryContract?.installmentId || "",
      companyName: companySettings?.companyName || "أقساطك",
      companyPhone: companySettings?.phone || "",
      companyAddress: companySettings?.address || "",
      companyLogoUrl: companySettings?.logoUrl || "",
      customerName: resolvedName,
      phoneNumber: cleanPhone,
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

    await setDoc(doc(db, "public_statements", customerToken), publicPayload);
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
    let token = instData.publicToken || "";

    if (!token) {
      token = generatePublicToken();
      await updateDoc(instRef, { publicToken: token });
    }

    const [companySettings, paymentsSnap] = await Promise.all([
      getCompanySettings(instData.userId),
      getDocs(
        query(
          collection(db, "payments"),
          where("userId", "==", instData.userId),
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
      token,
      statementType: "single",
      installmentId,
      companyName: companySettings?.companyName || "أقساطك",
      companyPhone: companySettings?.phone || "",
      companyAddress: companySettings?.address || "",
      companyLogoUrl: companySettings?.logoUrl || "",
      customerName: instData.customerName || "",
      phoneNumber: instData.phoneNumber || "",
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

    await setDoc(doc(db, "public_statements", token), publicPayload);

    // تحديث كشف الحساب الشامل تلقائياً إذا كان مفعّلاً مسبقاً لهذا العميل
    if (!skipCustomerSync && instData.userId && (instData.phoneNumber || instData.customerName)) {
      await syncCustomerPublicStatement(
        instData.userId,
        instData.phoneNumber,
        instData.customerName,
        false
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
  if (!token || token.length < 10) return null;
  try {
    const docRef = doc(db, "public_statements", token);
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

export const triggerSilentDriveBackup = async (ownerUid: string) => {
  if (typeof window === "undefined") return;
  const token = localStorage.getItem("google_drive_access_token");
  if (!token || !ownerUid) return;

  try {
    const [installments, payments, treasury_transactions, inventory] = await Promise.all([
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

    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const todayDateStr = `${year}-${month}-${day}`;

    const fileName = `aqsatk_backup_${todayDateStr}.json`;
    const fileContent = JSON.stringify(backupData, null, 2);

    const searchRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=name='${fileName}'+and+trashed=false`,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    let existingFileId = null;
    if (searchRes.ok) {
      const searchData = await searchRes.json();
      if (searchData.files && searchData.files.length > 0) {
        existingFileId = searchData.files[0].id;
      }
    }

    if (existingFileId) {
      await fetch(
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

      await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
    }

    localStorage.setItem("last_auto_drive_backup_date", todayDateStr);
  } catch (error) {
    console.warn("تنبيه: تعذر الرفع التلقائي خلف الكواليس لـ Google Drive:", error);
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
  blacklistReason?: string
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

  const now = new Date();
  let maxDaysOverdue = 0;

  installments.forEach((inst) => {
    const instPayments = payments.filter((p) => p.installmentId === inst.id);
    const paidSum = instPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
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
    const updatePromises = installments.map((inst) => {
      if (!inst.id) return Promise.resolve();
      const instRef = doc(db, "installments", inst.id);
      return updateDoc(instRef, {
        isBlacklisted,
        blacklistReason: reason || "",
        updatedAt: serverTimestamp(),
      });
    });

    await Promise.all(updatePromises);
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

export const addInstallmentRecord = async (data: Omit<InstallmentData, "id" | "createdAt">) => {
  try {
    const publicToken = data.publicToken || generatePublicToken();
    const docRef = await addDoc(collection(db, "installments"), {
      ...data,
      publicToken,
      paidMonths: [],
      isBlacklisted: data.isBlacklisted || false,
      createdAt: serverTimestamp(),
    });

    await syncPublicStatement(docRef.id);
    triggerSilentDriveBackup(data.userId);
    return { success: true, id: docRef.id, publicToken };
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
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return { id: docSnap.id, ...docSnap.data() } as InstallmentData;
    }
    return null;
  } catch (error) {
    console.error("خطأ في جلب تفاصيل القسط:", error);
    throw error;
  }
};

export const updateInstallment = async (installmentId: string, updatedData: Partial<InstallmentData>) => {
  try {
    const docRef = doc(db, "installments", installmentId);
    await updateDoc(docRef, {
      ...updatedData,
      updatedAt: serverTimestamp()
    });

    await syncPublicStatement(installmentId);
    if (updatedData.userId) triggerSilentDriveBackup(updatedData.userId);
    return true;
  } catch (error) {
    console.error("خطأ في تحديث بيانات العميل/القسط:", error);
    throw error;
  }
};

export const deleteInstallment = async (installmentId: string) => {
  try {
    const q = query(
      collection(db, "inventory"), 
      where("contractId", "==", installmentId)
    );
    const querySnapshot = await getDocs(q);

    const resetPromises = querySnapshot.docs.map((docSnap) => {
      const itemRef = doc(db, "inventory", docSnap.id);
      return updateDoc(itemRef, {
        status: "available",
        soldToClientId: "",
        soldToClientName: "",
        contractId: "",
        soldAt: "",
      });
    });

    await Promise.all(resetPromises);

    const docRef = doc(db, "installments", installmentId);
    const docSnap = await getDoc(docRef);
    const prevData = docSnap.exists() ? (docSnap.data() as InstallmentData) : null;
    const userId = prevData?.userId || null;
    const publicToken = prevData?.publicToken || null;
    const customerPublicToken = prevData?.customerPublicToken || null;

    await deleteDoc(docRef);

    if (publicToken) {
      await deleteDoc(doc(db, "public_statements", publicToken)).catch(() => {});
    }

    if (userId && customerPublicToken) {
      const updatedCustomerToken = await syncCustomerPublicStatement(
        userId,
        prevData?.phoneNumber || "",
        prevData?.customerName || "",
        false
      );
      if (!updatedCustomerToken) {
        await deleteDoc(doc(db, "public_statements", customerPublicToken)).catch(() => {});
      }
    }

    if (userId) triggerSilentDriveBackup(userId);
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
    querySnapshot.forEach((doc: any) => {
      list.push({ id: doc.id, ...doc.data() } as InstallmentData);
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

export const addPaymentRecord = async (data: Omit<PaymentRecord, "id">) => {
  try {
    const paymentPayload: any = {
      ...data,
      paidAt: data.paidAt || new Date().toISOString(),
      createdAt: serverTimestamp(),
    };

    if (paymentPayload.targetMonth === undefined) delete paymentPayload.targetMonth;
    if (paymentPayload.notes === undefined) delete paymentPayload.notes;

    const docRef = await addDoc(collection(db, "payments"), paymentPayload);

    if (data.installmentId && data.amount) {
      const instRef = doc(db, "installments", data.installmentId);
      const instSnap = await getDoc(instRef);

      if (instSnap.exists()) {
        const instData = instSnap.data() as InstallmentData;
        const currentTotalDue = instData.totalDue || 0;
        const newTotalDue = Math.max(0, currentTotalDue - data.amount);
        
        const currentPaidMonths = instData.paidMonths || [];
        const updatedPaidMonths = [...currentPaidMonths];

        if (data.targetMonth && !updatedPaidMonths.includes(data.targetMonth)) {
          updatedPaidMonths.push(data.targetMonth);
        }
        
        await updateDoc(instRef, {
          totalDue: newTotalDue,
          paidMonths: updatedPaidMonths,
        });
      }

      await syncPublicStatement(data.installmentId);
    }

    triggerSilentDriveBackup(data.userId);
    return { success: true, id: docRef.id };
  } catch (error) {
    console.error("خطأ في إضافة الدفعة وتحديث القسط:", error);
    return { success: false, error };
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

    const paymentRef = doc(db, "payments", paymentId);
    await updateDoc(paymentRef, {
      ...cleanData,
      updatedAt: serverTimestamp(),
    });

    if (oldAmount !== newAmount) {
      const instRef = doc(db, "installments", installmentId);
      const instSnap = await getDoc(instRef);
      if (instSnap.exists()) {
        const currentTotalDue = instSnap.data().totalDue || 0;
        const newTotalDue = Math.max(0, currentTotalDue + oldAmount - newAmount);
        await updateDoc(instRef, { totalDue: newTotalDue });
      }
    }

    if (installmentId) {
      await syncPublicStatement(installmentId);
    }

    if (updatedData.userId) triggerSilentDriveBackup(updatedData.userId);
    return true;
  } catch (error) {
    console.error("خطأ في تعديل الدفعة:", error);
    throw error;
  }
};

export const deletePaymentRecord = async (paymentId: string, installmentId: string, amount: number) => {
  try {
    const paymentRef = doc(db, "payments", paymentId);
    const paymentSnap = await getDoc(paymentRef);
    let targetMonthToRemove = "";
    let isPenaltyRecord = false;
    let userId = "";
    
    if (paymentSnap.exists()) {
      const data = paymentSnap.data();
      targetMonthToRemove = data.targetMonth || "";
      isPenaltyRecord = data.isPenalty || false;
      userId = data.userId || "";
    }
    
    await deleteDoc(paymentRef);

    const instRef = doc(db, "installments", installmentId);
    const instSnap = await getDoc(instRef);
    
    if (instSnap.exists()) {
      const instData = instSnap.data() as InstallmentData;
      const currentTotalDue = instData.totalDue || 0;
      
      let updatedPaidMonths = instData.paidMonths || [];
      if (targetMonthToRemove) {
        updatedPaidMonths = updatedPaidMonths.filter((month: string) => month !== targetMonthToRemove);
      }

      const newTotalDue = isPenaltyRecord 
        ? Math.max(0, currentTotalDue - amount) 
        : currentTotalDue + amount;

      await updateDoc(instRef, { 
        totalDue: newTotalDue,
        paidMonths: updatedPaidMonths 
      });

      await syncPublicStatement(installmentId);
    }

    if (userId) triggerSilentDriveBackup(userId);
    return true;
  } catch (error) {
    console.error("خطأ في حذف الدفعة/الغرامة:", error);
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
    const docRef = await addDoc(collection(db, "payments"), {
      installmentId,
      userId,
      amount,
      notes,
      isPenalty: true,
      paidAt: new Date().toISOString(),
      createdAt: serverTimestamp(),
    });

    const instRef = doc(db, "installments", installmentId);
    const instSnap = await getDoc(instRef);
    if (instSnap.exists()) {
      const currentTotalDue = instSnap.data().totalDue || 0;
      await updateDoc(instRef, {
        totalDue: currentTotalDue + amount,
      });

      await syncPublicStatement(installmentId);
    }

    triggerSilentDriveBackup(userId);
    return { success: true, id: docRef.id };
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
    return querySnapshot.docs.map((doc: any) => ({
      id: doc.id,
      ...doc.data(),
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
      isPaid: !currentStatus
    });

    const debtSnap = await getDoc(debtRef);
    if (debtSnap.exists() && debtSnap.data().userId) {
      triggerSilentDriveBackup(debtSnap.data().userId);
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
    const debtSnap = await getDoc(debtRef);
    const userId = debtSnap.exists() ? debtSnap.data().userId : null;

    await deleteDoc(debtRef);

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
  return snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() } as InventoryItem));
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
  return snapshot.docs.map((doc: any) => ({ id: doc.id, ...doc.data() } as InventoryItem));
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
  category: "installment_payment" | "down_payment" | "capital_deposit" | "inventory_purchase" | "expense" | "withdrawal";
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

export const getUserTreasuryTransactions = async (userId: string): Promise<TreasuryTransaction[]> => {
  try {
    const q = query(
      collection(db, "treasury_transactions"),
      where("userId", "==", userId)
    );
    const querySnapshot = await fetchWithCacheFirst(q);
    const list: TreasuryTransaction[] = [];
    querySnapshot.forEach((doc: any) => {
      list.push({ id: doc.id, ...doc.data() } as TreasuryTransaction);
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
    const txSnap = await getDoc(txRef);
    const userId = txSnap.exists() ? txSnap.data().userId : null;

    await deleteDoc(txRef);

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

export const getCompanySettings = async (ownerUid: string): Promise<CompanySettings | null> => {
  try {
    const docRef = doc(db, "users", ownerUid);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      return {
        companyName: data.companyName || "",
        phone: data.phone || "",
        address: data.address || "",
        logoUrl: data.logoUrl || "",
        notes: data.notes || "",
      };
    }
    return null;
  } catch (error) {
    console.error("خطأ في جلب إعدادات الشركة:", error);
    return null;
  }
};

export const saveCompanySettings = async (ownerUid: string, settings: CompanySettings) => {
  try {
    const docRef = doc(db, "users", ownerUid);
    await updateDoc(docRef, {
      companyName: settings.companyName,
      phone: settings.phone,
      address: settings.address,
      logoUrl: settings.logoUrl || "",
      notes: settings.notes || "",
      updatedAt: serverTimestamp(),
    });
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
    const deleteTreasuryPromises = treasurySnap.docs.map((docSnap) =>
      deleteDoc(doc(db, "treasury_transactions", docSnap.id))
    );

    await Promise.all(deleteTreasuryPromises);
    triggerSilentDriveBackup(ownerUid);
    return true;
  } catch (error) {
    console.error("خطأ في مسح حركات الخزينة اليدوية:", error);
    throw error;
  }
};