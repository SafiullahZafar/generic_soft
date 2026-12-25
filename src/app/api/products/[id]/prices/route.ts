import { requireRole } from "@/lib/auth";
import { materialErrorResponse, pathId } from "../../../materials/error-response";

type Context = { params: Promise<{ id: string }> };

/** What was paid for this product each time it was bought, newest first. */
export async function GET(_request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Reports", "Purchases");
  if (authorization.error) return authorization.error;
  const { db, session } = authorization;
  try {
    const productId = pathId((await context.params).id);
    const items = await db.purchaseItem.findMany({
      // Through the shop's own product and purchase, since purchase lines carry no shop.
      where: { product: { id: productId, shopId: session.shopId }, purchase: { status: "RECEIVED" } },
      orderBy: [{ purchase: { date: "desc" } }, { id: "desc" }],
      take: 200,
      select: { id: true, quantity: true, costPrice: true, purchase: { select: { date: true, supplier: { select: { name: true } } } } },
    });
    return Response.json({
      buys: items.map((item) => ({
        id: item.id, date: item.purchase.date, supplier: item.purchase.supplier.name, quantity: item.quantity, unitCost: item.costPrice,
      })),
    });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
