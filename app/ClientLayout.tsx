"use client";

import Sidebar from "../components/Sidebar";
import AccountSwitcher from "../components/AccountSwitcher";
import { ThemeProvider } from "../components/ThemeProvider";
import { AuthProvider, useAuth } from "../components/AuthProvider";
import SubscriptionGuard from "../components/SubscriptionGuard";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { onSnapshot, doc, getDoc } from "firebase/firestore";
import { auth, db } from "../services/firebase";
import { signOut } from "firebase/auth";
import { motion, AnimatePresence } from "framer-motion";
import NotificationsSetup from "@/components/NotificationsSetup";
import {
  LayoutDashboard,
  Users,
  Wallet,
  Settings,
  Moon,
  Sun,
  LogOut,
  ShieldCheck,
  Vault,
  Package,
  BookOpen,
  MoreHorizontal,
  X,
  Calculator,
  FileText,
  Bell,
  CloudUpload,
  SlidersHorizontal,
  ChevronLeft,
  ChevronDown,
  Globe,
  Check,
} from "lucide-react";

// 🚀 تحميل النوافذ الثقيلة عند الحاجة فقط لتقليل حجم الحزمة الأولية وتسريع فتح التطبيق
const InstallmentCalculatorModal = dynamic(
  () => import("../components/InstallmentCalculatorModal"),
  { ssr: false }
);
const OverdueAlertsModal = dynamic(
  () => import("../components/OverdueAlertsModal"),
  { ssr: false }
);
const BackupModal = dynamic(() => import("../components/BackupModal"), {
  ssr: false,
});

export type AppLanguage = "ar" | "en" | "ku";

interface LanguageOption {
  code: AppLanguage;
  nativeLabel: string;
  shortLabel: string;
  dir: "rtl" | "ltr";
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "ar", nativeLabel: "العربية", shortLabel: "عربي", dir: "rtl" },
  { code: "en", nativeLabel: "English", shortLabel: "EN", dir: "ltr" },
  { code: "ku", nativeLabel: "کوردی", shortLabel: "کوردی", dir: "rtl" },
];

// 🔒 خرائط دائمة خارج دورة التحديث لحفظ النص العربي الأصلي وعدم استبداله أبداً عند تبديل اللغات
const GLOBAL_ORIGINAL_TEXT_MAP = new WeakMap<Text, string>();
const GLOBAL_LAST_TRANSLATED_MAP = new WeakMap<Text, string>();
const GLOBAL_ORIGINAL_ATTRS_MAP = new WeakMap<
  Element,
  { placeholder?: string; title?: string; ariaLabel?: string }
>();

// 💾 ذاكرة تخزين محلية للترجمات التلقائية لأي نص غير موجود في القاموس
const TRANSLATION_CACHE_KEY = "aqsatak_i18n_cache_v2";
const SYSTEM_LOGO_CACHE_KEY = "aqsatak_system_logo_url";
const memoryTranslationCache: Record<string, string> = {};
let cacheLoaded = false;
let saveCacheTimer: ReturnType<typeof setTimeout> | null = null;

function loadTranslationCache() {
  if (cacheLoaded || typeof window === "undefined") return;
  cacheLoaded = true;
  try {
    const raw = localStorage.getItem(TRANSLATION_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      Object.assign(memoryTranslationCache, parsed);
    }
  } catch {}
}

function saveTranslationCache() {
  if (typeof window === "undefined") return;
  if (saveCacheTimer) clearTimeout(saveCacheTimer);
  saveCacheTimer = setTimeout(() => {
    try {
      localStorage.setItem(
        TRANSLATION_CACHE_KEY,
        JSON.stringify(memoryTranslationCache)
      );
    } catch {}
  }, 400);
}

function applySystemIcons(logoUrl: string) {
  if (typeof document === "undefined" || !logoUrl) return;

  let faviconLink: HTMLLinkElement | null =
    document.querySelector("link[rel*='icon']");
  if (!faviconLink) {
    faviconLink = document.createElement("link");
    faviconLink.rel = "shortcut icon";
    document.getElementsByTagName("head")[0].appendChild(faviconLink);
  }
  faviconLink.href = logoUrl;

  let appleIconLink: HTMLLinkElement | null = document.querySelector(
    "link[rel='apple-touch-icon']"
  );
  if (!appleIconLink) {
    appleIconLink = document.createElement("link");
    appleIconLink.rel = "apple-touch-icon";
    document.getElementsByTagName("head")[0].appendChild(appleIconLink);
  }
  appleIconLink.href = logoUrl;
}

