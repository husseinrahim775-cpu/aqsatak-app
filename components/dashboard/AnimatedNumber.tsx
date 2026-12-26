"use client";

import React from "react";

export interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  prefix?: string;
  className?: string;
  decimals?: number;
  duration?: number;
  locale?: string;
  formatter?: (value: number) => string;
}

/**
 * عرض فوري للأرقام بدون موشن أو حلقات requestAnimationFrame
 * لضمان أقصى سرعة استجابة في جميع صفحات المنظومة.
 */
function AnimatedNumber({
  value,
  suffix = "",
  prefix = "",
  className = "",
  decimals = 0,
  locale = "en-US",
  formatter,
}: AnimatedNumberProps) {
  const safeValue = Number.isFinite(Number(value)) ? Number(value) : 0;

  const formatted = formatter
    ? formatter(safeValue)
    : decimals > 0
    ? safeValue.toLocaleString(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })
    : Math.round(safeValue).toLocaleString(locale);

  const trimmedSuffix = suffix.trim();
  const suffixWithSpacing =
    !trimmedSuffix
      ? ""
      : trimmedSuffix === "%"
      ? "%"
      : ` ${trimmedSuffix}`;

  const trimmedPrefix = prefix.trim();
  const prefixWithSpacing = trimmedPrefix ? `${trimmedPrefix} ` : "";

  return (
    <span className={className}>
      {prefixWithSpacing}
      {formatted}
      {suffixWithSpacing}
    </span>
  );
}

export default React.memo(AnimatedNumber);
