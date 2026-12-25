import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { listReceivables } from "@/server/services/report-service";

export async function GET() {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Reports");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    return Response.json(await listReceivables(prisma));
  } catch (error) {
    return errorResponse(error);
  }
}
