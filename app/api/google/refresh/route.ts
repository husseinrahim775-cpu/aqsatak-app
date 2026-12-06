import { NextResponse } from "next/server";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

// ضروري جداً للرد على فحص المتصفح (Preflight Request) من localhost أو تطبيق الديسك توب
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders,
  });
}

export async function POST(request: Request) {
  try {
    const { code, refreshToken, redirectUri } = await request.json();

    // تأكد أن هذا المعرّف مطابق تماماً للمعرّف الموجود في page_5.tsx ولمفتاح GOOGLE_CLIENT_SECRET
    const CLIENT_ID =
      process.env.GOOGLE_CLIENT_ID ||
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
      "42704920630-fh1e8kni3er2bhc6ejjj2kkhcgi01nvc.apps.googleusercontent.com";

    const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";

    if (!CLIENT_SECRET) {
      return NextResponse.json(
        { error: "متغير GOOGLE_CLIENT_SECRET غير مضاف في إعدادات الخادم (.env)" },
        { status: 500, headers: corsHeaders }
      );
    }

    // 1️⃣ الحالة الأولى: تبديل authorization_code بـ Access Token و Refresh Token
    if (code) {
      const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          code: code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri || "https://aqsatak-app.vercel.app/api/google/callback",
        }),
      });

      const data = await response.json();

      if (response.ok && data.access_token) {
        return NextResponse.json(
          {
            accessToken: data.access_token,
            refreshToken: data.refresh_token || null,
          },
          { headers: corsHeaders }
        );
      } else {
        return NextResponse.json(
          {
            error: data.error_description || data.error || "فشل استبدال الرمز بالتوكن",
          },
          { status: 400, headers: corsHeaders }
        );
      }
    }

    // 2️⃣ الحالة الثانية: تجديد Access Token المنتهي باستخدام Refresh Token
    if (refreshToken) {
      const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }),
      });

      const data = await response.json();

      if (response.ok && data.access_token) {
        return NextResponse.json(
          { accessToken: data.access_token },
          { headers: corsHeaders }
        );
      } else {
        return NextResponse.json(
          {
            error: data.error_description || data.error || "فشل تجديد التوكن",
          },
          { status: 400, headers: corsHeaders }
        );
      }
    }

    return NextResponse.json(
      { error: "Missing parameters (code or refreshToken)" },
      { status: 400, headers: corsHeaders }
    );
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500, headers: corsHeaders }
    );
  }
}