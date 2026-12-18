import { NextRequest, NextResponse } from "next/server";
import { initializeApp, getApps, getApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_ORIGINS = new Set([
  "https://aqsatak-app.vercel.app",
  "https://aqsatak.vercel.app",
  "http://127.0.0.1:39200",
  "capacitor://localhost",
  "https://localhost",
  ...(process.env.NODE_ENV !== "production"
    ? ["http://localhost:3000", "http://127.0.0.1:3000"]
    : []),
]);

const ALLOWED_REDIRECT_URIS = new Set([
  "https://aqsatak-app.vercel.app/settings",
  "https://aqsatak-app.vercel.app/settings/",
  "https://aqsatak.vercel.app/settings",
  "https://aqsatak.vercel.app/settings/",
  "http://127.0.0.1:39200/settings",
  "http://127.0.0.1:39200/settings/",
  ...(process.env.NODE_ENV !== "production"
    ? ["http://localhost:3000/settings", "http://localhost:3000/settings/"]
    : []),
]);
const BLOCKED_STATUSES = new Set([
  "pending",
  "suspended",
  "disabled",
  "rejected",
  "blocked",
  "banned",
  "",
]);

const GOOGLE_CLIENT_ID =
  process.env.GOOGLE_CLIENT_ID ||
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
  "42704920630-fh1e8kni3er2bhc6ejjj2kkhcgi01nvc.apps.googleusercontent.com";

const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";

function getAdminApp() {
  if (getApps().length > 0) return getApp();

  // يدعم إما متغير JSON كامل أو المتغيرات الثلاثة المنفصلة في Vercel / .env.local
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (rawServiceAccount) {
    const parsed = JSON.parse(rawServiceAccount);
    if (typeof parsed.private_key === "string") {
      parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
    }
    return initializeApp({ credential: cert(parsed) });
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Missing Firebase Admin credentials");
  }

  return initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  });
}

function getCorsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return { Vary: "Origin" };
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function isDisallowedOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return Boolean(origin && !ALLOWED_ORIGINS.has(origin));
}

