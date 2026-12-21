import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

try {
  const now = new Date();
  const purgeBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [expired, purged, oldRequestLogs] = await prisma.$transaction([
    prisma.voiceDraft.updateMany({
      where: { status: "PENDING", expiresAt: { lte: now } },
      data: { status: "EXPIRED" },
    }),
    prisma.voiceDraft.updateMany({
      where: { createdAt: { lte: purgeBefore }, OR: [{ payload: { not: null } }, { auditData: { not: null } }] },
      data: { payload: null, auditData: null },
    }),
    prisma.voiceRequestLog.deleteMany({ where: { createdAt: { lte: purgeBefore } } }),
  ]);
  console.log(JSON.stringify({
    expiredDrafts: expired.count,
    purgedDrafts: purged.count,
    deletedRequestLogs: oldRequestLogs.count,
  }));
} catch (error) {
  console.error("Voice draft cleanup failed.", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
