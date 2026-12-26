"use client";

import { useState, useMemo, useEffect, useRef, Suspense } from "react";
import {
  ArrowRight,
  Save,
  Calculator,
  User,
  UserCheck,
  ShieldCheck,
  Box,
  Loader2,
  Calendar,
  Search,
  Clock,
  Package,
  Camera,
  FileText,
  Image as ImageIcon,
  ChevronRight,
  ChevronLeft,
  ScanText,
  CheckCircle2,
  Banknote,
  Wallet,
  Hash,
  Phone,
  MapPin,
  TrendingUp,
  AlertTriangle,
  ListChecks,
  Trash2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Navigation,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  addInstallmentRecord,
  getUserInstallments,
  getAvailableInventory,
  compressAndConvertToBase64,
  InstallmentData,
  InventoryItem,
} from "@/services/firestore";
import { useAuth } from "@/components/AuthProvider";
import { toast } from "sonner";

interface ExistingCustomer {
  customerName: string;
  phoneNumber: string;
  normalizedPhone: string;
  lowerName: string;
  address: string;
  guarantorName: string;
  guarantorPhone: string;
  contractsCount: number;
}

// 🗺️ قائمة المحافظات العراقية والمناطق/الأقضية التابعة لكل محافظة
const IRAQ_LOCATIONS: Record<string, string[]> = {
  بغداد: [
    "المنصور",
    "الكرادة",
    "الأعظمية",
    "الكاظمية",
    "مدينة الصدر",
    "الدورة",
    "البياع",
    "السيدية",
    "العامرية",
    "الغزالية",
    "الشعلة",
    "الحرية",
    "زيونة",
    "شارع فلسطين",
    "البلديات",
    "المشتل",
    "بغداد الجديدة",
    "الجادرية",
    "الحارثية",
    "اليرموك",
    "حي الجامعة",
    "الخضراء",
    "حي العامل",
    "حي الجهاد",
    "الشعب",
    "البنوك",
    "القاهرة",
    "الوزيرية",
    "الزعفرانية",
    "جسر ديالى",
    "أبو غريب",
    "المحمودية",
    "التاجي",
    "الطارمية",
    "المدائن",
    "الحسينية",
    "النهروان",
  ],
  البصرة: [
    "مركز البصرة (العشار)",
    "المعقل",
    "الجزائر",
    "الطويسة",
    "البراضعية",
    "الحكيمية",
    "حي الحسين",
    "القبلة",
    "الزبير",
    "صفوان",
    "أم قصر",
    "خور الزبير",
    "أبو الخصيب",
    "شط العرب (التنومة)",
    "القرنة",
    "المدينة",
    "الدير",
    "الهارثة",
    "الفاو",
  ],
  نينوى: [
    "الموصل (الأيسر)",
    "الموصل (الأيمن)",
    "حي الزهور",
    "حي المثنى",
    "حي المهندسين",
    "حي الجامعة",
    "المجموعة الثقافية",
    "الكرامة",
    "المنصور",
    "الدواسة",
    "تلكيف",
    "الحمدانية (بغديدا)",
    "بعشيقة",
    "تلعفر",
    "سنجار",
    "القيارة",
    "الشيخان",
    "زمار",
    "ربيعة",
  ],
  أربيل: [
    "مركز أربيل",
    "عنكاوا",
    "شقلاوة",
    "سوران",
    "كويسنجق",
    "مصيف صلاح الدين",
    "خبات",
    "بنصلاوة",
    "دارتو",
    "قوشتبة",
    "ميركسور",
    "جومان",
    "رواندز",
    "مخمور",
  ],
  السليمانية: [
    "مركز السليمانية",
    "بختياري",
    "سرجنار",
    "رزكاري",
    "حلبجة",
    "رانية",
    "قلعة دزة",
    "دوكان",
    "جمجمال",
    "كلار",
    "كفري",
    "دربنديخان",
    "سيد صادق",
    "بنجوين",
    "بازيان",
  ],
  دهوك: [
    "مركز دهوك",
    "زاخو",
    "سميل",
    "العمادية",
    "عقرة",
    "بردرش",
    "سرسنك",
    "مانكيش",
    "باتيفا",
    "فايدة",
  ],
  كركوك: [
    "مركز كركوك",
    "رحيم آوا",
    "الشورجة",
    "طريق بغداد",
    "القادسية",
    "عرفة",
    "تسعين",
    "الحويجة",
    "داقوق",
    "الدبس",
    "التون كوبري",
    "تازة خورماتو",
    "الرياض",
    "العباسي",
  ],
  الأنبار: [
    "الرمادي",
    "الفلوجة",
    "هيت",
    "حديثة",
    "عانة",
    "راوة",
    "القائم",
    "الرطبة",
    "الخالدية",
    "الحبانية",
    "الكرمة",
    "عامرية الصمود",
    "الصقلاوية",
    "كبيسة",
    "البغدادي",
  ],
  ديالى: [
    "بعقوبة",
    "المقدادية",
    "الخالص",
    "خانقين",
    "بلدروز",
    "جلولاء",
    "السعدية",
    "قرة تبة",
    "مندلي",
    "كنعان",
    "بهرز",
    "الهويدر",
    "بني سعد",
    "المنصورية",
  ],
  بابل: [
    "الحلة",
    "المحاويل",
    "المسيب",
    "الهاشمية",
    "القاسم",
    "المدحتية",
    "الإسكندرية",
    "جرف النصر",
    "سدة الهندية",
    "الكفل",
    "الشوملي",
    "الحمزة الغربي",
    "أبي غرق",
  ],
  كربلاء: [
    "مركز كربلاء",
    "حي الحسين",
    "حي العباس",
    "حي الموظفين",
    "حي النقيب",
    "حي الأسرة",
    "طويريج (الهندية)",
    "عين التمر",
    "الحر",
    "الحسينية",
    "الجدول الغربي",
  ],
  النجف: [
    "مركز النجف",
    "الكوفة",
    "المناذرة",
    "المشخاب",
    "الحيرة",
    "العباسية",
    "حي الأمير",
    "حي السعد",
    "حي الفرات",
    "حي الزهراء",
    "حي الجامعة",
    "حي الغدير",
    "القادسية",
    "الحيدرية",
  ],
  واسط: [
    "الكوت",
    "الحي",
    "الصويرة",
    "النعمانية",
    "العزيزية",
    "بدرة",
    "جصان",
    "الموفقية",
    "البشائر",
    "الدبوني",
    "الزبيدية",
    "شيخ سعد",
  ],
  "الديوانية (القادسية)": [
    "مركز الديوانية",
    "عفك",
    "الشامية",
    "الحمزة",
    "غماس",
    "السنية",
    "الدغارة",
    "سومر",
    "الشافعية",
    "المهناوية",
    "آل بدير",
    "نفر",
  ],
  ميسان: [
    "العمارة",
    "المجر الكبير",
    "علي الغربي",
    "علي الشرقي",
    "قلعة صالح",
    "الكحلاء",
    "الميمونة",
    "كميت",
    "المشرح",
    "السلام",
    "العزير",
  ],
  "ذي قار": [
    "الناصرية",
    "الشطرة",
    "الرفاعي",
    "سوق الشيوخ",
    "الجبايش",
    "الغراف",
    "النصر",
    "قلعة سكر",
    "الفجر",
    "البطحاء",
    "سيد دخيل",
    "الإصلاح",
    "الفهود",
  ],
  المثنى: [
    "السماوة",
    "الرميثة",
    "الخضر",
    "الوركاء",
    "السلمان",
    "بصية",
    "النجمي",
    "الهلال",
    "المجد",
    "الدراجي",
  ],
  "صلاح الدين": [
    "تكريت",
    "سامراء",
    "بيجي",
    "بلد",
    "الدجيل",
    "طوزخورماتو",
    "الشرقاط",
    "الدور",
    "الضلوعية",
    "العلم",
    "الإسحاقي",
    "يثرب",
    "آمرلي",
    "سليمان بيك",
  ],
};

const GOVERNORATES_LIST = Object.keys(IRAQ_LOCATIONS);
const CUSTOM_AREA_VALUE = "__custom__";

const MONTHS_LIST = [
  { num: "01", name: "شهر 1" },
  { num: "02", name: "شهر 2" },
  { num: "03", name: "شهر 3" },
  { num: "04", name: "شهر 4" },
  { num: "05", name: "شهر 5" },
  { num: "06", name: "شهر 6" },
  { num: "07", name: "شهر 7" },
  { num: "08", name: "شهر 8" },
  { num: "09", name: "شهر 9" },
  { num: "10", name: "شهر 10" },
  { num: "11", name: "شهر 11" },
  { num: "12", name: "شهر 12" },
];

// 📱 توحيد صيغة رقم الهاتف العراقي للمقارنة ومنع التكرار (07xxxxxxxxx)
const normalizeIraqPhone = (raw: string): string => {
  const digits = (raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00964")) return "0" + digits.slice(5);
  if (digits.startsWith("964")) return "0" + digits.slice(3);
  if (digits.startsWith("7") && digits.length === 10) return "0" + digits;
  return digits;
};

// 🗣️ دالة تفقيط وتسهيل قراءة المبالغ المالية بالعربية
const formatArabicCurrency = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val)) || Number(val) === 0) return "";
  const num = Number(val);

  if (num >= 1000000000) {
    const bil = Math.floor(num / 1000000000);
    const rem = num % 1000000000;
    return `${bil} مليار ${rem > 0 ? "و " + formatArabicCurrency(rem) : "د.ع"}`;
  }
  if (num >= 1000000) {
    const mil = Math.floor(num / 1000000);
    const rem = num % 1000000;
    return `${mil} مليون ${rem > 0 ? "و " + formatArabicCurrency(rem) : "د.ع"}`;
  }
  if (num >= 1000) {
    const th = Math.floor(num / 1000);
    const rem = num % 1000;
    return `${th} ألف ${rem > 0 ? "و " + rem + " د.ع" : "د.ع"}`;
  }
  return `${num.toLocaleString("en-US")} د.ع`;
};

// 🔢 تحويل النص المنسق بالفواصل إلى رقم صافي
const parseFormattedNumber = (val: string): number | "" => {
  const clean = val.replace(/,/g, "").trim();
  if (clean === "" || isNaN(Number(clean))) return "";
  return Number(clean);
};

// 🏷️ تنسيق العرض للمستخدم بالفواصل
const formatInputDisplay = (val: number | ""): string => {
  if (val === "" || isNaN(Number(val))) return "";
  return val.toLocaleString("en-US");
};

const formatNum = (num: number) => {
  return Math.round(num).toLocaleString("en-US");
};