// 🌐 قاموس الترجمة الشامل لكافة صفحات ونوافذ النظام
const SYSTEM_DICTIONARY: Record<string, { en: string; ku: string }> = {
  // الأقسام والتنقل
  "الرئيسية": { en: "Dashboard", ku: "سەرەکی" },
  "لوحة التحكم": { en: "Dashboard", ku: "داشبۆرد" },
  "العملاء": { en: "Customers", ku: "کڕیارەکان" },
  "إدارة العملاء": { en: "Customers Management", ku: "بەڕێوەبردنی کڕیارەکان" },
  "الحسابات": { en: "Accounts", ku: "ژمێریاری" },
  "الحسابات والمدفوعات": { en: "Accounts & Payments", ku: "ژمێریاری و پارەدانەکان" },
  "التقارير": { en: "Reports", ku: "ڕاپۆرتەکان" },
  "التقارير المالية": { en: "Financial Reports", ku: "ڕاپۆرتە داراییەکان" },
  "الخزينة": { en: "Treasury", ku: "خەزێنە" },
  "الخزينة والصندوق": { en: "Treasury & Cashbox", ku: "خەزێنە و سندووق" },
  "المخزن": { en: "Inventory", ku: "کۆگا" },
  "المخزن والمبيعات": { en: "Inventory & Sales", ku: "کۆگا و فرۆشتن" },
  "الديون": { en: "Debts", ku: "قەرزەکان" },
  "سجل الديون": { en: "Debts Ledger", ku: "تۆماری قەرزەکان" },
  "الإعدادات": { en: "Settings", ku: "ڕێکخستنەکان" },
  "لوحة الإدارة": { en: "Admin Panel", ku: "پانێڵی بەڕێوەبەر" },
  "المزيد": { en: "More", ku: "زیاتر" },
  "بقية أقسام المنظومة": { en: "Other System Sections", ku: "بەشەکانی تری سیستەم" },

  // الشريط العلوي والأدوات السريعة
  "الأدوات السريعة": { en: "Quick Tools", ku: "ئامرازە خێراکان" },
  "التنبيهات": { en: "Alerts", ku: "ئاگادارکردنەوەکان" },
  "التنبيهات والمتعثرين": { en: "Alerts & Overdue", ku: "ئاگادارکردنەوە و دواکەوتووەکان" },
  "النسخ الاحتياطي": { en: "Cloud Backup", ku: "پاشەکەوتی هەوری" },
  "النسخ الاحتياطي السحابي": { en: "Cloud Backup", ku: "پاشەکەوتی هەوری" },
  "حفظ واستعادة": { en: "Save & Restore", ku: "پاشەکەوت و گەڕاندنەوە" },
  "حاسبة الأقساط": { en: "Installment Calculator", ku: "ژمێرەری قیستەکان" },
  "جدولة الدفعات": { en: "Payment Schedule", ku: "خشتەی پارەدان" },
  "الوضع الليلي": { en: "Dark Mode", ku: "دۆخی تاریک" },
  "الوضع النهاري": { en: "Light Mode", ku: "دۆخی ڕووناک" },
  "تبديل المظهر": { en: "Switch Theme", ku: "گۆڕینی ڕووکار" },
  "تسجيل الخروج": { en: "Logout", ku: "چوونەدەرەوە" },
  "إنهاء الجلسة": { en: "End Session", ku: "کۆتاییهێنان بە دانیشتن" },
  "التبديل بين الحسابات": { en: "Switch Accounts", ku: "گۆڕینی هەژمارەکان" },
  "اللغة": { en: "Language", ku: "زمان" },
  "تغيير اللغة": { en: "Change Language", ku: "گۆڕینی زمان" },

  // لوحة التحكم الرئيسية (Dashboard)
  "بحث فوري: اكتب اسم العميل، رقم الهاتف، أو رقم/مبلغ الوصل...": {
    en: "Quick Search: Type customer name, phone, or receipt number/amount...",
    ku: "گەڕانی خێرا: ناوی کڕیار، ژمارەی مۆبایل، یان ژمارە/بڕی پسوولە بنووسە...",
  },
  "كفاءة التحصيل": { en: "Collection Efficiency", ku: "کارایی کۆکردنەوە" },
  "إجمالي الديون بالسوق (الرصيد المفلتر)": {
    en: "Total Market Debts (Filtered Balance)",
    ku: "کۆی قەرزەکان لە بازاڕدا (باڵانسی پاڵێوراو)",
  },
  "إجمالي الديون بالسوق": { en: "Total Market Debts", ku: "کۆی قەرزەکان لە بازاڕدا" },
  "(الرصيد المفلتر)": { en: "(Filtered Balance)", ku: "(باڵانسی پاڵێوراو)" },
  "معدل الاسترداد المالي": { en: "Financial Recovery Rate", ku: "ڕێژەی گەڕانەوەی دارایی" },
  "إضافة عقد جديد": { en: "Add New Contract", ku: "زیادکردنی گرێبەستی نوێ" },
  "استلام دفعة": { en: "Receive Payment", ku: "وەرگرتنی پارە" },
  "الوارد اليومي المتوقع": { en: "Expected Daily Income", ku: "داهاتی ڕۆژانەی پێشبینیکراو" },
  "أقساط يومية نشطة": { en: "Active Daily Installments", ku: "قیستە ڕۆژانە چالاکەکان" },
  "الوارد الأسبوعي المتوقع": { en: "Expected Weekly Income", ku: "داهاتی هەفتانەی پێشبینیکراو" },
  "أقساط أسبوعية نشطة": { en: "Active Weekly Installments", ku: "قیستە هەفتانە چالاکەکان" },
  "الوارد الشهري المتوقع": { en: "Expected Monthly Income", ku: "داهاتی مانگانەی پێشبینیکراو" },
  "أقساط شهرية نشطة": { en: "Active Monthly Installments", ku: "قیستە مانگانە چالاکەکان" },
  "أقساط يومية": { en: "Daily Installments", ku: "قیستە ڕۆژانەکان" },
  "أقساط أسبوعية": { en: "Weekly Installments", ku: "قیستە هەفتانەکان" },
  "أقساط شهرية": { en: "Monthly Installments", ku: "قیستە مانگانەکان" },
  "رأس المال المتبقي بالسوق": { en: "Remaining Market Capital", ku: "سەرمایەی ماوە لە بازاڕدا" },
  "أصل التكلفة": { en: "Principal Cost", ku: "تێچووی بنەڕەتی" },
  "الأرباح المتوقعة": { en: "Expected Profits", ku: "قازانجە پێشبینیکراوەکان" },
  "صافي أرباح العقود القائمة": {
    en: "Net Profit of Active Contracts",
    ku: "قازانجی سافی گرێبەستە بەردەوامەکان",
  },
  "تقديري": { en: "Estimated", ku: "خەمڵێنراو" },
  "تدفق المقبوضات الأسبوعية الحقيقي": {
    en: "Actual Weekly Collections Flow",
    ku: "ڕەوتی پارە وەرگیراوە ڕاستەقینەکانی هەفتە",
  },
  "اضغط على أي يوم لعرض مقبوضاته الفعلية": {
    en: "Click any day to view its actual collections",
    ku: "کرتە لە هەر ڕۆژێک بکە بۆ بینینی پارە وەرگیراوە ڕاستەقینەکانی",
  },
  "المحصل لهذا اليوم:": { en: "Collected today:", ku: "کۆکراوەی ئەمڕۆ:" },
  "المحصل اليوم:": { en: "Collected today:", ku: "کۆکراوەی ئەمڕۆ:" },

  // أيام الأسبوع
  "السبت": { en: "Saturday", ku: "شەممە" },
  "الأحد": { en: "Sunday", ku: "یەکشەممە" },
  "الإثنين": { en: "Monday", ku: "دووشەممە" },
  "الاثنين": { en: "Monday", ku: "دووشەممە" },
  "الثلاثاء": { en: "Tuesday", ku: "سێشەممە" },
  "الأربعاء": { en: "Wednesday", ku: "چوارشەممە" },
  "الخميس": { en: "Thursday", ku: "پێنجشەممە" },
  "الجمعة": { en: "Friday", ku: "هەینی" },

  // الحسابات والملخصات المالية
  "سجل الدفعات المستلمة والموقف المالي العام للحساب.": {
    en: "Log of received payments and overall financial status.",
    ku: "تۆماری پارە وەرگیراوەکان و دۆخی دارایی گشتی هەژمار.",
  },
  "نظام فصل الدفاتر": { en: "Ledger Separation", ku: "جیاکردنەوەی دەفتەرەکان" },
  "إلغاء نظام الفصل": { en: "Disable Separation", ku: "هەڵوەشاندنەوەی جیاکردنەوە" },
  "حدد الأنواع المراد إظهارها بـ الإحصائيات (تحديد متعدد):": {
    en: "Select ledger types to include in statistics (multi-select):",
    ku: "جۆری دەفتەرەکان دیاری بکە بۆ پیشاندان لە ئامارەکاندا:",
  },
  "الدفتر اليومي": { en: "Daily Ledger", ku: "دەفتەری ڕۆژانە" },
  "الدفتر الأسبوعي": { en: "Weekly Ledger", ku: "دەفتەری هەفتانە" },
  "الدفتر الشهري": { en: "Monthly Ledger", ku: "دەفتەری مانگانە" },
  "إجمالي المبالغ المحصلة": { en: "Total Collected Amount", ku: "کۆی گشتی بڕی وەرگیراو" },
  "إجمالي الأرباح المتوقعة": { en: "Total Expected Profit", ku: "کۆی گشتی قازانجی پێشبینیکراو" },
  "المتبقي للتقسيط في السوق": { en: "Remaining Installments Due", ku: "ماوەی قیستەکان لە بازاڕدا" },
  "إجمالي ذمم الأقساط النشطة": { en: "Active Installments Receivables", ku: "کۆی قەرزی قیستە چالاکەکان" },
  "من كافة العقود": { en: "From All Contracts", ku: "لە هەموو گرێبەستەکان" },
  "للدفاتر المحددة": { en: "For Selected Ledgers", ku: "بۆ دەفتەرە دیاریکراوەکان" },
  "ذمم الدفاتر المحددة": { en: "Selected Ledgers Receivables", ku: "قەرزی دەفتەرە دیاریکراوەکان" },

  // سجل المقبوضات والفلاتر
  "سجل المقبوضات والدفعات المستلمة": { en: "Received Payments Log", ku: "تۆماری پارە وەرگیراوەکان" },
  "اليوم": { en: "Today", ku: "ئەمڕۆ" },
  "هذا الأسبوع": { en: "This Week", ku: "ئەم هەفتەیە" },
  "هذا الشهر": { en: "This Month", ku: "ئەم مانگە" },
  "تاريخ معين": { en: "Specific Date", ku: "بەرواری دیاریکراو" },
  "من - إلى": { en: "From - To", ku: "لە - بۆ" },
  "من تاريخ": { en: "From Date", ku: "لە بەرواری" },
  "إلى تاريخ": { en: "To Date", ku: "بۆ بەرواری" },
  "اسم العميل": { en: "Customer Name", ku: "ناوی کڕیار" },
  "المنتج / القسط": { en: "Product / Installment", ku: "کاڵا / قیست" },
  "عن فترة/تاريخ": { en: "For Period / Date", ku: "بۆ ماوەی/بەرواری" },
  "المبلغ المستلم": { en: "Amount Received", ku: "بڕی وەرگیراو" },
  "تاريخ التحصيل (من الأحدث للأقدم)": { en: "Collection Date (Newest First)", ku: "بەرواری وەرگرتن (نوێترین بۆ کۆنترین)" },
  "تاريخ التحصيل": { en: "Collection Date", ku: "بەرواری وەرگرتن" },
  "إجراءات": { en: "Actions", ku: "کردارەکان" },
  "لا توجد دفعات مستلمة مسجلة في هذا النطاق الزمني": {
    en: "No received payments recorded in this period",
    ku: "هیچ پارەیەکی وەرگیراو لەم ماوەیەدا تۆمار نەکراوە",
  },
  "ابحث باسم العميل، المنتج، أو رقم القسط...": {
    en: "Search by customer name, product, or installment ID...",
    ku: "گەڕان بە ناوی کڕیار، کاڵا، یان ژمارەی قیست...",
  },

  // نافذة تسجيل وتعديل الدفعة
  "تسجيل دفعة جديدة": { en: "Record New Payment", ku: "تۆمارکردنی پارەدانی نوێ" },
  "تسجيل دفعة قسط جديدة": { en: "Record Installment Payment", ku: "تۆمارکردنی قیستی نوێ" },
  "اختر العميل وحدد تفاصيل المبلغ وطريقة التحصيل": {
    en: "Select customer and specify amount & payment method",
    ku: "کڕیار دیاری بکە و بڕ و شێوازی پارەدان بنووسە",
  },
  "العميل والعقد المستهدف": { en: "Customer & Target Contract", ku: "کڕیار و گرێبەستی مەبەست" },
  "تغيير العميل": { en: "Change Customer", ku: "گۆڕینی کڕیار" },
  "اكتب اسم العميل أو المنتج للبحث...": {
    en: "Type customer name or product to search...",
    ku: "ناوی کڕیار یان کاڵا بنووسە بۆ گەڕان...",
  },
  "لا يوجد عميل بهذا الاسم": { en: "No customer found with this name", ku: "هیچ کڕیارێک بەم ناوە نەدۆزرایەوە" },
  "قيمة القسط الواحد": { en: "Single Installment", ku: "بڕی یەک قیست" },
  "المتبقي الكلي للذمة": { en: "Total Remaining Balance", ku: "کۆی قەرزی ماوە" },
  "طريقة الدفع والفترة المستهدفة": { en: "Payment Method & Period", ku: "شێوازی پارەدان و ماوە" },
  "نقدي": { en: "Cash", ku: "کاش" },
  "دفع نقدي": { en: "Cash Payment", ku: "پارەدانی کاش" },
  "جهاز POS": { en: "POS Terminal", ku: "ئامێری POS" },
  "زين كاش/كارت": { en: "ZainCash / Card", ku: "زەین کاش / کارت" },
  "قسط / تاريخ واحد": { en: "Single Installment / Date", ku: "یەک قیست / بەروار" },
  "عدة فترات (من - إلى)": { en: "Multiple Periods (From - To)", ku: "چەند ماوەیەک (لە - بۆ)" },
  "من تاريخ / فترة": { en: "From Date / Period", ku: "لە بەروار / ماوە" },
  "إلى تاريخ / فترة": { en: "To Date / Period", ku: "بۆ بەروار / ماوە" },
  "اختر البداية...": { en: "Select start...", ku: "دەستپێک دیاری بکە..." },
  "اختر النهاية...": { en: "Select end...", ku: "کۆتایی دیاری بکە..." },
  "السابقة": { en: "Prev", ku: "پێشوو" },
  "التالية": { en: "Next", ku: "دواتر" },
  "الحالي": { en: "Current", ku: "ئێستا" },
  "اختر اليوم المطلوب:": { en: "Select target day:", ku: "ڕۆژی مەبەست دیاری بکە:" },
  "اختر اليوم:": { en: "Select day:", ku: "ڕۆژ دیاری بکە:" },
  "عدد الدفعات المحتسبة تلقائياً:": { en: "Auto-calculated installments:", ku: "ژمارەی قیستە هەژمارکراوەکان:" },
  "المبلغ الإجمالي المستلم (د.ع)": { en: "Total Amount Received (IQD)", ku: "کۆی گشتی بڕی وەرگیراو (د.ع)" },
  "أدخل قيمة الدفعة المستلمة...": { en: "Enter received payment amount...", ku: "بڕی پارەی وەرگیراو بنووسە..." },
  "قسط كامل": { en: "Full Installment", ku: "قیستی تەواو" },
  "نصف قسط": { en: "Half Installment", ku: "نیو قیست" },
  "قسطين (×2)": { en: "Two Installments (×2)", ku: "دوو قیست (×2)" },
  "+25 ألف": { en: "+25K", ku: "+25 هەزار" },
  "+000 (ألف)": { en: "+000 (1K)", ku: "+000 (هەزار)" },
  "+000000 (مليون)": { en: "+000000 (1M)", ku: "+000000 (ملیۆن)" },
  "مسح": { en: "Clear", ku: "سڕینەوە" },
  "ملاحظات الدفعة (اختياري)": { en: "Payment Notes (Optional)", ku: "تێبینی پارەدان (ئارەزوومەندانە)" },
  "اكتب أي ملاحظة تخص هذا القسط...": { en: "Write any note for this installment...", ku: "هەر تێبینییەک لەسەر ئەم قیستە بنووسە..." },
  "دفعة منتظمة": { en: "Regular Payment", ku: "پارەدانی ڕێکوپێک" },
  "دفعة جزئية": { en: "Partial Payment", ku: "پارەدانی بەشەکی" },
  "تسديد مبكر": { en: "Early Settlement", ku: "پارەدانی پێشوەختە" },
  "تأكيد التسديد": { en: "Confirm Payment", ku: "دڵنیاکردنەوەی پارەدان" },
  "تعديل الدفعة المستلمة": { en: "Edit Received Payment", ku: "دەستکاریکردنی پارەی وەرگیراو" },
  "المبلغ الجديد الصحيح (د.ع)": { en: "New Correct Amount (IQD)", ku: "بڕی نوێی دروست (د.ع)" },
  "حفظ التعديل": { en: "Save Changes", ku: "پاشەکەوتکردنی گۆڕانکاری" },

  // مصطلحات عامة لكل الصفحات
  "إلغاء": { en: "Cancel", ku: "هەڵوەشاندنەوە" },
  "حفظ": { en: "Save", ku: "پاشەکەوتکردن" },
  "تعديل": { en: "Edit", ku: "دەستکاری" },
  "حذف": { en: "Delete", ku: "سڕینەوە" },
  "إغلاق": { en: "Close", ku: "داخستن" },
  "تأكيد": { en: "Confirm", ku: "دڵنیاکردنەوە" },
  "بحث": { en: "Search", ku: "گەڕان" },
  "طباعة": { en: "Print", ku: "چاپکردن" },
  "تصدير": { en: "Export", ku: "هەناردەکردن" },
  "إضافة عميل جديد": { en: "Add New Customer", ku: "زیادکردنی کڕیاری نوێ" },
  "إضافة": { en: "Add", ku: "زیادکردن" },
  "رقم الهاتف": { en: "Phone Number", ku: "ژمارەی مۆبایل" },
  "العنوان": { en: "Address", ku: "ناونیشان" },
  "المبلغ الكلي": { en: "Total Amount", ku: "کۆی گشتی بڕ" },
  "الدفعة الأولى": { en: "Down Payment", ku: "پێشەکی" },
  "المقدمة": { en: "Down Payment", ku: "پێشەکی" },
  "المبلغ المتبقي": { en: "Remaining Amount", ku: "بڕی ماوە" },
  "القسط الشهري": { en: "Monthly Installment", ku: "قیستی مانگانە" },
  "عدد الأشهر": { en: "Months Count", ku: "ژمارەی مانگەکان" },
  "نسبة الربح": { en: "Profit Percentage", ku: "ڕێژەی قازانج" },
  "الحالة": { en: "Status", ku: "دۆخ" },
  "نشط": { en: "Active", ku: "چالاک" },
  "مكتمل": { en: "Completed", ku: "تەواوبوو" },
  "متأخر": { en: "Overdue", ku: "دواکەوتوو" },
  "مسدد": { en: "Paid", ku: "دراوە" },
  "غير مسدد": { en: "Unpaid", ku: "نەدراوە" },
  "يومي": { en: "Daily", ku: "ڕۆژانە" },
  "أسبوعي": { en: "Weekly", ku: "هەفتانە" },
  "شهري": { en: "Monthly", ku: "مانگانە" },
  "نظام يومي": { en: "Daily Plan", ku: "سیستەمی ڕۆژانە" },
  "نظام أسبوعي": { en: "Weekly Plan", ku: "سیستەمی هەفتانە" },
  "نظام شهري": { en: "Monthly Plan", ku: "سیستەمی مانگانە" },
  "غير محدد": { en: "Unspecified", ku: "دیارینەکراو" },
  "جاري تحميل السجلات المالية...": { en: "Loading financial records...", ku: "بارکردنی تۆمارە داراییەکان..." },
  "جاري التحميل...": { en: "Loading...", ku: "چاوەڕوان بە..." },
  "تسجيل الدخول": { en: "Sign In", ku: "چوونەژوورەوە" },
  "البريد الإلكتروني": { en: "Email Address", ku: "ئیمەیڵ" },
  "كلمة المرور": { en: "Password", ku: "وشەی نهێنی" },
  "إجمالي رأس المال": { en: "Total Capital", ku: "کۆی سەرمایە" },
  "صافي الأرباح": { en: "Net Profit", ku: "قازانجی سافی" },
  "الأرباح المحققة": { en: "Realized Profit", ku: "قازانجی بەدەستهاتوو" },
  "عدد العملاء": { en: "Customers Count", ku: "ژمارەی کڕیارەکان" },
  "العقود النشطة": { en: "Active Contracts", ku: "گرێبەستە چالاکەکان" },
  "المتأخرين عن السداد": { en: "Overdue Accounts", ku: "دواکەوتووان لە پارەدان" },
};

