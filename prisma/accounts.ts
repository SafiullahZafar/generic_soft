import type { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

export const MAIN_SHOP = "main";

export function requiredSeedPassword(name: string) {
  const password = process.env[name];
  if (!password || password.length < 12) {
    throw new Error(`${name} must be set to a password of at least 12 characters before seeding.`);
  }
  return password;
}

/**
 * Adds Ahmad (a normal admin of the existing shop) and the super admin. Safe to run on a shop with
 * real data: it touches no products, sales or other accounts.
 */
export async function seedAccounts(prisma: PrismaClient) {
  const ahmadPassword = requiredSeedPassword("SEED_AHMAD_PASSWORD");
  const superPassword = requiredSeedPassword("SEED_SUPER_ADMIN_PASSWORD");
  const superEmail = process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!superEmail?.includes("@")) throw new Error("SEED_SUPER_ADMIN_EMAIL must be set to an email address before seeding.");
  if (superEmail === "ahmad@gmail.com") throw new Error("SEED_SUPER_ADMIN_EMAIL must differ from Ahmad's email.");

  // Ahmad's password can later be changed in the app, so seeding again must not put the old one back.
  await prisma.user.upsert({
    where: { email: "ahmad@gmail.com" },
    create: { name: "Ahmad", email: "ahmad@gmail.com", passwordHash: await hash(ahmadPassword, 12), role: "ADMIN" },
    update: {},
  });

  // Seeding again is the way back in when the super admin's password is lost.
  const access = { passwordHash: await hash(superPassword, 12), isActive: true, sessionVersion: { increment: 1 } };
  const current = await prisma.user.findFirst({ where: { isSuperAdmin: true } });
  if (current) {
    await prisma.user.update({ where: { id: current.id }, data: { ...access, email: superEmail } });
    return;
  }
  if (await prisma.user.findUnique({ where: { email: superEmail } })) {
    throw new Error("SEED_SUPER_ADMIN_EMAIL already belongs to another account. Choose a new email for the super admin.");
  }
  await prisma.user.create({
    data: { name: "Super Admin", email: superEmail, passwordHash: access.passwordHash, role: "ADMIN", isSuperAdmin: true },
  });
}
