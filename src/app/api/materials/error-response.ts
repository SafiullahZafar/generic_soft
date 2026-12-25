import { errorResponse } from "@/lib/validation";
import { MaterialError } from "@/server/services/material-service";
import { z } from "zod";

export function materialErrorResponse(error: unknown) {
  if (error instanceof MaterialError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return Response.json({ error: error.issues[0]?.message ?? "Invalid input." }, { status: 400 });
  return errorResponse(error);
}

/** The number in a path such as /api/materials/12; an unusable one matches nothing. */
export const pathId = (value: string) => /^\d{1,9}$/.test(value) ? Number(value) : 0;
