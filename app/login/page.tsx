"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
} from "firebase/auth";
import {
  doc,
  setDoc,
  getDoc,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { auth, db } from "../../services/firebase";
import {
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  LogOut,
  UserCheck,
  Shield,
  Crown,
  Eye,
  EyeOff,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Sun,
  Moon,
  Check,
  Store,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { SystemUser } from "../../services/firestore";
import {
  SavedAccount,
  getSavedAccounts,
  saveAccountToVault,
  fetchBranchMetadata,
  switchToSavedAccount,
  completePendingSwitchRedirect,
  isOwnerPinEnabled,
  isBlockedAccountStatus,
  sanitizeLogoUrl,
  sanitizeThemeName,
  stripSensitiveUserFields,
  safeEqual,
  updateSavedAccountPinState,
  checkAuthLockout,
  recordFailedAuthAttempt,
  clearFailedAuthAttempts,
} from "../../services/accountSwitcher";

type SafeSystemUser = Omit<SystemUser, "password">;

const AUTO_SLIDE_INTERVAL = 4500; // مدة عرض كل شريحة بالملي ثانية (4.5 ثوانٍ)

// 🎞️ بيانات الشرائح التعريفية الثلاث (الارتباط بين العميل والشركة، التعامل المالي، سهولة الاستخدام)
const ONBOARDING_SLIDES = [
  {
    id: 0,
    badge: "01 / 03 • علاقة العميل والشركة",
    title: "ارتباط وثيق وثقة متبادلة بالتقسيط",
    desc: "ننظّم العلاقة بين الشركة والعميل بعقود تقسيط واضحة، التزامات شفافة، ومتابعة مستمرة تبني الثقة.",
  },
  {
    id: 1,
    badge: "02 / 03 • التعامل المالي",
    title: "تعامل مالي سلس ودفعات واضحة",
    desc: "إدارة مرنة للأقساط والدفعات المالية بدون تعقيد، مع سجل دقيق لكل دفعة وتحديث فوري للأرصدة.",
  },
  {
    id: 2,
    badge: "03 / 03 • سهولة الاستخدام",
    title: "سهولة الاستخدام ومتابعة العملاء",
    desc: "واجهة بسيطة وسريعة تتيح لك متابعة حالة كل عميل ومواعيد الاستحقاق بلمسة واحدة ومن أي مكان.",
  },
];

// 🎬 حركات الانتقال الأفقية في نفس المكان والمستوى (RTL)
const slideTransitionVariants = {
  enter: (dir: number) => ({
    x: dir > 0 ? -44 : 44,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (dir: number) => ({
    x: dir > 0 ? 44 : -44,
    opacity: 0,
  }),
};

// 🎨 رسومات فيكتور متحركة بأسلوب UI Kit متناغمة تلقائياً مع لون السستم
function SlideIllustration({
  slideIndex,
  isDarkMode,
}: {
  slideIndex: number;
  isDarkMode: boolean;
}) {
  const softBg = isDarkMode ? "rgba(255,255,255,0.05)" : "#EEF1F8";
  const softCard = isDarkMode ? "#0D0D10" : "#FFFFFF";
  const softStroke = isDarkMode ? "rgba(255,255,255,0.12)" : "#DCE2F0";
  const darkNavy = isDarkMode ? "#1F1F24" : "#1E2235";
  const hairColor = isDarkMode ? "#09090B" : "#181B2C";
  const shirtWhite = isDarkMode ? "#E2E8F0" : "#FFFFFF";
  const mutedLine = isDarkMode ? "rgba(255,255,255,0.16)" : "#CBD5E1";

  return (
    <div className="relative w-full max-w-[310px] sm:max-w-[360px] lg:max-w-[380px] h-[215px] sm:h-[245px] lg:h-[265px] mx-auto select-none flex items-center justify-center">
      {/* =============================================================== */}
      {/* 1️⃣ الشريحة الأولى: الارتباط بين العميل والشركة بالتقسيط           */}
      {/* =============================================================== */}
      {slideIndex === 0 && (
        <svg
          viewBox="0 0 360 265"
          className="w-full h-full overflow-visible"
          fill="none"
        >
          <motion.ellipse
            cx="180"
            cy="145"
            rx="145"
            ry="92"
            fill="currentColor"
            fillOpacity="0.09"
            className="text-theme-primary"
            animate={{ rx: [145, 151, 145], ry: [92, 96, 92] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
          />

          {/* مبنى الشركة (يمين) */}
          <g>
            <rect
              x="248"
              y="72"
              width="66"
              height="156"
              rx="12"
              fill={softBg}
            />
            <rect x="260" y="88" width="16" height="16" rx="4" fill={softCard} />
            <rect x="284" y="88" width="16" height="16" rx="4" fill={softCard} />
            <rect x="260" y="114" width="16" height="16" rx="4" fill={softCard} />
            <rect x="284" y="114" width="16" height="16" rx="4" fill={softCard} />
            <rect x="260" y="140" width="16" height="16" rx="4" fill={softCard} />
            <rect x="284" y="140" width="16" height="16" rx="4" fill={softCard} />
          </g>

          {/* مبنى/منزل العميل (يسار) */}
          <g>
            <rect
              x="46"
              y="96"
              width="62"
              height="132"
              rx="12"
              fill={softBg}
            />
            <rect x="58" y="112" width="15" height="15" rx="4" fill={softCard} />
            <rect x="81" y="112" width="15" height="15" rx="4" fill={softCard} />
            <rect x="58" y="136" width="15" height="15" rx="4" fill={softCard} />
            <rect x="81" y="136" width="15" height="15" rx="4" fill={softCard} />
          </g>

          {/* قوس الربط المتحرك بين الشركة والعميل */}
          <motion.path
            d="M 102 82 Q 180 28, 258 82"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="6 6"
            strokeLinecap="round"
            className="text-theme-primary"
            opacity="0.6"
            animate={{ strokeDashoffset: [0, -24] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "linear" }}
          />

          {/* وثيقة عقد التقسيط المشترك في المنتصف */}
          <g transform="translate(142, 66)">
            <motion.g
              animate={{ y: [0, -5, 0] }}
              transition={{
                duration: 3.4,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            >
              <rect
                x="0"
                y="0"
                width="76"
                height="96"
                rx="14"
                fill={softCard}
                stroke={softStroke}
                strokeWidth="2"
              />
              <rect
                x="14"
                y="18"
                width="34"
                height="6"
                rx="3"
                fill="currentColor"
                className="text-theme-primary"
              />
              <rect
                x="14"
                y="32"
                width="48"
                height="5"
                rx="2.5"
                fill={mutedLine}
              />
              <rect
                x="14"
                y="44"
                width="42"
                height="5"
                rx="2.5"
                fill={mutedLine}
              />
              <rect
                x="14"
                y="56"
                width="30"
                height="5"
                rx="2.5"
                fill={mutedLine}
              />
              <motion.circle
                cx="56"
                cy="76"
                r="15"
                fill="currentColor"
                className="text-theme-primary"
                animate={{ r: [15, 16.5, 15] }}
                transition={{
                  duration: 2.2,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
              <motion.path
                d="M 50 76 L 54.5 80.5 L 62.5 72"
                stroke="#FFFFFF"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.6, delay: 0.2 }}
              />
            </motion.g>
          </g>

          {/* الشخصية اليسرى: العميل */}
          <g transform="translate(86, 102)">
            <path
              d="M 22 72 L 18 126 L 28 126 L 33 78 L 39 126 L 49 126 L 44 72 Z"
              fill={darkNavy}
            />
            <motion.g
              animate={{ rotate: [0, 1.8, 0] }}
              transition={{
                duration: 3.6,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "33px 72px" }}
            >
              <path
                d="M 16 32 C 16 25, 22 21, 33 21 C 44 21, 50 25, 50 32 L 47 74 L 19 74 Z"
                fill={shirtWhite}
                stroke={softStroke}
                strokeWidth="1.5"
              />
              <path
                d="M 46 30 L 68 42 L 64 50 L 44 40 Z"
                fill={shirtWhite}
                stroke={softStroke}
                strokeWidth="1.5"
              />
              <circle cx="68" cy="46" r="4.5" fill="#F2BE9B" />
              <circle cx="33" cy="11" r="10.5" fill="#F2BE9B" />
              <path
                d="M 22.5 10 C 22.5 3, 28 -1, 35 0 C 41 1, 44 5, 43.5 10 C 40 7, 27 7, 22.5 10 Z"
                fill={hairColor}
              />
            </motion.g>
          </g>

          {/* الشخصية اليمنى: ممثل الشركة */}
          <g transform="translate(208, 100)">
            <path
              d="M 22 74 L 18 128 L 28 128 L 33 80 L 39 128 L 49 128 L 44 74 Z"
              fill={darkNavy}
            />
            <motion.g
              animate={{ rotate: [0, -1.8, 0] }}
              transition={{
                duration: 3.6,
                repeat: Infinity,
                ease: "easeInOut",
                delay: 0.4,
              }}
              style={{ transformOrigin: "33px 74px" }}
            >
              <path
                d="M 16 32 C 16 25, 22 21, 33 21 C 44 21, 50 25, 50 32 L 47 76 L 19 76 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <path d="M 29 21 L 33 33 L 37 21 Z" fill="#FFFFFF" />
              <path
                d="M 19 30 L -3 42 L 1 50 L 21 40 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <circle cx="-3" cy="46" r="4.5" fill="#E8AE88" />
              <circle cx="33" cy="11" r="10.5" fill="#E8AE88" />
              <path
                d="M 22.5 11 C 22 3, 28 -1, 35 0 C 42 1, 45 6, 43.5 12 C 41 7, 26 7, 22.5 11 Z"
                fill={hairColor}
              />
            </motion.g>
          </g>

          {/* نقاط وزخارف عائمة */}
          <motion.circle
            cx="180"
            cy="34"
            r="5"
            fill="currentColor"
            className="text-theme-primary"
            animate={{ cy: [34, 29, 34] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.circle
            cx="116"
            cy="56"
            r="3.5"
            fill="currentColor"
            className="text-theme-primary"
            opacity="0.65"
            animate={{ cy: [56, 51, 56] }}
            transition={{
              duration: 3.2,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.3,
            }}
          />
          <motion.circle
            cx="244"
            cy="56"
            r="3.5"
            fill="#10B981"
            opacity="0.8"
            animate={{ cy: [56, 51, 56] }}
            transition={{
              duration: 3.2,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.6,
            }}
          />

          <line
            x1="36"
            y1="230"
            x2="324"
            y2="230"
            stroke={softStroke}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      )}

      {/* =============================================================== */}
      {/* 2️⃣ الشريحة الثانية: التعامل المالي السلس والدفعات الواضحة         */}
      {/* =============================================================== */}
      {slideIndex === 1 && (
        <svg
          viewBox="0 0 360 265"
          className="w-full h-full overflow-visible"
          fill="none"
        >
          <motion.path
            d="M 65 155 C 55 95, 115 45, 185 50 C 255 55, 305 100, 295 160 C 285 215, 225 232, 175 230 C 120 228, 75 210, 65 155 Z"
            fill="currentColor"
            fillOpacity="0.1"
            className="text-theme-primary"
            animate={{ scale: [1, 1.03, 1] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
            style={{ transformOrigin: "180px 140px" }}
          />

          {/* بطاقة الدفع / المحفظة المالية في المنتصف */}
          <g transform="translate(132, 58)">
            <motion.g
              animate={{ y: [0, -5, 0] }}
              transition={{
                duration: 3.5,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            >
              <rect
                x="0"
                y="0"
                width="136"
                height="94"
                rx="18"
                fill={softCard}
                stroke={softStroke}
                strokeWidth="2"
              />
              <path
                d="M 0 18 C 0 8, 8 0, 18 0 L 118 0 C 128 0, 136 8, 136 18 L 136 30 L 0 30 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <circle cx="20" cy="15" r="4" fill="#FFFFFF" fillOpacity="0.85" />
              <rect
                x="32"
                y="12"
                width="44"
                height="6"
                rx="3"
                fill="#FFFFFF"
                fillOpacity="0.85"
              />
              <rect
                x="18"
                y="44"
                width="26"
                height="18"
                rx="5"
                fill="currentColor"
                fillOpacity="0.2"
                className="text-theme-primary"
              />
              <rect
                x="54"
                y="46"
                width="62"
                height="6"
                rx="3"
                fill={mutedLine}
              />
              <rect
                x="54"
                y="58"
                width="42"
                height="6"
                rx="3"
                fill={mutedLine}
              />
              <rect
                x="18"
                y="72"
                width="54"
                height="10"
                rx="5"
                fill="#10B981"
                fillOpacity="0.18"
              />
              <motion.circle
                cx="26"
                cy="77"
                r="3"
                fill="#10B981"
                animate={{ r: [3, 4.2, 3] }}
                transition={{
                  duration: 1.8,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
            </motion.g>
          </g>

          {/* عملات مالية عائمة */}
          <g transform="translate(246, 36)">
            <motion.g
              animate={{ y: [0, -7, 0], rotate: [-4, 4, -4] }}
              transition={{
                duration: 3,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "18px 18px" }}
            >
              <circle
                cx="18"
                cy="18"
                r="18"
                fill="currentColor"
                className="text-theme-primary"
              />
              <circle
                cx="18"
                cy="18"
                r="13"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeOpacity="0.7"
              />
              <text
                x="18"
                y="23"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="14"
                fontWeight="bold"
              >
                $
              </text>
            </motion.g>
          </g>

          <g transform="translate(278, 86)">
            <motion.g
              animate={{ y: [0, -5, 0], rotate: [4, -4, 4] }}
              transition={{
                duration: 2.6,
                repeat: Infinity,
                ease: "easeInOut",
                delay: 0.4,
              }}
              style={{ transformOrigin: "13px 13px" }}
            >
              <circle cx="13" cy="13" r="13" fill="#F59E0B" />
              <text
                x="13"
                y="17.5"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="11"
                fontWeight="bold"
              >
                $
              </text>
            </motion.g>
          </g>

          {/* الشخصية: تدير الدفعة المالية بمرونة */}
          <g transform="translate(76, 94)">
            <path
              d="M 24 76 L 18 134 L 29 134 L 36 82 L 43 134 L 54 134 L 48 76 Z"
              fill={darkNavy}
            />
            <motion.g
              animate={{ rotate: [0, 1.5, 0] }}
              transition={{
                duration: 3.4,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "36px 76px" }}
            >
              <path
                d="M 18 34 C 18 26, 24 22, 36 22 C 48 22, 54 26, 54 34 L 50 78 L 22 78 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <path
                d="M 50 32 L 78 24 L 81 33 L 52 43 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <circle cx="81" cy="28" r="5" fill="#F2BE9B" />
              <circle cx="36" cy="11" r="11" fill="#F2BE9B" />
              <path
                d="M 25 10 C 25 2, 31 -2, 38 -1 C 45 0, 48 5, 47 11 C 43 7, 29 7, 25 10 Z"
                fill={hairColor}
              />
            </motion.g>
          </g>

          {/* مؤشر صعود مالي أنيق */}
          <g transform="translate(216, 166)">
            <motion.g
              animate={{ y: [0, -3, 0] }}
              transition={{
                duration: 3.2,
                repeat: Infinity,
                ease: "easeInOut",
                delay: 0.2,
              }}
            >
              <rect
                x="0"
                y="0"
                width="74"
                height="44"
                rx="12"
                fill={softCard}
                stroke={softStroke}
                strokeWidth="1.8"
              />
              <motion.path
                d="M 14 30 L 28 20 L 40 25 L 58 12"
                stroke="#10B981"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
              <motion.circle
                cx="58"
                cy="12"
                r="3.5"
                fill="#10B981"
                animate={{ r: [3.5, 5, 3.5] }}
                transition={{
                  duration: 1.8,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
            </motion.g>
          </g>

          <line
            x1="40"
            y1="230"
            x2="320"
            y2="230"
            stroke={softStroke}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      )}

      {/* =============================================================== */}
      {/* 3️⃣ الشريحة الثالثة: سهولة الاستخدام ومتابعة العملاء بلمسة واحدة    */}
      {/* =============================================================== */}
      {slideIndex === 2 && (
        <svg
          viewBox="0 0 360 265"
          className="w-full h-full overflow-visible"
          fill="none"
        >
          <motion.circle
            cx="185"
            cy="135"
            r="95"
            fill="currentColor"
            fillOpacity="0.09"
            className="text-theme-primary"
            animate={{ r: [95, 100, 95] }}
            transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.circle
            cx="268"
            cy="76"
            r="24"
            fill={softBg}
            animate={{ cy: [76, 70, 76] }}
            transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.circle
            cx="88"
            cy="96"
            r="18"
            fill={softBg}
            animate={{ cy: [96, 90, 96] }}
            transition={{
              duration: 3.2,
              repeat: Infinity,
              ease: "easeInOut",
              delay: 0.3,
            }}
          />

          {/* شاشة هاتف ذكية أنيقة */}
          <g transform="translate(148, 38)">
            <motion.g
              animate={{ y: [0, -4, 0] }}
              transition={{
                duration: 3.6,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            >
              <rect
                x="0"
                y="0"
                width="104"
                height="182"
                rx="22"
                fill={softCard}
                stroke={darkNavy}
                strokeWidth="3.5"
              />
              <rect
                x="38"
                y="10"
                width="28"
                height="4"
                rx="2"
                fill={mutedLine}
              />

              {/* بطاقة علوية داخل الهاتف بلون الثيم */}
              <rect
                x="12"
                y="24"
                width="80"
                height="34"
                rx="10"
                fill="currentColor"
                className="text-theme-primary"
              />
              <circle cx="26" cy="41" r="7" fill="#FFFFFF" fillOpacity="0.9" />
              <rect
                x="38"
                y="35"
                width="42"
                height="5"
                rx="2.5"
                fill="#FFFFFF"
              />
              <rect
                x="38"
                y="44"
                width="28"
                height="4"
                rx="2"
                fill="#FFFFFF"
                fillOpacity="0.75"
              />

              {/* صفوف متابعة العملاء داخل الهاتف */}
              {[68, 102, 136].map((rowY, i) => (
                <g key={rowY} transform={`translate(12, ${rowY})`}>
                  <rect
                    x="0"
                    y="0"
                    width="80"
                    height="26"
                    rx="8"
                    fill={softBg}
                  />
                  <circle
                    cx="13"
                    cy="13"
                    r="6"
                    fill={i === 1 ? "currentColor" : mutedLine}
                    className={i === 1 ? "text-theme-primary" : ""}
                  />
                  <rect
                    x="24"
                    y="9"
                    width="32"
                    height="4"
                    rx="2"
                    fill={mutedLine}
                  />
                  <rect
                    x="24"
                    y="16"
                    width="20"
                    height="3.5"
                    rx="1.75"
                    fill={mutedLine}
                  />
                  <motion.circle
                    cx="68"
                    cy="13"
                    r="5"
                    fill="#10B981"
                    animate={{ r: [5, 6.2, 5] }}
                    transition={{
                      duration: 2,
                      repeat: Infinity,
                      ease: "easeInOut",
                      delay: i * 0.4,
                    }}
                  />
                </g>
              ))}
            </motion.g>
          </g>

          {/* شارة إشعار/تذكير عائمة */}
          <g transform="translate(234, 52)">
            <motion.g
              animate={{ y: [0, -6, 0], scale: [1, 1.06, 1] }}
              transition={{
                duration: 2.8,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "18px 18px" }}
            >
              <circle
                cx="18"
                cy="18"
                r="18"
                fill="currentColor"
                className="text-theme-primary"
              />
              <path
                d="M 12 18 L 16 22 L 24 14"
                stroke="#FFFFFF"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </motion.g>
          </g>

          {/* الشخصية: تستخدم التطبيق بسهولة بلمسة واحدة */}
          <g transform="translate(82, 96)">
            <path
              d="M 22 74 L 17 132 L 28 132 L 34 80 L 40 132 L 51 132 L 46 74 Z"
              fill={darkNavy}
            />
            <motion.g
              animate={{ rotate: [0, 1.5, 0] }}
              transition={{
                duration: 3.2,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              style={{ transformOrigin: "34px 74px" }}
            >
              <path
                d="M 16 34 C 16 26, 22 22, 34 22 C 46 22, 52 26, 52 34 L 48 76 L 20 76 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <path
                d="M 48 32 L 78 24 L 81 33 L 50 42 Z"
                fill="currentColor"
                className="text-theme-primary"
              />
              <circle cx="81" cy="28" r="4.8" fill="#F2BE9B" />
              <motion.circle
                cx="81"
                cy="28"
                r="8"
                stroke="currentColor"
                strokeWidth="2"
                className="text-theme-primary"
                animate={{ r: [7, 16], opacity: [0.85, 0] }}
                transition={{
                  duration: 1.8,
                  repeat: Infinity,
                  ease: "easeOut",
                }}
              />
              <circle cx="34" cy="11" r="10.8" fill="#F2BE9B" />
              <path
                d="M 23 11 C 23 3, 29 -1, 36 0 C 43 1, 46 6, 45 12 C 41 7, 27 7, 23 11 Z"
                fill={hairColor}
              />
            </motion.g>
          </g>

          <line
            x1="40"
            y1="230"
            x2="320"
            y2="230"
            stroke={softStroke}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      )}
    </div>
  );
}

export default function LoginPage() {
  // 📲 توجيه العميل مباشرة لكشف حسابه عند فتح الأيقونة من الشاشة الرئيسية
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    const savedStatementToken = localStorage.getItem(
      "aqsatak_customer_statement_token"
    );
    const hasCompanySession = Boolean(localStorage.getItem("active_session"));

    if (
      isStandalone &&
      savedStatementToken &&
      savedStatementToken.trim().length > 0 &&
      !hasCompanySession
    ) {
      window.location.replace(
        `/statement?k=${encodeURIComponent(savedStatementToken.trim())}`
      );
    }
  }, []);

  // 📱 مراحل الواجهة على الهاتف:
  // 1) onboarding (3 شرائح) -> 2) welcome (بوابة الدخول السريع) -> 3) auth (نموذج البريد وكلمة المرور)
  const [mobileView, setMobileView] = useState<
    "onboarding" | "welcome" | "auth"
  >("onboarding");
  const [currentSlide, setCurrentSlide] = useState<number>(0);
  const [slideDirection, setSlideDirection] = useState<number>(1);
  const [isCarouselPaused, setIsCarouselPaused] = useState<boolean>(false);

  // التبويب النشط داخل نموذج المصادقة (تسجيل الدخول | حساب جديد)
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [isCompanyAuthenticated, setIsCompanyAuthenticated] = useState(false);

  // ✨ شاشة الترحيب الافتتاحية باللوغو + اكتشاف الوضع الليلي/النهاري
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [showRestOfWordmark, setShowRestOfWordmark] = useState<boolean>(false);
  const [skipInitialPop, setSkipInitialPop] = useState<boolean>(false);
  const [skipWordmarkAnim, setSkipWordmarkAnim] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);

  // 🎨 حالة الثيم المخصص المطبق على السستم
  const [colorTheme, setColorTheme] = useState<string>("orange");

  // 1. بيانات دخول الشركة
  const [companyNameInput, setCompanyNameInput] = useState("");
  const [companyEmail, setCompanyEmail] = useState("");
  const [companyPassword, setCompanyPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // 2. اختيار الموظف والرمز PIN / كلمة المرور (بدون تخزين أسرار في حالة React)
  const [employees, setEmployees] = useState<SafeSystemUser[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>("admin_owner");
  const [empPinCode, setEmpPinCode] = useState("");
  const [showPinCode, setShowPinCode] = useState(false);

  // 🔒 حالة تفعيل رمز PIN الخاص بمدير الشركة (التحقق يتم مباشرة من Firestore)
  const [requireAdminPin, setRequireAdminPin] = useState<boolean>(false);

  // 🛡️ منع onAuthStateChanged من التداخل أثناء التسجيل أو الدخول اليدوي
  const isAuthFlowActiveRef = useRef<boolean>(false);
  const isRedirectPendingRef = useRef<boolean>(false);

  // 🗂️ الحسابات المحفوظة للتبديل السريع
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [quickPinAccount, setQuickPinAccount] = useState<SavedAccount | null>(
    null
  );
  const [quickPinValue, setQuickPinValue] = useState("");
  const [quickCompanyPassword, setQuickCompanyPassword] = useState("");
  const [quickNeedsPin, setQuickNeedsPin] = useState(false);
  const [quickNeedsPassword, setQuickNeedsPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [error, setError] = useState("");

  const resetQuickPrompt = () => {
    setQuickPinAccount(null);
    setQuickPinValue("");
    setQuickCompanyPassword("");
    setQuickNeedsPin(false);
    setQuickNeedsPassword(false);
  };

  // 🔄 دوال التنقل اليدوي والتلقائي بين الشرائح
  const goToSlide = useCallback((targetIndex: number) => {
    setCurrentSlide((prev) => {
      if (targetIndex === prev) return prev;
      setSlideDirection(targetIndex > prev ? 1 : -1);
      return targetIndex;
    });
  }, []);

  const goNextSlide = useCallback(() => {
    setSlideDirection(1);
    setCurrentSlide((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
  }, []);

  const goPrevSlide = useCallback(() => {
    setSlideDirection(-1);
    setCurrentSlide((prev) =>
      prev === 0 ? ONBOARDING_SLIDES.length - 1 : prev - 1
    );
  }, []);

  // ⏱️ المؤقت التلقائي لتقليب الشرائح (يتوقف عند التفاعل ويعيد الضبط عند الاختيار اليدوي)
  useEffect(() => {
    if (showSplash || isCarouselPaused) return;

    const timer = setInterval(() => {
      setSlideDirection(1);
      setCurrentSlide((prev) => (prev + 1) % ONBOARDING_SLIDES.length);
    }, AUTO_SLIDE_INTERVAL);

    return () => clearInterval(timer);
  }, [currentSlide, showSplash, isCarouselPaused]);

  // حساب قوة كلمة المرور لإنشاء حساب جديد
  const getPasswordStrength = (pwd: string) => {
    if (!pwd) return 0;
    let score = 0;
    if (pwd.length >= 6) score++;
    if (pwd.length >= 8) score++;
    if (/[A-Z]/.test(pwd) && /[0-9]/.test(pwd)) score++;
    if (/[^A-Za-z0-9]/.test(pwd) || pwd.length >= 12) score++;
    return Math.max(1, score);
  };
  const passwordStrength = getPasswordStrength(companyPassword);

  // تبديل الوضع الليلي / النهاري
  const handleToggleDarkMode = () => {
    const nextDark = !isDarkMode;
    setIsDarkMode(nextDark);
    if (typeof window !== "undefined") {
      document.documentElement.classList.toggle("dark", nextDark);
      document.body.classList.toggle("dark", nextDark);
      localStorage.setItem("theme", nextDark ? "dark" : "light");
    }
  };

  // ✨ التحكم بمراحل حركة شاشة الترحيب باللوغو (Splash Screen)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    const savedStatementToken = localStorage.getItem(
      "aqsatak_customer_statement_token"
    );
    if (
      isStandalone &&
      savedStatementToken &&
      !localStorage.getItem("active_session")
    ) {
      setShowSplash(false);
      return;
    }

    const checkDarkMode = () => {
      const htmlEl = document.documentElement;
      const savedMode =
        localStorage.getItem("theme") || localStorage.getItem("app_mode");
      const hasDarkClass =
        htmlEl.classList.contains("dark") ||
        document.body.classList.contains("dark");
      const systemDark =
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      setIsDarkMode(
        hasDarkClass || savedMode === "dark" || (!savedMode && systemDark)
      );
    };

    checkDarkMode();

    const observer = new MutationObserver(checkDarkMode);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaQuery.addEventListener("change", checkDarkMode);

    const win = window as any;
    const now = Date.now();
    const existingStart: number = win.__aqsatakSplashStart || 0;
    const elapsed = existingStart ? now - existingStart : 0;

    if (existingStart && elapsed >= 2500) {
      setShowSplash(false);
      return () => {
        observer.disconnect();
        mediaQuery.removeEventListener("change", checkDarkMode);
      };
    }

    if (!existingStart) {
      win.__aqsatakSplashStart = now;
    } else {
      if (elapsed > 80) setSkipInitialPop(true);
      if (elapsed >= 650) {
        setSkipWordmarkAnim(true);
        setShowRestOfWordmark(true);
      }
    }

    const revealDelay = Math.max(0, 650 - elapsed);
    const splashDelay = Math.max(0, 2500 - elapsed);

    const revealTimer = setTimeout(() => {
      setShowRestOfWordmark(true);
    }, revealDelay);

    const splashTimer = setTimeout(() => {
      setShowSplash(false);
    }, splashDelay);

    return () => {
      observer.disconnect();
      mediaQuery.removeEventListener("change", checkDarkMode);
      clearTimeout(revealTimer);
      clearTimeout(splashTimer);
    };
  }, []);

  // 🎨 استرجاع وتطبيق ثيم الألوان المخصص ومزامنة الحسابات المحفوظة بين التبويبات
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedTheme = sanitizeThemeName(
        localStorage.getItem("app_color_theme")
      );
      setColorTheme(savedTheme);
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.body.setAttribute("data-theme", savedTheme);

      const syncAccounts = () => setSavedAccounts(getSavedAccounts());
      const handleStorage = (e: StorageEvent) => {
        if (e.key === "aqsatk_saved_accounts") {
          syncAccounts();
        }
      };

      syncAccounts();
      window.addEventListener("aqsatk_accounts_updated", syncAccounts);
      window.addEventListener("storage", handleStorage);
      return () => {
        window.removeEventListener("aqsatk_accounts_updated", syncAccounts);
        window.removeEventListener("storage", handleStorage);
      };
    }
  }, []);

  // 🎨 تحديث الثيم ديناميكياً عند تغيير اختيار الموظف
  const handleEmployeeSelectionChange = (empId: string) => {
    setSelectedEmpId(empId);
    setEmpPinCode("");
    setError("");

    if (typeof window !== "undefined") {
      let targetTheme = "orange";

      if (empId === "admin_owner") {
        targetTheme = sanitizeThemeName(
          localStorage.getItem("app_color_theme")
        );
      } else {
        const emp = employees.find((e) => e.id === empId);
        const empKey = emp?.id || emp?.username;
        targetTheme = sanitizeThemeName(
          (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) ||
            localStorage.getItem("app_color_theme")
        );
      }

      setColorTheme(targetTheme);
      document.documentElement.setAttribute("data-theme", targetTheme);
      document.body.setAttribute("data-theme", targetTheme);
    }
  };

  // جلب بيانات الشركة وقراءة إعداد رمز PIN للأدمن بدون تخزين أي كلمات مرور محلياً
  const loadCompanyData = async (
    ownerUid: string,
    authMethod: "password" | "google" = "password"
  ): Promise<boolean> => {
    try {
      setLoadingEmployees(true);
      setError("");

      if (!auth.currentUser || auth.currentUser.uid !== ownerUid) {
        setIsCompanyAuthenticated(false);
        return false;
      }

      const userDocRef = doc(db, "users", ownerUid);
      const userDocSnap = await getDoc(userDocRef);

      if (!userDocSnap.exists()) {
        try {
          await setDoc(userDocRef, {
            email: auth.currentUser?.email || "",
            name: auth.currentUser?.displayName || "",
            status: "pending",
            role: "user",
            requireAdminPin: false,
            adminPin: "",
            createdAt: serverTimestamp(),
          });
        } finally {
          await signOut(auth).catch(() => {});
        }
        setIsCompanyAuthenticated(false);
        setRequireAdminPin(false);
        window.location.href = "/pending";
        return true;
      }

      const data = userDocSnap.data();
      if (isBlockedAccountStatus(data.status)) {
        const isPending =
          String(data.status || "").trim().toLowerCase() === "pending";
        setIsCompanyAuthenticated(false);
        setRequireAdminPin(false);
        setEmployees([]);
        await signOut(auth).catch(() => {});
        if (isPending) {
          window.location.href = "/pending";
          return true;
        }
        setError("حساب الشركة موقوف أو معطل، يرجى التواصل مع الدعم.");
        return false;
      }

      const isPinRequired = isOwnerPinEnabled(data);
      setRequireAdminPin(isPinRequired);

      const meta = await fetchBranchMetadata(
        ownerUid,
        auth.currentUser?.email || companyEmail
      );
      saveAccountToVault({
        id: `owner_${ownerUid}`,
        type: "owner",
        ownerUid,
        email: (auth.currentUser?.email || companyEmail).trim().toLowerCase(),
        companyName: meta.companyName,
        displayName: "مدير النظام (المالك)",
        logoUrl: meta.logoUrl,
        authMethod,
        requiresPin: isPinRequired,
        lastUsedAt: Date.now(),
      });
      setSavedAccounts(getSavedAccounts());

      const q = query(
        collection(db, "system_users"),
        where("ownerUid", "==", ownerUid)
      );
      const snap = await getDocs(q);

      const list: SafeSystemUser[] = [];
      snap.forEach((docSnap) => {
        const empRaw = docSnap.data();
        if (
          isBlockedAccountStatus(empRaw.status) ||
          empRaw.isActive === false ||
          empRaw.disabled === true
        ) {
          return;
        }
        const safeEmp = stripSensitiveUserFields(empRaw);
        list.push({ ...safeEmp, id: docSnap.id } as SafeSystemUser);
      });

      setEmployees(list);
      setSelectedEmpId((prev) =>
        prev === "admin_owner" || list.some((emp) => emp.id === prev)
          ? prev
          : "admin_owner"
      );
      setIsCompanyAuthenticated(true);
      setMobileView("auth");

      // لا يتم التوجيه التلقائي إلا إذا لم يوجد موظفون وكان رمز PIN للمالك متوقفاً
      if (list.length === 0 && !isPinRequired) {
        const sessionData = JSON.stringify({
          role: "admin",
          name: "مدير النظام",
        });
        sessionStorage.setItem("active_session", sessionData);
        localStorage.setItem("active_session", sessionData);

        window.location.href = "/dashboard";
        return true;
      }

      return false;
    } catch (err: any) {
      console.error("خطأ في جلب بيانات الشركة:", err?.code || err?.message);
      setIsCompanyAuthenticated(false);
      setError("حدث خطأ أثناء تحميل بيانات الشركة والموظفين.");
      return false;
    } finally {
      setLoadingEmployees(false);
    }
  };

  // دالة مشتركة لإكمال التحقق بعد نجاح Google (Popup أو Redirect)
  const finalizeGoogleUserSession = async (
    user: NonNullable<typeof auth.currentUser>
  ): Promise<boolean> => {
    const userDocRef = doc(db, "users", user.uid);
    const userDocSnap = await getDoc(userDocRef);

    if (!userDocSnap.exists()) {
      try {
        await setDoc(userDocRef, {
          email: user.email,
          name: user.displayName || "",
          status: "pending",
          role: "user",
          requireAdminPin: false,
          adminPin: "",
          createdAt: serverTimestamp(),
        });
      } finally {
        await signOut(auth).catch(() => {});
      }

      isAuthFlowActiveRef.current = true;
      window.location.href = "/pending";
      return true;
    }

    const userData = userDocSnap.data();
    if (isBlockedAccountStatus(userData?.status)) {
      const isPending =
        String(userData?.status || "").trim().toLowerCase() === "pending";
      await signOut(auth).catch(() => {});
      if (isPending) {
        isAuthFlowActiveRef.current = true;
        window.location.href = "/pending";
        return true;
      }
      setError("حساب الشركة موقوف أو معطل، يرجى التواصل مع الدعم.");
      return false;
    }

    handleEmployeeSelectionChange("admin_owner");
    const redirecting = await loadCompanyData(user.uid, "google");
    if (redirecting) {
      isAuthFlowActiveRef.current = true;
    }
    return redirecting;
  };

  // التقاط نتيجة signInWithRedirect عند العودة من Google + إكمال التبديل المعلق + انتظار onAuthStateChanged عند رجوع null
  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;
    const pendingFlag =
      sessionStorage.getItem("aqsatak_google_redirect_pending") === "true" ||
      sessionStorage.getItem("aqsatk_switch_pending_target") !== null;

    if (pendingFlag) {
      isRedirectPendingRef.current = true;
      isAuthFlowActiveRef.current = true;
      setLoading(true);
    }

    const waitForAuthStateUser = (timeoutMs = 4000) =>
      new Promise<typeof auth.currentUser>((resolve) => {
        if (auth.currentUser) {
          resolve(auth.currentUser);
          return;
        }
        let settled = false;
        const unsub = auth.onAuthStateChanged((u) => {
          if (settled) return;
          if (u) {
            settled = true;
            clearTimeout(timer);
            unsub();
            resolve(u);
          }
        });
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          unsub();
          resolve(auth.currentUser || null);
        }, timeoutMs);
      });

    getRedirectResult(auth)
      .then(async (result) => {
        if (cancelled) return;
        sessionStorage.removeItem("aqsatak_google_redirect_pending");

        let resolvedUser = result?.user || auth.currentUser || null;
        if (!resolvedUser && pendingFlag) {
          resolvedUser = await waitForAuthStateUser(4000);
        }
        if (cancelled) return;

        if (resolvedUser) {
          isRedirectPendingRef.current = true;
          isAuthFlowActiveRef.current = true;
          setLoading(true);

          const switched = await completePendingSwitchRedirect(resolvedUser.uid);
          if (cancelled) return;
          if (switched) return;

          const redirecting = await finalizeGoogleUserSession(resolvedUser);
          if (!cancelled && !redirecting) {
            isAuthFlowActiveRef.current = false;
          }
        } else if (pendingFlag) {
          sessionStorage.removeItem("aqsatk_switch_pending_target");
          sessionStorage.removeItem("switching_account");
          setError(
            "تعذر إكمال تسجيل الدخول بحساب Google بعد التحويل (code: no-result, message: لم يتم استلام جلسة المستخدم بعد العودة من Google)."
          );
          isAuthFlowActiveRef.current = false;
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        sessionStorage.removeItem("aqsatak_google_redirect_pending");
        sessionStorage.removeItem("aqsatk_switch_pending_target");
        sessionStorage.removeItem("switching_account");

        const code = String(err?.code || "unknown");
        const message = String(err?.message || "لا توجد تفاصيل إضافية");
        console.error("خطأ نتيجة Google Redirect:", code, message);

        if (code === "auth/account-exists-with-different-credential") {
          setError(
            `هذا البريد مرتبط بطريقة دخول أخرى مسبقاً (${code}: ${message}).`
          );
        } else if (code === "auth/network-request-failed") {
          setError(
            `تعذر الاتصال بالشبكة، يرجى التحقق من الإنترنت (${code}: ${message}).`
          );
        } else if (code === "auth/web-storage-unsupported") {
          setError(
            `المتصفح يمنع تخزين الجلسة (Web Storage) (${code}: ${message}).`
          );
        } else if (pendingFlag || err?.code) {
          setError(
            `تعذر إكمال تسجيل الدخول بحساب Google بعد التحويل (${code}: ${message}).`
          );
        }
        isAuthFlowActiveRef.current = false;
      })
      .finally(() => {
        if (cancelled) return;
        isRedirectPendingRef.current = false;
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (isRedirectPendingRef.current) return;
      if (sessionStorage.getItem("switching_account") === "true") return;
      if (isAuthFlowActiveRef.current) return;

      if (user) {
        try {
          const userDocSnap = await getDoc(doc(db, "users", user.uid));
          if (isAuthFlowActiveRef.current) return;

          if (!userDocSnap.exists()) {
            setIsCompanyAuthenticated(false);
            setRequireAdminPin(false);
            setEmployees([]);
            return;
          }

          const status = userDocSnap.data()?.status;
          if (isBlockedAccountStatus(status)) {
            setIsCompanyAuthenticated(false);
            setRequireAdminPin(false);
            setEmployees([]);
            await signOut(auth).catch(() => {});
            return;
          }

          const providerId = user.providerData?.[0]?.providerId;
          await loadCompanyData(
            user.uid,
            providerId === "google.com" ? "google" : "password"
          );
        } catch (err: any) {
          console.error(
            "خطأ في التحقق من حالة الحساب:",
            err?.code || err?.message
          );
          setIsCompanyAuthenticated(false);
        }
      } else {
        setIsCompanyAuthenticated(false);
        setRequireAdminPin(false);
        setEmployees([]);
        setEmpPinCode("");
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
    resetQuickPrompt();
    isAuthFlowActiveRef.current = true;
    let shouldKeepAuthGuard = false;

    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    const isTabletOrMobile =
      typeof navigator !== "undefined" &&
      /Android|iPhone|iPad|iPod|HarmonyOS|Honor|Mobile|Tablet/i.test(
        navigator.userAgent
      );

    const startRedirect = async () => {
      sessionStorage.setItem("aqsatak_google_redirect_pending", "true");
      isRedirectPendingRef.current = true;
      shouldKeepAuthGuard = true;
      await signInWithRedirect(auth, provider);
    };

    try {
      // على الهواتف والأجهزة اللوحية (مثل Honor Pad) نبدأ بـ Redirect مباشرة لتفادي فشل الـ callback بعد الـ Popup
      if (isTabletOrMobile) {
        await startRedirect();
        return;
      }

      const result = await signInWithPopup(auth, provider);
      shouldKeepAuthGuard = await finalizeGoogleUserSession(result.user);
    } catch (err: any) {
      const code = String(err?.code || "");
      console.error("خطأ تسجيل Google:", code || err?.message);

      const popupFallbackCodes = new Set([
        "auth/popup-blocked",
        "auth/popup-closed-by-user",
        "auth/cancelled-popup-request",
        "auth/operation-not-supported-in-this-environment",
        "auth/web-storage-unsupported",
        "auth/internal-error",
      ]);

      if (!isTabletOrMobile && popupFallbackCodes.has(code)) {
        try {
          await startRedirect();
          return;
        } catch (redirectErr: any) {
          sessionStorage.removeItem("aqsatak_google_redirect_pending");
          isRedirectPendingRef.current = false;
          shouldKeepAuthGuard = false;
          console.error(
            "فشل التحويل إلى Redirect:",
            redirectErr?.code || redirectErr?.message
          );
          setError(
            `تعذر فتح مسار التحويل لحساب Google (${redirectErr?.code || "redirect-error"}).`
          );
        }
      } else if (code === "auth/account-exists-with-different-credential") {
        setError("هذا البريد مرتبط بطريقة دخول أخرى مسبقاً.");
      } else if (code === "auth/network-request-failed") {
        setError("تعذر الاتصال بالشبكة، يرجى التحقق من الإنترنت.");
      } else {
        setError(`حدث خطأ أثناء الاتصال بحساب Google (${code || "unknown"}).`);
      }
    } finally {
      if (!shouldKeepAuthGuard) {
        isAuthFlowActiveRef.current = false;
        setLoading(false);
      }
    }
  };

  // تسجيل دخول حساب الشركة العادي
  const handleCompanyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    resetQuickPrompt();

    const cleanEmail = companyEmail.trim().toLowerCase();

    if (isNewAccount) {
      if (!companyNameInput.trim()) {
        setError("يرجى إدخال اسم المكتب أو الشركة.");
        return;
      }
      if (companyPassword.length < 8) {
        setError(
          "يرجى اختيار كلمة مرور مكونة من 8 أحرف على الأقل لحماية حسابك."
        );
        return;
      }
      if (!acceptedTerms) {
        setError("يرجى الموافقة على شروط الاستخدام وسياسة الخصوصية للمتابعة.");
        return;
      }
    } else {
      const loginLock = checkAuthLockout(`company_login_${cleanEmail}`);
      if (loginLock.locked) {
        setError(
          `تم إيقاف المحاولات مؤقتاً. أعد المحاولة بعد ${loginLock.remainingSec} ثانية.`
        );
        return;
      }
    }

    setLoading(true);
    isAuthFlowActiveRef.current = true;
    let shouldKeepAuthGuard = false;
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");

    try {
      if (isNewAccount) {
        const userCredential = await createUserWithEmailAndPassword(
          auth,
          cleanEmail,
          companyPassword
        );
        const user = userCredential.user;

        try {
          await setDoc(doc(db, "users", user.uid), {
            email: user.email,
            name: companyNameInput.trim(),
            companyName: companyNameInput.trim(),
            status: "pending",
            role: "user",
            requireAdminPin: false,
            adminPin: "",
            createdAt: serverTimestamp(),
          });
        } finally {
          await signOut(auth).catch(() => {});
        }

        setCompanyPassword("");
        shouldKeepAuthGuard = true;
        window.location.href = "/pending";
        return;
      } else {
        const userCredential = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          companyPassword
        );
        clearFailedAuthAttempts(`company_login_${cleanEmail}`);
        const user = userCredential.user;

        const userDocRef = doc(db, "users", user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (!userDocSnap.exists()) {
          try {
            await setDoc(userDocRef, {
              email: user.email || cleanEmail,
              name: "",
              status: "pending",
              role: "user",
              requireAdminPin: false,
              adminPin: "",
              createdAt: serverTimestamp(),
            });
          } finally {
            await signOut(auth).catch(() => {});
          }

          setCompanyPassword("");
          shouldKeepAuthGuard = true;
          window.location.href = "/pending";
          return;
        }

        const userData = userDocSnap.data();
        if (isBlockedAccountStatus(userData.status)) {
          const isPending =
            String(userData.status || "").trim().toLowerCase() === "pending";
          await signOut(auth).catch(() => {});
          if (isPending) {
            setError("حساب الشركة قيد الانتظار ولم يتم تفعيله بعد.");
          } else {
            setError("حساب الشركة موقوف أو معطل.");
          }
          return;
        }

        setCompanyPassword("");
        handleEmployeeSelectionChange("admin_owner");
        const redirecting = await loadCompanyData(user.uid, "password");
        if (redirecting) {
          shouldKeepAuthGuard = true;
        }
      }
    } catch (err: any) {
      console.error("خطأ تسجيل دخول الشركة:", err?.code || err?.message);
      const code = String(err?.code || "");

      if (isNewAccount) {
        if (code === "auth/email-already-in-use") {
          setError("البريد الإلكتروني مسجل مسبقاً.");
        } else if (code === "auth/weak-password") {
          setError("كلمة المرور ضعيفة، استخدم 8 أحرف على الأقل مع أرقام.");
        } else if (code === "auth/invalid-email") {
          setError("صيغة البريد الإلكتروني غير صحيحة.");
        } else {
          setError(
            "تعذر إنشاء الحساب، تأكد من صحة البيانات واتصالك بالإنترنت."
          );
        }
      } else {
        if (code === "auth/too-many-requests") {
          setError(
            "تم إيقاف المحاولات مؤقتاً لكثرة المحاولات الخاطئة، انتظر قليلاً."
          );
        } else if (code === "auth/network-request-failed") {
          setError("تعذر الاتصال بالشبكة، يرجى التحقق من الإنترنت.");
        } else {
          const attempt = recordFailedAuthAttempt(`company_login_${cleanEmail}`);
          if (attempt.locked) {
            setError(
              `تم إيقاف المحاولات مؤقتاً. أعد المحاولة بعد ${attempt.remainingSec} ثانية.`
            );
          } else {
            setError(
              "البريد الإلكتروني أو كلمة المرور الخاصة بالشركة غير صحيحة."
            );
          }
        }
      }
    } finally {
      if (!shouldKeepAuthGuard) {
        isAuthFlowActiveRef.current = false;
      }
      setLoading(false);
    }
  };

  // دخول المستخدم (مع إعادة التحقق المباشر من Firestore لكل من المالك والموظف)
  const handleEmployeeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const currentUid = auth.currentUser?.uid;
    if (!currentUid) {
      setIsCompanyAuthenticated(false);
      setError("انتهت جلسة الشركة، يرجى تسجيل الدخول مجدداً.");
      return;
    }

    setLoading(true);
    let isRedirecting = false;

    try {
      // التحقق من حالة حساب الشركة الحالية مباشرة قبل أي دخول
      const ownerSnap = await getDoc(doc(db, "users", currentUid));
      if (!ownerSnap.exists() || isBlockedAccountStatus(ownerSnap.data()?.status)) {
        await signOut(auth).catch(() => {});
        setIsCompanyAuthenticated(false);
        setRequireAdminPin(false);
        setEmployees([]);
        setError("حساب الشركة غير مفعل أو موقوف حالياً.");
        return;
      }

      const ownerData = ownerSnap.data();

      if (selectedEmpId === "admin_owner") {
        const freshPinRequired = isOwnerPinEnabled(ownerData);
        setRequireAdminPin(freshPinRequired);
        updateSavedAccountPinState(currentUid, freshPinRequired);

        if (freshPinRequired) {
          const lockKey = `owner_pin_${currentUid}`;
          const lockState = checkAuthLockout(lockKey);
          if (lockState.locked) {
            setError(
              `تم إيقاف محاولات رمز PIN مؤقتاً. أعد المحاولة بعد ${lockState.remainingSec} ثانية.`
            );
            return;
          }

          const enteredPin = empPinCode.trim();
          if (!enteredPin) {
            setError("يرجى إدخال رمز PIN الخاص بالمالك أولاً.");
            return;
          }

          const validPin = String(ownerData.adminPin || "").trim();
          if (!validPin || !safeEqual(enteredPin, validPin)) {
            const attempt = recordFailedAuthAttempt(lockKey);
            if (attempt.locked) {
              setError(
                `تم إيقاف محاولات رمز PIN مؤقتاً. انتظر ${attempt.remainingSec} ثانية.`
              );
            } else {
              setError(
                `رمز PIN الخاص بالمالك غير صحيح! (المحاولات المتبقية: ${attempt.attemptsLeft})`
              );
            }
            return;
          }

          clearFailedAuthAttempts(lockKey);
        }

        const meta = await fetchBranchMetadata(
          currentUid,
          auth.currentUser?.email || undefined
        );
        saveAccountToVault({
          id: `owner_${currentUid}`,
          type: "owner",
          ownerUid: currentUid,
          email: (auth.currentUser?.email || "").toLowerCase(),
          companyName: meta.companyName,
          displayName: "مدير النظام (المالك)",
          logoUrl: meta.logoUrl,
          authMethod:
            auth.currentUser?.providerData?.[0]?.providerId === "google.com"
              ? "google"
              : "password",
          requiresPin: freshPinRequired,
          lastUsedAt: Date.now(),
        });

        const sessionData = JSON.stringify({
          role: "admin",
          name: "مدير النظام",
        });
        sessionStorage.setItem("active_session", sessionData);
        localStorage.setItem("active_session", sessionData);
        setEmpPinCode("");

        isAuthFlowActiveRef.current = true;
        isRedirecting = true;
        window.location.href = "/dashboard";
        return;
      }

      // التحقق المباشر من حساب الموظف في Firestore
      const matchedEmp = employees.find((emp) => emp.id === selectedEmpId);
      if (!matchedEmp || !matchedEmp.id) {
        setError("يرجى اختيار الموظف من القائمة.");
        return;
      }

      const enteredEmpPwd = empPinCode.trim();
      if (!enteredEmpPwd) {
        setError("يرجى إدخال كلمة المرور الخاصة بالموظف أولاً.");
        return;
      }

      const empLockKey = `emp_pwd_${currentUid}_${matchedEmp.id}`;
      const empLockState = checkAuthLockout(empLockKey);
      if (empLockState.locked) {
        setError(
          `تم إيقاف محاولات الدخول لهذا الموظف مؤقتاً. أعد المحاولة بعد ${empLockState.remainingSec} ثانية.`
        );
        return;
      }

      const empSnap = await getDoc(doc(db, "system_users", matchedEmp.id));
      if (!empSnap.exists()) {
        setEmployees((prev) => prev.filter((item) => item.id !== matchedEmp.id));
        setSelectedEmpId("admin_owner");
        setError("حساب الموظف غير موجود أو تم حذفه.");
        return;
      }

      const empRaw = empSnap.data();
      if (
        empRaw.ownerUid !== currentUid ||
        isBlockedAccountStatus(empRaw.status) ||
        empRaw.isActive === false ||
        empRaw.disabled === true
      ) {
        setError("حساب الموظف موقوف أو غير مصرح له بالدخول حالياً.");
        return;
      }

      const storedPassword =
        empRaw.password !== undefined && empRaw.password !== null
          ? String(empRaw.password).trim()
          : "";

      if (!storedPassword || !safeEqual(storedPassword, enteredEmpPwd)) {
        const attempt = recordFailedAuthAttempt(empLockKey);
        if (attempt.locked) {
          setError(
            `تم إيقاف محاولات الدخول مؤقتاً. انتظر ${attempt.remainingSec} ثانية.`
          );
        } else {
          setError(
            `كلمة المرور الخاصة بالموظف غير صحيحة! (المحاولات المتبقية: ${attempt.attemptsLeft})`
          );
        }
        return;
      }

      clearFailedAuthAttempts(empLockKey);

      const safeEmp = {
        ...stripSensitiveUserFields(empRaw),
        id: empSnap.id,
        role: "employee",
      };

      const empKey = safeEmp.id || (safeEmp as Record<string, any>).username;
      const empTheme = sanitizeThemeName(
        (empKey && localStorage.getItem(`user_color_theme_${empKey}`)) ||
          localStorage.getItem("app_color_theme")
      );
      localStorage.setItem("app_color_theme", empTheme);

      const meta = await fetchBranchMetadata(
        currentUid,
        auth.currentUser?.email || undefined
      );
      saveAccountToVault({
        id: `emp_${currentUid}_${empKey}`,
        type: "employee",
        ownerUid: currentUid,
        email: (auth.currentUser?.email || "").toLowerCase(),
        companyName: meta.companyName,
        displayName: (safeEmp as Record<string, any>).name || matchedEmp.name,
        logoUrl: meta.logoUrl,
        authMethod:
          auth.currentUser?.providerData?.[0]?.providerId === "google.com"
            ? "google"
            : "password",
        employeeData: safeEmp,
        lastUsedAt: Date.now(),
      });

      const empData = JSON.stringify(safeEmp);
      sessionStorage.setItem("active_session", empData);
      localStorage.setItem("active_session", empData);
      setEmpPinCode("");

      const perms = (safeEmp as Record<string, any>).permissions || {};
      let targetRoute = "/customers";
      if (perms.canViewDashboard) targetRoute = "/dashboard";
      else if (perms.canManageStore) targetRoute = "/inventory";
      else if (perms.canManageCustomers) targetRoute = "/customers";
      else if (perms.canViewTreasury) targetRoute = "/treasury";

      isAuthFlowActiveRef.current = true;
      isRedirecting = true;
      window.location.href = targetRoute;
    } catch (err: any) {
      console.error("خطأ تسجيل دخول المستخدم:", err?.code || err?.message);
      setError("حدث خطأ أثناء التحقق من بيانات الدخول، حاول مجدداً.");
    } finally {
      if (!isRedirecting) {
        setLoading(false);
      }
    }
  };

  // ⚡ الدخول السريع من قائمة الحسابات المحفوظة (بدون حفظ كلمات مرور)
  const handleQuickAccountClick = async (acc: SavedAccount) => {
    setError("");
    resetQuickPrompt();

    const isSameCompany = auth.currentUser?.uid === acc.ownerUid;
    const needsPass = !isSameCompany && acc.authMethod === "password";
    const needsPin = acc.type === "owner" && acc.requiresPin === true;

    if (needsPass || needsPin) {
      setQuickPinAccount(acc);
      setQuickNeedsPassword(needsPass);
      setQuickNeedsPin(needsPin);
      return;
    }

    try {
      setLoading(true);
      await switchToSavedAccount(acc);
    } catch (err: any) {
      if (err?.message === "PIN_REQUIRED") {
        setQuickPinAccount({ ...acc, requiresPin: true });
        setQuickNeedsPin(true);
        setQuickNeedsPassword(needsPass);
        setError("هذا الحساب محمي برمز PIN، يرجى إدخاله للمتابعة.");
      } else if (err?.message === "PASSWORD_REQUIRED") {
        setQuickPinAccount(acc);
        setQuickNeedsPassword(true);
        setQuickNeedsPin(needsPin);
        setError("يرجى إدخال كلمة مرور الشركة للمتابعة.");
      } else {
        setError(err?.message || "تعذر الدخول إلى الحساب المحفوظ.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmQuickPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPinAccount) return;

    if (quickNeedsPassword && !quickCompanyPassword) {
      setError("يرجى إدخال كلمة مرور الشركة للمتابعة.");
      return;
    }
    if (quickNeedsPin && !quickPinValue.trim()) {
      setError("يرجى إدخال رمز PIN الخاص بالمالك.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      await switchToSavedAccount(
        quickPinAccount,
        quickPinValue.trim() || undefined,
        quickCompanyPassword || undefined
      );
      setQuickPinValue("");
      setQuickCompanyPassword("");
    } catch (err: any) {
      if (err?.message === "PIN_REQUIRED") {
        setQuickNeedsPin(true);
        setError("هذا الحساب محمي برمز PIN، يرجى إدخاله للمتابعة.");
      } else if (err?.message === "PASSWORD_REQUIRED") {
        setQuickNeedsPassword(true);
        setError("يرجى إدخال كلمة مرور الشركة للمتابعة.");
      } else {
        setError(err?.message || "تعذر الدخول إلى الحساب المحفوظ.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchCompany = async () => {
    await signOut(auth).catch(() => {});
    sessionStorage.removeItem("active_session");
    localStorage.removeItem("active_session");
    localStorage.removeItem("current_employee");
    setIsCompanyAuthenticated(false);
    setRequireAdminPin(false);
    setEmployees([]);
    setCompanyPassword("");
    resetQuickPrompt();
    handleEmployeeSelectionChange("admin_owner");
  };

  // أيقونة Google الموحدة
  const GoogleIcon = () => (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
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
  );

  // كتل نموذج الدخول المشتركة بين الهاتف والشاشة الكبيرة
  const renderAuthForms = () => (
    <div className="space-y-4 w-full" data-theme={colorTheme}>
      <AnimatePresence mode="wait">
        {error && (
          <motion.div
            key="auth-error"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="bg-rose-500/10 border border-rose-500/25 text-rose-500 px-4 py-3 rounded-2xl text-xs text-center font-bold"
          >
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ⚡ الحسابات المحفوظة للدخول السريع */}
      {!isCompanyAuthenticated && !isNewAccount && savedAccounts.length > 0 && (
        <div
          className={`space-y-2 p-3 rounded-2xl border ${
            isDarkMode
              ? "bg-white/[0.03] backdrop-blur-md border-white/10"
              : "bg-slate-100/80 border-slate-200/80"
          }`}
        >
          <p className="text-[10px] font-black opacity-65 px-1">
            الحسابات المحفوظة على هذا الجهاز:
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {savedAccounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => handleQuickAccountClick(acc)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-all shrink-0 cursor-pointer ${
                  isDarkMode
                    ? "bg-[#050608] hover:border-theme-primary/50 border-white/10 text-white"
                    : "bg-white hover:border-theme-primary/50 border-slate-200 text-slate-900"
                }`}
              >
                <img
                  src={sanitizeLogoUrl(acc.logoUrl)}
                  alt={acc.companyName}
                  className="w-5 h-5 rounded-full object-contain bg-white border border-border"
                />
                <span className="text-[11px] font-black max-w-[115px] truncate">
                  {acc.companyName}
                </span>
                {acc.type === "owner" && (
                  <Crown className="w-3 h-3 text-theme-primary shrink-0" />
                )}
              </button>
            ))}
          </div>

          {quickPinAccount && (quickNeedsPassword || quickNeedsPin) && (
            <form
              onSubmit={handleConfirmQuickPin}
              className="pt-2 space-y-2 border-t border-white/10"
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-black opacity-75 truncate">
                  تأكيد الدخول لـ {quickPinAccount.companyName}
                </span>
                <button
                  type="button"
                  onClick={resetQuickPrompt}
                  className="text-[10px] font-bold text-rose-500 hover:text-rose-400 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>

              {quickNeedsPassword && (
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  dir="ltr"
                  value={quickCompanyPassword}
                  onChange={(e) => setQuickCompanyPassword(e.target.value)}
                  placeholder="كلمة مرور الشركة"
                  className={`w-full px-3.5 py-2 rounded-xl border text-xs font-mono font-bold text-center outline-none focus:border-theme-primary ${
                    isDarkMode
                      ? "bg-[#050608] border-white/15 text-white"
                      : "bg-white border-slate-300 text-slate-900"
                  }`}
                />
              )}

              <div className="flex items-center gap-1.5">
                {quickNeedsPin && (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="off"
                    autoFocus={!quickNeedsPassword}
                    required
                    dir="ltr"
                    value={quickPinValue}
                    onChange={(e) =>
                      setQuickPinValue(
                        e.target.value.replace(/\D/g, "").slice(0, 6)
                      )
                    }
                    placeholder="PIN المالك (4 - 6 أرقام)"
                    className={`flex-1 px-3.5 py-2 rounded-xl border text-xs font-mono font-bold text-center outline-none focus:border-theme-primary ${
                      isDarkMode
                        ? "bg-[#050608] border-white/15 text-white"
                        : "bg-white border-slate-300 text-slate-900"
                    }`}
                  />
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className={`px-4 py-2 bg-theme-gradient text-white rounded-xl text-xs font-black cursor-pointer disabled:opacity-50 ${
                    !quickNeedsPin ? "w-full" : ""
                  }`}
                >
                  {loading ? "جاري الدخول..." : "دخول"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {!isCompanyAuthenticated ? (
        <div className="space-y-4">
          <form onSubmit={handleCompanyLogin} className="space-y-3">
            {isNewAccount && (
              <div
                className={`relative rounded-2xl border transition-all focus-within:border-theme-primary focus-within:ring-4 focus-within:ring-theme-primary/10 ${
                  isDarkMode
                    ? "bg-white/[0.03] border-white/10"
                    : "bg-slate-100/75 border-slate-200/80 focus-within:bg-white"
                }`}
              >
                <Store className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-primary/80" />
                <input
                  type="text"
                  required
                  autoComplete="organization"
                  placeholder="اسم المكتب أو الشركة"
                  className="w-full pr-11 pl-4 py-3.5 bg-transparent text-xs font-bold outline-none"
                  value={companyNameInput}
                  onChange={(e) => setCompanyNameInput(e.target.value)}
                />
              </div>
            )}

            <div
              className={`relative rounded-2xl border transition-all focus-within:border-theme-primary focus-within:ring-4 focus-within:ring-theme-primary/10 ${
                isDarkMode
                  ? "bg-white/[0.03] border-white/10"
                  : "bg-slate-100/75 border-slate-200/80 focus-within:bg-white"
              }`}
            >
              <Mail className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-primary/80" />
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="البريد الإلكتروني (info@gmail.com)"
                className="w-full pr-11 pl-4 py-3.5 bg-transparent text-xs font-mono font-bold outline-none"
                value={companyEmail}
                onChange={(e) => setCompanyEmail(e.target.value)}
                dir="ltr"
              />
            </div>

            <div
              className={`relative rounded-2xl border transition-all focus-within:border-theme-primary focus-within:ring-4 focus-within:ring-theme-primary/10 ${
                isDarkMode
                  ? "bg-white/[0.03] border-white/10"
                  : "bg-slate-100/75 border-slate-200/80 focus-within:bg-white"
              }`}
            >
              <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-primary/80" />
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete={
                  isNewAccount ? "new-password" : "current-password"
                }
                placeholder="كلمة المرور"
                className="w-full pr-11 pl-11 py-3.5 bg-transparent text-xs font-mono font-bold outline-none"
                value={companyPassword}
                onChange={(e) => setCompanyPassword(e.target.value)}
                dir="ltr"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute left-4 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label="إظهار أو إخفاء كلمة المرور"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>

            {isNewAccount && (
              <div className="space-y-2.5 px-1">
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4].map((level) => (
                    <div
                      key={level}
                      className={`h-1 flex-1 rounded-full transition-all ${
                        companyPassword.length > 0 && passwordStrength >= level
                          ? passwordStrength <= 1
                            ? "bg-rose-500"
                            : passwordStrength <= 2
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                          : isDarkMode
                          ? "bg-white/10"
                          : "bg-slate-200"
                      }`}
                    />
                  ))}
                  <span className="text-[10px] font-bold opacity-60 mr-1">
                    {companyPassword.length === 0
                      ? "قوة الرمز"
                      : passwordStrength <= 1
                      ? "ضعيفة"
                      : passwordStrength <= 2
                      ? "متوسطة"
                      : "قوية"}
                  </span>
                </div>

                <label className="flex items-center gap-2.5 text-[11px] font-bold opacity-85 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="sr-only"
                  />
                  <span
                    className={`w-[18px] h-[18px] rounded-md flex items-center justify-center border transition-all shrink-0 ${
                      acceptedTerms
                        ? "bg-theme-gradient text-white border-theme-primary shadow-xs"
                        : isDarkMode
                        ? "border-white/25 bg-black"
                        : "border-slate-300 bg-white"
                    }`}
                  >
                    {acceptedTerms && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <span>أوافق على شروط الاستخدام وسياسة الخصوصية</span>
                </label>
              </div>
            )}

            <motion.button
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.985 }}
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-full bg-theme-gradient text-white font-black text-xs transition-all shadow-lg shadow-theme-primary/25 hover:opacity-95 flex justify-center items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>
                    {isNewAccount ? "إنشاء الحساب" : "تسجيل الدخول"}
                  </span>
                  <ArrowLeft className="w-4 h-4" />
                </>
              )}
            </motion.button>
          </form>

          {/* فاصل المتابعة عبر Google */}
          <div className="relative flex py-1 items-center">
            <div
              className={`flex-grow border-t ${
                isDarkMode ? "border-white/10" : "border-slate-200"
              }`}
            />
            <span className="flex-shrink mx-3 text-[11px] opacity-60 font-bold">
              أو المتابعة عبر
            </span>
            <div
              className={`flex-grow border-t ${
                isDarkMode ? "border-white/10" : "border-slate-200"
              }`}
            />
          </div>

          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.985 }}
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className={`w-full border py-3 rounded-2xl font-black text-xs transition-all flex justify-center items-center gap-2.5 cursor-pointer disabled:opacity-50 ${
              isDarkMode
                ? "bg-white/[0.03] hover:bg-white/[0.07] border-white/12 text-white"
                : "bg-white hover:bg-slate-50 border-slate-200/90 text-slate-900 shadow-xs"
            }`}
          >
            <GoogleIcon />
            <span>المتابعة بحساب Google</span>
          </motion.button>

          {/* رابط التبديل السفلي بين الدخول وإنشاء حساب */}
          <div className="pt-1 text-center text-xs font-bold">
            <span className="opacity-65">
              {isNewAccount
                ? "لديك حساب شركة بالفعل؟ "
                : "ليس لديك حساب شركة بعد؟ "}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsNewAccount(!isNewAccount);
                resetQuickPrompt();
                setError("");
              }}
              className="text-theme-primary font-black hover:underline cursor-pointer"
            >
              {isNewAccount ? "تسجيل الدخول" : "إنشاء حساب جديد"}
            </button>
          </div>
        </div>
      ) : (
        /* بوابة الموظفين والمدير بعد تحقق الشركة */
        <form onSubmit={handleEmployeeLogin} className="space-y-4">
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-bold text-emerald-500">
                الشركة متصلة بنجاح
              </span>
            </div>
            <button
              type="button"
              onClick={handleSwitchCompany}
              className="text-[11px] text-rose-500 hover:text-rose-400 font-bold flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تغيير الشركة</span>
            </button>
          </div>

          {loadingEmployees ? (
            <div className="py-8 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-theme-primary" />
              <p className="text-xs opacity-65 font-bold">
                جاري جلب بيانات الموظفين...
              </p>
            </div>
          ) : (
            <>
              <div
                className={`relative rounded-2xl border transition-all focus-within:border-theme-primary ${
                  isDarkMode
                    ? "bg-white/[0.03] border-white/12"
                    : "bg-slate-100/80 border-slate-200/90"
                }`}
              >
                <UserCheck className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-primary pointer-events-none" />
                <select
                  value={selectedEmpId}
                  onChange={(e) =>
                    handleEmployeeSelectionChange(e.target.value)
                  }
                  className="w-full pr-11 pl-4 py-3.5 bg-transparent text-xs font-black outline-none cursor-pointer"
                >
                  <option value="admin_owner">مدير النظام (المالك)</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.username || emp.email?.split("@")[0]})
                    </option>
                  ))}
                </select>
              </div>

              {selectedEmpId === "admin_owner" && !requireAdminPin ? (
                <div
                  className={`p-3.5 rounded-2xl border text-center text-xs font-bold ${
                    isDarkMode
                      ? "bg-white/[0.03] border-white/10 text-zinc-300"
                      : "bg-slate-100/80 border-slate-200/90 text-slate-600"
                  }`}
                >
                  رمز PIN متوقف لحساب المالك — يمكنك الدخول مباشرة.
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-bold opacity-70">
                      {selectedEmpId === "admin_owner"
                        ? "أدخل رمز PIN الخاص بالمالك (4 - 6 أرقام)"
                        : "أدخل كلمة المرور الخاصة بالموظف"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPinCode(!showPinCode)}
                      className="text-[11px] font-bold text-theme-primary inline-flex items-center gap-1 cursor-pointer"
                    >
                      {showPinCode ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" /> إخفاء
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" /> إظهار
                        </>
                      )}
                    </button>
                  </div>

                  <div
                    className={`relative rounded-2xl border transition-all focus-within:border-theme-primary focus-within:ring-4 focus-within:ring-theme-primary/15 ${
                      isDarkMode
                        ? "bg-white/[0.03] border-white/12"
                        : "bg-slate-100/80 border-slate-200/90 focus-within:bg-white"
                    }`}
                  >
                    <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-primary/80" />
                    <input
                      type={showPinCode ? "text" : "password"}
                      inputMode={
                        selectedEmpId === "admin_owner" ? "numeric" : "text"
                      }
                      maxLength={selectedEmpId === "admin_owner" ? 6 : undefined}
                      autoComplete="off"
                      required
                      dir="ltr"
                      value={empPinCode}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEmpPinCode(
                          selectedEmpId === "admin_owner"
                            ? val.replace(/\D/g, "").slice(0, 6)
                            : val
                        );
                      }}
                      placeholder={
                        selectedEmpId === "admin_owner"
                          ? "••••••"
                          : "كلمة مرور الموظف"
                      }
                      className={`w-full pr-11 pl-11 py-3.5 bg-transparent text-center font-mono font-black outline-none ${
                        selectedEmpId === "admin_owner"
                          ? "text-lg tracking-[0.35em]"
                          : "text-sm tracking-normal"
                      }`}
                    />
                  </div>
                </div>
              )}

              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-full bg-theme-gradient text-white font-black text-xs transition-all shadow-lg shadow-theme-primary/25 flex justify-center items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>
                      {selectedEmpId === "admin_owner" && !requireAdminPin
                        ? "الدخول كمدير النظام"
                        : "تأكيد ودخول المنظومة"}
                    </span>
                    <ArrowLeft className="w-4 h-4" />
                  </>
                )}
              </motion.button>
            </>
          )}
        </form>
      )}
    </div>
  );

  const activeSlide = ONBOARDING_SLIDES[currentSlide];

  return (
    <div
      dir="rtl"
      data-theme={colorTheme}
      className={`min-h-[100dvh] w-full relative overflow-hidden select-none font-sans transition-colors duration-300 ${
        isDarkMode ? "bg-[#050608] text-white" : "bg-[#F8F9FC] text-slate-900"
      }`}
    >
      {/* ✨ شاشة الترحيب الافتتاحية باللوغو */}
      <AnimatePresence>
        {showSplash && (
          <motion.div
            key="brand-splash-screen"
            dir="ltr"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.03 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] as const }}
            onClick={() => setShowSplash(false)}
            className={`fixed inset-0 z-50 flex flex-col items-center justify-between py-14 overflow-hidden cursor-pointer ${
              isDarkMode ? "bg-[#050608]" : "bg-[#FFFFFF]"
            }`}
          >
            <div className="h-8" />

            <motion.div
              initial={{
                opacity: skipInitialPop ? 0.25 : 0,
                scale: skipInitialPop ? 1.1 : 0.5,
              }}
              animate={{
                opacity: isDarkMode ? [0, 0.32, 0.2] : [0, 0.2, 0.12],
                scale: [0.6, 1.15, 1.25],
              }}
              transition={{ duration: 1.8, ease: "easeOut" }}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] rounded-full bg-theme-primary blur-[120px] pointer-events-none"
            />

            <div className="relative flex flex-col items-center justify-center scale-100 sm:scale-125">
              <motion.div
                layout
                transition={{ type: "spring", stiffness: 220, damping: 24 }}
                className="flex items-center justify-center gap-1"
              >
                <motion.div
                  layout
                  initial={
                    skipInitialPop
                      ? { scale: 1, opacity: 1 }
                      : { scale: 0.55, opacity: 0 }
                  }
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{
                    scale: { type: "spring", stiffness: 280, damping: 20 },
                    opacity: { duration: 0.45, ease: "easeOut" },
                    layout: { type: "spring", stiffness: 210, damping: 24 },
                  }}
                  className="w-[58px] h-[58px] shrink-0 flex items-center justify-center"
                >
                  <img
                    src={
                      isDarkMode
                        ? "/logos/mark-dark.png"
                        : "/logos/mark-light.png"
                    }
                    alt="A"
                    className={`w-full h-full object-contain select-none ${
                      isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                    }`}
                  />
                </motion.div>

                <AnimatePresence>
                  {showRestOfWordmark && (
                    <motion.div
                      key="qs-wordmark-reveal"
                      initial={
                        skipWordmarkAnim
                          ? { width: 176, opacity: 1 }
                          : { width: 0, opacity: 0 }
                      }
                      animate={{ width: 176, opacity: 1 }}
                      transition={{
                        width: { type: "spring", stiffness: 210, damping: 24 },
                        opacity: {
                          duration: 0.45,
                          delay: 0.08,
                          ease: "easeOut",
                        },
                      }}
                      className="h-[58px] overflow-hidden relative shrink-0"
                    >
                      <motion.img
                        initial={skipWordmarkAnim ? { x: 0 } : { x: -24 }}
                        animate={{ x: 0 }}
                        transition={{
                          type: "spring",
                          stiffness: 210,
                          damping: 24,
                        }}
                        src={
                          isDarkMode
                            ? "/logos/wordmark-dark.png"
                            : "/logos/wordmark-light.png"
                        }
                        alt="QSATAK"
                        className={`max-w-none w-[244px] h-[244px] object-contain -ml-[58px] -mt-[94px] select-none ${
                          isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                        }`}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>

              <motion.p
                dir="rtl"
                initial={
                  skipWordmarkAnim
                    ? { opacity: 0.7, y: 0 }
                    : { opacity: 0, y: 10 }
                }
                animate={{
                  opacity: showRestOfWordmark ? 0.7 : 0,
                  y: showRestOfWordmark ? 0 : 10,
                }}
                transition={{ delay: 0.35, duration: 0.55, ease: "easeOut" }}
                className="mt-4 text-xs font-extrabold tracking-wide"
              >
                نظام إدارة الأقساط والمبيعات الذكي
              </motion.p>
            </div>

            <div className="relative flex items-center justify-center">
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }}
                className="relative w-9 h-9"
              >
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => (
                  <span
                    key={deg}
                    style={{
                      transform: `rotate(${deg}deg) translateY(-13px)`,
                      opacity: 0.25 + idx * 0.095,
                    }}
                    className="absolute top-1/2 left-1/2 -ml-1 -mt-1 w-2 h-2 rounded-full bg-theme-primary"
                  />
                ))}
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* 📱 1. واجهة الهواتف (Onboarding -> Welcome Hub -> Login/Register)    */}
      {/* ===================================================================== */}
      <div className="lg:hidden min-h-[100dvh] w-full flex flex-col justify-between relative overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[220px] rounded-full bg-theme-primary/15 blur-[110px] pointer-events-none" />

        <AnimatePresence mode="wait">
          {/* المرحلة 1: الشرائح التعريفية الثلاث بتقليب تلقائي ويدوي في نفس المكان */}
          {mobileView === "onboarding" && !isCompanyAuthenticated && (
            <motion.div
              key="mobile-onboarding"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.28 }}
              className="relative z-10 flex-1 flex flex-col justify-between px-5 pt-6 pb-8"
            >
              {/* الشريط العلوي */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center p-1.5 ${
                      isDarkMode
                        ? "bg-white/[0.04] backdrop-blur-md border border-white/10"
                        : "bg-white border border-slate-200/80 shadow-2xs"
                    }`}
                  >
                    <img
                      src={
                        isDarkMode
                          ? "/logos/mark-dark.png"
                          : "/logos/mark-light.png"
                      }
                      alt="AQSATAK"
                      className={`w-full h-full object-contain ${
                        isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                      }`}
                    />
                  </div>
                  <div className="h-5 overflow-hidden flex items-center">
                    <img
                      src={
                        isDarkMode
                          ? "/logos/wordmark-dark.png"
                          : "/logos/wordmark-light.png"
                      }
                      alt="AQSATAK"
                      className={`h-20 w-auto object-contain ${
                        isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleDarkMode}
                    className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                      isDarkMode
                        ? "bg-white/[0.04] backdrop-blur-md border-white/12 text-amber-400"
                        : "bg-white border-slate-200 text-slate-700"
                    }`}
                    aria-label="تبديل الوضع"
                  >
                    {isDarkMode ? (
                      <Sun className="w-4 h-4" />
                    ) : (
                      <Moon className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMobileView("welcome")}
                    className={`px-3.5 py-2 rounded-full text-xs font-black border cursor-pointer ${
                      isDarkMode
                        ? "bg-white/[0.04] backdrop-blur-md border-white/12 text-zinc-300 hover:text-white"
                        : "bg-white border-slate-200 text-slate-700"
                    }`}
                  >
                    تخطي
                  </button>
                </div>
              </div>

              {/* منطقة العرض الثابتة الأبعاد لتقليب الشرائح بنفس المستوى والمكان */}
              <div
                onPointerDown={() => setIsCarouselPaused(true)}
                onPointerUp={() => setIsCarouselPaused(false)}
                onPointerCancel={() => setIsCarouselPaused(false)}
                className="my-auto py-2 w-full overflow-hidden"
              >
                <AnimatePresence
                  mode="wait"
                  custom={slideDirection}
                  initial={false}
                >
                  <motion.div
                    key={currentSlide}
                    custom={slideDirection}
                    variants={slideTransitionVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{
                      x: { type: "spring", stiffness: 300, damping: 30 },
                      opacity: { duration: 0.24 },
                    }}
                    drag="x"
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.18}
                    onDragStart={() => setIsCarouselPaused(true)}
                    onDragEnd={(_, info) => {
                      setIsCarouselPaused(false);
                      if (info.offset.x > 40) {
                        goNextSlide();
                      } else if (info.offset.x < -40) {
                        goPrevSlide();
                      }
                    }}
                    className="flex flex-col items-center text-center space-y-5 touch-pan-y"
                  >
                    <SlideIllustration
                      slideIndex={currentSlide}
                      isDarkMode={isDarkMode}
                    />

                    {/* ارتفاع ثابت للنص لضمان بقاء كل العناصر في نفس المكان تماماً */}
                    <div className="space-y-2.5 max-w-sm px-2 min-h-[138px] flex flex-col items-center justify-start">
                      <span className="inline-block px-3 py-1 rounded-full text-[11px] font-black bg-theme-primary/15 text-theme-primary border border-theme-primary/25">
                        {activeSlide.badge}
                      </span>
                      <h2 className="text-2xl font-black tracking-tight leading-snug">
                        {activeSlide.title}
                      </h2>
                      <p className="text-xs sm:text-sm opacity-70 font-medium leading-relaxed">
                        {activeSlide.desc}
                      </p>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* المؤشرات السفلية مع شريط تقدم تلقائي + أزرار التنقل */}
              <div className="space-y-4">
                <div className="flex items-center justify-center gap-2">
                  {ONBOARDING_SLIDES.map((s, idx) => {
                    const isActive = idx === currentSlide;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => goToSlide(idx)}
                        aria-label={`الشريحة ${idx + 1}`}
                        className={`h-2 rounded-full transition-all overflow-hidden relative cursor-pointer ${
                          isActive
                            ? "w-9 bg-theme-primary/25"
                            : isDarkMode
                            ? "w-2 bg-white/20"
                            : "w-2 bg-slate-300"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            key={`mobile-progress-${currentSlide}-${isCarouselPaused}`}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: isCarouselPaused ? 0.35 : 1 }}
                            transition={{
                              duration: isCarouselPaused
                                ? 0.2
                                : AUTO_SLIDE_INTERVAL / 1000,
                              ease: "linear",
                            }}
                            style={{ transformOrigin: "right center" }}
                            className="absolute inset-0 bg-theme-primary rounded-full"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2.5">
                  {currentSlide > 0 && (
                    <button
                      type="button"
                      onClick={goPrevSlide}
                      className={`w-12 h-12 rounded-full border flex items-center justify-center shrink-0 cursor-pointer ${
                        isDarkMode
                          ? "bg-white/[0.04] backdrop-blur-md border-white/15 text-white"
                          : "bg-white border-slate-200 text-slate-800"
                      }`}
                      aria-label="السابق"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (currentSlide < ONBOARDING_SLIDES.length - 1) {
                        goNextSlide();
                      } else {
                        setMobileView("welcome");
                      }
                    }}
                    className="flex-1 py-3.5 rounded-full bg-theme-gradient text-white font-black text-xs shadow-lg shadow-theme-primary/25 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {currentSlide < ONBOARDING_SLIDES.length - 1
                        ? "التالي"
                        : "ابدأ الآن"}
                    </span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {/* المرحلة 2: بوابة الترحيب والدخول السريع */}
          {mobileView === "welcome" && !isCompanyAuthenticated && (
            <motion.div
              key="mobile-welcome"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.28 }}
              className="relative z-10 flex-1 flex flex-col justify-between px-5 pt-6 pb-8"
            >
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    goToSlide(0);
                    setMobileView("onboarding");
                  }}
                  className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                    isDarkMode
                      ? "bg-white/[0.04] backdrop-blur-md border-white/12 text-zinc-300"
                      : "bg-white border-slate-200 text-slate-700"
                  }`}
                  aria-label="رجوع"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleDarkMode}
                  className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                    isDarkMode
                      ? "bg-white/[0.04] backdrop-blur-md border-white/12 text-amber-400"
                      : "bg-white border-slate-200 text-slate-700"
                  }`}
                  aria-label="تبديل الوضع"
                >
                  {isDarkMode ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>
              </div>

              <div className="my-auto py-4 flex flex-col items-center text-center space-y-6 w-full max-w-md mx-auto">
                <div className="relative w-36 h-36 flex items-center justify-center">
                  <motion.div
                    animate={{ rotate: [0, 6, 0], scale: [1, 1.04, 1] }}
                    transition={{
                      duration: 6,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                    className="absolute inset-0 rounded-[46%_54%_50%_50%/50%_46%_54%_50%] bg-theme-gradient opacity-20"
                  />
                  <div
                    className={`relative w-24 h-24 rounded-3xl flex items-center justify-center p-4 shadow-xl ${
                      isDarkMode
                        ? "bg-white/[0.04] backdrop-blur-md border border-white/10"
                        : "bg-white border border-slate-200/80"
                    }`}
                  >
                    <img
                      src={
                        isDarkMode
                          ? "/logos/mark-dark.png"
                          : "/logos/mark-light.png"
                      }
                      alt="AQSATAK"
                      className={`w-full h-full object-contain ${
                        isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                      }`}
                    />
                  </div>
                  <span className="absolute -bottom-1 right-2 px-2.5 py-1 rounded-full bg-theme-gradient text-white text-[10px] font-black shadow-md inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> جاهز للعمل
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h1 className="text-3xl font-black tracking-tight">
                    مرحباً بك في أقساطك
                  </h1>
                  <p className="text-xs opacity-65 font-bold">
                    اختر طريقة الدخول المناسبة لإدارة مبيعاتك وأقساطك
                  </p>
                </div>

                <div className="w-full space-y-3">
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={loading}
                    className={`w-full py-3.5 px-4 rounded-2xl border font-black text-xs flex items-center justify-center gap-3 transition-all cursor-pointer ${
                      isDarkMode
                        ? "bg-white/[0.04] hover:bg-white/[0.08] border-white/12 text-white"
                        : "bg-white hover:bg-slate-50 border-slate-200/90 text-slate-900 shadow-2xs"
                    }`}
                  >
                    <GoogleIcon />
                    <span>المتابعة باستخدام Google</span>
                  </button>

                  {savedAccounts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewAccount(false);
                        setMobileView("auth");
                      }}
                      className={`w-full py-3.5 px-4 rounded-2xl border font-black text-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer ${
                        isDarkMode
                          ? "bg-white/[0.04] hover:bg-white/[0.08] border-white/12 text-white"
                          : "bg-white hover:bg-slate-50 border-slate-200/90 text-slate-900 shadow-2xs"
                      }`}
                    >
                      <Crown className="w-4 h-4 text-theme-primary" />
                      <span>
                        الحسابات المحفوظة ({savedAccounts.length})
                      </span>
                    </button>
                  )}

                  <div className="relative flex py-1 items-center">
                    <div
                      className={`flex-grow border-t ${
                        isDarkMode ? "border-white/10" : "border-slate-200"
                      }`}
                    />
                    <span className="flex-shrink mx-3 text-[11px] opacity-60 font-bold">
                      أو
                    </span>
                    <div
                      className={`flex-grow border-t ${
                        isDarkMode ? "border-white/10" : "border-slate-200"
                      }`}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsNewAccount(false);
                      setMobileView("auth");
                    }}
                    className="w-full py-3.5 rounded-full bg-theme-gradient text-white font-black text-xs shadow-lg shadow-theme-primary/25 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>تسجيل الدخول بالبريد وكلمة المرور</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="text-center text-xs font-bold">
                <span className="opacity-65">ليس لديك حساب شركة؟ </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsNewAccount(true);
                    setMobileView("auth");
                  }}
                  className="text-theme-primary font-black hover:underline cursor-pointer"
                >
                  إنشاء حساب جديد
                </button>
              </div>
            </motion.div>
          )}

          {/* المرحلة 3: نموذج تسجيل الدخول / إنشاء الحساب / رمز PIN على الهاتف */}
          {(mobileView === "auth" || isCompanyAuthenticated) && (
            <motion.div
              key="mobile-auth"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.28 }}
              className="relative z-10 flex-1 flex flex-col justify-between px-5 pt-6 pb-8"
            >
              <div className="flex items-center justify-between">
                {!isCompanyAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => setMobileView("welcome")}
                    className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                      isDarkMode
                        ? "bg-white/[0.04] backdrop-blur-md border-white/12 text-zinc-300"
                        : "bg-white border-slate-200 text-slate-700"
                    }`}
                    aria-label="العودة"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <div className="w-9 h-9" />
                )}

                <div className="flex items-center gap-2">
                  <img
                    src={
                      isDarkMode
                        ? "/logos/mark-dark.png"
                        : "/logos/mark-light.png"
                    }
                    alt="AQSATAK"
                    className={`w-6 h-6 object-contain ${
                      isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                    }`}
                  />
                  <span className="text-xs font-black tracking-wide">
                    AQSATAK
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleToggleDarkMode}
                  className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
                    isDarkMode
                      ? "bg-white/[0.04] backdrop-blur-md border-white/12 text-amber-400"
                      : "bg-white border-slate-200 text-slate-700"
                  }`}
                  aria-label="تبديل الوضع"
                >
                  {isDarkMode ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>
              </div>

              <div className="my-auto py-5 space-y-6 w-full max-w-md mx-auto">
                <div className="space-y-1.5 text-right">
                  <h1 className="text-3xl font-black tracking-tight leading-tight">
                    {isCompanyAuthenticated
                      ? selectedEmpId === "admin_owner" && !requireAdminPin
                        ? "اختيار الحساب والدخول"
                        : "تأكيد الدخول"
                      : isNewAccount
                      ? "إنشاء حساب شركة"
                      : "تسجيل الدخول إلى حسابك"}
                  </h1>
                  <p className="text-xs opacity-65 font-bold">
                    {isCompanyAuthenticated
                      ? selectedEmpId === "admin_owner" && !requireAdminPin
                        ? "اختر الحساب المطلوب أو اضغط للدخول مباشرة بحساب المالك"
                        : selectedEmpId === "admin_owner"
                        ? "اختر المستخدم وأدخل رمز PIN الخاص بالمالك"
                        : "اختر المستخدم وأدخل كلمة المرور الخاصة بالموظف"
                      : isNewAccount
                      ? "أدخل بيانات مكتبك لبدء إدارة الأقساط والمخزون"
                      : "أدخل بريدك الإلكتروني وكلمة المرور للمتابعة"}
                  </p>
                </div>

                {renderAuthForms()}
              </div>

              <div className="text-center text-[11px] opacity-60 font-bold flex items-center justify-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-theme-primary" />
                <span>اتصال سحابي مشفّر ومؤمّن — AQSATAK</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ===================================================================== */}
      {/* 🖥️ 2. واجهة الشاشات الكبيرة والكمبيوتر (حجم كامل ومنسق بالكامل)       */}
      {/* ===================================================================== */}
      <div className="hidden lg:grid lg:grid-cols-12 min-h-screen w-full relative z-10">
        {/* القسم الأيمن: نموذج تسجيل الدخول */}
        <div
          className={`lg:col-span-5 xl:col-span-5 flex flex-col justify-between p-8 xl:p-12 border-l ${
            isDarkMode
              ? "bg-[#050608] border-white/10"
              : "bg-white border-slate-200/80"
          }`}
        >
          <div className="flex items-center justify-between w-full max-w-md mx-auto">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center p-1.5 ${
                  isDarkMode
                    ? "bg-white/[0.04] border border-white/10"
                    : "bg-slate-50 border border-slate-200/80"
                }`}
              >
                <img
                  src={
                    isDarkMode
                      ? "/logos/mark-dark.png"
                      : "/logos/mark-light.png"
                  }
                  alt="AQSATAK"
                  className={`w-full h-full object-contain ${
                    isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                  }`}
                />
              </div>
              <div className="h-6 overflow-hidden flex items-center">
                <img
                  src={
                    isDarkMode
                      ? "/logos/wordmark-dark.png"
                      : "/logos/wordmark-light.png"
                  }
                  alt="AQSATAK Wordmark"
                  className={`h-24 w-auto object-contain ${
                    isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                  }`}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleToggleDarkMode}
              title={isDarkMode ? "الوضع النهاري" : "الوضع الأسود الداكن"}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                isDarkMode
                  ? "bg-white/[0.04] border-white/12 text-amber-400 hover:bg-white/[0.08]"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {isDarkMode ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="w-full max-w-md mx-auto my-auto py-8 space-y-6">
            <div className="space-y-2 text-right">
              <h1 className="text-3xl font-black tracking-tight">
                {isCompanyAuthenticated
                  ? selectedEmpId === "admin_owner" && !requireAdminPin
                    ? "اختيار الحساب والدخول"
                    : "تأكيد الدخول"
                  : isNewAccount
                  ? "إنشاء حساب شركة جديد"
                  : "تسجيل الدخول إلى حسابك"}
              </h1>
              <p className="text-sm opacity-65 font-medium leading-relaxed">
                {isCompanyAuthenticated
                  ? selectedEmpId === "admin_owner" && !requireAdminPin
                    ? "اختر الحساب المطلوب أو اضغط للدخول مباشرة بحساب المالك"
                    : selectedEmpId === "admin_owner"
                    ? "اختر حسابك من القائمة وأدخل رمز PIN الخاص بالمالك"
                    : "اختر حسابك من القائمة وأدخل كلمة المرور الخاصة بالموظف"
                  : isNewAccount
                  ? "سجّل بيانات شركتك للبدء بإدارة الأقساط والمبيعات باحترافية"
                  : "مرحباً بعودتك! أدخل بياناتك للوصول إلى لوحة التحكم والخزينة"}
              </p>
            </div>

            {renderAuthForms()}
          </div>

          <div
            className={`w-full max-w-md mx-auto pt-4 border-t flex items-center justify-between text-[11px] opacity-65 font-bold ${
              isDarkMode ? "border-white/10" : "border-slate-200/80"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-theme-primary" />
              <span>اتصال مشفّر ومؤمّن سحابياً</span>
            </span>
            <span dir="ltr" className="font-mono text-[10px]">
              AQSATAK PRO
            </span>
          </div>
        </div>

        {/* القسم الأيسر: عرض الرسومات التوضيحية بتقليب تلقائي ويدوي في نفس المكان */}
        <div
          onMouseEnter={() => setIsCarouselPaused(true)}
          onMouseLeave={() => setIsCarouselPaused(false)}
          className={`lg:col-span-7 xl:col-span-7 relative overflow-hidden flex flex-col justify-between p-12 xl:p-16 ${
            isDarkMode ? "bg-[#050608]" : "bg-[#F4F6FB]"
          }`}
        >
          <div
            className="absolute inset-0 pointer-events-none opacity-[0.04]"
            style={{
              backgroundImage: `radial-gradient(${
                isDarkMode ? "#ffffff" : "#000000"
              } 1px, transparent 1px)`,
              backgroundSize: "26px 26px",
            }}
          />

          <div className="absolute -top-28 -left-28 w-[500px] h-[500px] bg-theme-primary/20 rounded-full blur-[150px] pointer-events-none" />
          <div className="absolute -bottom-32 -right-24 w-[450px] h-[450px] bg-theme-primary/15 rounded-full blur-[140px] pointer-events-none" />

          <div className="relative z-10 flex items-center justify-between">
            <div
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-black border ${
                isDarkMode
                  ? "bg-white/[0.03] backdrop-blur-xl border-white/10 text-white/90"
                  : "bg-white border-slate-200/80 text-slate-700 shadow-2xs"
              }`}
            >
              <span>الجيل الجديد لإدارة مبيعات التقسيط ومتابعة العملاء</span>
            </div>

            <div className="flex items-center gap-2 text-xs font-bold opacity-75">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>جميع الأنظمة تعمل بكفاءة</span>
            </div>
          </div>

          {/* حاوية الشرائح بثبات كامل في المستوى والمكان */}
          <div className="relative z-10 my-auto max-w-2xl mx-auto w-full space-y-5 overflow-hidden">
            <AnimatePresence
              mode="wait"
              custom={slideDirection}
              initial={false}
            >
              <motion.div
                key={currentSlide}
                custom={slideDirection}
                variants={slideTransitionVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{
                  x: { type: "spring", stiffness: 300, damping: 30 },
                  opacity: { duration: 0.24 },
                }}
                className="space-y-5"
              >
                <SlideIllustration
                  slideIndex={currentSlide}
                  isDarkMode={isDarkMode}
                />

                <div className="text-center space-y-3 min-h-[136px] flex flex-col items-center justify-start">
                  <span className="inline-block px-3.5 py-1 rounded-full text-xs font-black bg-theme-primary/15 text-theme-primary border border-theme-primary/25">
                    {activeSlide.badge}
                  </span>
                  <h2 className="text-3xl xl:text-4xl font-black tracking-tight leading-tight">
                    {activeSlide.title}
                  </h2>
                  <p className="text-sm xl:text-base opacity-70 font-medium max-w-xl mx-auto leading-relaxed">
                    {activeSlide.desc}
                  </p>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* أزرار التقليب اليدوي ومؤشر التقدم التلقائي */}
            <div className="flex items-center justify-center gap-4 pt-1">
              <button
                type="button"
                onClick={goPrevSlide}
                className={`w-11 h-11 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                  isDarkMode
                    ? "bg-white/[0.04] backdrop-blur-xl border-white/10 hover:bg-white/[0.09] text-white"
                    : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800 shadow-2xs"
                }`}
                aria-label="الشريحة السابقة"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2">
                {ONBOARDING_SLIDES.map((s, idx) => {
                  const isActive = idx === currentSlide;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => goToSlide(idx)}
                      className={`h-2 rounded-full transition-all overflow-hidden relative cursor-pointer ${
                        isActive
                          ? "w-10 bg-theme-primary/25"
                          : isDarkMode
                          ? "w-2 bg-white/20 hover:bg-white/40"
                          : "w-2 bg-slate-300 hover:bg-slate-400"
                      }`}
                      aria-label={`الانتقال إلى ${s.title}`}
                    >
                      {isActive && (
                        <motion.span
                          key={`desktop-progress-${currentSlide}-${isCarouselPaused}`}
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: isCarouselPaused ? 0.35 : 1 }}
                          transition={{
                            duration: isCarouselPaused
                              ? 0.2
                              : AUTO_SLIDE_INTERVAL / 1000,
                            ease: "linear",
                          }}
                          style={{ transformOrigin: "right center" }}
                          className="absolute inset-0 bg-theme-primary rounded-full"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={goNextSlide}
                className={`w-11 h-11 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                  isDarkMode
                    ? "bg-white/[0.04] backdrop-blur-xl border-white/10 hover:bg-white/[0.09] text-white"
                    : "bg-white border-slate-200 hover:bg-slate-100 text-slate-800 shadow-2xs"
                }`}
                aria-label="الشريحة التالية"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* بطاقات الاختيار السريع السفلية */}
          <div className="relative z-10 grid grid-cols-3 gap-3 max-w-2xl mx-auto w-full">
            {ONBOARDING_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => goToSlide(idx)}
                className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer ${
                  currentSlide === idx
                    ? isDarkMode
                      ? "bg-white/[0.07] backdrop-blur-xl border-theme-primary/50 shadow-lg shadow-black/40"
                      : "bg-white border-theme-primary/50 shadow-sm"
                    : isDarkMode
                    ? "bg-white/[0.02] backdrop-blur-lg border-white/10 opacity-65 hover:opacity-100 hover:bg-white/[0.04]"
                    : "bg-white/70 border-slate-200/70 opacity-70 hover:opacity-100"
                }`}
              >
                <span className="text-[10px] font-black text-theme-primary block">
                  0{idx + 1}
                </span>
                <span className="text-xs font-black mt-0.5 block truncate">
                  {slide.title}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}