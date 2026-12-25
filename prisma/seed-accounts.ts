import { PrismaClient } from "@prisma/client";
import { seedAccounts } from "./accounts";

const prisma = new PrismaClient();

seedAccounts(prisma)
  .then(() => console.log("Accounts ready: ahmad@gmail.com and the super admin."))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Account seed failed.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
