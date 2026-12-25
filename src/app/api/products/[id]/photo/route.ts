import { requireRole } from "@/lib/auth";
import { photoDataUrlPattern, productPhotoInput } from "@/lib/validation";
import { materialErrorResponse, pathId } from "../../../materials/error-response";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER", "CASHIER"]);
  if (authorization.error) return authorization.error;
  const product = await authorization.db.product.findUnique({
    where: { id: pathId((await context.params).id) },
    select: { photo: { select: { data: true } } },
  });
  const match = photoDataUrlPattern.exec(product?.photo?.data ?? "");
  if (!match) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(Buffer.from(match[2], "base64")), {
    headers: {
      // The address changes with every new photo.
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Type": match[1],
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function PUT(request: Request, context: Context) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Products");
  if (authorization.error) return authorization.error;
  const { db } = authorization;
  try {
    const id = pathId((await context.params).id);
    const { photo } = productPhotoInput.parse(await request.json());
    const image = `/api/products/${id}/photo?v=${Date.now()}`;
    await db.product.update({
      where: { id, isSystem: false },
      data: { image, photo: { upsert: { create: { data: photo }, update: { data: photo } } } },
    });
    return Response.json({ image });
  } catch (error) {
    return materialErrorResponse(error);
  }
}
