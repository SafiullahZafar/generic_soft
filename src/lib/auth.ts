import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const cookieName = "northstar_session";
const sessionDuration = 60 * 60 * 12;

function secretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set to a random value of at least 32 characters.");
  }
  return new TextEncoder().encode(secret);
}

export type AppRole = "ADMIN" | "MANAGER" | "CASHIER";

export async function createSession(user: { id: string; role: AppRole }) {
  const token = await new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${sessionDuration}s`)
    .sign(secretKey());
  const cookieStore = await cookies();
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: sessionDuration,
  });
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.delete(cookieName);
}

export async function getSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (typeof payload.sub !== "string" || (payload.role !== "ADMIN" && payload.role !== "MANAGER" && payload.role !== "CASHIER")) return null;
    return { userId: payload.sub, role: payload.role };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("AUTH_SECRET")) throw error;
    return null;
  }
}

export async function requireRole(roles: AppRole[]) {
  const session = await getSession();
  if (!session) return { error: Response.json({ error: "Authentication required." }, { status: 401 }) };
  if (session.role !== "ADMIN" && session.role !== "MANAGER" && session.role !== "CASHIER") {
    return { error: Response.json({ error: "You do not have permission to do that." }, { status: 403 }) };
  }
  if (!roles.includes(session.role)) return { error: Response.json({ error: "You do not have permission to do that." }, { status: 403 }) };
  return { session };
}