// 🔄 ترجمة فورية من القاموس والأنماط المعروفة (تعيد null إذا احتاجت ترجمة سحابية كاملة)
export function translateFromDictionaryAndPatterns(
  raw: string,
  lang: AppLanguage
): { text: string; needsRemote: boolean } {
  if (!raw || lang === "ar") return { text: raw, needsRemote: false };

  const leadingSpace = raw.match(/^\s*/)?.[0] || "";
  const trailingSpace = raw.match(/\s*$/)?.[0] || "";
  const trimmed = raw.trim();

  if (!trimmed || !/[\u0600-\u06FF]/.test(trimmed)) {
    return { text: raw, needsRemote: false };
  }

  // 1. تنظيف عملة د.ع (IQD) في الإنجليزية حتى لا تتكرر IQD (IQD)
  if (
    lang === "en" &&
    /^(?:د\.ع\s*\(IQD\)|IQD\s*\(د\.ع\)|د\.ع)$/.test(trimmed)
  ) {
    return { text: `${leadingSpace}IQD${trailingSpace}`, needsRemote: false };
  }

  // 2. مطابقة مباشرة من القاموس
  const directMatch = SYSTEM_DICTIONARY[trimmed];
  if (directMatch) {
    return {
      text: `${leadingSpace}${directMatch[lang]}${trailingSpace}`,
      needsRemote: false,
    };
  }

  // 3. فحص الذاكرة المخزنة مسبقاً
  loadTranslationCache();
  const cacheKey = `${lang}::${trimmed}`;
  if (memoryTranslationCache[cacheKey]) {
    return {
      text: `${leadingSpace}${memoryTranslationCache[cacheKey]}${trailingSpace}`,
      needsRemote: false,
    };
  }

  // 4. الأنماط الديناميكية المتكررة في النظام
  const patterns: Array<{
    regex: RegExp;
    replace: (...args: string[]) => string;
  }> = [
    {
      regex: /^شهر\s+(\d+)$/,
      replace: (_, num) => (lang === "en" ? `Month ${num}` : `مانگی ${num}`),
    },
    {
      regex: /^الكل\s*\(([^)]+)\)$/,
      replace: (_, count) =>
        lang === "en" ? `All (${count})` : `هەمووی (${count})`,
    },
    {
      regex: /^(\d+)\s+سجل$/,
      replace: (_, count) =>
        lang === "en" ? `${count} records` : `${count} تۆمار`,
    },
    {
      regex: /^(\d+)\s+دفعة مستلمة$/,
      replace: (_, count) =>
        lang === "en"
          ? `${count} payments received`
          : `${count} پارەدانی وەرگیراو`,
    },
    {
      regex: /^(\d+)\s+دفعات$/,
      replace: (_, count) =>
        lang === "en" ? `${count} payments` : `${count} پارەدان`,
    },
    {
      regex: /^تأكيد التسديد\s*\(([^)]+)\)$/,
      replace: (_, inner) => {
        const cleanInner =
          lang === "en" ? inner.replace(/د\.ع/g, "IQD") : inner;
        return lang === "en"
          ? `Confirm Payment (${cleanInner})`
          : `دڵنیاکردنەوەی پارەدان (${cleanInner})`;
      },
    },
    {
      regex: /^عن فترة:\s*(.+)$/,
      replace: (_, period) =>
        lang === "en" ? `For period: ${period}` : `بۆ ماوەی: ${period}`,
    },
    {
      regex: /^عن:\s*(.+)$/,
      replace: (_, period) =>
        lang === "en" ? `For: ${period}` : `بۆ: ${period}`,
    },
    {
      regex: /^ملاحظة:\s*(.+)$/,
      replace: (_, note) =>
        lang === "en" ? `Note: ${note}` : `تێبینی: ${note}`,
    },
    {
      regex: /^المنتج:\s*(.+)$/,
      replace: (_, prod) =>
        lang === "en" ? `Product: ${prod}` : `کاڵا: ${prod}`,
    },
    {
      regex: /^العميل:\s*(.+)$/,
      replace: (_, cust) =>
        lang === "en" ? `Customer: ${cust}` : `کڕیار: ${cust}`,
    },
    {
      regex: /^المبلغ القديم:\s*(.+)$/,
      replace: (_, amt) => {
        const val = lang === "en" ? amt.replace(/د\.ع/g, "IQD") : amt;
        return lang === "en" ? `Previous amount: ${val}` : `بڕی پێشوو: ${val}`;
      },
    },
    {
      regex: /^تغيير الشهر\s*\(([^)]+)\)$/,
      replace: (_, m) => {
        const tm = translateSystemString(m, lang);
        return lang === "en" ? `Change Month (${tm})` : `گۆڕینی مانگ (${tm})`;
      },
    },
    {
      regex: /^(.+?)\s+د\.ع$/,
      replace: (_, numPart) =>
        lang === "en" ? `${numPart} IQD` : `${numPart} د.ع`,
    },
  ];

  for (const p of patterns) {
    if (p.regex.test(trimmed)) {
      const replaced = trimmed.replace(p.regex, p.replace);
      return {
        text: `${leadingSpace}${replaced}${trailingSpace}`,
        needsRemote: false,
      };
    }
  }

  return { text: raw, needsRemote: true };
}

