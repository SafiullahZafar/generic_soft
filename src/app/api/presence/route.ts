import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { deviceName } from "@/lib/device";
import { VISIT_GAP_MS } from "@/lib/presence";
import { prisma } from "@/lib/prisma";
import { shopType } from "@/server/shop-service";
import { errorResponse } from "@/lib/validation";

const presenceInput = z.object({ readIds: z.array(z.number().int().positive()).max(50).default([]) });

/** Called regularly by every open page: marks the user as live and returns their new messages. */
export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const { userId, features, shopId } = authorization.session;
  try {
    const { readIds } = presenceInput.parse(await request.json());
    const now = new Date();
    const device = deviceName(request.headers.get("user-agent"));
    if (readIds.length) {
      await prisma.userMessage.updateMany({ where: { id: { in: readIds }, userId, readAt: null }, data: { readAt: now } });
    }
    const visit = await prisma.usageSession.findFirst({
      where: { userId, device, lastSeenAt: { gt: new Date(now.getTime() - VISIT_GAP_MS) } },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true },
    });
    const [messages, businessType] = await Promise.all([
      prisma.userMessage.findMany({
        where: { userId, readAt: null },
        orderBy: { createdAt: "asc" },
        take: 20,
        select: { id: true, message: true, createdAt: true },
      }),
      shopType(shopId),
      prisma.user.update({ where: { id: userId }, data: { lastSeenAt: now } }),
      visit
        ? prisma.usageSession.update({ where: { id: visit.id }, data: { lastSeenAt: now } })
        : prisma.usageSession.create({ data: { userId, device, startedAt: now, lastSeenAt: now } }),
    ]);
    return Response.json({ messages, features, businessType });
  } catch (error) {
    return errorResponse(error);
  }
}
