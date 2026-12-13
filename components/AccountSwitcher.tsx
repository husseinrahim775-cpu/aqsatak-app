"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChevronsUpDown,
  Check,
  Plus,
  Lock,
  Trash2,
  X,
  Loader2,
  KeyRound,
  Mail,
  UserCheck,
  Crown,
  Building2,
} from "lucide-react";
import {
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
} from "firebase/auth";
import {
  doc,
  getDoc,
  onSnapshot,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { auth, db } from "../services/firebase";
import { useAuth } from "./AuthProvider";
import {
  SavedAccount,
  getSavedAccounts,
  saveAccountToVault,
  removeSavedAccount,
  getActiveAccountId,
  switchToSavedAccount,
  fetchBranchMetadata,
  encodeCred,
  isOwnerPinEnabled,
} from "../services/accountSwitcher";
import { toast } from "sonner";

interface AccountSwitcherProps {
  logoUrl: string;
  variant?: "sidebar" | "mobile";
}

export default function AccountSwitcher({
  logoUrl,
  variant = "sidebar",
}: AccountSwitcherProps) {
  const { user, userData } = useAuth() as any;
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [liveCompanyLogo, setLiveCompanyLogo] = useState<string>("");
  const [liveCompanyName, setLiveCompanyName] = useState<string>("");
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // 🔒 حالات نافذة رمز PIN للمالك
  const [pinTargetAccount, setPinTargetAccount] = useState<SavedAccount | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [switching, setSwitching] = useState(false);

  // ➕ حالات نافذة إضافة حساب / فرع جديد
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState<"branch" | "employee">("branch");
  const [branchEmail, setBranchEmail] = useState("");
  const [branchPassword, setBranchPassword] = useState("");
  const [branchOwnerPin, setBranchOwnerPin] = useState("");
  const [addingLoading, setAddingLoading] = useState(false);
  const [addError, setAddError] = useState("");

  // موظفو الفرع الحالي للإضافة السريعة
  const [branchEmployees, setBranchEmployees] = useState<any[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState("");
  const [empPasswordInput, setEmpPasswordInput] = useState("");

  const getResolvedOwnerUid = () => {
    if (typeof window !== "undefined") {
      try {
        const activeSession = sessionStorage.getItem("active_session");
        if (activeSession) {
          const parsed = JSON.parse(activeSession);
          if (parsed.ownerUid) return parsed.ownerUid;
        }
      } catch {}
    }
    return userData?.ownerUid || user?.uid || null;
  };

  const effectiveOwnerUid = getResolvedOwnerUid();
  const activeAccountId = getActiveAccountId(effectiveOwnerUid, userData);
  const activeAccount = accounts.find((a) => a.id === activeAccountId);

  const refreshList = () => {
    setAccounts(getSavedAccounts());
  };

  useEffect(() => {
    setMounted(true);
    refreshList();
    window.addEventListener("aqsatk_accounts_updated", refreshList);
    return () => {
      window.removeEventListener("aqsatk_accounts_updated", refreshList);
    };
  }, []);

  // 🔄 مزامنة فورية لشعار واسم المكتب من الإعدادات المحلية والسحابية
  useEffect(() => {
    if (!effectiveOwnerUid) {
      setLiveCompanyLogo("");
      setLiveCompanyName("");
      return;
    }

    const applyCompanyBranding = (newLogo: string, newName: string) => {
      setLiveCompanyLogo(newLogo);
      setLiveCompanyName(newName);

      const currentSaved = getSavedAccounts();
      let changed = false;
      const updatedSaved = currentSaved.map((item) => {
        if (item.ownerUid === effectiveOwnerUid) {
          const nextLogo = newLogo || logoUrl || "/logo.png";
          const nextName = newName || item.companyName;
          if (item.logoUrl !== nextLogo || item.companyName !== nextName) {
            changed = true;
            return { ...item, logoUrl: nextLogo, companyName: nextName };
          }
        }
        return item;
      });

      if (changed) {
        localStorage.setItem("aqsatk_saved_accounts", JSON.stringify(updatedSaved));
        setAccounts(updatedSaved);
      }
    };

    const loadFromLocalStorage = () => {
      try {
        const raw = localStorage.getItem(`company_settings_${effectiveOwnerUid}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          applyCompanyBranding(
            parsed.logoUrl || parsed.logo || "",
            parsed.companyName || ""
          );
        }
      } catch {}
    };

    loadFromLocalStorage();
    window.addEventListener("aqsatk_company_updated", loadFromLocalStorage);

    const unsubDoc = onSnapshot(
      doc(db, "company_settings", effectiveOwnerUid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          applyCompanyBranding(
            data.logoUrl || data.logo || "",
            data.companyName || ""
          );
        }
      },
      () => {}
    );

    const q = query(
      collection(db, "company_settings"),
      where("userId", "==", effectiveOwnerUid)
    );
    const unsubQuery = onSnapshot(
      q,
      (querySnap) => {
        if (!querySnap.empty) {
          const data = querySnap.docs[0].data();
          applyCompanyBranding(
            data.logoUrl || data.logo || "",
            data.companyName || ""
          );
        }
      },
      () => {}
    );

    return () => {
      window.removeEventListener("aqsatk_company_updated", loadFromLocalStorage);
      unsubDoc();
      unsubQuery();
    };
  }, [effectiveOwnerUid, logoUrl]);

  // 🔄 تحديث شعارات الفروع وحالة تفعيل PIN عند فتح القائمة المنسدلة
  useEffect(() => {
    if (!isOpen) return;

    const syncAllBranchesMetadata = async () => {
      const currentSaved = getSavedAccounts();
      const uniqueUids = Array.from(new Set(currentSaved.map((a) => a.ownerUid)));
      let hasChanges = false;
      const updatesMap: Record<
        string,
        { companyName: string; logoUrl: string; requiresPin: boolean }
      > = {};

      await Promise.all(
        uniqueUids.map(async (uid) => {
          try {
            const [snap, userSnap] = await Promise.all([
              getDoc(doc(db, "company_settings", uid)),
              getDoc(doc(db, "users", uid)),
            ]);
            const d = snap.exists() ? snap.data() : {};
            const reqPin = userSnap.exists()
              ? isOwnerPinEnabled(userSnap.data())
              : false;
            updatesMap[uid] = {
              companyName: d.companyName || "",
              logoUrl: d.logoUrl || d.logo || "",
              requiresPin: reqPin,
            };
          } catch {}
        })
      );

      const updatedList = currentSaved.map((item) => {
        const remote = updatesMap[item.ownerUid];
        if (!remote) return item;
        const nextLogo = remote.logoUrl || item.logoUrl;
        const nextName = remote.companyName || item.companyName;
        const nextRequiresPin =
          item.type === "owner" ? remote.requiresPin : item.requiresPin;

        if (
          nextLogo !== item.logoUrl ||
          nextName !== item.companyName ||
          nextRequiresPin !== item.requiresPin
        ) {
          hasChanges = true;
          return {
            ...item,
            logoUrl: nextLogo,
            companyName: nextName,
            requiresPin: nextRequiresPin,
          };
        }
        return item;
      });

      if (hasChanges) {
        localStorage.setItem("aqsatk_saved_accounts", JSON.stringify(updatedList));
        setAccounts(updatedList);
      }
    };

    syncAllBranchesMetadata();
  }, [isOpen]);

  // إغلاق القائمة عند الضغط خارجها
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  // جلب موظفي الفرع الحالي عند فتح نافذة الإضافة
  const openAddModal = async () => {
    setIsOpen(false);
    setAddError("");
    setBranchEmail("");
    setBranchPassword("");
    setBranchOwnerPin("");
    setEmpPasswordInput("");
    setAddMode("branch");
    setIsAddModalOpen(true);

    if (effectiveOwnerUid) {
      try {
        const q = query(
          collection(db, "system_users"),
          where("ownerUid", "==", effectiveOwnerUid)
        );
        const snap = await getDocs(q);
        const list: any[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setBranchEmployees(list);
        if (list.length > 0) setSelectedEmpId(list[0].id);
      } catch {}
    }
  };

  // 🎯 عند النقر على حساب من القائمة
  const handleSelectAccount = async (acc: SavedAccount) => {
    if (acc.id === activeAccountId) {
      setIsOpen(false);
      return;
    }

    setIsOpen(false);

    // طلب رمز PIN فقط إذا كان الحساب مالك ومفعّل الحماية من الإعدادات
    if (acc.type === "owner" && acc.requiresPin) {
      setPinTargetAccount(acc);
      setPinInput("");
      setPinError("");
      return;
    }

    // غير ذلك (موظف أو مالك بدون PIN) -> تبديل فوري مباشر
    try {
      setSwitching(true);
      await switchToSavedAccount(acc);
    } catch (err: any) {
      if (err?.message === "PIN_REQUIRED") {
        setPinTargetAccount({ ...acc, requiresPin: true });
        setPinInput("");
        setPinError("");
      } else {
        toast.error(err.message || "تعذر التبديل إلى الحساب المختار.");
      }
    } finally {
      setSwitching(false);
    }
  };

  // 🔐 تأكيد PIN المالك وإتمام التبديل
  const handleConfirmOwnerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTargetAccount) return;

    if (!pinInput.trim()) {
      setPinError("يرجى إدخال رمز PIN الخاص بالمالك.");
      return;
    }

    try {
      setSwitching(true);
      setPinError("");
      await switchToSavedAccount(pinTargetAccount, pinInput.trim());
    } catch (err: any) {
      setPinError(err.message || "رمز PIN غير صحيح!");
    } finally {
      setSwitching(false);
    }
  };

  // ➕ إضافة فرع / شركة جديدة والتبديل إليها
  const handleAddBranchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingLoading(true);
    setAddError("");

    const previousUser = auth.currentUser;
    const previousSession = sessionStorage.getItem("active_session");
    sessionStorage.setItem("switching_account", "true");

    try {
      const cleanEmail = branchEmail.trim().toLowerCase();
      const cred = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        branchPassword
      );
      const newUser = cred.user;

      const userDocSnap = await getDoc(doc(db, "users", newUser.uid));
      if (!userDocSnap.exists()) {
        throw new Error("لم يتم العثور على بيانات هذا الحساب.");
      }

      const uData = userDocSnap.data();
      if (
        uData.status === "suspended" ||
        uData.status === "rejected" ||
        uData.status === "pending"
      ) {
        throw new Error("هذا الحساب موقوف أو قيد التفعيل.");
      }

      // التحقق من PIN فقط إذا كان مالك هذا الفرع مفعّله
      const pinRequired = isOwnerPinEnabled(uData);
      if (pinRequired) {
        const validPin = String(uData.adminPin).trim();
        if (branchOwnerPin.trim() !== validPin) {
          throw new Error("رمز PIN الخاص بمالك هذا الفرع غير صحيح!");
        }
      }

      const meta = await fetchBranchMetadata(newUser.uid, cleanEmail);

      const newSaved: SavedAccount = {
        id: `owner_${newUser.uid}`,
        type: "owner",
        ownerUid: newUser.uid,
        email: cleanEmail,
        companyName: meta.companyName,
        displayName: "مدير النظام (المالك)",
        logoUrl: meta.logoUrl,
        authMethod: "password",
        encodedCred: encodeCred(branchPassword),
        requiresPin: pinRequired,
        lastUsedAt: Date.now(),
      };

      saveAccountToVault(newSaved);
      const sessionData = JSON.stringify({
        role: "admin",
        name: "مدير النظام",
      });
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);
      sessionStorage.removeItem("switching_account");

      toast.success(`تم إضافة والتبديل إلى (${meta.companyName}) بنجاح!`);
      window.location.href = "/dashboard";
    } catch (err: any) {
      if (previousUser?.email && previousUser.uid !== auth.currentUser?.uid) {
        const prevAcc = getSavedAccounts().find(
          (a) =>
            a.ownerUid === previousUser.uid &&
            a.authMethod === "password" &&
            a.encodedCred
        );
        if (prevAcc) {
          try {
            await signInWithEmailAndPassword(
              auth,
              prevAcc.email,
              decodeURIComponent(atob(prevAcc.encodedCred!))
            );
            if (previousSession) {
              sessionStorage.setItem("active_session", previousSession);
            }
          } catch {}
        }
      }
      sessionStorage.removeItem("switching_account");
      setAddError(err.message || "بيانات الدخول أو رمز PIN غير صحيحة.");
    } finally {
      setAddingLoading(false);
    }
  };

  // ➕ إضافة فرع عن طريق Google
  const handleAddGoogleBranch = async () => {
    setAddingLoading(true);
    setAddError("");
    sessionStorage.setItem("switching_account", "true");

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const result = await signInWithPopup(auth, provider);
      const newUser = result.user;

      const userDocSnap = await getDoc(doc(db, "users", newUser.uid));
      if (!userDocSnap.exists() || userDocSnap.data()?.status !== "active") {
        throw new Error("هذا الحساب غير مفعّل في النظام.");
      }

      const meta = await fetchBranchMetadata(
        newUser.uid,
        newUser.email || undefined
      );

      const newSaved: SavedAccount = {
        id: `owner_${newUser.uid}`,
        type: "owner",
        ownerUid: newUser.uid,
        email: newUser.email || "",
        companyName: meta.companyName,
        displayName: "مدير النظام (المالك)",
        logoUrl: meta.logoUrl,
        authMethod: "google",
        requiresPin: meta.requiresPin,
        lastUsedAt: Date.now(),
      };

      saveAccountToVault(newSaved);
      const sessionData = JSON.stringify({
        role: "admin",
        name: "مدير النظام",
      });
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);
      sessionStorage.removeItem("switching_account");

      window.location.href = "/dashboard";
    } catch (err: any) {
      sessionStorage.removeItem("switching_account");
      setAddError(err.message || "تعذر ربط حساب Google.");
    } finally {
      setAddingLoading(false);
    }
  };

  // ➕ حفظ والتبديل إلى حساب موظف من الفرع الحالي
  const handleAddEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveOwnerUid) return;
    setAddError("");

    const emp = branchEmployees.find((item) => item.id === selectedEmpId);
    if (!emp) {
      setAddError("يرجى اختيار الموظف.");
      return;
    }

    if (String(emp.password).trim() !== empPasswordInput.trim()) {
      setAddError("الرمز السرّي الخاص بالموظف غير صحيح!");
      return;
    }

    const meta = await fetchBranchMetadata(effectiveOwnerUid, user?.email || undefined);
    const empKey = emp.id || emp.username;
    const newSaved: SavedAccount = {
      id: `emp_${effectiveOwnerUid}_${empKey}`,
      type: "employee",
      ownerUid: effectiveOwnerUid,
      email: user?.email || "",
      companyName: meta.companyName,
      displayName: emp.name,
      logoUrl: meta.logoUrl,
      authMethod: "password",
      employeeData: { ...emp, role: "employee" },
      lastUsedAt: Date.now(),
    };

    saveAccountToVault(newSaved);
    setIsAddModalOpen(false);
    await switchToSavedAccount(newSaved);
  };

  const displayLogo = liveCompanyLogo || activeAccount?.logoUrl || logoUrl || "/logo.png";
  const displayCompanyName = liveCompanyName || activeAccount?.companyName || "أقساطك";

  const dropdownContent = (
    <AnimatePresence>
      {isOpen && (
        <>
          {variant === "mobile" && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-black/25 backdrop-blur-[1px] z-[99] md:hidden"
            />
          )}

          <motion.div
            ref={dropdownRef}
            initial={{ opacity: 0, scale: 0.95, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -6 }}
            transition={{ duration: 0.18 }}
            className={`w-72 bg-card/95 backdrop-blur-2xl border border-border rounded-3xl shadow-2xl p-3 z-[100] dir-rtl text-right ${
              variant === "sidebar"
                ? "fixed right-20 top-5"
                : "fixed inset-x-0 mx-auto top-16"
            }`}
          >
            <div className="flex items-center justify-between px-2 pb-2.5 mb-2 border-b border-border/60">
              <span className="text-xs font-black text-foreground">
                الحسابات والفروع المحفوظة
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-theme-primary/10 text-theme-primary">
                {accounts.length}
              </span>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
              {accounts.map((acc) => {
                const isActive = acc.id === activeAccountId;
                const isCurrentBranch = acc.ownerUid === effectiveOwnerUid;
                let cachedBranchLogo = "";
                let cachedBranchName = "";
                try {
                  const raw = localStorage.getItem(`company_settings_${acc.ownerUid}`);
                  if (raw) {
                    const parsed = JSON.parse(raw);
                    cachedBranchLogo = parsed.logoUrl || parsed.logo || "";
                    cachedBranchName = parsed.companyName || "";
                  }
                } catch {}

                const itemLogo =
                  (isCurrentBranch && liveCompanyLogo) ||
                  cachedBranchLogo ||
                  acc.logoUrl ||
                  logoUrl ||
                  "/logo.png";
                const itemCompanyName =
                  (isCurrentBranch && liveCompanyName) ||
                  cachedBranchName ||
                  acc.companyName;

                return (
                  <div
                    key={acc.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-2xl border transition-all ${
                      isActive
                        ? "bg-theme-primary/10 border-theme-primary/40"
                        : "bg-secondary/30 border-transparent hover:bg-secondary/70"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectAccount(acc)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-right cursor-pointer"
                    >
                      <div className="relative w-9 h-9 rounded-xl bg-white border border-border p-0.5 shrink-0 flex items-center justify-center overflow-hidden">
                        <img
                          src={itemLogo}
                          alt={itemCompanyName}
                          className="w-full h-full object-contain"
                        />
                        <span
                          className={`absolute -bottom-0.5 -left-0.5 w-4 h-4 rounded-full flex items-center justify-center text-white shadow ${
                            acc.type === "owner"
                              ? "bg-amber-500"
                              : "bg-blue-500"
                          }`}
                        >
                          {acc.type === "owner" ? (
                            <Crown className="w-2.5 h-2.5" />
                          ) : (
                            <UserCheck className="w-2.5 h-2.5" />
                          )}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-black text-foreground truncate">
                          {itemCompanyName}
                        </p>
                        <p className="text-[10px] font-bold text-muted-foreground truncate flex items-center gap-1">
                          <span>{acc.displayName}</span>
                          {acc.type === "owner" && acc.requiresPin && !isActive && (
                            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                              <Lock className="w-2.5 h-2.5" /> PIN
                            </span>
                          )}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {isActive ? (
                        <span className="w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeSavedAccount(acc.id);
                            toast.info("تمت إزالة الحساب من قائمة التبديل.");
                          }}
                          title="إزالة من الجهاز"
                          className="p-1.5 text-muted-foreground hover:text-rose-500 rounded-xl hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2.5 mt-2 border-t border-border/60">
              <button
                type="button"
                onClick={openAddModal}
                className="w-full py-2.5 px-3 bg-theme-gradient text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة حساب أو فرع جديد</span>
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={containerRef} className="relative">
      {/* 1. زر الشعار والتبديل (Sidebar أو Mobile Header) */}
      {variant === "sidebar" ? (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          title="تبديل الحساب أو الفرع"
          className="relative group focus:outline-none cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl p-0.5 bg-theme-gradient shadow-md shadow-primary/20 flex items-center justify-center overflow-hidden transition-transform group-hover:scale-105">
            <img
              src={displayLogo}
              alt={displayCompanyName}
              className="w-full h-full object-contain rounded-xl bg-white p-0.5"
            />
          </div>
          <span className="absolute -bottom-1 -left-1 w-4 h-4 rounded-full bg-card border border-border shadow flex items-center justify-center text-foreground">
            <ChevronsUpDown className="w-2.5 h-2.5" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          title={`${displayCompanyName} — تبديل الحساب أو الفرع`}
          className="relative group focus:outline-none cursor-pointer shrink-0 active:scale-95 transition-transform"
        >
          <div className="w-9 h-9 rounded-full p-0.5 bg-theme-gradient shadow-sm shadow-primary/20 flex items-center justify-center overflow-hidden">
            <img
              src={displayLogo}
              alt={displayCompanyName}
              className="w-full h-full object-contain rounded-full bg-white p-0.5"
            />
          </div>
          <span className="absolute -bottom-0.5 -left-0.5 w-4 h-4 rounded-full bg-card border border-border shadow-sm flex items-center justify-center text-foreground">
            <ChevronsUpDown className="w-2.5 h-2.5" />
          </span>
        </button>
      )}

      {/* 2. القائمة المنبثقة عبر Portal لتتوسط الشاشة تماماً على الموبايل */}
      {mounted ? createPortal(dropdownContent, document.body) : dropdownContent}

      {/* 3 & 4. النوافذ المنبثقة عبر Portal لتتوسط الشاشة بالكامل */}
      {mounted &&
        createPortal(
          <>
            {/* نافذة التحقق من رمز PIN لحسابات الملاك */}
            <AnimatePresence>
              {pinTargetAccount && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 bg-black/70 backdrop-blur-md z-[9999] flex items-center justify-center p-4 dir-rtl"
                  onClick={() => !switching && setPinTargetAccount(null)}
                >
                  <motion.div
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.92, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm bg-card border border-border rounded-3xl p-6 shadow-2xl space-y-4 text-right"
                  >
                    <div className="flex items-center justify-between border-b border-border/60 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-2xl bg-amber-500/10 text-amber-500">
                          <Lock className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-foreground">
                            تأكيد رمز PIN المالك
                          </h3>
                          <p className="text-[10px] text-muted-foreground font-bold">
                            {pinTargetAccount.companyName}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPinTargetAccount(null)}
                        className="p-1.5 rounded-full hover:bg-secondary text-muted-foreground cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {pinError && (
                      <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-bold text-center">
                        {pinError}
                      </div>
                    )}

                    <form onSubmit={handleConfirmOwnerPin} className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                          أدخل رمز PIN الخاص بحساب المالك للمتابعة:
                        </label>
                        <div className="relative">
                          <KeyRound className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                          <input
                            type="password"
                            autoFocus
                            required
                            value={pinInput}
                            onChange={(e) => setPinInput(e.target.value)}
                            placeholder="••••"
                            dir="ltr"
                            className="w-full pr-10 pl-4 py-3 rounded-2xl border border-border bg-background text-center font-mono text-sm font-black tracking-widest outline-none focus:ring-2 focus:ring-primary"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={switching}
                        className="w-full py-3 bg-theme-gradient text-white rounded-2xl font-bold text-xs flex items-center justify-center gap-2 shadow-md disabled:opacity-50 cursor-pointer"
                      >
                        {switching ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <span>تأكيد والدخول إلى الفرع</span>
                        )}
                      </button>
                    </form>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* نافذة إضافة حساب / فرع جديد */}
            <AnimatePresence>
              {isAddModalOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 bg-black/70 backdrop-blur-md z-[9999] flex items-center justify-center p-4 dir-rtl"
                  onClick={() => !addingLoading && setIsAddModalOpen(false)}
                >
                  <motion.div
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.92, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-md bg-card border border-border rounded-3xl p-6 shadow-2xl space-y-4 text-right"
                  >
                    <div className="flex items-center justify-between border-b border-border/60 pb-3">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-5 h-5 text-theme-primary" />
                        <h3 className="text-sm font-black text-foreground">
                          إضافة حساب أو فرع للتبديل السريع
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsAddModalOpen(false)}
                        className="p-1.5 rounded-full hover:bg-secondary text-muted-foreground cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {branchEmployees.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 p-1 bg-secondary/50 rounded-2xl">
                        <button
                          type="button"
                          onClick={() => {
                            setAddMode("branch");
                            setAddError("");
                          }}
                          className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            addMode === "branch"
                              ? "bg-theme-gradient text-white shadow-sm"
                              : "text-muted-foreground"
                          }`}
                        >
                          فرع / شركة أخرى
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddMode("employee");
                            setAddError("");
                          }}
                          className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            addMode === "employee"
                              ? "bg-theme-gradient text-white shadow-sm"
                              : "text-muted-foreground"
                          }`}
                        >
                          موظف في هذا الفرع
                        </button>
                      </div>
                    )}

                    {addError && (
                      <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-bold text-center">
                        {addError}
                      </div>
                    )}

                    {addMode === "branch" ? (
                      <form onSubmit={handleAddBranchSubmit} className="space-y-3.5">
                        <div>
                          <label className="block text-xs font-bold text-muted-foreground mb-1">
                            البريد الإلكتروني للفرع / الحساب
                          </label>
                          <div className="relative">
                            <Mail className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                              type="email"
                              required
                              value={branchEmail}
                              onChange={(e) => setBranchEmail(e.target.value)}
                              placeholder="branch@example.com"
                              dir="ltr"
                              className="w-full pr-10 pl-4 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-muted-foreground mb-1">
                            كلمة المرور
                          </label>
                          <div className="relative">
                            <Lock className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                              type="password"
                              required
                              value={branchPassword}
                              onChange={(e) => setBranchPassword(e.target.value)}
                              placeholder="••••••••"
                              dir="ltr"
                              className="w-full pr-10 pl-4 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-muted-foreground mb-1">
                            رمز PIN المالك (إذا كان مفعّلاً في ذلك الفرع)
                          </label>
                          <div className="relative">
                            <KeyRound className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                              type="password"
                              value={branchOwnerPin}
                              onChange={(e) => setBranchOwnerPin(e.target.value)}
                              placeholder="اختياري"
                              dir="ltr"
                              className="w-full pr-10 pl-4 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={addingLoading}
                          className="w-full py-3 bg-theme-gradient text-white rounded-2xl font-bold text-xs flex items-center justify-center gap-2 shadow-md disabled:opacity-50 cursor-pointer"
                        >
                          {addingLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <span>تسجيل الدخول وحفظ الفرع</span>
                          )}
                        </button>

                        <div className="relative flex items-center justify-center py-1">
                          <div className="border-t border-border w-full" />
                          <span className="bg-card px-2.5 text-[10px] font-bold text-muted-foreground">
                            أو
                          </span>
                          <div className="border-t border-border w-full" />
                        </div>

                        <button
                          type="button"
                          onClick={handleAddGoogleBranch}
                          disabled={addingLoading}
                          className="w-full py-2.5 rounded-2xl border border-border bg-secondary/40 hover:bg-secondary text-foreground text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <span>المتابعة عبر حساب Google</span>
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleAddEmployeeSubmit} className="space-y-3.5">
                        <div>
                          <label className="block text-xs font-bold text-muted-foreground mb-1">
                            اختر الموظف
                          </label>
                          <select
                            value={selectedEmpId}
                            onChange={(e) => setSelectedEmpId(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                          >
                            {branchEmployees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.name} ({emp.username})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-muted-foreground mb-1">
                            الرمز السرّي للموظف
                          </label>
                          <div className="relative">
                            <KeyRound className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                              type="password"
                              required
                              value={empPasswordInput}
                              onChange={(e) => setEmpPasswordInput(e.target.value)}
                              placeholder="••••"
                              dir="ltr"
                              className="w-full pr-10 pl-4 py-2.5 rounded-2xl border border-border bg-background text-xs font-bold outline-none focus:ring-2 focus:ring-primary"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="w-full py-3 bg-theme-gradient text-white rounded-2xl font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer"
                        >
                          <span>حفظ والدخول بحساب الموظف</span>
                        </button>
                      </form>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </>,
          document.body
        )}
    </div>
  );
}