export async function OPTIONS(request: NextRequest) {
  if (isDisallowedOrigin(request)) {
    return new NextResponse(null, { status: 403, headers: { Vary: "Origin" } });
  }
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

async function fetchGoogleDriveEmail(accessToken: string): Promise<string | null> {
  try {
    // يعمل مع صلاحية drive.file بدون الحاجة لإضافة scope البريد الإلكتروني
    const res = await fetch(
      "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.user?.emailAddress === "string"
      ? data.user.emailAddress
      : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  if (isDisallowedOrigin(request)) {
    return NextResponse.json(
      { error: "مصدر الطلب غير مسموح به." },
      { status: 403, headers: { Vary: "Origin" } }
    );
  }

  const corsHeaders = getCorsHeaders(request);

  if (!GOOGLE_CLIENT_SECRET) {
    return NextResponse.json(
      { error: "إعدادات ربط Google غير مكتملة على الخادم." },
      { status: 500, headers: corsHeaders }
    );
  }

  // 1) التحقق الإلزامي من هوية المستخدم عبر Firebase ID Token
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!idToken) {
    return NextResponse.json(
      { error: "يرجى تسجيل الدخول أولاً." },
      { status: 401, headers: corsHeaders }
    );
  }

  let adminApp;
  let uid: string;
  try {
    adminApp = getAdminApp();
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    uid = decoded.uid;
  } catch {
    return NextResponse.json(
      { error: "جلسة الدخول غير صالحة أو منتهية." },
      { status: 401, headers: corsHeaders }
    );
  }

  const db = getFirestore(adminApp);
  const userRef = db.collection("users").doc(uid);
  const intRef = db.collection("private_integrations").doc(uid);

  try {
    // منع غير المسجلين أو الموظفين أو الحسابات الموقوفة/المنتهي اشتراكها
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { error: "حساب الشركة غير مكتمل أو غير مسجل." },
        { status: 403, headers: corsHeaders }
      );
    }

    const userData = userSnap.data() || {};
    if (userData.role === "employee") {
      return NextResponse.json(
        { error: "هذه العملية متاحة لحساب المالك فقط." },
        { status: 403, headers: corsHeaders }
      );
    }

    const status = String(userData.status || "").trim().toLowerCase();
    const sub = userData.subscription;
    if (
      BLOCKED_STATUSES.has(status) ||
      (sub && typeof sub === "object" && sub.isActive === false)
    ) {
      return NextResponse.json(
        { error: "حساب الشركة غير مفعل أو الاشتراك متوقف." },
        { status: 403, headers: corsHeaders }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "بيانات الطلب غير صالحة." },
        { status: 400, headers: corsHeaders }
      );
    }

    const { action, code, redirectUri } = body as {
      action?: string;
      code?: unknown;
      redirectUri?: unknown;
    };

    // 2) ربط الحساب وتبديل رمز Google (لا يُرجع refreshToken للمتصفح إطلاقاً)
    if (action === "connect") {
      if (typeof code !== "string" || !code.trim() || code.length > 2048) {
        return NextResponse.json(
          { error: "رمز الربط غير صالح." },
          { status: 400, headers: corsHeaders }
        );
      }

      if (typeof redirectUri !== "string" || !ALLOWED_REDIRECT_URIS.has(redirectUri)) {
        return NextResponse.json(
          { error: "رابط إعادة التوجيه غير مسموح به." },
          { status: 400, headers: corsHeaders }
        );
      }

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          code: code.trim(),
          grant_type: "authorization_code",
          redirect_uri: redirectUri,
        }),
      });

      const data = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !data.access_token) {
        return NextResponse.json(
          { error: data.error_description || data.error || "فشل ربط حساب Google Drive." },
          { status: 400, headers: corsHeaders }
        );
      }

      let refreshTokenToStore: string | null =
        typeof data.refresh_token === "string" && data.refresh_token
          ? data.refresh_token
          : null;

      if (!refreshTokenToStore) {
        const existingInt = await intRef.get();
        refreshTokenToStore = existingInt.data()?.gdriveRefreshToken || null;
      }

      if (!refreshTokenToStore) {
        return NextResponse.json(
          {
            error:
              "لم يمنح Google رمز تجديد دائم. قم بإزالة التطبيق من صلاحيات حساب Google ثم أعد المحاولة.",
          },
          { status: 400, headers: corsHeaders }
        );
      }

      const email = await fetchGoogleDriveEmail(data.access_token);

      await Promise.all([
        intRef.set(
          {
            gdriveRefreshToken: refreshTokenToStore,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
        userRef.set(
          {
            gdriveConnected: true,
            ...(email ? { gdriveEmail: email } : {}),
            // حذف أي توكنات قديمة مكشوفة كانت محفوظة في مستند المستخدم
            gdriveRefreshToken: FieldValue.delete(),
            gdriveAccessToken: FieldValue.delete(),
          },
          { merge: true }
        ),
      ]);

      return NextResponse.json(
        {
          accessToken: data.access_token,
          expiresIn: typeof data.expires_in === "number" ? data.expires_in : 3600,
          email: email || userData.gdriveEmail || null,
        },
        { headers: corsHeaders }
      );
    }

    // 3) تجديد Access Token باستخدام Refresh Token المخزّن على الخادم فقط
    if (action === "refresh") {
      const intSnap = await intRef.get();
      const storedRefreshToken = intSnap.exists
        ? intSnap.data()?.gdriveRefreshToken
        : null;

      if (typeof storedRefreshToken !== "string" || !storedRefreshToken) {
        return NextResponse.json(
          {
            code: "TOKEN_REVOKED",
            error: "حساب Google Drive غير مربوط أو يحتاج إعادة ربط.",
          },
          { status: 401, headers: corsHeaders }
        );
      }

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          refresh_token: storedRefreshToken,
          grant_type: "refresh_token",
        }),
      });

      const data = await tokenRes.json().catch(() => ({}));

      if (!tokenRes.ok || !data.access_token) {
        if (data.error === "invalid_grant") {
          await Promise.all([
            intRef.delete().catch(() => {}),
            userRef.set(
              {
                gdriveConnected: false,
                gdriveEmail: null,
                gdriveRefreshToken: FieldValue.delete(),
                gdriveAccessToken: FieldValue.delete(),
              },
              { merge: true }
            ),
          ]);

          return NextResponse.json(
            {
              code: "TOKEN_REVOKED",
              error: "انتهت صلاحية الربط، يرجى إعادة ربط Google Drive.",
            },
            { status: 401, headers: corsHeaders }
          );
        }

        return NextResponse.json(
          { error: "تعذر تجديد صلاحية Google Drive مؤقتاً." },
          { status: 502, headers: corsHeaders }
        );
      }

      if (typeof data.refresh_token === "string" && data.refresh_token) {
        await intRef.set(
          {
            gdriveRefreshToken: data.refresh_token,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      return NextResponse.json(
        {
          accessToken: data.access_token,
          expiresIn: typeof data.expires_in === "number" ? data.expires_in : 3600,
        },
        { headers: corsHeaders }
      );
    }

    // 4) فصل الربط وإلغاء التوكن من Google ومسحه من السيرفر
    if (action === "disconnect") {
      const intSnap = await intRef.get();
      const tokensToRevoke = new Set<string>();
      if (intSnap.exists && typeof intSnap.data()?.gdriveRefreshToken === "string") {
        tokensToRevoke.add(intSnap.data()!.gdriveRefreshToken);
      }
      if (userSnap.exists && typeof userSnap.data()?.gdriveRefreshToken === "string") {
        tokensToRevoke.add(userSnap.data()!.gdriveRefreshToken);
      }

      for (const token of tokensToRevoke) {
        await fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token }),
        }).catch(() => {});
      }

      await Promise.all([
        intRef.delete().catch(() => {}),
        userRef.set(
          {
            gdriveConnected: false,
            gdriveEmail: null,
            gdriveRefreshToken: FieldValue.delete(),
            gdriveAccessToken: FieldValue.delete(),
          },
          { merge: true }
        ),
      ]);

      return NextResponse.json({ ok: true }, { headers: corsHeaders });
    }

    return NextResponse.json(
      { error: "نوع العملية (action) غير مدعوم." },
      { status: 400, headers: corsHeaders }
    );
  } catch (err) {
    console.error("Google Drive API error:", err);
    return NextResponse.json(
      { error: "حدث خطأ داخلي في الخادم." },
      { status: 500, headers: corsHeaders }
    );
  }
}