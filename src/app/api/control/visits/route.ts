import { requireSuperAdmin } from "@/lib/auth";
import { z } from "zod";
import { listVisits } from "@/server/control-service";
import { controlErrorResponse } from "../error-response";

const visitsQuery = z.object({
  who: z.enum(["all", "staff", "demo"]).catch("all"),
  userId: z.string().max(191).optional(),
  from: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).catch(1),
});

export async function GET(request: Request) {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    const query = visitsQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    return Response.json(await listVisits(query));
  } catch (error) {
    return controlErrorResponse(error);
  }
}