function NewInstallmentContent() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScanningId, setIsScanningId] = useState(false);
  const [existingCustomers, setExistingCustomers] = useState<ExistingCustomer[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showSchedulePreview, setShowSchedulePreview] = useState(false);

  // 🛡️ تفعيل/إيقاف الكفيل الضامن
  const [hasGuarantor, setHasGuarantor] = useState(true);

  // 📍 حالات عنوان السكن + نافذة الاختيار التفاعلية
  const [selectedGovernorate, setSelectedGovernorate] = useState<string>("");
  const [selectedArea, setSelectedArea] = useState<string>("");
  const [customArea, setCustomArea] = useState<string>("");
  const [nearestLandmark, setNearestLandmark] = useState<string>("");
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [locationPickerStep, setLocationPickerStep] = useState<"governorates" | "areas">(
    "governorates"
  );
  const [locationSearch, setLocationSearch] = useState("");

  // حالات التقويم التفاعلي
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonthObj, setSelectedMonthObj] = useState<{ num: string; name: string } | null>({
    num: String(new Date().getMonth() + 1).padStart(2, "0"),
    name: `شهر ${new Date().getMonth() + 1}`,
  });
  const [datePickerStep, setDatePickerStep] = useState<"months" | "days">("months");

  // إغلاق النوافذ المنبثقة عند الضغط على زر Escape
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowLocationPicker(false);
        setShowDatePicker(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // حالات المخزن المالي
  const [availableProducts, setAvailableProducts] = useState<InventoryItem[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>("");

  // حالات ملفات الصور + معايناتها المصغرة + تخزين مؤقت لنسخة الهوية المضغوطة لمنع إعادة الضغط عند الحفظ
  const [idCardFile, setIdCardFile] = useState<File | null>(null);
  const [contractFile, setContractFile] = useState<File | null>(null);
  const [personalPhotoFile, setPersonalPhotoFile] = useState<File | null>(null);
  const compressedIdCardRef = useRef<{ file: File; base64: string } | null>(null);

  const idCardPreview = useMemo(
    () => (idCardFile ? URL.createObjectURL(idCardFile) : ""),
    [idCardFile]
  );
  const contractPreview = useMemo(
    () => (contractFile ? URL.createObjectURL(contractFile) : ""),
    [contractFile]
  );
  const personalPhotoPreview = useMemo(
    () => (personalPhotoFile ? URL.createObjectURL(personalPhotoFile) : ""),
    [personalPhotoFile]
  );

  useEffect(() => {
    return () => {
      if (idCardPreview) URL.revokeObjectURL(idCardPreview);
      if (contractPreview) URL.revokeObjectURL(contractPreview);
      if (personalPhotoPreview) URL.revokeObjectURL(personalPhotoPreview);
    };
  }, [idCardPreview, contractPreview, personalPhotoPreview]);

  const [formData, setFormData] = useState({
    customerName: "",
    phoneNumber: "",
    address: "",
    guarantorName: "",
    guarantorPhone: "",
    productName: "",
    purchasePrice: "" as number | "",
    profitMargin: "40" as number | string,
    productPrice: "" as number | "",
    downPayment: "" as number | "",
    paymentPeriod: "monthly" as "daily" | "weekly" | "monthly",
    months: "" as number | "",
    monthlyInstallment: "" as number | "",
    startDate: new Date().toISOString().split("T")[0],
  });

  // 🔄 تجميع العنوان الكامل تلقائياً من (المحافظة - المنطقة - أقرب نقطة دالة)
  const effectiveArea =
    selectedArea === CUSTOM_AREA_VALUE ? customArea.trim() : selectedArea.trim();

  const composedFullAddress = useMemo(() => {
    return [selectedGovernorate.trim(), effectiveArea, nearestLandmark.trim()]
      .filter(Boolean)
      .join(" - ");
  }, [selectedGovernorate, effectiveArea, nearestLandmark]);

  useEffect(() => {
    if (composedFullAddress) {
      setFormData((prev) =>
        prev.address === composedFullAddress ? prev : { ...prev, address: composedFullAddress }
      );
    }
  }, [composedFullAddress]);

  const filteredGovernorates = useMemo(() => {
    const q = locationSearch.trim();
    if (!q) return GOVERNORATES_LIST;
    return GOVERNORATES_LIST.filter((g) => g.includes(q));
  }, [locationSearch]);

  const filteredAreasForSelectedGov = useMemo(() => {
    if (!selectedGovernorate) return [];
    const list = IRAQ_LOCATIONS[selectedGovernorate] || [];
    const q = locationSearch.trim();
    if (!q) return list;
    return list.filter((a) => a.includes(q));
  }, [selectedGovernorate, locationSearch]);

  const openLocationWindow = (preferredStep: "governorates" | "areas") => {
    setLocationSearch("");
    if (preferredStep === "areas" && selectedGovernorate) {
      setLocationPickerStep("areas");
    } else {
      setLocationPickerStep("governorates");
    }
    setShowLocationPicker(true);
  };

  // 🔍 دالة المسح الضوئي المستهدفة الدقيقة لحقول الهوية العراقية (Client-Side)
  const handleScanIDCard = async (file: File) => {
    if (!file) return;

    try {
      setIsScanningId(true);
      toast.info("جاري تحضير الصورة وتحليلها بالذكاء الاصطناعي...");

      let base64Image = "";
      try {
        base64Image = await compressAndConvertToBase64(file);
        // حفظ النسخة المضغوطة لإعادة استخدامها مباشرة عند حفظ العقد بدون ضغط مكرر
        compressedIdCardRef.current = { file, base64: base64Image };
      } catch (imgErr) {
        console.error("خطأ أثناء ضغط وتحويل الصورة:", imgErr);
        toast.error("فشل في معالجة حجم الصورة، حاول اختيار صورة أخرى.");
        setIsScanningId(false);
        return;
      }

      const ocrFormData = new FormData();
      const formattedBase64 = base64Image.startsWith("data:")
        ? base64Image
        : `data:image/jpeg;base64,${base64Image}`;

      ocrFormData.append("base64Image", formattedBase64);
      ocrFormData.append("OCREngine", "2");
      ocrFormData.append("scale", "true");

      const res = await fetch("https://api.ocr.space/parse/image", {
        method: "POST",
        headers: {
          apikey: "K88888888888957",
        },
        body: ocrFormData,
      });

      if (!res.ok) {
        toast.error(`خطأ (${res.status}): تعذر الاتصال بخدمة تحليل الصور`);
        return;
      }

      const data = await res.json();

      if (data.IsErroredOnProcessing) {
        toast.error(data.ErrorMessage?.[0] || "فشل تحليل الصورة");
        return;
      }

      const fullText: string = data.ParsedResults?.[0]?.ParsedText || "";

      if (fullText) {
        const phoneMatch = fullText.match(/(07[3-9]\d{8})/);

        const cleanValue = (raw: string) => {
          if (!raw) return "";
          return raw
            .split("\n")[0]
            .replace(/[^\u0621-\u064A\s]/g, "")
            .replace(/\s+/g, " ")
            .trim();
        };

        const getValue = (pattern: RegExp) => {
          const match = fullText.match(pattern);
          return match && match[1] ? cleanValue(match[1]) : "";
        };

        const firstName = getValue(/(?:الاسم|ناو)[^\n:]*:\s*([^\n\r]+)/i);
        const fatherName = getValue(/(?:الاب|الأب|لأب|باوك)[^\n:]*:\s*([^\n\r]+)/i);
        const grandFatherName = getValue(/(?:الجد|بابير|باپیر)[^\n:]*:\s*([^\n\r]+)/i);
        const surname = getValue(/(?:اللقب|نازناو)[^\n:]*:\s*([^\n\r]+)/i);

        let assembledFullName = [firstName, fatherName, grandFatherName, surname]
          .filter(Boolean)
          .join(" ");

        if (!fatherName || !assembledFullName.includes(fatherName)) {
          const lines = fullText.split("\n").map((l) => l.trim()).filter(Boolean);
          const extractedValues: string[] = [];

          lines.forEach((line) => {
            if (line.includes(":")) {
              const parts = line.split(":");
              const labelPart = parts[0];
              const valPart = parts[1];

              if (labelPart && valPart && !/(?:الأم|الام|دايك|الجنس|فصيلة|خوێن)/i.test(labelPart)) {
                const cleaned = cleanValue(valPart);
                if (cleaned && !["ذكر", "انثى"].includes(cleaned)) {
                  extractedValues.push(cleaned);
                }
              }
            }
          });

          if (extractedValues.length >= 3) {
            assembledFullName = extractedValues.slice(0, 4).join(" ");
          }
        }

        setFormData((prev) => ({
          ...prev,
          customerName: assembledFullName || prev.customerName,
          phoneNumber: phoneMatch ? phoneMatch[0] : prev.phoneNumber,
        }));

        if (assembledFullName) {
          toast.success(`تم استخراج الاسم: ${assembledFullName}`);
        } else {
          toast.warning("تمت قراءة المستند لكن تعذر تجميع الاسم تلقائياً.");
        }
      } else {
        toast.warning("تم رفع الصورة ولكن لم يتم التعرف على نصوص واضحة.");
      }
    } catch (err: any) {
      console.error("خطأ أثناء الاتصال بالمسح الضوئي:", err?.message || err);
      toast.error("حدث خطأ في الاتصال بخدمة التحليل الذكي.");
    } finally {
      setIsScanningId(false);
    }
  };

  useEffect(() => {
    const priceParam = searchParams.get("price");
    const downParam = searchParams.get("down");
    const profitParam = searchParams.get("profit");
    const monthsParam = searchParams.get("months");
    const periodParam = searchParams.get("period");

    if (priceParam || downParam || profitParam || monthsParam || periodParam) {
      const parsedPrice = priceParam ? Number(priceParam) : "";
      const parsedDown = downParam !== null ? Number(downParam) : "";
      const parsedProfit = profitParam ? Number(profitParam) : 40;
      const parsedMonths = monthsParam ? Number(monthsParam) : "";
      const parsedPeriod = (periodParam as "daily" | "weekly" | "monthly") || "monthly";

      let calculatedCost: number | "" = "";
      if (typeof parsedPrice === "number" && parsedProfit) {
        calculatedCost = Math.round(parsedPrice / (1 + Number(parsedProfit) / 100));
      }

      setFormData((prev) => ({
        ...prev,
        productPrice: parsedPrice,
        purchasePrice: calculatedCost,
        downPayment: parsedDown,
        profitMargin: parsedProfit,
        months: parsedMonths,
        paymentPeriod: parsedPeriod,
      }));

      toast.success("تم استيراد حسابات العقد من الحاسبة السريعة بنجاح!");
    }
  }, [searchParams]);

  // ⚡ جلب مواد المخزن والعملاء السابقين بالتوازي مرة واحدة عند جاهزية الحساب
  useEffect(() => {
    if (!user?.uid) return;
    let isMounted = true;

    Promise.all([
      getAvailableInventory().catch((err) => {
        console.error("خطأ في جلب بيانات المخزن:", err);
        return [] as InventoryItem[];
      }),
      getUserInstallments(user.uid).catch((err) => {
        console.error("خطأ في جلب بيانات العملاء السابقين:", err);
        return [] as InstallmentData[];
      }),
    ]).then(([items, list]) => {
      if (!isMounted) return;

      setAvailableProducts(items || []);

      const uniqueMap = new Map<string, ExistingCustomer>();
      (list || []).forEach((item) => {
        const normalizedPhone = normalizeIraqPhone(item.phoneNumber || "");
        const trimmedName = item.customerName?.trim() || "";
        const uniqueKey = normalizedPhone || trimmedName;
        if (!uniqueKey) return;

        const existing = uniqueMap.get(uniqueKey);
        if (existing) {
          existing.contractsCount += 1;
        } else {
          uniqueMap.set(uniqueKey, {
            customerName: item.customerName || "",
            phoneNumber: item.phoneNumber || "",
            normalizedPhone,
            lowerName: (item.customerName || "").toLowerCase(),
            address: item.address || "",
            guarantorName: item.guarantorName || "",
            guarantorPhone: item.guarantorPhone || "",
            contractsCount: 1,
          });
        }
      });
      setExistingCustomers(Array.from(uniqueMap.values()));
    });

    return () => {
      isMounted = false;
    };
  }, [user?.uid]);

  // 🗂️ فهرسة العملاء السابقين برقم الهاتف الموحّد لبحث فوري O(1) أثناء الكتابة
  const customersByPhoneMap = useMemo(() => {
    const map = new Map<string, ExistingCustomer>();
    for (const c of existingCustomers) {
      if (c.normalizedPhone) {
        map.set(c.normalizedPhone, c);
      }
    }
    return map;
  }, [existingCustomers]);

  // 🔍 فحص تطابق رقم هاتف العميل مع السجلات السابقة لمنع التضارب بزمن O(1)
  const duplicatePhoneCustomer = useMemo(() => {
    const normalizedInput = normalizeIraqPhone(formData.phoneNumber);
    if (normalizedInput.length < 10) return null;
    return customersByPhoneMap.get(normalizedInput) || null;
  }, [customersByPhoneMap, formData.phoneNumber]);

  const isPhoneNameConflict = Boolean(
    duplicatePhoneCustomer &&
      formData.customerName.trim() !== duplicatePhoneCustomer.customerName.trim()
  );

  const addAmount = (
    currentVal: number | "",
    setterFunc: (v: number | "") => void,
    multiplierOrAdd: number,
    isMultiplier = false
  ) => {
    const base = Number(currentVal) || 0;
    if (isMultiplier) {
      setterFunc(base === 0 ? multiplierOrAdd : base * multiplierOrAdd);
    } else {
      setterFunc(base + multiplierOrAdd);
    }
  };

  const daysInSelectedMonth = useMemo(() => {
    if (!selectedMonthObj) return [];
    const monthIndex = parseInt(selectedMonthObj.num, 10) - 1;
    const count = new Date(selectedYear, monthIndex + 1, 0).getDate();
    const daysArr = [];
    for (let i = 1; i <= count; i++) {
      daysArr.push(String(i).padStart(2, "0"));
    }
    return daysArr;
  }, [selectedYear, selectedMonthObj]);

  const handleSelectProduct = (productId: string) => {
    setSelectedProductId(productId);
    if (!productId) return;

    const product = availableProducts.find((p) => p.id === productId);
    if (product) {
      const formattedTitle = `${product.title} ${
        product.specs?.chassisNumber ? `(شاصي: ${product.specs.chassisNumber})` : ""
      }`;
      const cost = product.costPrice || product.price;

      setFormData((prev) => ({
        ...prev,
        productName: formattedTitle,
        purchasePrice: cost,
        productPrice: product.price || cost + cost * (Number(prev.profitMargin) / 100),
      }));
    }
  };

  const handlePurchasePriceChange = (val: number | "") => {
    const cost = val;
    let newSellPrice = formData.productPrice;

    if (cost !== "" && formData.profitMargin !== "" && cost > 0) {
      newSellPrice = Math.round(cost + cost * (Number(formData.profitMargin) / 100));
    }

    setFormData((prev) => ({
      ...prev,
      purchasePrice: cost,
      productPrice: newSellPrice,
    }));
  };

  const handleProfitMarginChange = (val: number | "") => {
    const margin = val;
    let newSellPrice = formData.productPrice;

    if (margin !== "" && formData.purchasePrice !== "" && Number(formData.purchasePrice) > 0) {
      const cost = Number(formData.purchasePrice);
      newSellPrice = Math.round(cost + cost * (Number(margin) / 100));
    }

    setFormData((prev) => ({
      ...prev,
      profitMargin: margin,
      productPrice: newSellPrice,
    }));
  };

  const handleProductPriceChange = (val: number | "") => {
    const sellPrice = val;
    let newMargin = formData.profitMargin;

    if (sellPrice !== "" && formData.purchasePrice !== "" && Number(formData.purchasePrice) > 0) {
      const cost = Number(formData.purchasePrice);
      const profitAmount = Number(sellPrice) - cost;
      const rate = (profitAmount / cost) * 100;
      newMargin = Math.round(rate * 100) / 100;
    }

    setFormData((prev) => ({
      ...prev,
      productPrice: sellPrice,
      profitMargin: newMargin,
    }));
  };

  const handleMonthsChange = (val: number | "") => {
    setFormData((prev) => ({
      ...prev,
      months: val,
      monthlyInstallment: "",
    }));
  };

  const handleMonthlyInstallmentChange = (val: number | "") => {
    setFormData((prev) => ({
      ...prev,
      monthlyInstallment: val,
      months: "",
    }));
  };

  const setQuickStartDate = (offsetType: "today" | "nextMonth" | "firstOfNextMonth") => {
    const d = new Date();
    if (offsetType === "nextMonth") {
      d.setMonth(d.getMonth() + 1);
    } else if (offsetType === "firstOfNextMonth") {
      d.setMonth(d.getMonth() + 1, 1);
    }
    const iso = d.toISOString().split("T")[0];
    setFormData((prev) => ({ ...prev, startDate: iso }));
    setShowDatePicker(false);
  };

  // =========================================================================
  // حساب الأقساط والدفعة الأخيرة بدقة عالية (معزول عن حقول النصوص)
  // =========================================================================
  const calculation = useMemo(() => {
    const productPrice = Number(formData.productPrice) || 0;
    const purchasePrice = Number(formData.purchasePrice) || 0;
    const downPayment = Number(formData.downPayment) || 0;

    const totalProfit =
      purchasePrice > 0
        ? productPrice - purchasePrice
        : productPrice * ((Number(formData.profitMargin) || 0) / 100);

    const totalDue = Math.max(0, Math.round(productPrice - downPayment));

    let calculatedMonths = 1;
    let finalMonthlyInstallment = 0;

    if (formData.monthlyInstallment !== "" && Number(formData.monthlyInstallment) > 0) {
      const enteredInstallment = Math.round(Number(formData.monthlyInstallment));
      if (totalDue > 0) {
        calculatedMonths = Math.max(1, Math.ceil(totalDue / enteredInstallment));
        finalMonthlyInstallment =
          calculatedMonths === 1 ? totalDue : enteredInstallment;
      } else {
        calculatedMonths = 1;
        finalMonthlyInstallment = enteredInstallment;
      }
    } else {
      calculatedMonths = Math.max(1, Math.floor(Number(formData.months) || 1));
      finalMonthlyInstallment =
        calculatedMonths > 0 && totalDue > 0
          ? Math.round(totalDue / calculatedMonths)
          : 0;
    }

    const fullInstallmentsCount =
      calculatedMonths > 1 && finalMonthlyInstallment > 0
        ? Math.min(calculatedMonths - 1, Math.floor(totalDue / finalMonthlyInstallment))
        : 0;
    const fullInstallmentsSum = fullInstallmentsCount * finalMonthlyInstallment;
    const finalInstallmentAmount =
      calculatedMonths > 0 && finalMonthlyInstallment > 0
        ? Math.max(0, totalDue - fullInstallmentsSum)
        : 0;
    const hasFinalRemainderInstallment =
      calculatedMonths > 1 &&
      finalMonthlyInstallment > 0 &&
      finalInstallmentAmount > 0 &&
      finalInstallmentAmount !== finalMonthlyInstallment &&
      fullInstallmentsSum + finalInstallmentAmount === totalDue;

    return {
      totalAmountWithProfit: productPrice,
      totalProfit: Math.max(0, totalProfit),
      rawProfit: totalProfit,
      totalDue,
      monthlyInstallment: finalMonthlyInstallment,
      calculatedMonths,
      fullInstallmentsCount,
      fullInstallmentsSum,
      finalInstallmentAmount,
      hasFinalRemainderInstallment,
    };
  }, [
    formData.productPrice,
    formData.purchasePrice,
    formData.downPayment,
    formData.profitMargin,
    formData.months,
    formData.monthlyInstallment,
  ]);

  // 📅 توليد جدول معاينة الدفعات للموظف والزبون قبل الحفظ
  const schedulePreview = useMemo(() => {
    if (calculation.totalDue <= 0 || calculation.monthlyInstallment <= 0) return [];
    const count = Math.min(calculation.calculatedMonths, 60);
    const baseDate = formData.startDate ? new Date(formData.startDate) : new Date();
    const list: { index: number; date: string; amount: number; isLast: boolean }[] = [];

    for (let i = 0; i < count; i++) {
      const dueDate = new Date(baseDate);
      if (formData.paymentPeriod === "daily") {
        dueDate.setDate(baseDate.getDate() + i);
      } else if (formData.paymentPeriod === "weekly") {
        dueDate.setDate(baseDate.getDate() + i * 7);
      } else {
        dueDate.setMonth(baseDate.getMonth() + i);
      }

      const isLast = i === count - 1;
      const amount =
        isLast && calculation.hasFinalRemainderInstallment
          ? calculation.finalInstallmentAmount
          : calculation.monthlyInstallment;

      list.push({
        index: i + 1,
        date: !isNaN(dueDate.getTime()) ? dueDate.toISOString().split("T")[0] : formData.startDate,
        amount,
        isLast: isLast && calculation.hasFinalRemainderInstallment,
      });
    }
    return list;
  }, [calculation, formData.startDate, formData.paymentPeriod]);

  const filteredSuggestions = useMemo(() => {
    const rawQuery = formData.customerName.trim();
    if (!rawQuery) return [];
    const lowerQuery = rawQuery.toLowerCase();
    const normalizedQuery = normalizeIraqPhone(rawQuery);
    return existingCustomers.filter(
      (c) =>
        c.lowerName.includes(lowerQuery) ||
        c.phoneNumber.includes(rawQuery) ||
        (normalizedQuery.length >= 4 && c.normalizedPhone.includes(normalizedQuery))
    );
  }, [existingCustomers, formData.customerName]);

  // 🔄 تبديل حالة الكفيل وتفريغ حقوله عند الإطفاء
  const toggleGuarantor = (nextState?: boolean) => {
    setHasGuarantor((prev) => {
      const target = typeof nextState === "boolean" ? nextState : !prev;
      if (!target) {
        setFormData((f) => ({
          ...f,
          guarantorName: "",
          guarantorPhone: "",
        }));
      }
      return target;
    });
  };

  // 🧩 تعبئة بيانات العميل السابق وتفكيك عنوانه إلى (محافظة + منطقة + نقطة دالة)
  const selectCustomer = (customer: ExistingCustomer) => {
    const rawAddress = (customer.address || "").trim();
    const parts = rawAddress
      .split(/\s*[-–/،]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);

    const matchedGov = GOVERNORATES_LIST.find(
      (g) => parts[0] === g || rawAddress.startsWith(g)
    );

    if (matchedGov) {
      setSelectedGovernorate(matchedGov);
      const govAreas = IRAQ_LOCATIONS[matchedGov] || [];
      const secondPart = parts[1] || "";
      const restParts = parts.slice(2).join(" - ");

      if (secondPart && govAreas.includes(secondPart)) {
        setSelectedArea(secondPart);
        setCustomArea("");
        setNearestLandmark(restParts);
      } else if (secondPart) {
        setSelectedArea(CUSTOM_AREA_VALUE);
        setCustomArea(secondPart);
        setNearestLandmark(restParts);
      } else {
        setSelectedArea("");
        setCustomArea("");
        setNearestLandmark("");
      }
    } else {
      setSelectedGovernorate("");
      setSelectedArea("");
      setCustomArea("");
      setNearestLandmark(rawAddress);
    }

    const customerHasGuarantor = Boolean(
      customer.guarantorName &&
        customer.guarantorName.trim() !== "" &&
        customer.guarantorName.trim() !== "بدون كفيل"
    );

    setHasGuarantor(customerHasGuarantor);
    setFormData((prev) => ({
      ...prev,
      customerName: customer.customerName,
      phoneNumber: customer.phoneNumber,
      address: rawAddress,
      guarantorName: customerHasGuarantor ? customer.guarantorName : "",
      guarantorPhone: customerHasGuarantor ? customer.guarantorPhone : "",
    }));
    setShowSuggestions(false);
    toast.success(`تم استيراد بيانات العميل (${customer.customerName}) بنجاح`);
  };

  // ⚠️ تنبيهات ذكية لحماية الموظف من الأخطاء
  const isLossWarning =
    Number(formData.purchasePrice) > 0 &&
    Number(formData.productPrice) > 0 &&
    Number(formData.productPrice) < Number(formData.purchasePrice);

  const isDownPaymentExceeding =
    Number(formData.productPrice) > 0 &&
    Number(formData.downPayment) > Number(formData.productPrice);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user?.uid) {
      toast.error("لم يتم التعرف على حسابك، يرجى إعادة تسجيل الدخول.");
      return;
    }

    // 🛡️ فحص تضارب رقم هاتف العميل قبل الحفظ
    if (isPhoneNameConflict && duplicatePhoneCustomer) {
      toast.error(
        `تضارب في رقم الهاتف: هذا الرقم مسجل مسبقاً باسم "${duplicatePhoneCustomer.customerName}". يرجى تغيير الرقم أو استخدام بيانات العميل المسجل.`
      );
      return;
    }

    if (!selectedGovernorate || !effectiveArea) {
      toast.error("يرجى اختيار المحافظة والمنطقة أولاً.");
      openLocationWindow(selectedGovernorate ? "areas" : "governorates");
      return;
    }

    if (!nearestLandmark.trim()) {
      toast.error("يرجى إدخال أقرب نقطة دالة.");
      return;
    }

    if (isDownPaymentExceeding) {
      toast.error("الدفعة المقدمة أكبر من سعر البيع الكلي، يرجى مراجعة المبلغ.");
      return;
    }

    setIsSubmitting(true);

    try {
      // ⚡ ضغط جميع المستندات بالتوازي مع الاستفادة من النسخة المضغوطة مسبقاً للهوية إن وُجدت
      const [idCardUrl, contractUrl, personalPhotoUrl] = await Promise.all([
        idCardFile
          ? compressedIdCardRef.current?.file === idCardFile
            ? Promise.resolve(compressedIdCardRef.current.base64)
            : compressAndConvertToBase64(idCardFile)
          : Promise.resolve(""),
        contractFile ? compressAndConvertToBase64(contractFile) : Promise.resolve(""),
        personalPhotoFile ? compressAndConvertToBase64(personalPhotoFile) : Promise.resolve(""),
      ]);

      const isDirectSale = !selectedProductId;
      const costPriceNum = Number(formData.purchasePrice) || 0;

      const rawPhone = formData.phoneNumber || "";
      const cleanDigits = rawPhone.replace(/\D/g, "");
      const generatedPhoneE164 = cleanDigits.startsWith("964")
        ? "+" + cleanDigits
        : "+964" + cleanDigits.replace(/^0/, "");

      const finalAddress = composedFullAddress || formData.address.trim();

      const payload: Omit<InstallmentData, "id" | "createdAt"> & {
        purchasePrice?: number;
        costPrice?: number;
        isDirectSale?: boolean;
        fromInventory?: boolean;
        phoneE164?: string;
      } = {
        userId: user.uid,
        customerName: formData.customerName,
        phoneNumber: formData.phoneNumber,
        phoneE164: generatedPhoneE164,
        address: finalAddress,
        guarantorName: hasGuarantor ? formData.guarantorName : "بدون كفيل",
        guarantorPhone: hasGuarantor ? formData.guarantorPhone : "بدون كفيل",
        productName: formData.productName,
        productPrice: Number(formData.productPrice) || 0,
        purchasePrice: costPriceNum,
        costPrice: costPriceNum,
        isDirectSale: isDirectSale,
        fromInventory: !isDirectSale,
        downPayment: Number(formData.downPayment) || 0,
        profitMargin: Number(formData.profitMargin) || 0,
        months: calculation.calculatedMonths || 1,
        paymentPeriod: formData.paymentPeriod,
        totalDue: calculation.totalDue,
        totalProfit: calculation.totalProfit,
        monthlyInstallment: calculation.monthlyInstallment,
        startDate: formData.startDate,
        documents: {
          idCardUrl,
          contractUrl,
          personalPhotoUrl,
        },
      };

      // ⚡ إنشاء العقد وربط مادة المخزن معاً في طلب Batch ذري واحد
      const result = await addInstallmentRecord(
        payload,
        selectedProductId ? { inventoryItemId: selectedProductId } : undefined
      );

      if (result.success && result.id) {
        toast.success("تم حفظ العقد وتوثيقه بنجاح!");
        router.push("/customers");
      } else {
        toast.error("حدث خطأ أثناء الحفظ، يرجى المحاولة مرة أخرى.");
      }
    } catch (error) {
      console.error("خطأ أثناء معالجة الصور والحفظ:", error);
      toast.error("حدث خطأ أثناء حفظ المستندات.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const periodLabel =
    formData.paymentPeriod === "daily"
      ? "يومي"
      : formData.paymentPeriod === "weekly"
      ? "أسبوعي"
      : "شهري";
  const periodUnitLabel =
    formData.paymentPeriod === "daily"
      ? "يوم"
      : formData.paymentPeriod === "weekly"
      ? "أسبوع"
      : "شهر";
  const periodSingularLast =
    formData.paymentPeriod === "daily"
      ? "اليوم الأخير"
      : formData.paymentPeriod === "weekly"
      ? "الأسبوع الأخير"
      : "الشهر الأخير";

  const isDurationAutoCalculated =
    formData.monthlyInstallment !== "" &&
    Number(formData.monthlyInstallment) > 0 &&
    calculation.totalDue > 0;
  const isInstallmentAutoCalculated =
    formData.months !== "" &&
    Number(formData.months) > 0 &&
    calculation.totalDue > 0;

  const regularRatioPercent =
    calculation.totalDue > 0
      ? Math.round((calculation.fullInstallmentsSum / calculation.totalDue) * 100)
      : 100;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className="w-full max-w-7xl mx-auto px-2 sm:px-4 lg:px-6 space-y-5 pb-28 lg:pb-14 font-sans dir-rtl text-right"
    >
      {/* 1. شريط الترويسة العلوي */}
      <div className="bg-card border border-border rounded-3xl shadow-xs overflow-hidden">
        <div className="h-1 w-full bg-theme-gradient" />
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/customers"
              aria-label="العودة للعملاء"
              className="w-10 h-10 rounded-2xl bg-secondary hover:bg-primary/10 text-foreground hover:text-theme-primary border border-border flex items-center justify-center transition-all active:scale-95 shrink-0"
            >
              <ArrowRight className="w-5 h-5" strokeWidth={2} />
            </Link>
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-black text-foreground tracking-tight truncate">
                إنشاء عقد تقسيط جديد
              </h1>
              <p className="text-[11px] sm:text-xs text-muted-foreground font-medium truncate">
                مساحة عمل سريعة لتوثيق بيانات العميل، المستندات، وجدول الأقساط
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-extrabold px-3.5 py-1.5 bg-secondary text-foreground border border-border rounded-full">
              <Sparkles className="w-3.5 h-3.5 text-theme-primary" />
              <span>حساب فوري ودقيق</span>
            </span>
          </div>
        </div>
      </div>

      {/* 2. مساحة العمل الرئيسية: 7 أعمدة للإدخال + 5 أعمدة للملخص الثابت */}
      <form
        id="new-installment-form"
        onSubmit={handleSubmit}
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start"
      >
        {/* ================================================================ */}
        {/* العمود الأيمن (7 أعمدة): خطوات الإدخال المنظمة */}
        {/* ================================================================ */}
        <div className="lg:col-span-7 space-y-5">
          {/* الخطوة 1: بيانات العميل والكفيل الضامن */}
          <section className="bg-card border border-border rounded-3xl p-4 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3.5">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-xl bg-theme-gradient text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                  1
                </span>
                <div>
                  <h2 className="font-black text-sm sm:text-base text-foreground">
                    بيانات العميل والكفيل
                  </h2>
                  <p className="text-[11px] text-muted-foreground font-medium">
                    ابحث عن عميل مسجل سابقاً أو أدخل بيانات الطرفين
                  </p>
                </div>
              </div>
            </div>

            {/* حقول العميل */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                {/* الاسم الرباعي */}
                <div className="sm:col-span-7 relative">
                  <label className="block text-xs font-extrabold text-foreground mb-1.5">
                    اسم العميل الرباعي
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="اكتب الاسم الرباعي أو ابحث..."
                      className="w-full py-3 pr-3.5 pl-10 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold text-foreground focus:border-theme-primary outline-none transition-colors"
                      value={formData.customerName}
                      onChange={(e) => {
                        setFormData({ ...formData, customerName: e.target.value });
                        setShowSuggestions(true);
                      }}
                      onFocus={() => setShowSuggestions(true)}
                    />
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  <AnimatePresence>
                    {showSuggestions && filteredSuggestions.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        className="absolute z-50 w-full bg-card border border-border rounded-2xl shadow-xl mt-1.5 max-h-52 overflow-y-auto"
                      >
                        <div className="px-3.5 py-2 text-[10px] font-extrabold text-muted-foreground border-b border-border bg-secondary">
                          عملاء مسجلون سابقاً (اضغط للتعبئة التلقائية):
                        </div>
                        {filteredSuggestions.map((c, idx) => (
                          <button
                            key={c.normalizedPhone || idx}
                            type="button"
                            className="w-full text-right px-3.5 py-2.5 hover:bg-primary/10 transition-colors border-b border-border/50 last:border-0 flex items-center justify-between gap-2 cursor-pointer"
                            onClick={() => selectCustomer(c)}
                          >
                            <span className="font-bold text-foreground text-xs truncate">
                              {c.customerName}
                            </span>
                            <span
                              className="text-[11px] text-muted-foreground font-mono shrink-0"
                              dir="ltr"
                            >
                              {c.phoneNumber}
                            </span>
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* رقم الهاتف */}
                <div className="sm:col-span-5">
                  <label className="flex items-center justify-between gap-1.5 text-xs font-extrabold text-foreground mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-theme-primary" />
                      <span>رقم هاتف العميل</span>
                    </span>
                    {duplicatePhoneCustomer && (
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-md ${
                          isPhoneNameConflict
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                        }`}
                      >
                        {isPhoneNameConflict ? "رقم مسجل مسبقاً" : "عميل مطابق"}
                      </span>
                    )}
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="07xxxxxxxxx"
                    className={`w-full py-3 px-3.5 rounded-xl border bg-background text-xs sm:text-sm font-bold font-mono text-left dir-ltr outline-none transition-colors ${
                      isPhoneNameConflict
                        ? "border-amber-500 ring-2 ring-amber-500/15 focus:border-amber-500"
                        : duplicatePhoneCustomer
                        ? "border-emerald-500/60 focus:border-emerald-500"
                        : "border-border focus:border-theme-primary"
                    }`}
                    value={formData.phoneNumber}
                    onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                  />
                </div>
              </div>

              {/* 🔔 تنبيه فحص رقم الهاتف لمنع التضارب */}
              <AnimatePresence>
                {duplicatePhoneCustomer && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isPhoneNameConflict
                        ? "bg-amber-500/10 border-amber-500/40"
                        : "bg-emerald-500/10 border-emerald-500/35"
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          isPhoneNameConflict
                            ? "bg-amber-500 text-white"
                            : "bg-emerald-600 text-white"
                        }`}
                      >
                        {isPhoneNameConflict ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : (
                          <UserCheck className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-black text-foreground">
                          {isPhoneNameConflict
                            ? `تنبيه تضارب: هذا الرقم مسجل باسم "${duplicatePhoneCustomer.customerName}"`
                            : `عميل مسجل مسبقاً: "${duplicatePhoneCustomer.customerName}"`}
                        </p>
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          {isPhoneNameConflict
                            ? `لديه (${duplicatePhoneCustomer.contractsCount}) ${
                                duplicatePhoneCustomer.contractsCount === 1 ? "عقد سابق" : "عقود سابقة"
                              } — غيّر الرقم أو اضغط لاستيراد بياناته كاملة.`
                            : `سيتم إضافة هذا العقد إلى سجل العميل (${duplicatePhoneCustomer.contractsCount} عقود سابقة).`}
                        </p>
                      </div>
                    </div>

                    {isPhoneNameConflict && (
                      <button
                        type="button"
                        onClick={() => selectCustomer(duplicatePhoneCustomer)}
                        className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black transition-colors shrink-0 cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>استخدام بياناته</span>
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 📍 قسم عنوان السكن المنظم */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-secondary/35 border border-border space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-black text-foreground">
                    <MapPin className="w-4 h-4 text-theme-primary shrink-0" />
                    <span>عنوان سكن العميل</span>
                  </label>

                  {composedFullAddress && (
                    <span className="text-[10px] sm:text-[11px] font-bold text-theme-primary bg-background px-2.5 py-1 rounded-lg border border-border truncate max-w-full">
                      {composedFullAddress}
                    </span>
                  )}
                </div>

                {/* أزرار اختيار المحافظة والمنطقة */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* 1. زر فتح نافذة اختيار المحافظة */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-muted-foreground mb-1">
                      المحافظة
                    </label>
                    <button
                      type="button"
                      onClick={() => openLocationWindow("governorates")}
                      className={`w-full py-2.5 px-3.5 rounded-xl border bg-background text-xs sm:text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                        showLocationPicker && locationPickerStep === "governorates"
                          ? "border-theme-primary ring-2 ring-primary/15"
                          : "border-border hover:border-theme-primary"
                      }`}
                    >
                      <span
                        className={
                          selectedGovernorate
                            ? "text-foreground font-black"
                            : "text-muted-foreground font-bold"
                        }
                      >
                        {selectedGovernorate || "اختر المحافظة..."}
                      </span>
                      <MapPin className="w-4 h-4 text-theme-primary shrink-0" />
                    </button>
                  </div>

                  {/* 2. زر فتح نافذة اختيار المنطقة / القضاء */}
                  <div>
                    <label className="block text-[11px] font-extrabold text-muted-foreground mb-1">
                      المنطقة / القضاء
                    </label>
                    <button
                      type="button"
                      onClick={() => openLocationWindow("areas")}
                      className={`w-full py-2.5 px-3.5 rounded-xl border bg-background text-xs sm:text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                        showLocationPicker && locationPickerStep === "areas"
                          ? "border-theme-primary ring-2 ring-primary/15"
                          : "border-border hover:border-theme-primary"
                      }`}
                    >
                      <span
                        className={
                          effectiveArea || selectedArea === CUSTOM_AREA_VALUE
                            ? "text-foreground font-black truncate"
                            : "text-muted-foreground font-bold truncate"
                        }
                      >
                        {selectedArea === CUSTOM_AREA_VALUE
                          ? customArea.trim() || "منطقة مخصصة (يدوية)"
                          : selectedArea ||
                            (selectedGovernorate
                              ? `اختر المنطقة في ${selectedGovernorate}...`
                              : "اختر المنطقة...")}
                      </span>
                      <ChevronDown className="w-4 h-4 text-theme-primary shrink-0" />
                    </button>
                  </div>
                </div>

                {/* حقل إدخال يدوي إذا اختار الموظف "منطقة أخرى" */}
                {selectedArea === CUSTOM_AREA_VALUE && (
                  <div>
                    <label className="block text-[11px] font-extrabold text-theme-primary mb-1">
                      اكتب اسم المنطقة أو الناحية يدوياً
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="اكتب اسم المنطقة / القرية / الحي..."
                      className="w-full py-2.5 px-3.5 rounded-xl border border-theme-primary/50 bg-background text-xs sm:text-sm font-bold text-foreground focus:border-theme-primary outline-none transition-colors"
                      value={customArea}
                      onChange={(e) => setCustomArea(e.target.value)}
                    />
                  </div>
                )}

                {/* 3. حقل أقرب نقطة دالة */}
                <div>
                  <label className="flex items-center gap-1.5 text-[11px] font-extrabold text-muted-foreground mb-1">
                    <Navigation className="w-3 h-3 text-theme-primary" />
                    <span>أقرب نقطة دالة</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: قرب جامع / مدرسة / تقاطع / محطة وقود..."
                    className="w-full py-2.5 px-3.5 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold text-foreground focus:border-theme-primary outline-none transition-colors"
                    value={nearestLandmark}
                    onChange={(e) => setNearestLandmark(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* 🛡️ بطاقة التحكم بالكفيل الضامن (تشغيل / إطفاء) */}
            <div
              className={`p-3.5 sm:p-4 rounded-2xl border transition-all space-y-3.5 ${
                hasGuarantor
                  ? "bg-primary/[0.03] border-primary/30"
                  : "bg-secondary/35 border-border"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      hasGuarantor
                        ? "bg-theme-gradient text-white"
                        : "bg-secondary text-muted-foreground border border-border"
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-black text-foreground">
                      {hasGuarantor ? "بيانات الكفيل الضامن" : "بدون كفيل ضامن"}
                    </span>
                    <span className="block text-[11px] font-medium text-muted-foreground truncate">
                      {hasGuarantor
                        ? "أدخل اسم ورقم هاتف الكفيل، أو أطفئ الخيار إذا لا يوجد كفيل"
                        : "تم إطفاء الكفيل — لن يُطلب منك إدخال أي بيانات كفيل"}
                    </span>
                  </div>
                </div>

                {/* زر التبديل التفاعلي (Switch) */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={hasGuarantor}
                  onClick={() => toggleGuarantor()}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-extrabold transition-all cursor-pointer shrink-0 ${
                    hasGuarantor
                      ? "bg-background border-primary/30 text-theme-primary hover:bg-primary/5"
                      : "bg-background border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{hasGuarantor ? "إطفاء الكفيل" : "إضافة كفيل"}</span>
                  <span
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                      hasGuarantor ? "bg-theme-gradient justify-start" : "bg-muted justify-end"
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-white shadow-xs block" />
                  </span>
                </button>
              </div>

              {/* حقول الكفيل (تظهر فقط عند تفعيل الكفيل) */}
              {hasGuarantor && (
                <div className="pt-3 border-t border-border/80 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-extrabold text-foreground mb-1.5">
                      اسم الكفيل الثلاثي
                    </label>
                    <input
                      type="text"
                      required={hasGuarantor}
                      placeholder="أدخل اسم الكفيل الكامل"
                      className="w-full py-3 px-3.5 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold focus:border-theme-primary outline-none transition-colors"
                      value={formData.guarantorName}
                      onChange={(e) =>
                        setFormData({ ...formData, guarantorName: e.target.value })
                      }
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold text-foreground mb-1.5">
                      رقم هاتف الكفيل
                    </label>
                    <input
                      type="tel"
                      required={hasGuarantor}
                      placeholder="07xxxxxxxxx"
                      className="w-full py-3 px-3.5 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold font-mono text-left dir-ltr focus:border-theme-primary outline-none transition-colors"
                      value={formData.guarantorPhone}
                      onChange={(e) =>
                        setFormData({ ...formData, guarantorPhone: e.target.value })
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* الخطوة 2: المستندات الثبوتية والمسح الذكي */}
          <section className="bg-card border border-border rounded-3xl p-4 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-xl bg-theme-gradient text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                  2
                </span>
                <div>
                  <h2 className="font-black text-sm sm:text-base text-foreground">
                    المستندات والأوراق الثبوتية
                  </h2>
                  <p className="text-[11px] text-muted-foreground font-medium">
                    ارفع الهوية لاستخراج الاسم تلقائياً أو أرفق صور العقد والزبون
                  </p>
                </div>
              </div>

              <span className="text-[11px] bg-secondary text-theme-primary border border-border px-2.5 py-1 rounded-lg font-extrabold flex items-center gap-1.5">
                <ScanText className="w-3.5 h-3.5" />
                <span>OCR ذكي</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* 1. صورة الهوية */}
              <div className="rounded-2xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-foreground">الهوية / الموحدة</span>
                  {idCardFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setIdCardFile(null);
                        compressedIdCardRef.current = null;
                      }}
                      title="إزالة الصورة"
                      className="p-1 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {idCardPreview ? (
                  <div className="relative h-24 w-full rounded-xl overflow-hidden border border-border bg-secondary">
                    <img
                      src={idCardPreview}
                      alt="معاينة الهوية"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-24 w-full rounded-xl border border-dashed border-border bg-secondary/40 flex flex-col items-center justify-center gap-1 text-muted-foreground">
                    <ImageIcon className="w-5 h-5 text-theme-primary" />
                    <span className="text-[10px] font-bold">قراءة تلقائية للاسم</span>
                  </div>
                )}

                <input
                  type="file"
                  accept="image/*"
                  id="idCard"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0] || null;
                    setIdCardFile(selected);
                    compressedIdCardRef.current = null;
                    if (selected) handleScanIDCard(selected);
                  }}
                />

                <label
                  htmlFor="idCard"
                  className="w-full py-2 px-3 rounded-xl bg-theme-gradient text-white text-[11px] font-extrabold text-center cursor-pointer hover:opacity-95 transition-opacity flex items-center justify-center gap-1.5"
                >
                  {isScanningId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ScanText className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isScanningId
                      ? "جاري المسح..."
                      : idCardFile
                      ? "تغيير الصورة"
                      : "مسح وقراءة الهوية"}
                  </span>
                </label>
              </div>

              {/* 2. صورة العقد الورقي */}
              <div className="rounded-2xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-foreground">العقد الموقّع</span>
                  {contractFile && (
                    <button
                      type="button"
                      onClick={() => setContractFile(null)}
                      title="إزالة الصورة"
                      className="p-1 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {contractPreview ? (
                  <div className="relative h-24 w-full rounded-xl overflow-hidden border border-border bg-secondary">
                    <img
                      src={contractPreview}
                      alt="معاينة العقد"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-24 w-full rounded-xl border border-dashed border-border bg-secondary/40 flex flex-col items-center justify-center gap-1 text-muted-foreground">
                    <FileText className="w-5 h-5 text-theme-primary" />
                    <span className="text-[10px] font-bold">نسخة العقد الورقي</span>
                  </div>
                )}

                <input
                  type="file"
                  accept="image/*"
                  id="contractDoc"
                  className="hidden"
                  onChange={(e) => setContractFile(e.target.files?.[0] || null)}
                />

                <label
                  htmlFor="contractDoc"
                  className="w-full py-2 px-3 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-theme-primary border border-border text-[11px] font-extrabold text-center cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{contractFile ? "تغيير العقد" : "رفع صورة العقد"}</span>
                </label>
              </div>

              {/* 3. صورة الزبون الشخصية */}
              <div className="rounded-2xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-foreground">صورة الزبون</span>
                  {personalPhotoFile && (
                    <button
                      type="button"
                      onClick={() => setPersonalPhotoFile(null)}
                      title="إزالة الصورة"
                      className="p-1 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {personalPhotoPreview ? (
                  <div className="relative h-24 w-full rounded-xl overflow-hidden border border-border bg-secondary">
                    <img
                      src={personalPhotoPreview}
                      alt="صورة الزبون"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-24 w-full rounded-xl border border-dashed border-border bg-secondary/40 flex flex-col items-center justify-center gap-1 text-muted-foreground">
                    <User className="w-5 h-5 text-theme-primary" />
                    <span className="text-[10px] font-bold">صورة شخصية للعميل</span>
                  </div>
                )}

                <input
                  type="file"
                  accept="image/*"
                  id="personalPhoto"
                  className="hidden"
                  onChange={(e) => setPersonalPhotoFile(e.target.files?.[0] || null)}
                />

                <label
                  htmlFor="personalPhoto"
                  className="w-full py-2 px-3 rounded-xl bg-secondary hover:bg-primary/10 text-foreground hover:text-theme-primary border border-border text-[11px] font-extrabold text-center cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{personalPhotoFile ? "تغيير الصورة" : "رفع صورة العميل"}</span>
                </label>
              </div>
            </div>
          </section>

          {/* الخطوة 3: تفاصيل السلعة والتسعير وخطة الأقساط */}
          <section className="bg-card border border-border rounded-3xl p-4 sm:p-6 shadow-xs space-y-5">
            <div className="flex items-center gap-3 border-b border-border pb-3.5">
              <span className="w-8 h-8 rounded-xl bg-theme-gradient text-white font-black text-xs flex items-center justify-center shrink-0 shadow-xs">
                3
              </span>
              <div>
                <h2 className="font-black text-sm sm:text-base text-foreground">
                  السلعة والتسعير وخطة الأقساط
                </h2>
                <p className="text-[11px] text-muted-foreground font-medium">
                  اختر من المخزن أو أدخل السعر وحدد مدة التقسيط أو مبلغ القسط
                </p>
              </div>
            </div>

            {/* أ. المخزن واسم المنتج */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-theme-primary mb-1.5">
                  <Package className="w-3.5 h-3.5" />
                  <span>استيراد من المخزن (اختياري)</span>
                </label>
                <select
                  value={selectedProductId}
                  onChange={(e) => handleSelectProduct(e.target.value)}
                  className="w-full py-3 px-3 rounded-xl border border-border bg-background text-foreground font-bold text-xs focus:border-theme-primary outline-none cursor-pointer transition-colors"
                >
                  <option value="">-- بيع مباشر أو اختر مادة --</option>
                  {availableProducts.map((item) => (
                    <option key={item.id} value={item.id}>
                      [{item.category}] {item.title} - ${formatNum(item.price)}{" "}
                      {item.specs?.chassisNumber ? `| شاصي: ${item.specs.chassisNumber}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-foreground mb-1.5">
                  <Box className="w-3.5 h-3.5 text-theme-primary" />
                  <span>نوع واسم المنتج</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثال: آيفون 15 برو ماكس 256 جيجا"
                  className="w-full py-3 px-3.5 rounded-xl border border-border bg-background text-xs sm:text-sm font-bold text-foreground focus:border-theme-primary outline-none transition-colors"
                  value={formData.productName}
                  onChange={(e) => setFormData({ ...formData, productName: e.target.value })}
                />
              </div>
            </div>

            {/* ب. التسعير ونسبة الربح */}
            <div className="p-4 rounded-2xl bg-secondary/40 border border-border space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-foreground">التسعير ونسبة الربح</span>
                {isLossWarning && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-black text-red-600 dark:text-red-400">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>تنبيه: سعر البيع أقل من التكلفة!</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {/* سعر التكلفة */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-extrabold text-muted-foreground">سعر الشراء</label>
                    {formData.purchasePrice !== "" && (
                      <span className="text-[10px] font-bold text-theme-primary truncate max-w-[100px]">
                        {formatArabicCurrency(formData.purchasePrice)}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    className="w-full py-2.5 px-3 rounded-xl border border-border bg-background text-sm font-black dir-ltr text-right focus:border-theme-primary outline-none font-mono"
                    value={formatInputDisplay(formData.purchasePrice)}
                    onChange={(e) =>
                      handlePurchasePriceChange(parseFormattedNumber(e.target.value))
                    }
                  />
                  <div className="flex gap-1 dir-ltr justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        addAmount(formData.purchasePrice, handlePurchasePriceChange, 1000, true)
                      }
                      className="px-2 py-0.5 bg-background hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      +000
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addAmount(formData.purchasePrice, handlePurchasePriceChange, 1000000, true)
                      }
                      className="px-2 py-0.5 bg-background hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      +مليون
                    </button>
                  </div>
                </div>

                {/* نسبة الربح */}
                <div className="space-y-1.5">
                  <label className="block font-extrabold text-muted-foreground">
                    نسبة الربح (%)
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="any"
                    placeholder="0"
                    className="w-full py-2.5 px-3 rounded-xl border border-border bg-background text-sm font-black dir-ltr text-right text-theme-primary focus:border-theme-primary outline-none font-mono"
                    value={formData.profitMargin}
                    onChange={(e) =>
                      handleProfitMarginChange(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />
                  <div className="flex gap-1 dir-ltr justify-end">
                    {[15, 25, 35, 40].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleProfitMarginChange(pct)}
                        className={`px-1.5 py-0.5 border rounded-md text-[10px] font-extrabold cursor-pointer ${
                          Number(formData.profitMargin) === pct
                            ? "bg-primary/15 border-theme-primary text-theme-primary"
                            : "bg-background border-border text-muted-foreground hover:text-theme-primary"
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* سعر البيع الكلي */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-extrabold text-foreground">سعر البيع الكلي</label>
                    {formData.productPrice !== "" && (
                      <span className="text-[10px] font-bold text-theme-primary truncate max-w-[100px]">
                        {formatArabicCurrency(formData.productPrice)}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    className="w-full py-2.5 px-3 rounded-xl border border-border bg-background text-sm font-black text-foreground dir-ltr text-right focus:border-theme-primary outline-none font-mono"
                    value={formatInputDisplay(formData.productPrice)}
                    onChange={(e) =>
                      handleProductPriceChange(parseFormattedNumber(e.target.value))
                    }
                  />
                  <div className="flex gap-1 dir-ltr justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        addAmount(formData.productPrice, handleProductPriceChange, 1000, true)
                      }
                      className="px-2 py-0.5 bg-background hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      +000
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addAmount(formData.productPrice, handleProductPriceChange, 1000000, true)
                      }
                      className="px-2 py-0.5 bg-background hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      +مليون
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* ج. الدفعة المقدمة وجدول الأقساط */}
            <div className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* الدفعة المقدمة + نسب سريعة */}
                <div className="p-3.5 rounded-2xl bg-background border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 font-extrabold text-foreground">
                      <Wallet className="w-3.5 h-3.5 text-theme-primary" />
                      <span>الدفعة المقدمة (د.ع)</span>
                    </label>
                    {formData.downPayment !== "" && (
                      <span className="text-[10px] font-bold text-theme-primary">
                        {formatArabicCurrency(formData.downPayment)}
                      </span>
                    )}
                  </div>

                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    className="w-full py-2.5 px-3 rounded-xl border border-border bg-secondary/30 text-sm font-black text-foreground dir-ltr text-right focus:border-theme-primary outline-none font-mono"
                    value={formatInputDisplay(formData.downPayment)}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        downPayment: parseFormattedNumber(e.target.value),
                      })
                    }
                  />

                  <div className="flex flex-wrap items-center gap-1 justify-end">
                    <button
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, downPayment: 0 }))}
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      بدون مقدمة
                    </button>
                    {Number(formData.productPrice) > 0 &&
                      [10, 20, 25].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              downPayment: Math.round((Number(prev.productPrice) * pct) / 100),
                            }))
                          }
                          className="px-2 py-0.5 bg-secondary hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                        >
                          {pct}%
                        </button>
                      ))}
                  </div>

                  {isDownPaymentExceeding && (
                    <p className="text-[10px] font-bold text-red-600 dark:text-red-400">
                      المقدمة تتجاوز سعر البيع الكلي!
                    </p>
                  )}
                </div>

                {/* نوع القسط الدوري */}
                <div className="p-3.5 rounded-2xl bg-background border border-border space-y-2 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 font-extrabold text-foreground">
                      <Clock className="w-3.5 h-3.5 text-theme-primary" />
                      <span>نظام التسديد الدوري</span>
                    </label>
                    <span className="text-[10px] font-extrabold text-theme-primary">
                      قسط {periodLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 bg-secondary p-1 rounded-xl border border-border">
                    {[
                      { id: "monthly", label: "شهري" },
                      { id: "weekly", label: "أسبوعي" },
                      { id: "daily", label: "يومي" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const newPeriod = opt.id as "daily" | "weekly" | "monthly";
                          setFormData({ ...formData, paymentPeriod: newPeriod });
                          setDatePickerStep("months");
                        }}
                        className={`py-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                          formData.paymentPeriod === opt.id
                            ? "bg-theme-gradient text-white shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <p className="text-[10px] text-muted-foreground font-medium">
                    يتم احتساب الاستحقاق كل {periodUnitLabel} تلقائياً
                  </p>
                </div>
              </div>

              {/* عدد الدفعات أو مبلغ القسط */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* عدد الدفعات + أزرار سريعة */}
                <div className="p-3.5 rounded-2xl bg-background border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 font-extrabold text-foreground">
                      <Hash className="w-3.5 h-3.5 text-theme-primary" />
                      <span>عدد الدفعات ({periodUnitLabel})</span>
                    </label>
                    {isDurationAutoCalculated && (
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-secondary text-theme-primary border border-border">
                        تلقائي
                      </span>
                    )}
                  </div>

                  <input
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    placeholder={
                      isDurationAutoCalculated ? String(calculation.calculatedMonths) : "0"
                    }
                    className="w-full py-2.5 px-3 rounded-xl border border-border bg-secondary/30 text-sm font-black dir-ltr text-right focus:border-theme-primary outline-none font-mono"
                    value={formData.months}
                    onChange={(e) =>
                      handleMonthsChange(e.target.value === "" ? "" : Number(e.target.value))
                    }
                  />

                  <div className="flex items-center gap-1 justify-end dir-ltr">
                    {[6, 10, 12, 18, 24].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleMonthsChange(m)}
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold cursor-pointer ${
                          Number(formData.months) === m
                            ? "bg-primary/15 border-theme-primary text-theme-primary"
                            : "bg-secondary border-border text-muted-foreground hover:text-theme-primary"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {/* مبلغ القسط الدوري */}
                <div className="p-3.5 rounded-2xl bg-background border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 font-extrabold text-foreground">
                      <Banknote className="w-3.5 h-3.5 text-theme-primary" />
                      <span>أو مبلغ القسط الـ{periodLabel}</span>
                    </label>
                    {formData.monthlyInstallment !== "" ? (
                      <span className="text-[10px] font-bold text-theme-primary">
                        {formatArabicCurrency(formData.monthlyInstallment)}
                      </span>
                    ) : (
                      isInstallmentAutoCalculated && (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-secondary text-theme-primary border border-border">
                          تلقائي
                        </span>
                      )
                    )}
                  </div>

                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder={
                      isInstallmentAutoCalculated
                        ? formatInputDisplay(calculation.monthlyInstallment)
                        : "0"
                    }
                    className="w-full py-2.5 px-3 rounded-xl border border-border bg-secondary/30 text-sm font-black text-theme-primary dir-ltr text-right focus:border-theme-primary outline-none font-mono"
                    value={formatInputDisplay(formData.monthlyInstallment)}
                    onChange={(e) =>
                      handleMonthlyInstallmentChange(parseFormattedNumber(e.target.value))
                    }
                  />

                  <div className="flex items-center gap-1 justify-end dir-ltr">
                    <button
                      type="button"
                      onClick={() =>
                        addAmount(
                          formData.monthlyInstallment,
                          handleMonthlyInstallmentChange,
                          1000,
                          true
                        )
                      }
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      +000
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addAmount(
                          formData.monthlyInstallment,
                          handleMonthlyInstallmentChange,
                          25000,
                          false
                        )
                      }
                      className="px-2 py-0.5 bg-secondary hover:bg-primary/10 border border-border rounded-md text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      +25 ألف
                    </button>
                  </div>
                </div>
              </div>

              {/* تاريخ استحقاق أول قسط مع اختصارات سريعة */}
              <div className="p-3.5 rounded-2xl bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-1">
                  <label className="flex items-center gap-1.5 font-extrabold text-foreground">
                    <Calendar className="w-4 h-4 text-theme-primary" />
                    <span>تاريخ استحقاق أول قسط</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQuickStartDate("today")}
                      className="px-2 py-0.5 rounded-md bg-secondary hover:bg-primary/10 border border-border text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      اليوم
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickStartDate("nextMonth")}
                      className="px-2 py-0.5 rounded-md bg-secondary hover:bg-primary/10 border border-border text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      بعد شهر
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickStartDate("firstOfNextMonth")}
                      className="px-2 py-0.5 rounded-md bg-secondary hover:bg-primary/10 border border-border text-[10px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                    >
                      بداية الشهر القادم
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDatePickerStep("months");
                    setShowDatePicker(true);
                  }}
                  className="w-full sm:w-56 py-2.5 px-3.5 rounded-xl border border-border bg-secondary/40 text-foreground text-xs sm:text-sm font-bold flex items-center justify-between hover:border-theme-primary transition-colors cursor-pointer"
                >
                  <span className="font-mono font-black">
                    {formData.startDate || "اختر التاريخ..."}
                  </span>
                  <Calendar className="w-4 h-4 text-theme-primary shrink-0" />
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* ================================================================ */}
        {/* العمود الأيسر الثابت (5 أعمدة): لوحة ملخص العقد المالي الاحترافية */}
        {/* ================================================================ */}
        <aside className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="bg-card border border-border rounded-3xl shadow-md overflow-hidden">
            {/* شريط علوي بلون الثيم */}
            <div className="h-1.5 w-full bg-theme-gradient" />

            {/* ترويسة الملخص */}
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-theme-primary" />
                <h2 className="text-sm font-black text-foreground">ملخص العقد والأقساط</h2>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-secondary border border-border text-[11px] font-black text-theme-primary">
                {calculation.calculatedMonths} {periodUnitLabel} • {periodLabel}
              </span>
            </div>

            <div className="p-5 space-y-5">
              {/* 1. البطاقة الرئيسية لقيمة القسط الدوري */}
              <div className="rounded-2xl bg-slate-900 dark:bg-zinc-950 text-white p-5 border border-slate-800 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400 font-bold">
                  <span>القسط الـ{periodLabel} الثابت</span>
                  <span>أول استحقاق: {formData.startDate}</span>
                </div>

                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <p className="text-3xl sm:text-4xl font-black tracking-tight font-mono text-white">
                    {formatNum(calculation.monthlyInstallment)}{" "}
                    <span className="text-sm font-sans font-bold text-slate-400">د.ع</span>
                  </p>
                </div>

                <p className="text-xs font-semibold text-slate-300">
                  {formatArabicCurrency(calculation.monthlyInstallment) ||
                    "أدخل سعر المنتج لحساب القسط"}
                </p>
              </div>

              {/* 2. تفصيل الدفعات والدفعة الأخيرة */}
              {calculation.hasFinalRemainderInstallment && (
                <div className="rounded-2xl bg-background border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-foreground">
                      تفصيل الدفعات ({calculation.calculatedMonths} {periodUnitLabel})
                    </span>
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-secondary text-foreground border border-border">
                      الدفعة الأخيرة مختلفة
                    </span>
                  </div>

                  {/* شريط بصري يوضح نسبة الدفعات المنتظمة إلى الدفعة الأخيرة */}
                  <div className="h-2 w-full rounded-full bg-secondary overflow-hidden flex">
                    <div
                      style={{ width: `${regularRatioPercent}%` }}
                      className="h-full bg-theme-gradient transition-all duration-300"
                    />
                    <div className="h-full flex-1 bg-amber-500" />
                  </div>

                  {/* الصف 1: الدفعات المنتظمة */}
                  <div className="flex items-center justify-between py-2 border-b border-border text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-theme-gradient shrink-0" />
                      <div>
                        <span className="font-extrabold text-foreground block">
                          الدفعات المنتظمة (1 إلى {calculation.fullInstallmentsCount})
                        </span>
                        <span className="text-[11px] text-muted-foreground font-semibold">
                          {calculation.fullInstallmentsCount} {periodUnitLabel} ×{" "}
                          {formatNum(calculation.monthlyInstallment)} د.ع
                        </span>
                      </div>
                    </div>
                    <span className="font-mono font-black text-foreground">
                      {formatNum(calculation.fullInstallmentsSum)} د.ع
                    </span>
                  </div>

                  {/* الصف 2: الدفعة الأخيرة المتبقية */}
                  <div className="flex items-center justify-between pt-0.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                      <div>
                        <span className="font-extrabold text-foreground block">
                          {periodSingularLast} (#{calculation.calculatedMonths})
                        </span>
                        <span className="text-[11px] text-muted-foreground font-semibold">
                          {formatArabicCurrency(calculation.finalInstallmentAmount)}
                        </span>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-white font-mono font-black text-xs">
                      {formatNum(calculation.finalInstallmentAmount)} د.ع
                    </span>
                  </div>
                </div>
              )}

              {/* 3. كشف الحساب المالي */}
              <div className="rounded-2xl bg-secondary/40 border border-border divide-y divide-border text-xs">
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="font-bold text-muted-foreground">إجمالي سعر البيع بالعقد</span>
                  <span className="font-mono font-black text-sm text-foreground">
                    {formatNum(calculation.totalAmountWithProfit)} د.ع
                  </span>
                </div>

                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="font-bold text-muted-foreground">الدفعة المقدمة المستلمة</span>
                  <span className="font-mono font-black text-sm text-foreground">
                    {formatNum(Number(formData.downPayment) || 0)} د.ع
                  </span>
                </div>

                <div className="px-4 py-3 flex items-center justify-between bg-card">
                  <span className="font-extrabold text-foreground">المتبقي للتقسيط</span>
                  <span className="font-mono font-black text-base text-theme-primary">
                    {formatNum(calculation.totalDue)} د.ع
                  </span>
                </div>

                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-extrabold text-emerald-700 dark:text-emerald-400">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>صافي الربح المتوقع</span>
                  </span>
                  <span className="font-mono font-black text-sm text-emerald-700 dark:text-emerald-400">
                    +{formatNum(calculation.totalProfit)} د.ع
                  </span>
                </div>
              </div>

              {/* 4. زر معاينة جدول الدفعات الكامل قبل التوقيع */}
              {schedulePreview.length > 0 && (
                <div className="border border-border rounded-2xl overflow-hidden bg-background">
                  <button
                    type="button"
                    onClick={() => setShowSchedulePreview(!showSchedulePreview)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-extrabold text-foreground hover:bg-secondary/60 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ListChecks className="w-4 h-4 text-theme-primary" />
                      <span>معاينة جدول الدفعات ({schedulePreview.length} قسط)</span>
                    </span>
                    {showSchedulePreview ? (
                      <ChevronUp className="w-4 h-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-muted-foreground" />
                    )}
                  </button>

                  {showSchedulePreview && (
                    <div className="max-h-52 overflow-y-auto divide-y divide-border border-t border-border text-[11px]">
                      {schedulePreview.map((row) => (
                        <div
                          key={row.index}
                          className={`px-4 py-2 flex items-center justify-between ${
                            row.isLast ? "bg-amber-500/10 font-black" : "font-bold"
                          }`}
                        >
                          <span className="text-muted-foreground">
                            قسط #{row.index} {row.isLast ? "(الأخير)" : ""}
                          </span>
                          <span className="font-mono text-foreground">{row.date}</span>
                          <span className="font-mono text-theme-primary">
                            {formatNum(row.amount)} د.ع
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 5. أزرار الحفظ الرئيسية */}
              <div className="space-y-2.5 pt-1">
                <motion.button
                  whileTap={{ scale: 0.99 }}
                  type="submit"
                  disabled={isSubmitting || isPhoneNameConflict}
                  className="w-full py-3.5 px-5 rounded-2xl bg-theme-gradient text-white font-black text-sm shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Save className="w-5 h-5" />
                  )}
                  <span>
                    {isSubmitting
                      ? "جاري الحفظ والتوثيق..."
                      : isPhoneNameConflict
                      ? "يرجى حل تضارب رقم الهاتف أولاً"
                      : "حفظ القسط وإنشاء العقد"}
                  </span>
                </motion.button>

                <Link
                  href="/customers"
                  className="block w-full py-2.5 px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground border border-border text-xs font-extrabold text-center transition-colors"
                >
                  إلغاء والعودة لقائمة العملاء
                </Link>
              </div>
            </div>
          </div>
        </aside>
      </form>

      {/* شريط ملخص وحفظ سريع ثابت أسفل الشاشة للهواتف فقط */}
      <div className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-card border-t border-border px-4 py-3 shadow-2xl flex items-center justify-between gap-3">
        <div>
          <span className="block text-[10px] font-bold text-muted-foreground">
            القسط الـ{periodLabel} ({calculation.calculatedMonths} {periodUnitLabel})
          </span>
          <span className="block text-base font-black font-mono text-theme-primary">
            {formatNum(calculation.monthlyInstallment)} د.ع
          </span>
        </div>

        <button
          type="submit"
          form="new-installment-form"
          disabled={isSubmitting || isPhoneNameConflict}
          className="px-5 py-3 rounded-xl bg-theme-gradient text-white font-black text-xs flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
        >
          {isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>{isSubmitting ? "جاري الحفظ..." : "حفظ العقد"}</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* 🪟 1. نافذة اختيار المحافظة والمنطقة (وسط الشاشة بقياس مضبوط) */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {showLocationPicker && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setShowLocationPicker(false)}
            className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[400px] max-h-[78dvh] bg-card border border-border rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* ترويسة النافذة الثابتة */}
              <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0 bg-card">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-primary/10 text-theme-primary flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <span className="font-black text-xs sm:text-sm text-foreground truncate">
                    {locationPickerStep === "governorates"
                      ? "اختر المحافظة"
                      : `مناطق محافظة ${selectedGovernorate}`}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {locationPickerStep === "areas" && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocationSearch("");
                        setLocationPickerStep("governorates");
                      }}
                      className="px-2.5 py-1 rounded-lg bg-primary/10 text-theme-primary hover:bg-primary/15 font-extrabold text-[11px] cursor-pointer"
                    >
                      تغيير المحافظة
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowLocationPicker(false)}
                    aria-label="إغلاق"
                    className="w-7 h-7 rounded-xl bg-secondary hover:bg-destructive/10 text-muted-foreground hover:text-destructive flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* حقل البحث السريع الثابت */}
              <div className="px-4 pt-3 pb-2 shrink-0">
                <div className="relative">
                  <input
                    type="text"
                    placeholder={
                      locationPickerStep === "governorates"
                        ? "ابحث عن محافظة..."
                        : `ابحث عن منطقة في ${selectedGovernorate}...`
                    }
                    value={locationSearch}
                    onChange={(e) => setLocationSearch(e.target.value)}
                    className="w-full py-2.5 pr-3.5 pl-9 rounded-xl border border-border bg-secondary/40 text-xs font-bold text-foreground focus:border-theme-primary outline-none transition-colors"
                  />
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* محتوى الاختيارات القابل للتمرير */}
              <div className="p-4 pt-2 overflow-y-auto flex-1 space-y-2.5">
                {locationPickerStep === "governorates" ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {filteredGovernorates.length > 0 ? (
                      filteredGovernorates.map((gov) => {
                        const isSelected = selectedGovernorate === gov;
                        return (
                          <button
                            key={gov}
                            type="button"
                            onClick={() => {
                              setSelectedGovernorate(gov);
                              setSelectedArea("");
                              setCustomArea("");
                              setLocationSearch("");
                              setLocationPickerStep("areas");
                            }}
                            className={`py-2.5 px-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer text-center leading-snug ${
                              isSelected
                                ? "bg-theme-gradient text-white shadow-xs"
                                : "bg-secondary hover:bg-primary/10 text-foreground hover:text-theme-primary"
                            }`}
                          >
                            {gov}
                          </button>
                        );
                      })
                    ) : (
                      <p className="col-span-full text-center py-6 text-xs font-bold text-muted-foreground">
                        لا توجد محافظة مطابقة للبحث
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      {filteredAreasForSelectedGov.length > 0 ? (
                        filteredAreasForSelectedGov.map((area) => {
                          const isSelected = selectedArea === area;
                          return (
                            <button
                              key={area}
                              type="button"
                              onClick={() => {
                                setSelectedArea(area);
                                setCustomArea("");
                                setLocationSearch("");
                                setShowLocationPicker(false);
                              }}
                              className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer text-center leading-snug ${
                                isSelected
                                  ? "bg-theme-gradient text-white shadow-xs"
                                  : "bg-secondary hover:bg-primary/10 text-foreground hover:text-theme-primary"
                              }`}
                            >
                              {area}
                            </button>
                          );
                        })
                      ) : (
                        <p className="col-span-full text-center py-4 text-xs font-bold text-muted-foreground">
                          لا توجد منطقة مطابقة في القائمة
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedArea(CUSTOM_AREA_VALUE);
                        setLocationSearch("");
                        setShowLocationPicker(false);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl border border-dashed border-theme-primary/40 bg-primary/5 hover:bg-primary/10 text-theme-primary text-xs font-extrabold transition-colors cursor-pointer"
                    >
                      + منطقة / ناحية أخرى (كتابة يدوية)
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===================================================================== */}
      {/* 📅 2. نافذة اختيار تاريخ استحقاق أول قسط (وسط الشاشة بقياس مضبوط) */}
      {/* ===================================================================== */}
      <AnimatePresence>
        {showDatePicker && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setShowDatePicker(false)}
            className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[370px] max-h-[78dvh] bg-card border border-border rounded-3xl shadow-2xl flex flex-col overflow-hidden"
            >
              {/* ترويسة النافذة */}
              <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-xl bg-primary/10 text-theme-primary flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <span className="font-black text-xs sm:text-sm text-foreground">
                    تاريخ استحقاق أول قسط
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDatePicker(false)}
                  aria-label="إغلاق"
                  className="w-7 h-7 rounded-xl bg-secondary hover:bg-destructive/10 text-muted-foreground hover:text-destructive flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* شريط التحكم بالسنة */}
              <div className="px-4 py-2.5 bg-secondary/40 border-b border-border flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedYear((y) => y - 1)}
                  className="px-3 py-1.5 rounded-xl bg-background border border-border hover:bg-primary/10 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span>السابقة</span>
                </button>

                <span className="font-mono font-black text-sm text-theme-primary">
                  {selectedYear}
                  {selectedMonthObj && datePickerStep === "days"
                    ? ` - ${selectedMonthObj.num}`
                    : ""}
                </span>

                <button
                  type="button"
                  onClick={() => setSelectedYear((y) => y + 1)}
                  className="px-3 py-1.5 rounded-xl bg-background border border-border hover:bg-primary/10 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                >
                  <span>التالية</span>
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* جسم اختيار الشهر أو اليوم */}
              <div className="p-4 overflow-y-auto flex-1 space-y-3">
                {datePickerStep === "days" ? (
                  <div className="space-y-2.5">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-muted-foreground">اختر اليوم:</span>
                      <button
                        type="button"
                        onClick={() => setDatePickerStep("months")}
                        className="px-2.5 py-1 rounded-lg bg-primary/10 text-theme-primary font-extrabold text-[11px] cursor-pointer"
                      >
                        تغيير الشهر ({selectedMonthObj?.name})
                      </button>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {daysInSelectedMonth.map((dayNum) => {
                        const dateString = `${selectedYear}-${
                          selectedMonthObj?.num || "01"
                        }-${dayNum}`;
                        const isSelected = formData.startDate === dateString;
                        return (
                          <button
                            key={dayNum}
                            type="button"
                            onClick={() => {
                              setFormData((prev) => ({ ...prev, startDate: dateString }));
                              setShowDatePicker(false);
                            }}
                            className={`py-2 rounded-xl text-xs font-mono font-bold cursor-pointer transition-colors ${
                              isSelected
                                ? "bg-theme-gradient text-white shadow-xs"
                                : "bg-secondary hover:bg-primary/10 text-foreground"
                            }`}
                          >
                            {dayNum}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {MONTHS_LIST.map((m) => (
                      <button
                        key={m.num}
                        type="button"
                        onClick={() => {
                          setSelectedMonthObj(m);
                          setDatePickerStep("days");
                        }}
                        className="py-2.5 px-2 rounded-xl text-xs font-extrabold bg-secondary hover:bg-primary/10 text-foreground hover:text-theme-primary transition-colors cursor-pointer"
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                )}

                {/* اختصارات سريعة أسفل النافذة */}
                <div className="pt-2 border-t border-border flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setQuickStartDate("today")}
                    className="px-2.5 py-1 rounded-lg bg-secondary hover:bg-primary/10 border border-border text-[11px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                  >
                    اليوم
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickStartDate("nextMonth")}
                    className="px-2.5 py-1 rounded-lg bg-secondary hover:bg-primary/10 border border-border text-[11px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                  >
                    بعد شهر
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickStartDate("firstOfNextMonth")}
                    className="px-2.5 py-1 rounded-lg bg-secondary hover:bg-primary/10 border border-border text-[11px] font-extrabold text-muted-foreground hover:text-theme-primary cursor-pointer"
                  >
                    بداية الشهر القادم
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default function NewInstallmentPage() {
  return (
    <Suspense
      fallback={
        <div className="h-[80vh] flex flex-col items-center justify-center gap-3 text-theme-primary">
          <Loader2 className="w-10 h-10 animate-spin" />
          <span className="text-xs font-bold text-muted-foreground animate-pulse">
            جاري تحضير نموذج العقد...
          </span>
        </div>
      }
    >
      <NewInstallmentContent />
    </Suspense>
  );
}
