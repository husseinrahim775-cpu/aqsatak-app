import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("k") || "";
  const customerName = searchParams.get("name") || "";

  const startUrl = token
    ? `/statement?k=${encodeURIComponent(token)}`
    : "/statement";

  let baseManifest: Record<string, unknown> = {
    background_color: "#09090b",
    theme_color: "#ea580c",
    icons: [
      { src: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
  };

  try {
    const manifestPath = path.join(process.cwd(), "public", "manifest.json");
    if (fs.existsSync(manifestPath)) {
      const raw = fs.readFileSync(manifestPath, "utf-8");
      baseManifest = JSON.parse(raw);
    }
  } catch {
    // استخدام القيم الافتراضية في حال عدم وجود manifest.json
  }

  const customerManifest = {
    ...baseManifest,
    id: startUrl,
    name: customerName ? `كشف حساب - ${customerName}` : "كشف حساب الأقساط",
    short_name: customerName ? `كشف حساب - ${customerName}` : "كشف حسابي",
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
      "Cache-Control": "no-store",
    },
  });
}