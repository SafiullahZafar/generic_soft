import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse, settingsInput } from "@/lib/validation";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  try {
    const settings = await prisma.storeSettings.upsert({
      where: { id: 1 },
      create: { id: 1, businessName: "Northstar Goods" },
      update: {},
    });
    return Response.json({ settings });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const input = settingsInput.parse(await request.json());
    const settings = await prisma.storeSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        businessName: input.businessName,
        address: input.address,
        phone: input.phone,
        currency: input.currency,
        taxRate: input.taxRate,
        logoUrl: input.logoUrl,
      },
      update: {
        businessName: input.businessName,
        address: input.address,
        phone: input.phone,
        currency: input.currency,
        taxRate: input.taxRate,
        logoUrl: input.logoUrl,
      },
    });
    return Response.json({ settings });
  } catch (error) {
    return errorResponse(error);
  }
}
