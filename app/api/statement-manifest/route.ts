import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface VisualManifest {
  background_color: string;
  theme_color: string;
  icons: unknown[];
  orientation?: string;
}

const DEFAULT_VISUAL_MANIFEST: VisualManifest = {
  background_color: "#09090b",
  theme_color: "#ea580c",
  icons: [
    { src: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
  ],
};

let cachedVisualManifest: VisualManifest | null = null;

function getVisualManifest(): VisualManifest {
  if (process.env.NODE_ENV === "production" && cachedVisualManifest) {
    return cachedVisualManifest;
  }

  let visual: VisualManifest = DEFAULT_VISUAL_MANIFEST;

  try {
    const manifestPath = path.join(process.cwd(), "public", "manifest.json");
    if (fs.existsSync(manifestPath)) {
      const raw = fs.readFileSync(manifestPath, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;

      visual = {
        background_color:
          typeof parsed.background_color === "string"
            ? parsed.background_color
            : DEFAULT_VISUAL_MANIFEST.background_color,
        theme_color:
          typeof parsed.theme_color === "string"
            ? parsed.theme_color
            : DEFAULT_VISUAL_MANIFEST.theme_color,
        icons: Array.isArray(parsed.icons)
          ? parsed.icons
          : DEFAULT_VISUAL_MANIFEST.icons,
        ...(typeof parsed.orientation === "string"
          ? { orientation: parsed.orientation }
          : {}),
      };
    }
  } catch {
    // استخدام القيم الافتراضية في حال عدم وجود manifest.json أو تعذر قراءته
  }

  if (process.env.NODE_ENV === "production") {
    cachedVisualManifest = visual;
  }

  return visual;
}

function sanitizeText(value: string, maxLen: number): string {
  return value
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const rawToken = (searchParams.get("k") || "").trim();
  const token = /^[A-Za-z0-9._~-]{1,256}$/.test(rawToken) ? rawToken : "";
  const customerName = sanitizeText(searchParams.get("name") || "", 60);

  const startUrl = token
    ? `/statement?k=${encodeURIComponent(token)}`
    : "/statement";

  const visualManifest = getVisualManifest();

  const customerManifest = {
    ...visualManifest,
    id: startUrl,
    name: customerName ? `كشف حساب - ${customerName}` : "كشف حساب الأقساط",
    short_name: customerName
      ? `كشف حساب - ${customerName}`.slice(0, 30).trim()
      : "كشف حسابي",
    start_url: startUrl,
    scope: "/statement",
    display: "standalone",
    dir: "rtl",
    lang: "ar",
    shortcuts: [],
  };

  return NextResponse.json(customerManifest, {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}