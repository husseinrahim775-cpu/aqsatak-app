"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, User, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "../services/firebase";
import { useRouter, usePathname } from "next/navigation";
import BrandLoader from "./BrandLoader";
import AutoDriveBackup from "./AutoDriveBackup";
import {
  saveAccountToVault,
  fetchBranchMetadata,
} from "../services/accountSwitcher";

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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const isPublicStatement =
    pathname === "/statement" || pathname?.startsWith("/statement/");

  const logout = async () => {
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");
    await signOut(auth);
    setUser(null);
    setUserData(null);
    router.replace("/login");
  };

  useEffect(() => {
    if (isPublicStatement) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      // تجاهل إعادة التوجيه المؤقتة أثناء عملية تبديل الفروع
      if (sessionStorage.getItem("switching_account") === "true") {
        return;
      }

      // 1. إذا لم يكن متصلاً، التوجيه لصفحة اللوجن فوراً بدون تكرار
      if (!currentUser) {
        setUser(null);
        setUserData(null);
        sessionStorage.removeItem("active_session");
        setLoading(false);
        if (pathname !== "/login") {
          router.replace("/login");
        }
        return;
      }

      setUser(currentUser);

      // 2. الفحص إن كان قد اختار الموظف أو المدير من القائمة
      const activeSession = sessionStorage.getItem("active_session");

      if (!activeSession) {
        setUserData(null);
        setLoading(false);
        if (pathname !== "/login") {
          router.replace("/login");
        }
        return;
      }

      // 3. معالجة بيانات الحساب والجلسة بدون تجميد الواجهة
      try {
        const empObj = JSON.parse(activeSession);
        
        if (empObj.role === "admin") {
          setUserData({ role: "admin", status: "active" });

          // تحديث بطاقة المالك في خزنة التبديل السريع
          fetchBranchMetadata(currentUser.uid, currentUser.email || undefined).then(
            (meta) => {
              saveAccountToVault({
                id: `owner_${currentUser.uid}`,
                type: "owner",
                ownerUid: currentUser.uid,
                email: currentUser.email || "",
                companyName: meta.companyName,
                displayName: "مدير النظام (المالك)",
                logoUrl: meta.logoUrl,
                authMethod:
                  currentUser.providerData?.[0]?.providerId === "google.com"
                    ? "google"
                    : "password",
                lastUsedAt: Date.now(),
              });
            }
          );
          
          // محاولة جلب مستند المستخدم بدون تعطيل التحميل أونلاين
          getDoc(doc(db, "users", currentUser.uid))
            .then((userDoc) => {
              if (userDoc.exists()) {
                setUserData((prev: any) => ({ ...prev, ...userDoc.data() }));
              }
            })
            .catch((err) => console.warn("تنبيه جلب بيانات المسؤول:", err));

          if (pathname === "/login" || pathname === "/pending") {
            router.replace("/dashboard");
          }
        } else {
          // حساب الموظف
          setUserData({
            ...empObj,
            status: "active",
            role: "employee",
          });

          const empKey = empObj.id || empObj.username || "emp";
          fetchBranchMetadata(currentUser.uid, currentUser.email || undefined).then(
            (meta) => {
              saveAccountToVault({
                id: `emp_${currentUser.uid}_${empKey}`,
                type: "employee",
                ownerUid: currentUser.uid,
                email: currentUser.email || "",
                companyName: meta.companyName,
                displayName: empObj.name || "موظف",
                logoUrl: meta.logoUrl,
                authMethod:
                  currentUser.providerData?.[0]?.providerId === "google.com"
                    ? "google"
                    : "password",
                employeeData: { ...empObj, role: "employee" },
                lastUsedAt: Date.now(),
              });
            }
          );

          if (pathname === "/login" || pathname === "/pending") {
            const perms = empObj.permissions || {};
            let targetPath = "/dashboard";

            if (perms.canViewDashboard) {
              targetPath = "/dashboard";
            } else if (perms.canManageCustomers) {
              targetPath = "/customers";
            } else if (perms.canManageStore) {
              targetPath = "/inventory";
            } else if (perms.canViewTreasury) {
              targetPath = "/treasury";
            } else {
              targetPath = "/customers";
            }

            router.replace(targetPath);
          }
        }
      } catch (error) {
        console.error("خطأ قراءة الجلسة:", error);
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [pathname, router, isPublicStatement]);

  if (isPublicStatement) {
    return <>{children}</>;
  }

  if (loading) {
    return <BrandLoader />;
  }

  return (
    <AuthContext.Provider value={{ user, userData, loading, logout }}>
      <AutoDriveBackup />
      {children}
    </AuthContext.Provider>
  );
}