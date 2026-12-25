import { requireRole } from "@/lib/auth";
import { dishInput } from "@/lib/validation";
import { presentProduct, saveDish } from "@/server/services/material-service";
import { materialErrorResponse, pathId } from "../../materials/error-response";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const id = pathId((await context.params).id);
    if (!id) return Response.json({ error: "Product not found." }, { status: 404 });
    const input = dishInput.parse(await request.json());
    const product = await db.$transaction((transaction) => saveDish(transaction, input, id));
    return Response.json({ product: presentProduct(product) });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
