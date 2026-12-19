import { requireRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/validation";
import { z } from "zod";

const dateRangeInput = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
}).superRefine((range, context) => {
  for (const [key, value] of Object.entries(range)) {
    const dateOnly = value && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const parsedDateOnly = dateOnly ? new Date(`${value}T00:00:00.000Z`) : null;
    const isValidDateOnly = parsedDateOnly && Number.isFinite(parsedDateOnly.getTime()) && parsedDateOnly.toISOString().slice(0, 10) === value;
    if (value && !(dateOnly ? isValidDateOnly : Number.isFinite(Date.parse(value)))) {
      context.addIssue({ code: "custom", path: [key], message: "Use a valid date or ISO timestamp." });
    }
  }
});

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN"]);
  if (authorization.error) return authorization.error;
  try {
    const { searchParams } = new URL(request.url);
    const range = dateRangeInput.parse({
      from: searchParams.get("from") ?? undefined,
      to: searchParams.get("to") ?? undefined,
    });
    const start = range.from
      ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(range.from) ? `${range.from}T00:00:00.000Z` : range.from)
      : new Date(new Date().setHours(0, 0, 0, 0));
    const end = range.to
      ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(range.to) ? `${range.to}T23:59:59.999Z` : range.to)
      : new Date();
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
      return Response.json({ error: "Provide a valid date range." }, { status: 400 });
    }
    const orders = await prisma.order.findMany({
      where: { createdAt: { gte: start, lte: end }, status: "COMPLETED" },
      include: { items: { include: { product: { include: { category: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    const productRows = new Map<number, { name: string; category: string; unitsSold: number; revenue: number; estimatedProfit: number }>();
    const categoryRows = new Map<string, { category: string; unitsSold: number; revenue: number }>();
    let grossRevenue = 0;
    for (const order of orders) {
      grossRevenue += Number(order.total);
      for (const item of order.items) {
        const revenue = Number(item.unitPrice) * item.quantity;
        const existingProduct = productRows.get(item.productId) ?? {
          name: item.productName, category: item.product.category.name, unitsSold: 0, revenue: 0, estimatedProfit: 0,
        };
        existingProduct.unitsSold += item.quantity;
        existingProduct.revenue += revenue;
        existingProduct.estimatedProfit += item.product.costPrice
          ? (Number(item.unitPrice) - Number(item.product.costPrice)) * item.quantity
          : revenue * 0.38;
        productRows.set(item.productId, existingProduct);
        const existingCategory = categoryRows.get(item.product.category.name) ?? { category: item.product.category.name, unitsSold: 0, revenue: 0 };
        existingCategory.unitsSold += item.quantity;
        existingCategory.revenue += revenue;
        categoryRows.set(item.product.category.name, existingCategory);
      }
    }
    return Response.json({
      from: start.toISOString(),
      to: end.toISOString(),
      summary: { orders: orders.length, grossRevenue, estimatedProfit: Array.from(productRows.values()).reduce((sum, item) => sum + item.estimatedProfit, 0) },
      products: Array.from(productRows.values()).sort((a, b) => b.revenue - a.revenue),
      categories: Array.from(categoryRows.values()).sort((a, b) => b.revenue - a.revenue),
      salesByDay: orders.reduce<Record<string, number>>((days, order) => {
        const day = order.createdAt.toISOString().slice(0, 10);
        days[day] = (days[day] ?? 0) + Number(order.total);
        return days;
      }, {}),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
