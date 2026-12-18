import type { NextConfig } from "next";

const isExportBuild = process.env.BUILD_TARGET === "EXPORT";
const isProduction = process.env.NODE_ENV === "production";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=()",
  },
  // allow-popups مهم حتى لا ينكسر تواصل نافذة ربط Google Drive OAuth (window.opener)
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(isProduction
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  // يفعّل التصدير الأستاتيكي فقط عند البناء المحلي للأندرويد أو الحاسوب
  ...(isExportBuild ? { output: "export" } : {}),
  trailingSlash: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  typescript: {
    // شغّل npx tsc --noEmit، وبعد ما تصلّح أي أخطاء غيّرها إلى false أو احذف قسم typescript
    ignoreBuildErrors: true,
  },
  ...(!isExportBuild
    ? {
        async headers() {
          return [
            {
              source: "/:path*",
              headers: securityHeaders,
            },
            {
              // تشديد الحماية ومنع الأرشفة وتسريب التوكن في صفحة كشف حساب الزبون
              source: "/statement/:path*",
              headers: [
                { key: "Referrer-Policy", value: "no-referrer" },
                { key: "X-Robots-Tag", value: "noindex, nofollow" },
                { key: "Cache-Control", value: "private, no-store, max-age=0" },
              ],
            },
            {
              source: "/api/statement-manifest/:path*",
              headers: [
                { key: "Referrer-Policy", value: "no-referrer" },
                { key: "X-Robots-Tag", value: "noindex, nofollow" },
              ],
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;