export function translateSystemString(raw: string, lang: AppLanguage): string {
  return translateFromDictionaryAndPatterns(raw, lang).text;
}

// 🚀 محرك الترجمة التلقائية المجمّعة للنصوص الإضافية في بقية صفحات النظام
const pendingRemoteStrings = new Set<string>();
const inFlightStrings = new Set<string>();
let batchTimer: ReturnType<typeof setTimeout> | null = null;

function enqueueRemoteTranslation(
  arabicText: string,
  lang: AppLanguage,
  onDone: () => void
) {
  if (lang === "ar") return;
  const trimmed = arabicText.trim();
  if (!trimmed || trimmed.length > 350) return;

  const key = `${lang}::${trimmed}`;
  if (memoryTranslationCache[key] || inFlightStrings.has(key)) return;

  pendingRemoteStrings.add(key);

  if (batchTimer) clearTimeout(batchTimer);
  batchTimer = setTimeout(async () => {
    const batch = Array.from(pendingRemoteStrings).slice(0, 35);
    batch.forEach((k) => {
      pendingRemoteStrings.delete(k);
      inFlightStrings.add(k);
    });

    const byLang: Record<"en" | "ku", string[]> = { en: [], ku: [] };
    for (const itemKey of batch) {
      const [itemLang, ...rest] = itemKey.split("::");
      const text = rest.join("::");
      if (itemLang === "en" || itemLang === "ku") {
        byLang[itemLang].push(text);
      }
    }

    for (const targetLang of ["en", "ku"] as const) {
      const texts = byLang[targetLang];
      if (!texts.length) continue;

      const tlCode = targetLang === "ku" ? "ckb" : "en";
      const separator = "\n⟦SEP⟧\n";
      const joined = texts.join(separator);

      try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=${tlCode}&dt=t&q=${encodeURIComponent(
          joined
        )}`;
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          const fullTranslated = Array.isArray(data?.[0])
            ? data[0].map((seg: any) => seg?.[0] || "").join("")
            : "";

          const parts = fullTranslated.split(/\s*⟦SEP⟧\s*/);
          if (parts.length === texts.length) {
            texts.forEach((orig, idx) => {
              const translatedPart = (parts[idx] || "").trim();
              if (translatedPart) {
                memoryTranslationCache[`${targetLang}::${orig}`] =
                  translatedPart;
              }
            });
          } else {
            await Promise.all(
              texts.map(async (orig) => {
                try {
                  const singleRes = await fetch(
                    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=${tlCode}&dt=t&q=${encodeURIComponent(
                      orig
                    )}`
                  );
                  if (singleRes.ok) {
                    const sData = await singleRes.json();
                    const sTrans = Array.isArray(sData?.[0])
                      ? sData[0].map((seg: any) => seg?.[0] || "").join("").trim()
                      : "";
                    if (sTrans) {
                      memoryTranslationCache[`${targetLang}::${orig}`] = sTrans;
                    }
                  }
                } catch {}
              })
            );
          }
          saveTranslationCache();
          onDone();
        }
      } catch {
      } finally {
        texts.forEach((orig) =>
          inFlightStrings.delete(`${targetLang}::${orig}`)
        );
      }
    }
  }, 120);
}

// 🧠 سياق اللغة العام للتطبيق
interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  t: (arabicText: string) => string;
  isRTL: boolean;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "ar",
  setLang: () => {},
  t: (text) => text,
  isRTL: true,
});

export function useLanguage() {
  return useContext(LanguageContext);
}

