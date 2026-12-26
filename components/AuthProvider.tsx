"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { onAuthStateChanged, User, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../services/firebase";
import { useRouter, usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import BrandLoader from "./BrandLoader";
import {
  saveAccountToVault,
  fetchBranchMetadata,
} from "../services/accountSwitcher";

// ⚡ تحميل النسخ التلقائي ديناميكياً لجلسة المالك فقط بدون إثقال صفحة الدخول أو الموظفين
const AutoDriveBackup = dynamic(() => import("./AutoDriveBackup"), {
  ssr: false,
});

interface AuthContextType {
  user: User | null;
  userData: any | null;
  loading: boolean;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userData: null,
  loading: true,
  logout: () => {},
});

export const useAuth = () => useContext(AuthContext);

function resolveEmployeeLandingPath(empObj: any): string {
  const perms = empObj?.permissions || {};
  if (perms.canViewDashboard) return "/dashboard";
  if (perms.canManageCustomers) return "/customers";
  if (perms.canManageStore) return "/inventory";
  if (perms.canViewTreasury) return "/treasury";
  return "/customers";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const isPublicStatement =
    pathname === "/statement" || pathname?.startsWith("/statement/");

  // مراجع لمنع تكرار قراءات Firestore ومزامنة الخزنة مع كل تنقّل بين الصفحات
  const syncedVaultKeyRef = useRef<string | null>(null);
  const fetchedUserDocUidRef = useRef<string | null>(null);
  const vaultSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleVaultSync = useCallback(
    (
      syncKey: string,
      currentUser: User,
      empObj: any,
      isAdminRole: boolean
    ) => {
      if (syncedVaultKeyRef.current === syncKey) return;
      syncedVaultKeyRef.current = syncKey;

      if (vaultSyncTimerRef.current) {
        clearTimeout(vaultSyncTimerRef.current);
      }

      // ⚡ تأجيل مزامنة خزنة التبديل السريع قليلاً حتى لا تنافس تحميل الصفحة الأولى
      vaultSyncTimerRef.current = setTimeout(() => {
        fetchBranchMetadata(currentUser.uid, currentUser.email || undefined)
          .then((meta) => {
            const authMethod =
              currentUser.providerData?.[0]?.providerId === "google.com"
                ? "google"
                : "password";

            if (isAdminRole) {
              saveAccountToVault({
                id: `owner_${currentUser.uid}`,
                type: "owner",
                ownerUid: currentUser.uid,
                email: currentUser.email || "",
                companyName: meta.companyName,
                displayName: "مدير النظام (المالك)",
                logoUrl: meta.logoUrl,
                authMethod,
                lastUsedAt: Date.now(),
              });
            } else {
              const empKey = empObj.id || empObj.username || "emp";
              saveAccountToVault({
                id: `emp_${currentUser.uid}_${empKey}`,
                type: "employee",
                ownerUid: currentUser.uid,
                email: currentUser.email || "",
                companyName: meta.companyName,
                displayName: empObj.name || "موظف",
                logoUrl: meta.logoUrl,
                authMethod,
                employeeData: { ...empObj, role: "employee" },
                lastUsedAt: Date.now(),
              });
            }
          })
          .catch(() => {
            syncedVaultKeyRef.current = null;
          });
      }, 1500);
    },
    []
  );

  const hydrateSessionForUser = useCallback(
    (currentUser: User, activeSessionRaw: string) => {
      try {
        const empObj = JSON.parse(activeSessionRaw);

        if (empObj.role === "admin") {
          setUserData((prev: any) =>
            prev?.role === "admin" ? prev : { role: "admin", status: "active" }
          );

          scheduleVaultSync(`owner_${currentUser.uid}`, currentUser, empObj, true);

          // ⚡ جلب مستند المسؤول مرة واحدة فقط لكل جلسة مستخدم
          if (fetchedUserDocUidRef.current !== currentUser.uid) {
            fetchedUserDocUidRef.current = currentUser.uid;
            getDoc(doc(db, "users", currentUser.uid))
              .then((userDoc) => {
                if (userDoc.exists()) {
                  const docData = userDoc.data();
                  setUserData((prev: any) => ({ ...prev, ...docData }));
                }
              })
              .catch((err) => {
                fetchedUserDocUidRef.current = null;
                console.warn("تنبيه جلب بيانات المسؤول:", err);
              });
          }
        } else {
          setUserData({
            ...empObj,
            status: "active",
            role: "employee",
          });

          const empKey = empObj.id || empObj.username || "emp";
          scheduleVaultSync(
            `emp_${currentUser.uid}_${empKey}`,
            currentUser,
            empObj,
            false
          );
        }
      } catch (error) {
        console.error("خطأ قراءة الجلسة:", error);
      }
    },
    [scheduleVaultSync]
  );

  const logout = useCallback(async () => {
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");
    syncedVaultKeyRef.current = null;
    fetchedUserDocUidRef.current = null;
    await signOut(auth);
    setUser(null);
    setUserData(null);
    router.replace("/login");
  }, [router]);

  // 1. مستمع Firebase Auth يعمل مرة واحدة فقط ولا يُعاد تشغيله عند التنقل بين الصفحات
  useEffect(() => {
    if (isPublicStatement) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      // تجاهل إعادة التوجيه المؤقتة أثناء عملية تبديل الفروع
      if (sessionStorage.getItem("switching_account") === "true") {
        return;
      }

      if (!currentUser) {
        syncedVaultKeyRef.current = null;
        fetchedUserDocUidRef.current = null;
        setUser(null);
        setUserData(null);
        sessionStorage.removeItem("active_session");
        setLoading(false);
        return;
      }

      setUser(currentUser);

      const activeSession = sessionStorage.getItem("active_session");
      if (!activeSession) {
        setUserData(null);
        setLoading(false);
        return;
      }

      hydrateSessionForUser(currentUser, activeSession);
      setLoading(false);
    });

    return () => {
      unsubscribe();
      if (vaultSyncTimerRef.current) {
        clearTimeout(vaultSyncTimerRef.current);
      }
    };
  }, [isPublicStatement, hydrateSessionForUser]);

  // 2. حارس المسارات الخفيف (داخل الذاكرة فقط بدون أي اتصال بـ Firebase)
  useEffect(() => {
    if (isPublicStatement || loading) return;
    if (sessionStorage.getItem("switching_account") === "true") return;

    if (!user) {
      if (pathname !== "/login") {
        router.replace("/login");
      }
      return;
    }

    if (!userData) {
      const activeSession = sessionStorage.getItem("active_session");
      if (activeSession) {
        hydrateSessionForUser(user, activeSession);
        return;
      }
      if (pathname !== "/login" && pathname !== "/pending") {
        router.replace("/login");
      }
      return;
    }

    if (pathname === "/login" || pathname === "/pending") {
      if (userData.role === "admin") {
        router.replace("/dashboard");
      } else {
        router.replace(resolveEmployeeLandingPath(userData));
      }
    }
  }, [
    pathname,
    loading,
    user,
    userData,
    router,
    isPublicStatement,
    hydrateSessionForUser,
  ]);

  const contextValue = useMemo(
    () => ({ user, userData, loading, logout }),
    [user, userData, loading, logout]
  );

  if (isPublicStatement) {
    return <>{children}</>;
  }

  if (loading) {
    return <BrandLoader />;
  }

  const shouldMountAutoBackup = Boolean(
    user && userData && userData.role !== "employee"
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {shouldMountAutoBackup && <AutoDriveBackup />}
      {children}
    </AuthContext.Provider>
  );
}