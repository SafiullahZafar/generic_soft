import { requireRole } from "@/lib/auth";
import { errorResponse } from "@/lib/validation";
import { z } from "zod";
import { buildReport } from "@/server/services/report-service";

const dateRangeInput = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  timeZone: z.string().min(1).default("UTC"),
});

export async function GET(request: Request) {
  const authorization = await requireRole(["ADMIN", "MANAGER"], "Reports");
  if (authorization.error) return authorization.error;
  const prisma = authorization.db;
  try {
    const { searchParams } = new URL(request.url);
    const range = dateRangeInput.parse({
      from: searchParams.get("from"),
      to: searchParams.get("to"),
      timeZone: searchParams.get("timeZone") ?? "UTC",
    });
    const start = new Date(range.from);
    const end = new Date(range.to);
    if (start > end) return Response.json({ error: "The report start date must be before its end date." }, { status: 400 });
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: range.timeZone });
    } catch {
      return Response.json({ error: "Provide a valid time zone." }, { status: 400 });
    }

    return Response.json(await buildReport(prisma, start, end, range.timeZone));
  } catch (error) {
    return errorResponse(error);
  }
}