// 🌐 مكون زر تبديل اللغة (يُعرض عبر Portal في أعلى طبقة للصفحة حتى لا يختفي خلف أي بطاقة)
function TopLanguageSwitcher({
  compact = false,
  align = "end",
  tooltipText,
}: {
  compact?: boolean;
  align?: "start" | "end";
  tooltipText?: string;
}) {
  const { lang, setLang, isRTL } = useLanguage();
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(
    null
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeOption =
    LANGUAGE_OPTIONS.find((opt) => opt.code === lang) || LANGUAGE_OPTIONS[0];

  const updatePosition = useCallback(() => {
    if (!buttonRef.current || typeof window === "undefined") return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuWidth = 164;
    const margin = 8;

    let left =
      align === "start"
        ? isRTL
          ? rect.right - menuWidth
          : rect.left
        : isRTL
        ? rect.left
        : rect.right - menuWidth;

    left = Math.max(
      margin,
      Math.min(left, window.innerWidth - menuWidth - margin)
    );

    setCoords({
      top: rect.bottom + 8,
      left,
    });
  }, [align, isRTL]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleReposition = () => updatePosition();

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, updatePosition]);

  return (
    <div
      className="relative"
      data-no-translate="true"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <motion.button
        ref={buttonRef}
        type="button"
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.96 }}
        onClick={() => {
          setHovered(false);
          setOpen((prev) => !prev);
        }}
        aria-label="تغيير اللغة / Change Language"
        className={`h-9 rounded-full flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
          compact ? "px-2.5" : "px-3"
        } ${
          open
            ? "bg-primary/15 text-theme-primary border-theme-primary/40 shadow-xs"
            : "bg-secondary/60 md:bg-transparent hover:bg-primary/10 border-border/60 md:border-transparent text-foreground md:text-muted-foreground hover:text-theme-primary"
        }`}
      >
        <Globe className="w-4 h-4 text-theme-primary shrink-0" strokeWidth={1.9} />
        <span className="text-[11px] font-black tracking-tight leading-none">
          {activeOption.shortLabel}
        </span>
        <ChevronDown
          className={`w-3 h-3 opacity-75 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          strokeWidth={2.2}
        />
      </motion.button>

      {/* تلميح التمرير يظهر فقط عندما تكون القائمة مغلقة */}
      {tooltipText && hovered && !open && (
        <span className="pointer-events-none hidden md:block absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50">
          {tooltipText}
        </span>
      )}

      {/* القائمة المنسدلة تُرسم عبر Portal في أعلى طبقة فوق الصفحة بالكامل */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={dropdownRef}
                data-no-translate="true"
                dir={isRTL ? "rtl" : "ltr"}
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                style={{
                  position: "fixed",
                  top: coords.top,
                  left: coords.left,
                  width: 164,
                }}
                className="bg-card/98 backdrop-blur-2xl border border-border rounded-2xl p-1.5 shadow-2xl z-[99999] space-y-1 font-sans"
              >
                {LANGUAGE_OPTIONS.map((option) => {
                  const isSelected = lang === option.code;
                  return (
                    <button
                      key={option.code}
                      type="button"
                      onClick={() => {
                        setLang(option.code);
                        setOpen(false);
                      }}
                      className={`w-full px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-between transition-all cursor-pointer ${
                        isSelected
                          ? "bg-theme-gradient text-white shadow-xs"
                          : "text-foreground hover:bg-secondary/80"
                      }`}
                    >
                      <span>{option.nativeLabel}</span>
                      {isSelected ? (
                        <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                      ) : (
                        <span className="text-[10px] font-mono opacity-55">
                          {option.code.toUpperCase()}
                        </span>
                      )}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

// 🔄 مزود اللغة ومحرك الترجمة الفوري لكل النظام
function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>("ar");
  const hasTranslatedNonArabicRef = useRef(false);

  useEffect(() => {
    const savedLang = localStorage.getItem("app_lang") as AppLanguage | null;
    if (savedLang === "en" || savedLang === "ku") {
      loadTranslationCache();
      setLangState(savedLang);
    }
  }, []);

  const setLang = useCallback((nextLang: AppLanguage) => {
    if (nextLang !== "ar") {
      loadTranslationCache();
    }
    setLangState(nextLang);
    localStorage.setItem("app_lang", nextLang);
  }, []);

  const isRTL = lang !== "en";
  const t = useCallback(
    (arabicText: string) => translateSystemString(arabicText, lang),
    [lang]
  );

  const contextValue = useMemo(
    () => ({ lang, setLang, t, isRTL }),
    [lang, setLang, t, isRTL]
  );

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.lang = lang === "ku" ? "ckb" : lang;
    html.dir = isRTL ? "rtl" : "ltr";
    body.dir = isRTL ? "rtl" : "ltr";

    // ⚡ في الوضع العربي الافتراضي، لا نشغّل TreeWalker ولا MutationObserver إطلاقاً (صفر استهلاك معالج)
    if (lang === "ar" && !hasTranslatedNonArabicRef.current) {
      return;
    }

    const shouldSkipElement = (el: Element | null): boolean => {
      if (!el) return true;
      if (el.closest("[data-no-translate='true']")) return true;
      const tag = el.tagName;
      return (
        tag === "SCRIPT" ||
        tag === "STYLE" ||
        tag === "CODE" ||
        tag === "PRE" ||
        tag === "TEXTAREA" ||
        tag === "SVG"
      );
    };

    let recheckScheduled = false;
    const scheduleFullRecheck = () => {
      if (recheckScheduled) return;
      recheckScheduled = true;
      requestAnimationFrame(() => {
        recheckScheduled = false;
        translateSubtree(document.body);
      });
    };

    const processTextNode = (node: Text) => {
      const parent = node.parentElement;
      if (shouldSkipElement(parent)) return;

      const currentVal = node.nodeValue || "";
      if (!currentVal.trim()) return;

      const lastWeSet = GLOBAL_LAST_TRANSLATED_MAP.get(node);
      if (currentVal !== lastWeSet && /[\u0600-\u06FF]/.test(currentVal)) {
        GLOBAL_ORIGINAL_TEXT_MAP.set(node, currentVal);
      }

      const originalVal = GLOBAL_ORIGINAL_TEXT_MAP.get(node);
      if (!originalVal) return;

      if (lang === "ar") {
        if (node.nodeValue !== originalVal) {
          node.nodeValue = originalVal;
        }
        GLOBAL_LAST_TRANSLATED_MAP.set(node, originalVal);
      } else {
        const { text: translated, needsRemote } =
          translateFromDictionaryAndPatterns(originalVal, lang);
        if (node.nodeValue !== translated) {
          node.nodeValue = translated;
        }
        GLOBAL_LAST_TRANSLATED_MAP.set(node, translated);

        if (needsRemote) {
          enqueueRemoteTranslation(originalVal, lang, scheduleFullRecheck);
        }
      }
    };

    const processElementAttributes = (el: Element) => {
      if (shouldSkipElement(el)) return;

      const placeholder = el.getAttribute("placeholder");
      const title = el.getAttribute("title");
      const ariaLabel = el.getAttribute("aria-label");

      if (!placeholder && !title && !ariaLabel) return;

      let stored = GLOBAL_ORIGINAL_ATTRS_MAP.get(el);
      if (!stored) {
        stored = {};
        GLOBAL_ORIGINAL_ATTRS_MAP.set(el, stored);
      }

      if (
        placeholder &&
        !stored.placeholder &&
        /[\u0600-\u06FF]/.test(placeholder)
      ) {
        stored.placeholder = placeholder;
      }
      if (title && !stored.title && /[\u0600-\u06FF]/.test(title)) {
        stored.title = title;
      }
      if (
        ariaLabel &&
        !stored.ariaLabel &&
        /[\u0600-\u06FF]/.test(ariaLabel)
      ) {
        stored.ariaLabel = ariaLabel;
      }

      if (stored.placeholder) {
        const res = translateFromDictionaryAndPatterns(
          stored.placeholder,
          lang
        );
        if (el.getAttribute("placeholder") !== res.text) {
          el.setAttribute("placeholder", res.text);
        }
        if (res.needsRemote) {
          enqueueRemoteTranslation(
            stored.placeholder,
            lang,
            scheduleFullRecheck
          );
        }
      }

      if (stored.title) {
        const res = translateFromDictionaryAndPatterns(stored.title, lang);
        if (el.getAttribute("title") !== res.text) {
          el.setAttribute("title", res.text);
        }
        if (res.needsRemote) {
          enqueueRemoteTranslation(stored.title, lang, scheduleFullRecheck);
        }
      }

      if (stored.ariaLabel) {
        const res = translateFromDictionaryAndPatterns(stored.ariaLabel, lang);
        if (el.getAttribute("aria-label") !== res.text) {
          el.setAttribute("aria-label", res.text);
        }
        if (res.needsRemote) {
          enqueueRemoteTranslation(
            stored.ariaLabel,
            lang,
            scheduleFullRecheck
          );
        }
      }
    };

    function translateSubtree(root: Node) {
      if (!root.isConnected) return;

      if (root.nodeType === Node.TEXT_NODE) {
        processTextNode(root as Text);
        return;
      }

      if (root.nodeType !== Node.ELEMENT_NODE) return;
      const rootEl = root as Element;
      if (shouldSkipElement(rootEl)) return;

      processElementAttributes(rootEl);

      const walker = document.createTreeWalker(
        rootEl,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
      );

      let current: Node | null = walker.nextNode();
      while (current) {
        if (current.nodeType === Node.TEXT_NODE) {
          processTextNode(current as Text);
        } else if (current.nodeType === Node.ELEMENT_NODE) {
          processElementAttributes(current as Element);
        }
        current = walker.nextNode();
      }
    }

    // عند العودة للعربية: نستعيد النصوص الأصلية مرة واحدة ثم نوقف المراقبة تماماً
    if (lang === "ar") {
      translateSubtree(document.body);
      hasTranslatedNonArabicRef.current = false;
      return;
    }

    hasTranslatedNonArabicRef.current = true;
    translateSubtree(document.body);

    let rafId: number | null = null;
    const pendingNodes = new Set<Node>();

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData") {
          pendingNodes.add(m.target);
        } else if (m.type === "childList") {
          m.addedNodes.forEach((n) => pendingNodes.add(n));
        } else if (m.type === "attributes" && m.target) {
          pendingNodes.add(m.target);
        }
      }

      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          pendingNodes.forEach((n) => translateSubtree(n));
          pendingNodes.clear();
          rafId = null;
        });
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "aria-label"],
    });

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [lang, isRTL]);

  return (
    <LanguageContext.Provider value={contextValue}>
      {children}
    </LanguageContext.Provider>
  );
}

function PublicStatementLayout({ children }: { children: React.ReactNode }) {
  const { isRTL } = useLanguage();

  return (
    <main className="w-full min-h-screen bg-background overflow-y-auto p-0 m-0 font-sans relative">
      <div
        className={`fixed top-4 ${
          isRTL ? "left-4" : "right-4"
        } z-50 bg-card/85 backdrop-blur-xl rounded-full border border-border shadow-md p-0.5`}
      >
        <TopLanguageSwitcher align="end" />
      </div>
      {children}
    </main>
  );
}

function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth() as any;
  const { lang, t, isRTL } = useLanguage();
  const switcherRef = useRef<HTMLDivElement>(null);

  // مراجع مستقرة لمنع إعادة تشغيل مستمع Firestore عند كل تنقّل بين الصفحات
  const pathnameRef = useRef(pathname);
  const langRef = useRef(lang);
  const logoutRef = useRef(logout);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  const isExplicitLogin = pathname === "/login" || pathname === "/login/";
  const isPublicStatement =
    pathname === "/statement" || pathname?.startsWith("/statement/");
  const isRootPage = pathname === "/";
  const isLoginPage = isExplicitLogin || (isRootPage && !user);

  const [isDarkMode, setIsDarkMode] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showQuickActions, setShowQuickActions] = useState(false);
  const [isCalcOpen, setIsCalcOpen] = useState(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [hasOpenedCalc, setHasOpenedCalc] = useState(false);
  const [hasOpenedAlerts, setHasOpenedAlerts] = useState(false);
  const [hasOpenedBackup, setHasOpenedBackup] = useState(false);
  const [mobileLogo, setMobileLogo] = useState<string>("/logo.png");

  const ADMIN_EMAIL = "admin@aqsatak.com";

  const openCalcModal = useCallback(() => {
    setHasOpenedCalc(true);
    setIsCalcOpen(true);
  }, []);

  const openAlertsModal = useCallback(() => {
    setHasOpenedAlerts(true);
    setIsAlertsOpen(true);
  }, []);

  const openBackupModal = useCallback(() => {
    setHasOpenedBackup(true);
    setIsBackupOpen(true);
  }, []);

  useEffect(() => {
    if (isPublicStatement) return;
    let manifestLink = document.querySelector(
      "link[rel='manifest']"
    ) as HTMLLinkElement | null;
    if (!manifestLink) {
      manifestLink = document.createElement("link");
      manifestLink.rel = "manifest";
      document.head.appendChild(manifestLink);
    }
    manifestLink.href = "/manifest.json";
  }, [isPublicStatement]);

  const handleOpenAccountSwitcher = () => {
    const trigger = switcherRef.current?.querySelector(
      "button, [role='button']"
    ) as HTMLElement | null;
    trigger?.click();
  };

  // ⚡ جلب شعار النظام مرة واحدة مع كاش فوري بدل إبقاء مستمع onSnapshot دائم مفتوحاً
  useEffect(() => {
    let cancelled = false;

    try {
      const cachedLogo = localStorage.getItem(SYSTEM_LOGO_CACHE_KEY);
      if (cachedLogo) {
        setMobileLogo(cachedLogo);
        applySystemIcons(cachedLogo);
      }
    } catch {}

    getDoc(doc(db, "settings", "global"))
      .then((docSnap) => {
        if (cancelled) return;
        if (docSnap.exists() && docSnap.data().systemLogoUrl) {
          const newLogoUrl = docSnap.data().systemLogoUrl;
          setMobileLogo(newLogoUrl);
          applySystemIcons(newLogoUrl);
          try {
            localStorage.setItem(SYSTEM_LOGO_CACHE_KEY, newLogoUrl);
          } catch {}
        }
      })
      .catch((error) => {
        if (error?.code === "permission-denied") return;
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ⚡ مستمع حالة الحساب يعمل مرة واحدة لكل جلسة دخول ولا يُعاد تشغيله مع كل تنقل بين الصفحات
  const userUid = user?.uid;
  useEffect(() => {
    if (!userUid || isLoginPage || isPublicStatement) return;

    let unsubscribeDoc = () => {};

    try {
      const userDocRef = doc(db, "users", userUid);
      unsubscribeDoc = onSnapshot(
        userDocRef,
        async (docSnap) => {
          const currentPathname = pathnameRef.current;
          const currentLang = langRef.current;

          if (docSnap.exists()) {
            const data = docSnap.data();
            const now = new Date();

            const expiryDate = data.expiresAt?.toDate
              ? data.expiresAt.toDate()
              : data.expiresAt
              ? new Date(data.expiresAt)
              : null;

            const status = data.status;

            if (
              status === "suspended" ||
              status === "rejected" ||
              (expiryDate && now > expiryDate)
            ) {
              let message =
                currentLang === "en"
                  ? "Your account has been suspended. Please contact administration."
                  : currentLang === "ku"
                  ? "هەژمارەکەت ڕاگیراوە. تکایە پەیوەندی بە بەڕێوەبەرایەتی بکە."
                  : "تم إيقاف حسابك. يرجى التواصل مع الإدارة للتجديد.";
              if (expiryDate && now > expiryDate) {
                message =
                  currentLang === "en"
                    ? "Your subscription has expired. Please renew to continue."
                    : currentLang === "ku"
                    ? "ماوەی بەشداریکردنەکەت تەواو بووە. تکایە نوێی بکەرەوە."
                    : "انتهت مدة اشتراكك. يرجى تجديد الاشتراك للتمكن من الاستمرار.";
              }
              if (status === "rejected") {
                message =
                  currentLang === "en"
                    ? "Your join request was rejected."
                    : currentLang === "ku"
                    ? "داواکاری بەشداریکردنەکەت ڕەتکرایەوە."
                    : "تم رفض طلب انضمامك للنظام.";
              }

              alert(message);
              if (logoutRef.current) await logoutRef.current();
              await signOut(auth);
              router.replace("/login");
            } else if (status !== "active" && currentPathname !== "/pending") {
              router.replace("/pending");
            }
          } else {
            if (currentPathname !== "/pending" && navigator.onLine) {
              router.replace("/pending");
            }
          }
        },
        (error) => {
          if (error.code === "permission-denied") return;
          console.warn(
            "وضع الأوفلاين أو تعذر الاتصال المباشر بـ Firebase:",
            error
          );
        }
      );
    } catch (e) {
      console.warn("خطأ في تشغيل استماع Firestore:", e);
    }

    return () => unsubscribeDoc();
  }, [userUid, router, isLoginPage, isPublicStatement]);

  useEffect(() => {
    const syncThemeState = () => {
      const html = document.documentElement;
      const darkActive =
        html.classList.contains("dark") ||
        html.getAttribute("data-theme") === "dark";
      setIsDarkMode((prev) => (prev === darkActive ? prev : darkActive));
    };

    syncThemeState();

    const observer = new MutationObserver(syncThemeState);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setShowQuickActions(false);
  }, [pathname]);

  const toggleTheme = () => {
    const nextState = !isDarkMode;
    setIsDarkMode(nextState);
    if (nextState) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
    }
  };

  const handleLogout = async () => {
    const confirmMsg =
      lang === "en"
        ? "Are you sure you want to log out?"
        : lang === "ku"
        ? "دڵنیایت لە چوونەدەرەوە؟"
        : "هل أنت متأكد من تسجيل الخروج؟";

    if (window.confirm(confirmMsg)) {
      try {
        const savedLang = localStorage.getItem("app_lang");
        const savedTranslations = localStorage.getItem(TRANSLATION_CACHE_KEY);
        sessionStorage.clear();
        localStorage.clear();
        if (savedLang) localStorage.setItem("app_lang", savedLang);
        if (savedTranslations) {
          localStorage.setItem(TRANSLATION_CACHE_KEY, savedTranslations);
        }
        if (logout) await logout();
        await signOut(auth);
        window.location.replace("/login");
      } catch (e) {
        window.location.replace("/login");
      }
    }
  };

  const baseNavItems = useMemo(
    () => [
      { name: t("الرئيسية"), href: "/dashboard", icon: LayoutDashboard },
      { name: t("العملاء"), href: "/customers", icon: Users },
      { name: t("الحسابات"), href: "/accounts", icon: Wallet },
    ],
    [t]
  );

  const isAdmin = Boolean(
    user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const extraNavItems = useMemo(() => {
    const items = [
      { name: t("التقارير المالية"), href: "/reports", icon: FileText },
      { name: t("الخزينة والصندوق"), href: "/treasury", icon: Vault },
      { name: t("المخزن والمبيعات"), href: "/inventory", icon: Package },
      { name: t("سجل الديون"), href: "/debts", icon: BookOpen },
      { name: t("الإعدادات"), href: "/settings", icon: Settings },
    ];
    if (isAdmin) {
      items.push({
        name: t("لوحة الإدارة"),
        href: "/admin",
        icon: ShieldCheck,
      });
    }
    return items;
  }, [t, isAdmin]);

  const desktopNavTabs = useMemo(
    () => [
      { name: t("الرئيسية"), href: "/dashboard" },
      { name: t("العملاء"), href: "/customers" },
      { name: t("الحسابات"), href: "/accounts" },
      { name: t("التقارير"), href: "/reports" },
      { name: t("الخزينة"), href: "/treasury" },
      { name: t("المخزن"), href: "/inventory" },
      { name: t("الديون"), href: "/debts" },
    ],
    [t]
  );

  if (isPublicStatement) {
    return (
      <main className="w-full min-h-screen bg-background overflow-y-auto p-0 m-0 font-sans relative">
        <div
          className={`fixed top-4 ${
            isRTL ? "left-4" : "right-4"
          } z-50 bg-card/85 backdrop-blur-xl rounded-full border border-border shadow-md p-0.5`}
        >
          <TopLanguageSwitcher align="end" />
        </div>
        {children}
      </main>
    );
  }

  if (isLoginPage) {
    return (
      <main className="w-full min-h-screen bg-background flex items-center justify-center p-0 m-0 overflow-hidden font-sans relative">
        <div
          className={`fixed top-4 ${
            isRTL ? "left-4" : "right-4"
          } z-50 bg-card/85 backdrop-blur-xl rounded-full border border-border shadow-md p-0.5`}
        >
          <TopLanguageSwitcher align="end" />
        </div>
        <NotificationsSetup />
        {children}
      </main>
    );
  }

  return (
    <>
      <NotificationsSetup />

      {hasOpenedCalc && (
        <InstallmentCalculatorModal
          isOpen={isCalcOpen}
          onClose={() => setIsCalcOpen(false)}
        />
      )}

      {hasOpenedAlerts && (
        <OverdueAlertsModal
          isOpen={isAlertsOpen}
          onClose={() => setIsAlertsOpen(false)}
        />
      )}

      {hasOpenedBackup && (
        <BackupModal
          isOpen={isBackupOpen}
          onClose={() => setIsBackupOpen(false)}
        />
      )}

      {/* ✨ 1. الشريط العلوي للموبايل */}
      <header className="md:hidden sticky top-0 z-40 bg-background/80 backdrop-blur-2xl border-b border-border/50 px-3.5 h-14 relative flex items-center justify-between font-sans">
        <div className="relative z-10 flex items-center shrink-0">
          <TopLanguageSwitcher compact align="start" />
        </div>

        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
          <button
            type="button"
            onClick={handleOpenAccountSwitcher}
            aria-label={t("التبديل بين الحسابات")}
            className="flex items-center gap-1 py-1 px-2 rounded-xl hover:bg-secondary/60 active:scale-95 transition-all cursor-pointer group"
          >
            <div className="h-9 w-28 sm:w-32 overflow-hidden flex items-center justify-center">
              <img
                src={
                  isDarkMode
                    ? "/logos/wordmark-dark.png"
                    : "/logos/wordmark-light.png"
                }
                alt="AQSATAK"
                className="w-28 sm:w-32 h-28 sm:h-32 max-w-none object-contain select-none"
              />
            </div>

            <ChevronDown
              className="w-4 h-4 text-foreground/80 group-hover:text-theme-primary transition-colors shrink-0"
              strokeWidth={2.4}
            />
          </button>

          <div
            ref={switcherRef}
            className="relative [&>button]:sr-only [&>div>button:first-of-type]:sr-only [&>div[class*='absolute']]:!fixed [&>div[class*='absolute']]:!top-16 [&>div[class*='absolute']]:!left-0 [&>div[class*='absolute']]:!right-0 [&>div[class*='absolute']]:!mx-auto [&>div>div[class*='absolute']]:!fixed [&>div>div[class*='absolute']]:!top-16 [&>div>div[class*='absolute']]:!left-0 [&>div>div[class*='absolute']]:!right-0 [&>div>div[class*='absolute']]:!mx-auto"
          >
            <AccountSwitcher logoUrl={mobileLogo} variant="mobile" />
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowQuickActions(false);
              openAlertsModal();
            }}
            aria-label={t("التنبيهات والمتعثرين")}
            className="relative w-9 h-9 rounded-full bg-secondary/60 hover:bg-primary/10 border border-border/60 text-foreground hover:text-theme-primary flex items-center justify-center transition-all active:scale-95 cursor-pointer"
          >
            <Bell className="w-4 h-4" strokeWidth={1.85} />
            <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-theme-gradient ring-2 ring-background" />
          </button>

          <button
            type="button"
            onClick={() => setShowQuickActions((prev) => !prev)}
            aria-label={t("الأدوات السريعة")}
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
              showQuickActions
                ? "bg-secondary text-theme-primary border-theme-primary/35 shadow-sm"
                : "bg-secondary/60 hover:bg-secondary border-border/60 text-foreground hover:text-theme-primary"
            }`}
          >
            {showQuickActions ? (
              <X className="w-4 h-4" strokeWidth={1.85} />
            ) : (
              <SlidersHorizontal className="w-4 h-4" strokeWidth={1.85} />
            )}
          </button>
        </div>
      </header>

      {/* 🎛️ قائمة مركز التحكم السريع للموبايل */}
      <AnimatePresence>
        {showQuickActions && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowQuickActions(false)}
              className="fixed inset-0 bg-black/35 backdrop-blur-xs z-40 md:hidden"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -6 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              dir={isRTL ? "rtl" : "ltr"}
              className={`md:hidden fixed ${
                isRTL ? "left-3.5 text-right" : "right-3.5 text-left"
              } top-16 w-[300px] bg-card/95 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 shadow-xl z-50 space-y-3.5 font-sans`}
            >
              <div className="flex items-center justify-between pb-2.5 border-b border-border/50">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-theme-primary/80" />
                  <span className="text-xs font-extrabold text-foreground tracking-tight">
                    {t("الأدوات السريعة")}
                  </span>
                </div>
                <span className="text-[10px] font-semibold text-muted-foreground bg-secondary/70 px-2 py-0.5 rounded-full border border-border/50">
                  {isDarkMode ? t("الوضع الليلي") : t("الوضع النهاري")}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions(false);
                    openCalcModal();
                  }}
                  className={`group flex flex-col justify-between gap-3 p-3 rounded-2xl bg-secondary/35 hover:bg-secondary/70 border border-border/50 hover:border-theme-primary/30 transition-all active:scale-[0.98] cursor-pointer ${
                    isRTL ? "text-right" : "text-left"
                  }`}
                >
                  <div className="w-full flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-background/90 border border-border/60 text-theme-primary flex items-center justify-center shadow-2xs group-hover:border-theme-primary/30 transition-colors">
                      <Calculator
                        className="w-[18px] h-[18px]"
                        strokeWidth={1.75}
                      />
                    </div>
                    <ChevronLeft
                      className={`w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-theme-primary transition-all ${
                        !isRTL ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-foreground">
                      {t("حاسبة الأقساط")}
                    </span>
                    <span className="block text-[10px] font-medium text-muted-foreground">
                      {t("جدولة الدفعات")}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions(false);
                    openBackupModal();
                  }}
                  className={`group flex flex-col justify-between gap-3 p-3 rounded-2xl bg-secondary/35 hover:bg-secondary/70 border border-border/50 hover:border-theme-primary/30 transition-all active:scale-[0.98] cursor-pointer ${
                    isRTL ? "text-right" : "text-left"
                  }`}
                >
                  <div className="w-full flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-background/90 border border-border/60 text-theme-primary flex items-center justify-center shadow-2xs group-hover:border-theme-primary/30 transition-colors">
                      <CloudUpload
                        className="w-[18px] h-[18px]"
                        strokeWidth={1.75}
                      />
                    </div>
                    <ChevronLeft
                      className={`w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-theme-primary transition-all ${
                        !isRTL ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-foreground">
                      {t("النسخ الاحتياطي")}
                    </span>
                    <span className="block text-[10px] font-medium text-muted-foreground">
                      {t("حفظ واستعادة")}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleTheme();
                    setShowQuickActions(false);
                  }}
                  className={`group flex flex-col justify-between gap-3 p-3 rounded-2xl bg-secondary/35 hover:bg-secondary/70 border border-border/50 hover:border-theme-primary/30 transition-all active:scale-[0.98] cursor-pointer ${
                    isRTL ? "text-right" : "text-left"
                  }`}
                >
                  <div className="w-full flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-background/90 border border-border/60 text-theme-primary flex items-center justify-center shadow-2xs group-hover:border-theme-primary/30 transition-colors">
                      {isDarkMode ? (
                        <Sun className="w-[18px] h-[18px]" strokeWidth={1.75} />
                      ) : (
                        <Moon
                          className="w-[18px] h-[18px]"
                          strokeWidth={1.75}
                        />
                      )}
                    </div>
                    <ChevronLeft
                      className={`w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-theme-primary transition-all ${
                        !isRTL ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-foreground">
                      {isDarkMode ? t("الوضع النهاري") : t("الوضع الليلي")}
                    </span>
                    <span className="block text-[10px] font-medium text-muted-foreground">
                      {t("تبديل المظهر")}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowQuickActions(false);
                    handleLogout();
                  }}
                  className={`group flex flex-col justify-between gap-3 p-3 rounded-2xl bg-secondary/35 hover:bg-secondary/70 border border-border/50 hover:border-border transition-all active:scale-[0.98] cursor-pointer ${
                    isRTL ? "text-right" : "text-left"
                  }`}
                >
                  <div className="w-full flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-background/90 border border-border/60 text-muted-foreground group-hover:text-foreground flex items-center justify-center shadow-2xs transition-colors">
                      <LogOut
                        className="w-[18px] h-[18px]"
                        strokeWidth={1.75}
                      />
                    </div>
                    <ChevronLeft
                      className={`w-3.5 h-3.5 text-muted-foreground/50 group-hover:text-foreground transition-all ${
                        !isRTL ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-foreground/90 group-hover:text-foreground">
                      {t("تسجيل الخروج")}
                    </span>
                    <span className="block text-[10px] font-medium text-muted-foreground">
                      {t("إنهاء الجلسة")}
                    </span>
                  </div>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 2. القائمة الجانبية للشاشات الكبيرة */}
      <div className="hidden md:block sticky top-0 h-screen w-20 z-50 font-sans">
        <Sidebar />
      </div>

      {/* 3. المحتوى الرئيسي لجميع صفحات النظام */}
      <main className="flex-1 w-full overflow-y-auto p-4 pb-24 md:p-8 md:pb-8 transition-all duration-300 font-sans">
        <div className="max-w-7xl mx-auto h-full space-y-4 rounded-3xl">
          {/* شريط التنقل والأدوات العلوي للشاشات الكبيرة */}
          <div className="hidden md:flex justify-between items-center mb-4 pb-3 border-b border-border/50 relative z-50">
            <div className="flex items-center gap-1.5 bg-card/80 backdrop-blur-md p-1.5 rounded-full border border-border shadow-sm">
              {desktopNavTabs.map((tab) => {
                const isActive = pathname.startsWith(tab.href);
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all ${
                      isActive
                        ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                        : "text-muted-foreground hover:text-foreground hover:text-theme-primary"
                    }`}
                  >
                    {tab.name}
                  </Link>
                );
              })}
            </div>

            {/* ✨ كبسولة الأدوات الموحدة في الأعلى */}
            <div className="flex items-center gap-1 bg-card/80 backdrop-blur-md p-1.5 rounded-full border border-border shadow-sm relative z-50">
              <TopLanguageSwitcher align="end" tooltipText={t("تغيير اللغة")} />

              <div className="w-px h-4 bg-border/70 mx-0.5" />

              <div className="relative group">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={openAlertsModal}
                  aria-label={t("التنبيهات والمتعثرين")}
                  className="relative w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-theme-primary hover:bg-primary/10 transition-colors cursor-pointer"
                >
                  <Bell className="w-[18px] h-[18px]" strokeWidth={1.85} />
                  <span className="absolute top-2 right-2.5 w-1.5 h-1.5 rounded-full bg-theme-gradient ring-2 ring-card" />
                </motion.button>
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50">
                  {t("التنبيهات")}
                </span>
              </div>

              <div className="relative group">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={openBackupModal}
                  aria-label={t("النسخ الاحتياطي السحابي")}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-theme-primary hover:bg-primary/10 transition-colors cursor-pointer"
                >
                  <CloudUpload
                    className="w-[18px] h-[18px]"
                    strokeWidth={1.85}
                  />
                </motion.button>
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50">
                  {t("النسخ الاحتياطي")}
                </span>
              </div>

              <div className="w-px h-4 bg-border/70 mx-0.5" />

              <div className="relative group">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={openCalcModal}
                  aria-label={t("حاسبة الأقساط")}
                  className="w-9 h-9 rounded-full flex items-center justify-center bg-primary/10 text-theme-primary hover:bg-theme-gradient hover:text-white transition-all cursor-pointer"
                >
                  <Calculator
                    className="w-[18px] h-[18px]"
                    strokeWidth={1.85}
                  />
                </motion.button>
                <span
                  className={`pointer-events-none opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-150 absolute top-full mt-2 ${
                    isRTL ? "left-0" : "right-0"
                  } px-2.5 py-1 rounded-xl bg-foreground text-background text-[11px] font-bold whitespace-nowrap shadow-lg z-50`}
                >
                  {t("حاسبة الأقساط")}
                </span>
              </div>
            </div>
          </div>

          {/* ⚡ إبقاء SubscriptionGuard ثابتاً خارج مفتاح الصفحة لمنع إعادة فحص الاشتراك مع كل تنقّل */}
          <SubscriptionGuard>
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
              className="relative z-10"
            >
              {children}
            </motion.div>
          </SubscriptionGuard>
        </div>
      </main>

      {/* 4. النافذة المنبثقة "المزيد" للهاتف */}
      <AnimatePresence>
        {showMoreMenu && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 md:hidden flex flex-col justify-end font-sans"
            onClick={() => setShowMoreMenu(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="bg-card border-t border-border rounded-t-3xl p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-border pb-3">
                <h3 className="font-bold text-foreground text-sm">
                  {t("بقية أقسام المنظومة")}
                </h3>
                <button
                  onClick={() => setShowMoreMenu(false)}
                  className="p-1.5 rounded-full hover:bg-secondary text-gray-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                {extraNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setShowMoreMenu(false)}
                      className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all ${
                        isActive
                          ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-bold"
                          : "bg-secondary/40 border-border text-foreground hover:bg-secondary"
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span className="text-xs font-bold">{item.name}</span>
                    </Link>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5. الشريط السفلي للموبايل */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-card/95 backdrop-blur-xl border-t border-border shadow-2xl z-40 px-2 pb-safe font-sans">
        <nav className="flex items-center justify-around py-1.5">
          {baseNavItems.map((item) => {
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex flex-col items-center justify-center gap-1 py-1 px-3 min-w-[64px] transition-all duration-200"
              >
                <div
                  className={`p-2 rounded-2xl flex items-center justify-center transition-all duration-300 ${
                    isActive
                      ? "bg-theme-primary/15 border border-theme-primary/40 text-theme-primary shadow-sm scale-105"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                </div>

                <span
                  className={`text-[11px] leading-none transition-all duration-200 ${
                    isActive
                      ? "text-theme-primary font-extrabold"
                      : "text-muted-foreground font-medium"
                  }`}
                >
                  {item.name}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMoreMenu(!showMoreMenu)}
            className="flex flex-col items-center justify-center gap-1 py-1 px-3 min-w-[64px] transition-all duration-200 cursor-pointer"
          >
            <div
              className={`p-2 rounded-2xl flex items-center justify-center transition-all duration-300 ${
                extraNavItems.some(
                  (i) =>
                    pathname === i.href || pathname.startsWith(`${i.href}/`)
                ) || showMoreMenu
                  ? "bg-theme-primary/15 border border-theme-primary/40 text-theme-primary shadow-sm scale-105"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <MoreHorizontal className="w-5 h-5 shrink-0" />
            </div>

            <span
              className={`text-[11px] leading-none transition-all duration-200 ${
                extraNavItems.some(
                  (i) =>
                    pathname === i.href || pathname.startsWith(`${i.href}/`)
                ) || showMoreMenu
                  ? "text-theme-primary font-extrabold"
                  : "text-muted-foreground font-medium"
              }`}
            >
              {t("المزيد")}
            </span>
          </button>
        </nav>
      </div>
    </>
  );
}

export default function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isPublicStatement =
    pathname === "/statement" || pathname?.startsWith("/statement/");

  if (isPublicStatement) {
    return (
      <ThemeProvider>
        <LanguageProvider>
          <PublicStatementLayout>{children}</PublicStatementLayout>
        </LanguageProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <AppLayout>{children}</AppLayout>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}