"use client";

import { useState, useEffect, useMemo } from "react";
import { 
  Package, 
  Plus, 
  User, 
  ExternalLink, 
  X, 
  Pencil, 
  Trash2, 
  Sparkles, 
  Layers, 
  BookOpen,
  Sun,
  CalendarRange,
  CalendarDays,
  Check
} from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "../../components/AuthProvider";
import { 
  getSoldInventory, 
  getAvailableInventory, 
  addInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  addTreasuryTransaction,
  InventoryItem 
} from "../../services/firestore";
import { toast } from "sonner";
import { useTheme } from "next-themes";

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

export default function InventoryPage() {
  const { user } = useAuth();
  const { theme } = useTheme();

  const [activeTab, setActiveTab] = useState<"available" | "sold">("available");
  const [items, setItems] = useState<(InventoryItem & { bookPeriod?: string; bookPeriods?: string[] })[]>([]);
  const [loading, setLoading] = useState(true);

  // 📖 حالات نظام فصل الدفاتر بالمخزن (مطابق للداشبورد)
  const [isBookMode, setIsBookMode] = useState(false);
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>(["monthly", "weekly", "daily"]);

  const togglePeriodFilter = (period: string) => {
    if (selectedPeriods.includes(period)) {
      if (selectedPeriods.length === 1) return;
      setSelectedPeriods(selectedPeriods.filter((p) => p !== period));
    } else {
      setSelectedPeriods([...selectedPeriods, period]);
    }
  };

  // حالة نافذة الإضافة والتعديل
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  const [formData, setFormData] = useState({
    title: "",
    category: "هواتف",
    costPrice: "" as number | "", // سعر الشراء (التكلفة)
    price: "" as number | "",     // سعر البيع
    chassisNumber: "",
    color: "",
    modelYear: "",
    bookPeriods: ["general"] as string[], // "general" أو ["daily", "weekly", "monthly"]
  });

  const toggleFormBookPeriod = (period: string) => {
    if (period === "general") {
      setFormData((prev) => ({ ...prev, bookPeriods: ["general"] }));
      return;
    }

    setFormData((prev) => {
      let filtered = prev.bookPeriods.filter((p) => p !== "general");
      if (filtered.includes(period)) {
        filtered = filtered.filter((p) => p !== period);
      } else {
        filtered.push(period);
      }
      return {
        ...prev,
        bookPeriods: filtered.length === 0 ? ["general"] : filtered,
      };
    });
  };

  // ➕ إضافة أصفار أو مبالغ سريعة للمدخلات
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

  // جلب ownerUid الخاص بالحساب المسجل
  const getOwnerUid = () => {
    const activeSession = sessionStorage.getItem("active_session");
    if (activeSession) {
      try {
        const parsed = JSON.parse(activeSession);
        if (parsed.ownerUid) return parsed.ownerUid;
      } catch (e) {}
    }
    return user?.uid || null;
  };

  // تحميل البيانات
  const loadData = async () => {
    setLoading(true);
    try {
      const data = activeTab === "available" ? await getAvailableInventory() : await getSoldInventory();
      setItems(data || []);
    } catch (err) {
      console.error("خطأ في جلب بيانات المخزن:", err);
      toast.error("حدث خطأ أثناء تحميل بيانات المخزن.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTab]);

  // فلترة المواد حسب نظام فصل الدفاتر
  const filteredItems = useMemo(() => {
    if (!isBookMode) return items;

    return items.filter((item) => {
      const itemPeriods = item.bookPeriods && item.bookPeriods.length > 0 
        ? item.bookPeriods 
        : item.bookPeriod ? [item.bookPeriod] : ["general"];

      if (itemPeriods.includes("general")) return true;
      return itemPeriods.some((p) => selectedPeriods.includes(p));
    });
  }, [items, isBookMode, selectedPeriods]);

  // فتح نافذة التعديل مع تعبئة البيانات القديمة
  const handleOpenEdit = (item: InventoryItem & { bookPeriod?: string; bookPeriods?: string[] }) => {
    setEditingItem(item);
    setFormData({
      title: item.title || "",
      category: item.category || "هواتف",
      costPrice: item.costPrice ? Number(item.costPrice) : "",
      price: item.price ? Number(item.price) : "",
      chassisNumber: item.specs?.chassisNumber || "",
      color: item.specs?.color || "",
      modelYear: item.specs?.modelYear || "",
      bookPeriods: item.bookPeriods && item.bookPeriods.length > 0 
        ? item.bookPeriods 
        : item.bookPeriod ? [item.bookPeriod] : ["general"],
    });
    setIsAddOpen(true);
  };

  // إغلاق النافذة وتنظيف النموذج
  const handleCloseModal = () => {
    setIsAddOpen(false);
    setEditingItem(null);
    setFormData({ 
      title: "", 
      category: "هواتف", 
      costPrice: "", 
      price: "", 
      chassisNumber: "", 
      color: "", 
      modelYear: "", 
      bookPeriods: ["general"] 
    });
  };

  // دالة الحفظ مع الربط التلقائي بالخزينة حسب الدفتر
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title || !formData.price) {
      toast.error("يرجى إدخال اسم المنتج وسعر البيع على الأقل");
      return;
    }

    try {
      const costPriceNum = formData.costPrice ? Number(formData.costPrice) : 0;
      const priceNum = Number(formData.price);

      const payload = {
        title: formData.title,
        category: formData.category,
        costPrice: costPriceNum,
        price: priceNum,
        specs: {
          chassisNumber: formData.chassisNumber,
          color: formData.color,
          modelYear: formData.modelYear,
        },
        bookPeriods: formData.bookPeriods,
        bookPeriod: formData.bookPeriods[0] || "general",
      };

      if (editingItem && editingItem.id) {
        await updateInventoryItem(editingItem.id, payload as any);
        toast.success("تم تعديل بيانات المنتج بنجاح!");
      } else {
        await addInventoryItem({
          ...payload,
          status: "available",
        } as any);

        // ربط تلقائي بالخزينة: تسجيل حركة شراء بضاعة ومخزن مع الدفتر المحدد
        if (costPriceNum > 0) {
          const ownerUid = getOwnerUid();
          if (ownerUid) {
            await addTreasuryTransaction({
              userId: ownerUid,
              type: "outflow",
              category: "inventory_purchase",
              amount: costPriceNum,
              description: `شراء بضاعة ومخزن: ${formData.title} ${formData.chassisNumber ? `(سيريال: ${formData.chassisNumber})` : ""}`,
              date: new Date().toISOString(),
              bookPeriods: formData.bookPeriods,
              bookPeriod: formData.bookPeriods[0] || "general",
            } as any);
          }
        }
        toast.success("تمت إضافة المنتج للمخزن وتسجيل العملية بالخزينة بنجاح!");
      }

      handleCloseModal();
      loadData();
    } catch (error) {
      console.error("خطأ في حفظ المنتج والربط بالخزينة:", error);
      toast.error("حدث خطأ أثناء حفظ التغيرات.");
    }
  };

  // دالة الحذف المباشرة
  const handleDeleteItem = async (item: InventoryItem) => {
    if (!item.id) return;
    if (!window.confirm(`هل أنت متأكد من حذف المنتج (${item.title}) من المخزن؟`)) return;
    
    try {
      await deleteInventoryItem(item.id);
      toast.success(`تم حذف المنتج (${item.title}) بنجاح من المخزن.`);
      loadData();
    } catch (error) {
      console.error("خطأ في حذف المنتج:", error);
      toast.error("حدث خطأ أثناء محاولة حذف المنتج.");
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="space-y-5 md:space-y-6 pb-12 max-w-7xl mx-auto font-sans dir-rtl text-right"
    >
      {/* 1. ترويسة الصفحة المنسقة مع ثيم النظام */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card/85 backdrop-blur-xl p-4 md:p-5 rounded-3xl border border-border shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shadow-sm shrink-0">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-black text-foreground tracking-tight">إدارة المخزن المالي والمنتجات</h1>
            <p className="text-xs text-muted-foreground mt-0.5 font-bold">عرض السلع المتوفرة، حركات البيع، والربط بالخزينة.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {/* زر نظام فصل الدفاتر مطابق لتصميم الداشبورد */}
          <button
            type="button"
            onClick={() => {
              setIsBookMode(!isBookMode);
              if (isBookMode) setSelectedPeriods(["monthly", "weekly", "daily"]);
            }}
            className={`flex-1 sm:flex-none px-4 py-2.5 rounded-2xl text-xs md:text-sm font-black transition-all flex items-center justify-center gap-2 border cursor-pointer ${
              isBookMode
                ? "bg-primary/10 text-primary border-primary/30 shadow-xs hover:bg-primary/15"
                : "bg-secondary/80 hover:bg-secondary text-foreground border-border"
            }`}
          >
            <Layers className="w-4 h-4 text-primary" />
            <span>{isBookMode ? "إلغاء نظام الفصل" : "نظام فصل الدفاتر"}</span>
            <span
              className={`w-2 h-2 rounded-full transition-colors ${
                isBookMode ? "bg-primary animate-pulse" : "bg-muted-foreground/35"
              }`}
            />
          </button>

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              setEditingItem(null);
              setFormData({ 
                title: "", 
                category: "هواتف", 
                costPrice: "", 
                price: "", 
                chassisNumber: "", 
                color: "", 
                modelYear: "", 
                bookPeriods: ["general"] 
              });
              setIsAddOpen(true);
            }}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 bg-theme-gradient text-white px-5 py-2.5 rounded-2xl font-bold text-xs md:text-sm shadow-md shadow-primary/20 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة منتج جديد</span>
          </motion.button>

          <div className="flex items-center gap-1 bg-secondary/50 backdrop-blur-md p-1.5 rounded-2xl border border-border/80">
            <button
              onClick={() => setActiveTab("available")}
              className={`px-4 py-1.5 text-xs md:text-sm font-black rounded-xl transition-all cursor-pointer ${
                activeTab === "available"
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              المتوفر
            </button>
            <button
              onClick={() => setActiveTab("sold")}
              className={`px-4 py-1.5 text-xs md:text-sm font-black rounded-xl transition-all cursor-pointer ${
                activeTab === "sold"
                  ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              المباع
            </button>
          </div>
        </div>
      </div>

      {/* شريط خيارات التصفية بالتحديد المتعدد (مطابق للداشبورد) */}
      <AnimatePresence>
        {isBookMode && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -8 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden"
          >
            <div className="bg-card/90 backdrop-blur-xl border border-border/90 p-3.5 md:px-5 rounded-3xl shadow-sm print:hidden flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs font-black text-muted-foreground">
                <span className="w-7 h-7 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5" />
                </span>
                <span>عرض منتجات الدفاتر المحددة (تحديد متعدد):</span>
              </div>

              <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap bg-secondary/50 p-1.5 rounded-2xl border border-border/60">
                {[
                  { id: "daily", label: "الدفتر اليومي", icon: Sun },
                  { id: "weekly", label: "الدفتر الأسبوعي", icon: CalendarRange },
                  { id: "monthly", label: "الدفتر الشهري", icon: CalendarDays },
                ].map((periodItem) => {
                  const Icon = periodItem.icon;
                  const isSelected = selectedPeriods.includes(periodItem.id);

                  return (
                    <button
                      key={periodItem.id}
                      type="button"
                      onClick={() => togglePeriodFilter(periodItem.id)}
                      className={`flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-black transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                        isSelected
                          ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                          : "bg-transparent text-muted-foreground hover:text-foreground hover:bg-card/80"
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${isSelected ? "text-white" : "text-primary"}`} />
                      <span>{periodItem.label}</span>
                      <span
                        className={`w-4 h-4 rounded-md flex items-center justify-center transition-all ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "border border-border bg-background/70 text-transparent"
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. شبكة كروت المنتجات */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
        {loading ? (
          <div className="col-span-full bg-card/40 backdrop-blur-md p-12 text-center text-muted-foreground text-sm font-black rounded-3xl border border-dashed border-border animate-pulse">
            جاري تحميل بضائع المخزن...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="col-span-full bg-card/40 backdrop-blur-md p-12 text-center text-muted-foreground text-sm font-black rounded-3xl border border-dashed border-border">
            {activeTab === "available" ? "لا توجد منتجات متوفرة حالياً في المخزن." : "لم يتم بيع أي منتجات بعد."}
          </div>
        ) : (
          filteredItems.map((item, index) => {
            const itemPeriods = (item as any).bookPeriods && (item as any).bookPeriods.length > 0 
              ? (item as any).bookPeriods 
              : (item as any).bookPeriod ? [(item as any).bookPeriod] : ["general"];

            const hasSpecs = Boolean(item.specs?.chassisNumber || item.specs?.color || item.specs?.modelYear);

            return (
              <motion.div 
                key={item.id || index} 
                whileHover={{ y: -4 }}
                className="bg-card/90 backdrop-blur-md p-5 rounded-3xl border border-border/80 space-y-4 flex flex-col justify-between shadow-sm hover:border-primary/40 hover:shadow-md hover:shadow-primary/5 transition-all relative group"
              >
                <div className="space-y-3.5">
                  {/* ترويسة البطاقة: التصنيف + الدفاتر + أزرار التعديل والحذف المطابقة للعملاء */}
                  <div className="flex justify-between items-start gap-2 border-b border-border/60 pb-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-black px-3 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20">
                        {item.category}
                      </span>

                      {/* شارات الدفاتر المحددة بهوية النظام */}
                      {!itemPeriods.includes("general") && itemPeriods.map((p: string) => (
                        <span
                          key={p}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-extrabold bg-secondary/80 text-foreground border border-border/80"
                        >
                          {p === "daily" ? (
                            <>
                              <Sun className="w-3 h-3 text-primary" />
                              <span>يومي</span>
                            </>
                          ) : p === "weekly" ? (
                            <>
                              <CalendarRange className="w-3 h-3 text-primary" />
                              <span>أسبوعي</span>
                            </>
                          ) : (
                            <>
                              <CalendarDays className="w-3 h-3 text-primary" />
                              <span>شهري</span>
                            </>
                          )}
                        </span>
                      ))}
                    </div>

                    {/* نفس أزرار التعديل والحذف في صفحة العملاء */}
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        title="تعديل بيانات المنتج"
                        className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-primary/10 text-muted-foreground hover:text-primary border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item)}
                        title="حذف المنتج من المخزن"
                        className="w-8 h-8 rounded-xl bg-secondary/70 hover:bg-rose-500/10 text-muted-foreground hover:text-rose-600 border border-border/50 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* اسم المنتج */}
                  <h3 className="font-black text-foreground text-base md:text-lg leading-snug group-hover:text-primary transition-colors">
                    {item.title}
                  </h3>

                  {/* شريط السعر والتكلفة */}
                  <div className="flex items-center justify-between gap-2 bg-gradient-to-l from-primary/[0.08] via-secondary/40 to-transparent p-3 rounded-2xl border border-border/60">
                    <div>
                      <span className="text-[11px] font-bold text-muted-foreground block">سعر البيع</span>
                      <span className="text-base md:text-lg font-black text-primary font-mono dir-ltr inline-block">
                        {Number(item.price).toLocaleString("en-US")} د.ع
                      </span>
                    </div>

                    {item.costPrice ? (
                      <div className="text-left">
                        <span className="text-[11px] font-bold text-muted-foreground block">سعر التكلفة</span>
                        <span className="text-xs md:text-sm font-black text-amber-600 dark:text-amber-400 font-mono dir-ltr inline-block">
                          {Number(item.costPrice).toLocaleString("en-US")} د.ع
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {/* مواصفات المنتج */}
                  {hasSpecs && (
                    <div className="space-y-2 text-xs md:text-sm text-muted-foreground bg-secondary/40 p-3.5 rounded-2xl border border-border/50">
                      {item.specs?.chassisNumber && (
                        <div className="flex justify-between items-center">
                          <span className="font-bold">السيريال / الشاصي:</span>
                          <span className="font-mono font-black text-primary">{item.specs.chassisNumber}</span>
                        </div>
                      )}
                      {item.specs?.color && (
                        <div className="flex justify-between items-center">
                          <span className="font-bold">اللون:</span>
                          <span className="font-black text-foreground">{item.specs.color}</span>
                        </div>
                      )}
                      {item.specs?.modelYear && (
                        <div className="flex justify-between items-center">
                          <span className="font-bold">الموديل / السنة:</span>
                          <span className="font-black text-foreground">{item.specs.modelYear}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {item.status === "sold" && item.soldToClientId && (
                  <div className="pt-3 border-t border-border/60 flex justify-between items-center text-xs md:text-sm">
                    <div className="flex items-center gap-1.5 text-muted-foreground font-bold">
                      <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <User className="w-3.5 h-3.5" />
                      </span>
                      <span>المشتري: <strong className="text-foreground font-black">{item.soldToClientName}</strong></span>
                    </div>

                    <Link
                      href={`/customers?id=${item.soldToClientId}`}
                      className="flex items-center gap-1 text-primary hover:underline font-black transition-all"
                    >
                      <span>سجل العميل</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                )}
              </motion.div>
            );
          })
        )}
      </div>

      {/* 3. نافذة الإضافة والتعديل Modal */}
      <AnimatePresence>
        {isAddOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-3 md:p-4"
          >
            <motion.div 
              initial={{ scale: 0.95, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 10 }}
              className="bg-card border border-border/80 rounded-3xl w-full max-w-lg p-5 md:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex justify-between items-center border-b border-border/70 pb-3.5">
                <h3 className="text-base md:text-lg font-black text-foreground flex items-center gap-2.5">
                  <span className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                    {editingItem ? <Pencil className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                  </span>
                  <span>{editingItem ? "تعديل بيانات المنتج" : "إضافة مادة جديدة للمخزن"}</span>
                </h3>
                <button onClick={handleCloseModal} className="p-1.5 hover:bg-secondary rounded-xl text-muted-foreground cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveItem} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-muted-foreground block mb-1.5">اسم المادة / المنتج *</label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: ايفون 16 برو ماكس أو دراجة ياماها"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-xs md:text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-muted-foreground block mb-1.5">القسم / التصنيف</label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-xs md:text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary cursor-pointer transition-all"
                  >
                    <option value="هواتف">هواتف / أجهزة ذكية</option>
                    <option value="دراجات">دراجات وهواتف نارية</option>
                    <option value="سيارات">سيارات آليات</option>
                    <option value="كهربائيات">كهربائيات وأجهزة منزلية</option>
                    <option value="أخرى">أخرى</option>
                  </select>
                </div>

                {/* تحديد الدفتر المخصص للمادة (تحديد متعدد مطابق للداشبورد) */}
                <div className="space-y-2">
                  <label className="text-xs font-black text-muted-foreground flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <BookOpen className="w-3.5 h-3.5" />
                    </span>
                    <span>تخصيص لدفتر أو عدة دفاتر (تحديد متعدد):</span>
                  </label>

                  <div className="grid grid-cols-2 gap-1.5 bg-secondary/50 p-1.5 rounded-2xl border border-border/60">
                    {[
                      { id: "general", label: "عامة (لكافة الدفاتر)", icon: Layers },
                      { id: "daily", label: "الدفتر اليومي", icon: Sun },
                      { id: "weekly", label: "الدفتر الأسبوعي", icon: CalendarRange },
                      { id: "monthly", label: "الدفتر الشهري", icon: CalendarDays },
                    ].map((periodItem) => {
                      const Icon = periodItem.icon;
                      const isSelected =
                        periodItem.id === "general"
                          ? formData.bookPeriods.includes("general")
                          : formData.bookPeriods.includes(periodItem.id) && !formData.bookPeriods.includes("general");

                      return (
                        <button
                          key={periodItem.id}
                          type="button"
                          onClick={() => toggleFormBookPeriod(periodItem.id)}
                          className={`px-3 py-2.5 rounded-xl text-xs font-black transition-all duration-200 flex items-center justify-between gap-2 cursor-pointer ${
                            isSelected
                              ? "bg-theme-gradient text-white shadow-sm shadow-primary/20"
                              : "bg-transparent text-muted-foreground hover:text-foreground hover:bg-card/80"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Icon className={`w-3.5 h-3.5 shrink-0 ${isSelected ? "text-white" : "text-primary"}`} />
                            <span className="truncate">{periodItem.label}</span>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 transition-all ${
                              isSelected
                                ? "bg-white/20 text-white"
                                : "border border-border bg-background/70 text-transparent"
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* سعر الشراء / التكلفة */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-bold text-muted-foreground block">سعر التكلفة / الشراء (د.ع)</label>
                      {formData.costPrice !== "" && (
                        <span className="text-[10px] font-black text-amber-600 dark:text-amber-400">
                          {formatArabicCurrency(formData.costPrice)}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="0"
                      value={formatInputDisplay(formData.costPrice)}
                      onChange={(e) => setFormData({ ...formData, costPrice: parseFormattedNumber(e.target.value) })}
                      className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-sm md:text-base font-black text-amber-600 dark:text-amber-400 dir-ltr text-right focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-mono transition-all"
                    />
                    <div className="flex gap-1.5 pt-0.5 dir-ltr justify-end">
                      <button 
                        type="button" 
                        onClick={() => addAmount(formData.costPrice, (v) => setFormData((prev) => ({ ...prev, costPrice: v })), 1000, true)}
                        className="px-2.5 py-1 bg-secondary/80 hover:bg-primary/15 border border-border/80 rounded-xl text-[10px] font-extrabold text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +000 (ألف)
                      </button>
                      <button 
                        type="button" 
                        onClick={() => addAmount(formData.costPrice, (v) => setFormData((prev) => ({ ...prev, costPrice: v })), 1000000, true)}
                        className="px-2.5 py-1 bg-secondary/80 hover:bg-primary/15 border border-border/80 rounded-xl text-[10px] font-extrabold text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +000000 (مليون)
                      </button>
                    </div>
                  </div>

                  {/* سعر البيع المطلوب */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-bold text-muted-foreground block">سعر البيع المطلوب (د.ع) *</label>
                      {formData.price !== "" && (
                        <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400">
                          {formatArabicCurrency(formData.price)}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="0"
                      value={formatInputDisplay(formData.price)}
                      onChange={(e) => setFormData({ ...formData, price: parseFormattedNumber(e.target.value) })}
                      className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-sm md:text-base font-black text-emerald-600 dark:text-emerald-400 dir-ltr text-right focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-mono transition-all"
                    />
                    <div className="flex gap-1.5 pt-0.5 dir-ltr justify-end">
                      <button 
                        type="button" 
                        onClick={() => addAmount(formData.price, (v) => setFormData((prev) => ({ ...prev, price: v })), 1000, true)}
                        className="px-2.5 py-1 bg-secondary/80 hover:bg-primary/15 border border-border/80 rounded-xl text-[10px] font-extrabold text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +000 (ألف)
                      </button>
                      <button 
                        type="button" 
                        onClick={() => addAmount(formData.price, (v) => setFormData((prev) => ({ ...prev, price: v })), 1000000, true)}
                        className="px-2.5 py-1 bg-secondary/80 hover:bg-primary/15 border border-border/80 rounded-xl text-[10px] font-extrabold text-muted-foreground hover:text-primary transition-all cursor-pointer"
                      >
                        +000000 (مليون)
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-muted-foreground block mb-1.5">رقم الشاصي / السيريال (اختياري)</label>
                  <input
                    type="text"
                    placeholder="رقم الشاصي أو Serial Number"
                    value={formData.chassisNumber}
                    onChange={(e) => setFormData({ ...formData, chassisNumber: e.target.value })}
                    className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-xs md:text-sm font-bold text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-muted-foreground block mb-1.5">اللون</label>
                    <input
                      type="text"
                      placeholder="أسود، أبيض..."
                      value={formData.color}
                      onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                      className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-xs md:text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-muted-foreground block mb-1.5">الموديل / السنة</label>
                    <input
                      type="text"
                      placeholder="2026"
                      value={formData.modelYear}
                      onChange={(e) => setFormData({ ...formData, modelYear: e.target.value })}
                      className="w-full bg-background border border-border/80 rounded-2xl px-4 py-3 text-xs md:text-sm font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                    />
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="flex-1 bg-secondary/80 hover:bg-secondary text-foreground py-3 rounded-2xl font-bold text-xs md:text-sm border border-border/80 transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="flex-1 bg-theme-gradient text-white py-3 rounded-2xl font-bold text-xs md:text-sm shadow-md shadow-primary/20 hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    {editingItem ? "حفظ التعديلات" : "حفظ المنتج بالنظام"}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}