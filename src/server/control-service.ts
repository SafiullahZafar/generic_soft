import "server-only";

import type { BusinessType, Prisma, RecipeMode } from "@prisma/client";
import { hash } from "bcryptjs";
import { z } from "zod";
import { allowedFeatures, FEATURES, parseFeatures, UNLIMITED, type AppRole } from "@/lib/access";
import { LIVE_WINDOW_MS } from "@/lib/presence";
import { prisma } from "@/lib/prisma";
import { getSystemSettings } from "@/lib/system-settings";
import { userInput } from "@/lib/validation";
import { deleteDemo } from "@/server/demo-service";
import { generalLimit } from "@/server/voice/limits";
import { listShops, openShop, setShopType } from "@/server/shop-service";

/** In place of a shop id: open a new, empty shop for this account. */
export const NEW_SHOP = "new";

const shopInput = z.string().min(1).max(40);
const businessTypeInput = z.enum(["MART", "KITCHEN"]);
const recipeModeInput = z.enum(["EXACT", "AVERAGE"]);
const limitInput = z.number().int().min(UNLIMITED).max(10_000);

export const accountUpdateInput = z.object({
  name: userInput.shape.name,
  email: userInput.shape.email,
  password: userInput.shape.password,
  role: userInput.shape.role,
  isActive: z.boolean(),
  features: z.array(z.enum(FEATURES)).nullable(),
  voiceLimit: limitInput.nullable(),
  textLimit: limitInput.nullable(),
  shopId: shopInput,
  /** Belongs to the shop, so it changes for everyone who works there. */
  businessType: businessTypeInput,
  /** For cooking: typed recipe amounts, or the average of what was really used. */
  recipeMode: recipeModeInput,
}).partial();

export const accountCreateInput = userInput.extend({ shopId: shopInput, businessType: businessTypeInput.optional(), recipeMode: recipeModeInput.optional() });

export const systemSettingsInput = z.object({
  demoEnabled: z.boolean(),
  demoVoiceLimit: limitInput,
  demoTextLimit: limitInput,
});

export const messageInput = z.object({
  userId: z.string().min(1).max(191),
  message: z.string().trim().min(1).max(500),
});

export class ControlError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ControlError";
  }
}

/** Every account with its limits and use, for the super admin page. */
export async function listAccounts() {
  const hourAgo = new Date(Date.now() - 3_600_000);
  const liveSince = new Date(Date.now() - LIVE_WINDOW_MS);
  const select = {
    id: true, name: true, email: true, role: true, isDemo: true, isActive: true, isSuperAdmin: true, features: true,
    voiceLimit: true, textLimit: true, lastSeenAt: true, createdAt: true, shopId: true,
  } satisfies Prisma.UserSelect;
  const [staff, demos, demoCount, liveStaff, liveDemos, settings, shops] = await Promise.all([
    prisma.user.findMany({ where: { isDemo: false }, select, orderBy: [{ isSuperAdmin: "desc" }, { name: "asc" }] }),
    prisma.user.findMany({ where: { isDemo: true }, select, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.user.count({ where: { isDemo: true } }),
    prisma.user.count({ where: { isDemo: false, lastSeenAt: { gt: liveSince } } }),
    prisma.user.count({ where: { isDemo: true, lastSeenAt: { gt: liveSince } } }),
    getSystemSettings(),
    listShops(),
  ]);
  const demoShops = await prisma.storeSettings.findMany({
    where: { shopId: { in: demos.map((user) => user.shopId) } },
    select: { shopId: true, businessType: true, recipeMode: true },
  });
  const types = new Map<string, { businessType: BusinessType; recipeMode: RecipeMode }>([...shops.map((shop) => [shop.id, shop] as const), ...demoShops.map((shop) => [shop.shopId, shop] as const)]);
  const ids = [...staff, ...demos].map((user) => user.id);
  const [recent, total, visits] = await Promise.all([
    prisma.voiceRequestLog.groupBy({ by: ["userId", "kind"], where: { userId: { in: ids }, createdAt: { gt: hourAgo } }, _count: true }),
    prisma.voiceRequestLog.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: true }),
    prisma.usageSession.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { id: true } }),
  ]);
  const lastVisits = await prisma.usageSession.findMany({
    where: { id: { in: visits.flatMap((visit) => visit._max.id ?? []) } },
    select: { userId: true, device: true },
  });
  const devices = new Map(lastVisits.map((visit) => [visit.userId, visit.device]));
  const totals = new Map(total.map((row) => [row.userId, row._count]));
  const usedThisHour = (userId: string, kind: string) =>
    recent.find((row) => row.userId === userId && row.kind === kind)?._count ?? 0;
  const present = (user: (typeof staff)[number]) => {
    const role = user.role as AppRole;
    return {
      ...user,
      features: parseFeatures(user.features),
      roleFeatures: allowedFeatures({ ...user, role, features: null }),
      voiceLimit: user.voiceLimit ?? generalLimit(user.isDemo, "voice", settings),
      textLimit: user.textLimit ?? generalLimit(user.isDemo, "text", settings),
      businessType: types.get(user.shopId)?.businessType ?? "MART",
      recipeMode: types.get(user.shopId)?.recipeMode ?? "EXACT",
      isLive: Boolean(user.lastSeenAt && user.lastSeenAt > liveSince),
      device: devices.get(user.id) ?? null,
      voiceUsed: usedThisHour(user.id, "voice"),
      textUsed: usedThisHour(user.id, "text"),
      totalCommands: totals.get(user.id) ?? 0,
    };
  };
  return {
    accounts: staff.map(present),
    demos: demos.map(present),
    demoCount,
    shops,
    live: { staff: liveStaff, demos: liveDemos },
    settings: {
      demoEnabled: settings.demoEnabled, demoVoiceLimit: settings.demoVoiceLimit, demoTextLimit: settings.demoTextLimit,
    },
  };
}

