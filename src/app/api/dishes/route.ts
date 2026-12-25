import { requireRole } from "@/lib/auth";
import { dishInput } from "@/lib/validation";
import { dishCost, isLearning, portionsLeft, presentProduct, recipeInclude, saveDish } from "@/server/services/material-service";
import { materialErrorResponse } from "../materials/error-response";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products", "Reports");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const dishes = await db.product.findMany({
      where: { isActive: true, madeToOrder: true },
      include: { category: { select: { name: true } }, ...recipeInclude },
      orderBy: { name: "asc" },
    });
    return Response.json({
      dishes: dishes.map((dish) => ({
        id: dish.id,
        name: dish.name,
        category: dish.category.name,
        image: dish.image,
        price: dish.price,
        makes: dish.recipeYield,
        cost: dishCost(dish),
        learning: isLearning(dish),
        portionsLeft: isLearning(dish) ? null : portionsLeft(dish),
        ingredients: dish.recipe.map((item) => ({
          materialId: item.materialId, quantity: item.quantity, typedQuantity: item.typedQuantity, share: item.share,
        })),
      })),
    });
  } catch (error) {
    return materialErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const input = dishInput.parse(await request.json());
    const product = await db.$transaction((transaction) => saveDish(transaction, input));
    return Response.json({ product: presentProduct(product) }, { status: 201 });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
