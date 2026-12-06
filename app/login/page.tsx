"use client";

import { useState, useEffect } from "react";
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  GoogleAuthProvider, 
  signInWithPopup 
} from "firebase/auth";
import { doc, setDoc, getDoc, updateDoc, serverTimestamp, collection, query, where, getDocs } from "firebase/firestore";
import { auth, db } from "../../services/firebase";
import { Loader2, Lock, Mail, ShieldCheck, LogOut, KeyRound, UserCheck, Shield, ChevronRight, Crown } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { SystemUser } from "../../services/firestore";
import {
  SavedAccount,
  getSavedAccounts,
  saveAccountToVault,
  fetchBranchMetadata,
  encodeCred,
  switchToSavedAccount,
} from "../../services/accountSwitcher";

export default function LoginPage() {
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [isCompanyAuthenticated, setIsCompanyAuthenticated] = useState(false);

  // 🎨 حالة الثيم المخصص المطبق على الواجهة
  const [colorTheme, setColorTheme] = useState<string>("orange");

  // 1. بيانات دخول الشركة
  const [companyEmail, setCompanyEmail] = useState("");
  const [companyPassword, setCompanyPassword] = useState("");

  // 2. اختيار الموظف والرمز
  const [employees, setEmployees] = useState<SystemUser[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>("admin_owner");
  const [empPinCode, setEmpPinCode] = useState("");
  
  // 🔒 رمز PIN الخاص بمدير الشركة يجلب من Firestore
  const [companyAdminPin, setCompanyAdminPin] = useState<string>("1234");

  // 🗂️ الحسابات المحفوظة للتبديل السريع من شاشة الدخول
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [quickPinAccount, setQuickPinAccount] = useState<SavedAccount | null>(null);
  const [quickPinValue, setQuickPinValue] = useState("");

  const [loading, setLoading] = useState(false);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [error, setError] = useState("");

  // 🎨 استرجاع وتطبيق ثيم الألوان المخصص والحسابات المحفوظة من localStorage
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedTheme = localStorage.getItem("app_color_theme") || "orange";
      setColorTheme(savedTheme);
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.body.setAttribute("data-theme", savedTheme);
      setSavedAccounts(getSavedAccounts());
    }
  }, []);

  // 🎨 تحديث الثيم ديناميكياً عند تغيير اختيار الموظف من القائمة
  const handleEmployeeSelectionChange = (empId: string) => {
    setSelectedEmpId(empId);
    setEmpPinCode("");
    setError("");

    if (typeof window !== "undefined") {
      let targetTheme = "orange";

      if (empId === "admin_owner") {
        targetTheme = localStorage.getItem("app_color_theme") || "orange";
      } else {
        const emp = employees.find((e) => e.id === empId);
        const empKey = emp?.id || emp?.username;
        targetTheme = (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) || localStorage.getItem("app_color_theme") || "orange";
      }

      setColorTheme(targetTheme);
      document.documentElement.setAttribute("data-theme", targetTheme);
      document.body.setAttribute("data-theme", targetTheme);
    }
  };

  // جلب بيانات الشركة وضمان وجود رمز PIN للأدمن
  const loadCompanyData = async (ownerUid: string, rawPassword?: string, authMethod: "password" | "google" = "password") => {
    try {
      setLoadingEmployees(true);
      setError("");

      const userDocRef = doc(db, "users", ownerUid);
      const userDocSnap = await getDoc(userDocRef);

      if (userDocSnap.exists()) {
        const data = userDocSnap.data();
        if (data.adminPin) {
          setCompanyAdminPin(String(data.adminPin));
        } else {
          await updateDoc(userDocRef, { adminPin: "1234" });
          setCompanyAdminPin("1234");
        }
      } else {
        await setDoc(userDocRef, {
          email: auth.currentUser?.email || "",
          adminPin: "1234",
          status: "pending",
          createdAt: serverTimestamp(),
        }, { merge: true });
        setCompanyAdminPin("1234");
      }

      const meta = await fetchBranchMetadata(ownerUid, auth.currentUser?.email || companyEmail);
      saveAccountToVault({
        id: `owner_${ownerUid}`,
        type: "owner",
        ownerUid,
        email: auth.currentUser?.email || companyEmail.trim().toLowerCase(),
        companyName: meta.companyName,
        displayName: "مدير النظام (المالك)",
        logoUrl: meta.logoUrl,
        authMethod,
        ...(rawPassword ? { encodedCred: encodeCred(rawPassword) } : {}),
        lastUsedAt: Date.now(),
      });
      setSavedAccounts(getSavedAccounts());

      const q = query(collection(db, "system_users"), where("ownerUid", "==", ownerUid));
      const snap = await getDocs(q);

      let list: SystemUser[] = [];
      snap.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as SystemUser);
      });

      setEmployees(list);

      if (list.length === 0) {
        const sessionData = JSON.stringify({ role: "admin", name: "مدير النظام" });
        sessionStorage.setItem("active_session", sessionData);
        localStorage.setItem("active_session", sessionData);
        
        window.location.href = "/dashboard";
        return;
      }

    } catch (err: any) {
      console.error("خطأ في جلب البيانات:", err);
      setError("حدث خطأ أثناء تحميل بيانات الشركة والموظفين.");
    } finally {
      setLoadingEmployees(false);
    }
  };

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (sessionStorage.getItem("switching_account") === "true") return;

      if (user) {
        const userDocSnap = await getDoc(doc(db, "users", user.uid));
        if (userDocSnap.exists()) {
          const status = userDocSnap.data()?.status;
          if (status === "pending" || status === "suspended" || status === "rejected") {
            setIsCompanyAuthenticated(false);
            return;
          }
        }
        setIsCompanyAuthenticated(true);
        const providerId = user.providerData?.[0]?.providerId;
        await loadCompanyData(user.uid, undefined, providerId === "google.com" ? "google" : "password");
      } else {
        setIsCompanyAuthenticated(false);
        sessionStorage.removeItem("active_session");
        localStorage.removeItem("current_employee");
      }
    });

    return () => unsubscribe();
  }, []);

  // 🌐 تسجيل الدخول / إنشاء حساب عن طريق Google
  const handleGoogleLogin = async () => {
    setLoading(true);
    setError("");

    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");

    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const user = result.user;

      const userDocRef = doc(db, "users", user.uid);
      const userDocSnap = await getDoc(userDocRef);

      if (!userDocSnap.exists()) {
        await setDoc(userDocRef, {
          email: user.email,
          status: "pending",
          role: "user",
          adminPin: "1234",
          createdAt: serverTimestamp(),
        });

        window.location.href = "/pending";
        return;
      }

      const userData = userDocSnap.data();
      if (userData?.status === "pending" || userData?.status === "suspended" || userData?.status === "rejected") {
        await signOut(auth);
        if (userData.status === "pending") {
          window.location.href = "/pending";
        } else {
          setError("حساب الشركة موقوف أو معطل، يرجى التواصل مع الدعم.");
        }
        return;
      }

      setIsCompanyAuthenticated(true);
      handleEmployeeSelectionChange("admin_owner");
      await loadCompanyData(user.uid, undefined, "google");
    } catch (err: any) {
      console.error("خطأ تسجيل غوغل:", err);
      setError("حدث خطأ أثناء الاتصال بحساب Google.");
    } finally {
      setLoading(false);
    }
  };

  // تسجيل دخول حساب الشركة العادي
  const handleCompanyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");

    try {
      const cleanEmail = companyEmail.trim().toLowerCase();

      if (isNewAccount) {
        const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, companyPassword);
        const user = userCredential.user;

        await setDoc(doc(db, "users", user.uid), {
          email: user.email,
          status: "pending",
          role: "user",
          adminPin: "1234",
          createdAt: serverTimestamp(),
        });

        window.location.href = "/pending";
      } else {
        const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, companyPassword);
        const user = userCredential.user;

        const userDocRef = doc(db, "users", user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap.exists()) {
          const userData = userDocSnap.data();
          if (userData.status === "suspended" || userData.status === "rejected" || userData.status === "pending") {
            await signOut(auth);
            setError(
              userData.status === "pending"
                ? "حساب الشركة قيد الانتظار ولم يتم تفعيله بعد."
                : "حساب الشركة موقوف أو معطل."
            );
            return;
          }
        }

        setIsCompanyAuthenticated(true);
        handleEmployeeSelectionChange("admin_owner");
        await loadCompanyData(user.uid, companyPassword, "password");
      }
    } catch (err: any) {
      console.error(err);
      setError("البريد الإلكتروني أو كلمة المرور الخاصة بالشركة غير صحيحة.");
    } finally {
      setLoading(false);
    }
  };

  // دخول المستخدم (في حال وجود موظفين)
  const handleEmployeeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!empPinCode.trim()) {
      setError("يرجى إدخال الرمز السرّي أولاً.");
      return;
    }

    const currentUid = auth.currentUser?.uid;

    if (selectedEmpId === "admin_owner") {
      const validPin = companyAdminPin || "1234";
      if (empPinCode.trim() !== validPin) {
        setError("الرمز السرّي الخاص بالمالك غير صحيح! (الرمز الافتراضي: 1234)");
        return;
      }

      if (currentUid) {
        const meta = await fetchBranchMetadata(currentUid, auth.currentUser?.email || undefined);
        saveAccountToVault({
          id: `owner_${currentUid}`,
          type: "owner",
          ownerUid: currentUid,
          email: auth.currentUser?.email || "",
          companyName: meta.companyName,
          displayName: "مدير النظام (المالك)",
          logoUrl: meta.logoUrl,
          authMethod: auth.currentUser?.providerData?.[0]?.providerId === "google.com" ? "google" : "password",
          lastUsedAt: Date.now(),
        });
      }

      const sessionData = JSON.stringify({ role: "admin", name: "مدير النظام" });
      sessionStorage.setItem("active_session", sessionData);
      localStorage.setItem("active_session", sessionData);

      window.location.href = "/dashboard";
      return;
    }

    const matchedEmp = employees.find((emp) => emp.id === selectedEmpId);

    if (!matchedEmp) {
      setError("يرجى اختيار الموظف من القائمة.");
      return;
    }

    if (matchedEmp.password?.trim() !== empPinCode.trim()) {
      setError("الرمز السرّي الخاص بالموظف غير صحيح!");
      return;
    }

    const empKey = matchedEmp.id || matchedEmp.username;
    const empTheme = (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) || localStorage.getItem("app_color_theme") || "orange";
    localStorage.setItem("app_color_theme", empTheme);

    if (currentUid) {
      const meta = await fetchBranchMetadata(currentUid, auth.currentUser?.email || undefined);
      saveAccountToVault({
        id: `emp_${currentUid}_${empKey}`,
        type: "employee",
        ownerUid: currentUid,
        email: auth.currentUser?.email || "",
        companyName: meta.companyName,
        displayName: matchedEmp.name,
        logoUrl: meta.logoUrl,
        authMethod: auth.currentUser?.providerData?.[0]?.providerId === "google.com" ? "google" : "password",
        employeeData: { ...matchedEmp, role: "employee" },
        lastUsedAt: Date.now(),
      });
    }

    const empData = JSON.stringify(matchedEmp);
    sessionStorage.setItem("active_session", empData);
    localStorage.setItem("active_session", empData);

    const perms = matchedEmp.permissions || {};
    let targetRoute = "/customers";

    if (perms.canViewDashboard) targetRoute = "/dashboard";
    else if (perms.canManageStore) targetRoute = "/inventory";
    else if (perms.canManageCustomers) targetRoute = "/customers";
    else if (perms.canViewTreasury) targetRoute = "/treasury";

    window.location.href = targetRoute;
  };

  // ⚡ الدخول السريع من قائمة الحسابات المحفوظة في شاشة اللوجن
  const handleQuickAccountClick = async (acc: SavedAccount) => {
    setError("");
    if (acc.type === "owner") {
      setQuickPinAccount(acc);
      setQuickPinValue("");
      return;
    }

    try {
      setLoading(true);
      await switchToSavedAccount(acc);
    } catch (err: any) {
      setError(err.message || "تعذر الدخول إلى الحساب المحفوظ.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmQuickPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPinAccount) return;
    try {
      setLoading(true);
      setError("");
      await switchToSavedAccount(quickPinAccount, quickPinValue.trim());
    } catch (err: any) {
      setError(err.message || "رمز PIN غير صحيح!");
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchCompany = async () => {
    await signOut(auth);
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");
    setIsCompanyAuthenticated(false);
    handleEmployeeSelectionChange("admin_owner");
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background p-4 relative overflow-hidden select-none dir-rtl font-sans">
      
      <div className="absolute top-1/4 right-1/2 translate-x-1/2 w-[500px] h-[500px] bg-theme-primary/15 rounded-full blur-[140px] pointer-events-none transition-all duration-500" />
      <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 w-[400px] h-[400px] bg-theme-primary/10 rounded-full blur-[140px] pointer-events-none transition-all duration-500" />

      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="w-full max-w-md bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl shadow-2xl p-6 md:p-8 space-y-6 relative z-10"
      >
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-theme-gradient shadow-lg shadow-primary/25 mb-1 transition-all duration-300">
            <Shield className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-black tracking-tight text-foreground">منظومة أقساطك</h1>
          <p className="text-xs text-muted-foreground font-medium">
            {!isCompanyAuthenticated 
              ? (isNewAccount ? "إنشاء حساب شركة جديد" : "تسجيل دخول المنظومة الماليّة") 
              : "اختر المستخدم وأدخل رمز الأمان للبدء"}
          </p>
        </div>

        <AnimatePresence mode="wait">
          {error && (
            <motion.div 
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5 }}
              className="bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 p-3.5 rounded-2xl text-xs text-center font-bold"
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ⚡ الحسابات والفروع المحفوظة للدخول السريع */}
        {!isCompanyAuthenticated && savedAccounts.length > 0 && !isNewAccount && (
          <div className="space-y-2.5 bg-secondary/30 p-3.5 rounded-2xl border border-border/60">
            <p className="text-[11px] font-black text-muted-foreground">
              الحسابات المحفوظة على هذا الجهاز:
            </p>
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {savedAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => handleQuickAccountClick(acc)}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl bg-background hover:bg-secondary border border-border/80 transition-all text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={acc.logoUrl || "/logo.png"}
                      alt={acc.companyName}
                      className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 border border-border shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-black text-foreground truncate">
                        {acc.companyName}
                      </p>
                      <p className="text-[10px] font-bold text-muted-foreground truncate flex items-center gap-1">
                        {acc.type === "owner" ? (
                          <Crown className="w-3 h-3 text-amber-500 shrink-0" />
                        ) : (
                          <UserCheck className="w-3 h-3 text-blue-500 shrink-0" />
                        )}
                        <span>{acc.displayName}</span>
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-theme-primary/10 text-theme-primary shrink-0">
                    {acc.type === "owner" ? "PIN" : "دخول"}
                  </span>
                </button>
              ))}
            </div>

            {quickPinAccount && (
              <form onSubmit={handleConfirmQuickPin} className="pt-2 border-t border-border/60 flex items-center gap-2">
                <input
                  type="password"
                  autoFocus
                  required
                  dir="ltr"
                  value={quickPinValue}
                  onChange={(e) => setQuickPinValue(e.target.value)}
                  placeholder={`PIN لـ ${quickPinAccount.companyName}`}
                  className="flex-1 p-2.5 rounded-xl border border-border bg-background text-xs font-mono font-bold text-center outline-none focus:ring-2 focus:ring-primary"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2.5 bg-theme-gradient text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  دخول
                </button>
              </form>
            )}
          </div>
        )}

        {!isCompanyAuthenticated ? (
          <div className="space-y-4">
            
            {/* 🔴 زر تسجيل الدخول / إنشاء الحساب الديناميكي لـ غوغل */}
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full bg-background hover:bg-secondary border border-border text-foreground py-3.5 rounded-2xl font-bold text-xs transition-all shadow-sm flex justify-center items-center gap-3 cursor-pointer disabled:opacity-50"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>
                {isNewAccount ? "إنشاء حساب بواسطة Google" : "تسجيل الدخول بواسطة Google"}
              </span>
            </motion.button>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-border"></div>
              <span className="flex-shrink mx-4 text-[11px] text-muted-foreground font-bold">
                {isNewAccount ? "أو التسجيل عن طريق البريد الإلكتروني" : "أو عن طريق البريد الإلكتروني"}
              </span>
              <div className="flex-grow border-t border-border"></div>
            </div>

            <form onSubmit={handleCompanyLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-muted-foreground">البريد الإلكتروني للشركة</label>
                <div className="relative">
                  <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    type="email"
                    required
                    placeholder="admin@company.com"
                    className="w-full pr-11 pl-4 py-3.5 rounded-2xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                    value={companyEmail}
                    onChange={(e) => setCompanyEmail(e.target.value)}
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-muted-foreground">كلمة السر الخاصة بالشركة</label>
                <div className="relative">
                  <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    className="w-full pr-11 pl-4 py-3.5 rounded-2xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                    value={companyPassword}
                    onChange={(e) => setCompanyPassword(e.target.value)}
                    dir="ltr"
                  />
                </div>
              </div>

              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={loading}
                className="w-full bg-theme-gradient hover:opacity-95 text-white py-3.5 rounded-2xl font-bold text-xs transition-all shadow-lg shadow-primary/20 flex justify-center items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : (isNewAccount ? "إنشاء حساب شركة جديد" : "ربط المنظومة الماليّة")}
              </motion.button>

              <div className="text-center text-xs pt-1">
                <button
                  type="button"
                  onClick={() => { setIsNewAccount(!isNewAccount); setError(""); }}
                  className="text-muted-foreground hover:text-foreground font-bold transition-colors cursor-pointer"
                >
                  {isNewAccount ? "لديك حساب شركة بالفعل؟ تسجيل الدخول" : "أنشئ حساب شركة جديد للمكتب"}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form onSubmit={handleEmployeeLogin} className="space-y-4">
            <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">الشركة متصلة بنجاح</span>
              </div>
              <button
                type="button"
                onClick={handleSwitchCompany}
                className="text-[11px] text-rose-500 hover:text-rose-600 font-bold flex items-center gap-1 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تغيير الشركة</span>
              </button>
            </div>

            {loadingEmployees ? (
              <div className="py-8 text-center text-theme-primary space-y-2">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-theme-primary" />
                <p className="text-xs text-muted-foreground font-bold">جاري جلب بيانات الموظفين...</p>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground">اختر حساب الحضور / الموظف</label>
                  <div className="relative">
                    <UserCheck className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <select
                      value={selectedEmpId}
                      onChange={(e) => handleEmployeeSelectionChange(e.target.value)}
                      className="w-full pr-11 pl-4 py-3.5 rounded-2xl border border-border bg-background text-foreground text-xs font-bold outline-none focus:ring-2 focus:ring-primary/50 cursor-pointer"
                    >
                      <option value="admin_owner">🔑 مدير النظام (المالك)</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          👤 {emp.name} ({emp.username || emp.email?.split("@")[0]})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground">
                    {selectedEmpId === "admin_owner" ? "رمز PIN الخاص بالمالك" : "الرمز السرّي الخاص بالموظف"}
                  </label>
                  <div className="relative">
                    <KeyRound className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                      type="password"
                      required
                      placeholder={selectedEmpId === "admin_owner" ? "أدخل رمز PIN المالك..." : "أدخل الرمز السرّي..."}
                      className="w-full pr-11 pl-4 py-3.5 rounded-2xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 text-xs font-mono font-bold outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                      value={empPinCode}
                      onChange={(e) => setEmpPinCode(e.target.value)}
                      dir="ltr"
                    />
                  </div>
                </div>

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  disabled={loading}
                  className="w-full bg-theme-gradient hover:opacity-95 text-white py-3.5 rounded-2xl font-bold text-xs transition-all shadow-lg shadow-primary/20 flex justify-center items-center gap-2 disabled:opacity-50 mt-2 cursor-pointer"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                    <>
                      <span>تأكيد ودخول المنظومة</span>
                      <ChevronRight className="w-4 h-4 rotate-180" />
                    </>
                  )}
                </motion.button>
              </>
            )}
          </form>
        )}
      </motion.div>
    </div>
  );
}