/** The chosen shop, opened first when it is a new one. */
async function resolveShop(shopId: string, ownerName: string, businessType: BusinessType = "MART", recipeMode?: RecipeMode) {
  if (shopId === NEW_SHOP) return openShop(`${ownerName}'s shop`.slice(0, 160), businessType, recipeMode);
  if (!(await listShops()).some((shop) => shop.id === shopId)) throw new ControlError("Shop not found.", 404);
  return shopId;
}

export async function createAccount(input: z.infer<typeof accountCreateInput>) {
  const { password, shopId: wantedShop, businessType, recipeMode, ...fields } = input;
  // Checked first, so a repeated email does not leave an empty shop behind.
  if (await prisma.user.findUnique({ where: { email: fields.email }, select: { id: true } })) {
    throw new ControlError("This email already has an account.", 409);
  }
  const passwordHash = await hash(password, 12);
  const shopId = await resolveShop(wantedShop, fields.name, businessType, recipeMode);
  if (wantedShop !== NEW_SHOP) await setShopType(shopId, businessType, recipeMode);
  return prisma.user.create({ data: { ...fields, passwordHash, shopId } });
}

export async function updateAccount(ownId: string, id: string, input: z.infer<typeof accountUpdateInput>) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new ControlError("User not found.", 404);
  if (user.isSuperAdmin && (input.isActive === false || input.features || (input.role && input.role !== "ADMIN"))) {
    throw new ControlError("The super admin always keeps full access.", 409);
  }
  if (user.isDemo && (input.email || input.password || input.role || input.shopId)) {
    throw new ControlError("Demo users have no email, password or role, and keep their own shop.", 409);
  }
  const { password, features, shopId: wantedShop, businessType, recipeMode, ...fields } = input;
  const shopId = wantedShop && wantedShop !== user.shopId ? await resolveShop(wantedShop, input.name ?? user.name, businessType, recipeMode) : undefined;
  if (wantedShop !== NEW_SHOP) await setShopType(shopId ?? user.shopId, businessType, recipeMode);
  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...fields,
      ...(shopId ? { shopId } : {}),
      ...(features !== undefined ? { features: features === null ? null : features.join(",") } : {}),
      ...(password ? { passwordHash: await hash(password, 12) } : {}),
      // Ends open sessions, so a new password, a closed account or another shop counts at once.
      ...(password || input.isActive === false || shopId ? { sessionVersion: { increment: 1 } } : {}),
    },
  });
  return { user: updated, signInAgain: Boolean((password || shopId) && id === ownId) };
}

/** Deletes an account. One with sales or ledger history is switched off instead, so the records stay correct. */
export async function deleteAccount(ownId: string, id: string): Promise<"deleted" | "switched_off"> {
  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          orders: true, stockMovements: true, createdExpenses: true, customerPayments: true, ledgerEntries: true,
          createdVoiceDrafts: true,
        },
      },
    },
  });
  if (!user) throw new ControlError("User not found.", 404);
  if (id === ownId || user.isSuperAdmin) throw new ControlError("The super admin cannot be deleted.", 409);
  if (user.isDemo) {
    await deleteDemo(id);
    return "deleted";
  }
  if (Object.values(user._count).some(Boolean)) {
    await prisma.user.update({ where: { id }, data: { isActive: false, sessionVersion: { increment: 1 } } });
    return "switched_off";
  }
  await prisma.user.delete({ where: { id } });
  return "deleted";
}

export async function sendMessage(sentById: string, input: z.infer<typeof messageInput>) {
  if (!await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })) {
    throw new ControlError("User not found.", 404);
  }
  await prisma.userMessage.create({ data: { ...input, sentById } });
}

/** Visits, newest first: who, when, for how long, on which device and how many commands. */
export async function listVisits(filter: { who: "all" | "staff" | "demo"; userId?: string; from?: string; page: number }) {
  const pageSize = 25;
  const where: Prisma.UsageSessionWhereInput = {
    ...(filter.who === "all" ? {} : { user: { isDemo: filter.who === "demo" } }),
    ...(filter.userId ? { userId: filter.userId } : {}),
    // A visit that began earlier but was still going on then belongs to the period too.
    ...(filter.from ? { lastSeenAt: { gte: new Date(filter.from) } } : {}),
  };
  const [rows, count] = await Promise.all([
    prisma.usageSession.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (filter.page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { name: true, email: true, isDemo: true } } },
    }),
    prisma.usageSession.count({ where }),
  ]);
  const visits = await Promise.all(rows.map(async (row) => ({
    id: row.id,
    name: row.user.name,
    email: row.user.isDemo ? null : row.user.email,
    device: row.device,
    startedAt: row.startedAt,
    lastSeenAt: row.lastSeenAt,
    isLive: row.lastSeenAt.getTime() > Date.now() - LIVE_WINDOW_MS,
    commands: await prisma.voiceRequestLog.count({
      where: { userId: row.userId, createdAt: { gte: row.startedAt, lte: new Date(row.lastSeenAt.getTime() + 30_000) } },
    }),
  })));
  return { visits, pageCount: Math.max(1, Math.ceil(count / pageSize)) };
}
