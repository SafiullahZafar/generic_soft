import { requireRole } from "@/lib/auth";
import { errorResponse, settingsInput } from "@/lib/validation";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const settings = await prisma.storeSettings.findFirst()
      ?? await prisma.storeSettings.create({ data: { businessName: "" } });
    return Response.json({ settings });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  const authorization = await requireRole(["ADMIN"], "Settings");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const input = settingsInput.parse(await request.json());
    const data = {
      businessName: input.businessName,
      address: input.address,
      phone: input.phone,
      currency: input.currency,
      taxRate: input.taxRate,
      logoUrl: input.logoUrl,
    };
    const current = await prisma.storeSettings.findFirst({ select: { id: true } });
    const settings = current
      ? await prisma.storeSettings.update({ where: { id: current.id }, data })
      : await prisma.storeSettings.create({ data });
    return Response.json({ settings });
  } catch (error) {
    return errorResponse(error);
  }
}
