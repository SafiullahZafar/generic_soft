import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { allowedFeatures, type AppRole, type Feature } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { shopDb } from "@/lib/shop-db";

export type { AppRole } from "@/lib/access";

const cookieName = "northstar_session";
const demoCookieName = "pos_demo";
const sessionDuration = 60 * 60 * 24 * 30;
const demoDuration = 60 * 60 * 24 * 365;

function secretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set to a random value of at least 32 characters.");
  }
  return new TextEncoder().encode(secret);
}

async function setTokenCookie(name: string, claims: Record<string, unknown>, userId: string, maxAge: number) {
  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${maxAge}s`)
    .sign(secretKey());
  const cookieStore = await cookies();
  cookieStore.set(name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

async function readTokenCookie(name: string) {
  const cookieStore = await cookies();
  const token = cookieStore.get(name)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (typeof payload.sub !== "string") return null;
    return { sub: payload.sub, demo: payload.demo === true, version: typeof payload.version === "number" ? payload.version : 0 };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("AUTH_SECRET")) throw error;
    return null;
  }
}

export async function createSession(user: { id: string; role: AppRole; sessionVersion: number }) {
  await setTokenCookie(cookieName, { role: user.role, version: user.sessionVersion }, user.id, sessionDuration);
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.delete(cookieName);
}

/** Remembers which demo user this browser is, so closing it or signing out does not start a new one. */
export async function rememberDemoUser(userId: string) {
  await setTokenCookie(demoCookieName, { demo: true }, userId, demoDuration);
}

export async function rememberedDemoUserId() {
  const token = await readTokenCookie(demoCookieName);
  return token?.demo ? token.sub : null;
}

export async function getSession() {
  const token = await readTokenCookie(cookieName);
  // A demo cookie is signed with the same key, but only says who the browser is.
  if (!token || token.demo) return null;
  const user = await prisma.user.findUnique({
    where: { id: token.sub },
    select: {
      id: true, name: true, role: true, shopId: true, isActive: true, isDemo: true, isSuperAdmin: true,
      features: true, sessionVersion: true,
    },
  });
  if (!user || !user.isActive || user.sessionVersion !== token.version) return null;
  return {
    userId: user.id,
    name: user.name,
    role: user.role as AppRole,
    shopId: user.shopId,
    isDemo: user.isDemo,
    isSuperAdmin: user.isSuperAdmin,
    storedFeatures: user.features,
    features: allowedFeatures(user),
  };
}

export type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

const forbidden = () => Response.json({ error: "You do not have permission to do that." }, { status: 403 });

/**
 * Checks the caller and returns a database client limited to the caller's own shop.
 * With features given, the caller needs at least one of them.
 */
export async function requireRole(roles: AppRole[], ...anyOf: Feature[]) {
  const session = await getSession();
  if (!session) return { error: Response.json({ error: "Authentication required." }, { status: 401 }) };
  if (!roles.includes(session.role)) return { error: forbidden() };
  if (anyOf.length && !anyOf.some((feature) => session.features.includes(feature))) return { error: forbidden() };
  return { session, db: shopDb(session.shopId) };
}

export async function requireSuperAdmin() {
  const session = await getSession();
  if (!session) return { error: Response.json({ error: "Authentication required." }, { status: 401 }) };
  if (!session.isSuperAdmin) return { error: forbidden() };
  return { session };
}
