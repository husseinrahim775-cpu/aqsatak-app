"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { ensureContractPublicToken, InstallmentData } from "@/services/firestore";
import {
  X,
  Download,
  MessageSquare,
  Copy,
  Check,
  QrCode,
  AlertCircle,
  RotateCw,
} from "lucide-react";

interface ContractQRModalProps {
  isOpen: boolean;
  onClose: () => void;
  installmentId: string;
  customerName: string;
  phoneNumber?: string;
  productName?: string;
  publicToken?: string;
  installments?: InstallmentData[];
}

export default function ContractQRModal({
  isOpen,
  onClose,
  installmentId,
  customerName,
  phoneNumber,
  productName,
  publicToken,
  installments = [],
}: ContractQRModalProps) {
  const [selectedInstId, setSelectedInstId] = useState<string>(installmentId);
  const [token, setToken] = useState<string>(publicToken || "");
  const [loading, setLoading] = useState<boolean>(!publicToken);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const qrWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedInstId(installmentId || installments[0]?.id || "");
  }, [installmentId, installments, isOpen]);

  const activeInstallment = installments.find((i) => i.id === selectedInstId);
  const activeProductName = activeInstallment?.productName || productName || "";

  const loadToken = useCallback(async () => {
    if (publicToken && selectedInstId === installmentId) {
      setToken(publicToken);
      setErrorMsg("");
      setLoading(false);
      return;
    }

    if (!selectedInstId) {
      setToken("");
      setErrorMsg("لم يتم تحديد العقد (معرّف العقد غير متوفر)");
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg("");

    try {
      const res: unknown = await ensureContractPublicToken(selectedInstId);
      const resolvedToken =
        typeof res === "string"
          ? res
          : (res as { token?: string; publicToken?: string })?.token ||
            (res as { token?: string; publicToken?: string })?.publicToken ||
            "";

      if (resolvedToken) {
        setToken(resolvedToken);
      } else {
        setErrorMsg("تعذر استخراج رمز الاستعلام لهذا العقد");
      }
    } catch (err) {
      console.error("Error generating QR token:", err);
      setErrorMsg("حدث خطأ أثناء الاتصال بقاعدة البيانات");
    } finally {
      setLoading(false);
    }
  }, [selectedInstId, installmentId, publicToken]);

  useEffect(() => {
    if (!isOpen) return;
    loadToken();
  }, [isOpen, loadToken]);

  if (!isOpen) return null;

  const isLocalhost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1");

  const origin =
    typeof window !== "undefined" && !isLocalhost
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "https://aqsatak.vercel.app";

  const statementUrl = token ? `${origin}/statement?k=${token}` : "";

  const handleCopy = () => {
    if (!statementUrl) return;
    navigator.clipboard.writeText(statementUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadQR = () => {
    const canvas = qrWrapperRef.current?.querySelector("canvas");
    if (!canvas) return;
    const pngUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = pngUrl;
    link.download = `QR_${customerName || "customer"}.png`;
    link.click();
  };

  const handleSendWhatsApp = () => {
    if (!statementUrl) return;
    let cleanPhone = (phoneNumber || "").replace(/[^0-9]/g, "");
    if (cleanPhone.startsWith("0")) cleanPhone = "964" + cleanPhone.slice(1);
    const msg = `مرحباً ${customerName}، يمكنك متابعة كشف حسابك وأقساطك المسددة والمتبقية لعقد (${
      activeProductName || "الأقساط"
    }) في أي وقت عبر الرابط التالي:\n${statementUrl}`;
    window.open(
      `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`,
      "_blank"
    );
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[999999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 font-sans"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
        className="bg-card border border-border rounded-3xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-center"
      >
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-theme-primary" />
            <h3 className="text-sm font-black text-foreground">
              باركود استعلام العميل
            </h3>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-black text-foreground">{customerName}</p>

          {installments.length > 1 ? (
            <select
              value={selectedInstId}
              onChange={(e) => setSelectedInstId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-secondary/50 text-xs font-bold text-foreground focus:border-primary outline-none"
            >
              {installments.map((inst, idx) => (
                <option key={inst.id || idx} value={inst.id}>
                  {inst.productName} (متبقي: {Math.round(Number(inst.totalDue) || 0).toLocaleString()} د.ع)
                </option>
              ))}
            </select>
          ) : (
            activeProductName && (
              <p className="text-xs font-bold text-muted-foreground">
                {activeProductName}
              </p>
            )
          )}
        </div>

        <div
          ref={qrWrapperRef}
          className="bg-white p-4 rounded-2xl inline-flex items-center justify-center border border-border shadow-inner mx-auto"
        >
          {loading ? (
            <div className="w-44 h-44 flex items-center justify-center text-xs font-bold text-gray-500 animate-pulse">
              جاري التوليد...
            </div>
          ) : errorMsg || !statementUrl ? (
            <div className="w-44 h-44 flex flex-col items-center justify-center gap-2 px-2 text-center">
              <AlertCircle className="w-6 h-6 text-rose-500 shrink-0" />
              <span className="text-[11px] font-bold text-rose-600 leading-snug">
                {errorMsg || "تعذر توليد الباركود"}
              </span>
              {selectedInstId && (
                <button
                  type="button"
                  onClick={loadToken}
                  className="mt-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>إعادة المحاولة</span>
                </button>
              )}
            </div>
          ) : (
            <QRCodeCanvas value={statementUrl} size={180} level="M" includeMargin />
          )}
        </div>

        <p className="text-[11px] text-muted-foreground font-medium leading-relaxed">
          عند مسح هذا الرمز بكاميرا الهاتف، يفتح للعميل كشف حسابه وموعد قسطه القادم مباشرة.
        </p>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={handleDownloadQR}
            disabled={!statementUrl}
            className="py-2.5 px-3 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-extrabold flex items-center justify-center gap-1.5 border border-border disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>حفظ الصورة</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!statementUrl}
            className="py-2.5 px-3 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-extrabold flex items-center justify-center gap-1.5 border border-border disabled:opacity-50 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>تم النسخ</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ الرابط</span>
              </>
            )}
          </button>
        </div>

        {phoneNumber && (
          <button
            type="button"
            onClick={handleSendWhatsApp}
            disabled={!statementUrl}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-md disabled:opacity-50 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            <span>إرسال الرابط للعميل عبر واتساب</span>
          </button>
        )}
      </div>
    </div>
  );
}