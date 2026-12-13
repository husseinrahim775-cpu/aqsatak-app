"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export default function BrandLoader() {
  const [showRestOfWordmark, setShowRestOfWordmark] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);
  const [skipInitialPop, setSkipInitialPop] = useState<boolean>(false);
  const [skipWordmarkAnim, setSkipWordmarkAnim] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const checkDarkMode = () => {
      const htmlEl = document.documentElement;
      const savedMode = localStorage.getItem("theme") || localStorage.getItem("app_mode");
      const hasDarkClass =
        htmlEl.classList.contains("dark") || document.body.classList.contains("dark");
      const systemDark =
        window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      setIsDarkMode(hasDarkClass || savedMode === "dark" || (!savedMode && systemDark));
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

    if (!existingStart || elapsed >= 2500) {
      win.__aqsatakSplashStart = now;
    } else {
      if (elapsed > 80) setSkipInitialPop(true);
      if (elapsed >= 650) {
        setSkipWordmarkAnim(true);
        setShowRestOfWordmark(true);
      }
    }

    const revealDelay = Math.max(0, 650 - (win.__aqsatakSplashStart ? now - win.__aqsatakSplashStart : 0));

    const revealTimer = setTimeout(() => {
      setShowRestOfWordmark(true);
    }, revealDelay);

    return () => {
      observer.disconnect();
      mediaQuery.removeEventListener("change", checkDarkMode);
      clearTimeout(revealTimer);
    };
  }, []);

  return (
    <div
      dir="ltr"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden select-none ${
        isDarkMode ? "bg-[#000000]" : "bg-[#FFFFFF]"
      }`}
    >
      {/* هالة إضاءة خلف الشعار */}
      <motion.div
        initial={{ opacity: skipInitialPop ? 0.22 : 0, scale: skipInitialPop ? 1.1 : 0.5 }}
        animate={{
          opacity: isDarkMode ? [0, 0.35, 0.18] : [0, 0.18, 0.1],
          scale: [0.5, 1.1, 1.25],
        }}
        transition={{ duration: 1.8, ease: "easeOut" }}
        className="absolute w-[340px] h-[340px] rounded-full bg-theme-primary blur-[120px] pointer-events-none"
      />

      <div className="relative flex flex-col items-center justify-center scale-100 sm:scale-125">
        <motion.div
          layout
          transition={{ type: "spring", stiffness: 220, damping: 24 }}
          className="flex items-center justify-center gap-1"
        >
          {/* 1. الحرف الأول (A Mark) */}
          <motion.div
            layout
            initial={skipInitialPop ? { scale: 1, opacity: 1 } : { scale: 0.55, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{
              scale: { type: "spring", stiffness: 280, damping: 20 },
              opacity: { duration: 0.45, ease: "easeOut" },
              layout: { type: "spring", stiffness: 210, damping: 24 },
            }}
            className="w-[54px] h-[54px] shrink-0 flex items-center justify-center"
          >
            <img
              src={isDarkMode ? "/logos/mark-dark.png" : "/logos/mark-light.png"}
              alt="A"
              className={`w-full h-full object-contain select-none ${
                isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
              }`}
            />
          </motion.div>

          {/* 2. بقية حروف الاسم (QSATAK) */}
          <AnimatePresence>
            {showRestOfWordmark && (
              <motion.div
                key="qs-wordmark-reveal"
                initial={skipWordmarkAnim ? { width: 172, opacity: 1 } : { width: 0, opacity: 0 }}
                animate={{ width: 172, opacity: 1 }}
                transition={{
                  width: { type: "spring", stiffness: 210, damping: 24 },
                  opacity: { duration: 0.45, delay: 0.08, ease: "easeOut" },
                }}
                className="h-[54px] overflow-hidden relative shrink-0"
              >
                <motion.img
                  initial={skipWordmarkAnim ? { x: 0 } : { x: -24 }}
                  animate={{ x: 0 }}
                  transition={{ type: "spring", stiffness: 210, damping: 24 }}
                  src={isDarkMode ? "/logos/wordmark-dark.png" : "/logos/wordmark-light.png"}
                  alt="QSATAK"
                  className={`max-w-none w-[238px] h-[238px] object-contain -ml-[57px] -mt-[92px] select-none ${
                    isDarkMode ? "mix-blend-screen" : "mix-blend-multiply"
                  }`}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* النص التعريفي أسفل الشعار */}
        <motion.p
          dir="rtl"
          initial={skipWordmarkAnim ? { opacity: 0.65, y: 0 } : { opacity: 0, y: 10 }}
          animate={{
            opacity: showRestOfWordmark ? 0.65 : 0,
            y: showRestOfWordmark ? 0 : 10,
          }}
          transition={{ delay: 0.35, duration: 0.55, ease: "easeOut" }}
          className={`mt-4 text-xs font-bold tracking-wide ${
            isDarkMode ? "text-white" : "text-black"
          }`}
        >
          نظام إدارة الأقساط والمبيعات الذكي
        </motion.p>
      </div>
    </div>
  );
}