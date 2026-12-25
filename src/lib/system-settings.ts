import { prisma } from "@/lib/prisma";

/** Installation-wide settings; the single row is created on first use. */
export function getSystemSettings() {
  return prisma.systemSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}
