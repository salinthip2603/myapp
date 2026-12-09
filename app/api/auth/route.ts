
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import * as bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";

export const runtime = "nodejs";

const COOKIE_NAME = "busgo_token";

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("ไม่พบการตั้งค่า Supabase");
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function getSecret() {
  const secret = process.env.AUTH_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET ต้องมีอย่างน้อย 32 ตัวอักษร");
  }

  return new TextEncoder().encode(secret);
}

async function createToken(username: string) {
  return new SignJWT({ username })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecret());
}

function setCookie(response: NextResponse, token: string) {
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  return response;
}

// ตรวจสอบสถานะผู้ใช้
export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get(COOKIE_NAME)?.value;

    if (!token) {
      return NextResponse.json({ user: null });
    }

    const { payload } = await jwtVerify(token, getSecret());

    if (typeof payload.username !== "string") {
      return NextResponse.json({ user: null });
    }

    return NextResponse.json({
      user: { username: payload.username },
    });
  } catch {
    return NextResponse.json({ user: null });
  }
}

// สมัครสมาชิกและเข้าสู่ระบบ
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const action = body.action;
    const username = String(body.username || "").trim();
    const password = String(body.password || "");

    if (!username || !password) {
      return NextResponse.json(
        { message: "กรุณากรอก Username และ Password" },
        { status: 400 }
      );
    }

    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
      return NextResponse.json(
        { message: "Username ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ _ จำนวน 3-30 ตัว" },
        { status: 400 }
      );
    }

    if (password.length < 6 || password.length > 72) {
      return NextResponse.json(
        { message: "Password ต้องมีความยาว 6-72 ตัวอักษร" },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    // REGISTER
    if (action === "register") {
      const hashedPassword = await bcrypt.hash(password, 12);

      const { error } = await supabase
        .from("tbluser")
        .insert({
          username,
          password: hashedPassword,
        });

      if (error) {
        if (error.code === "23505") {
          return NextResponse.json(
            { message: "Username นี้มีผู้ใช้งานแล้ว" },
            { status: 409 }
          );
        }

        throw error;
      }

      const token = await createToken(username);

      const response = NextResponse.json({
        message: "สมัครสมาชิกสำเร็จ",
        user: { username },
      });

      return setCookie(response, token);
    }

    // LOGIN
    if (action === "login") {
      const { data: user, error } = await supabase
        .from("tbluser")
        .select("username, password")
        .eq("username", username)
        .maybeSingle();

      if (error) throw error;

      if (!user) {
        return NextResponse.json(
          { message: "ไม่พบ Username นี้" },
          { status: 401 }
        );
      }

      const validPassword = await bcrypt.compare(
        password,
        user.password
      );

      if (!validPassword) {
        return NextResponse.json(
          { message: "Password ไม่ถูกต้อง" },
          { status: 401 }
        );
      }

      const token = await createToken(user.username);

      const response = NextResponse.json({
        message: "เข้าสู่ระบบสำเร็จ",
        user: { username: user.username },
      });

      return setCookie(response, token);
    }

    return NextResponse.json(
      { message: "ไม่พบคำสั่งที่ต้องการ" },
      { status: 400 }
    );
  } catch (error) {
    console.error("AUTH ERROR:", error);

    return NextResponse.json(
      { message: "ระบบขัดข้อง กรุณาตรวจสอบการตั้งค่า Supabase" },
      { status: 500 }
    );
  }
}

// LOGOUT
export async function DELETE() {
  const response = NextResponse.json({
    message: "ออกจากระบบสำเร็จ",
  });

  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}
