import { errorResponse } from "@/lib/validation";
import { ControlError } from "@/server/control-service";
import { DemoError } from "@/server/demo-service";

export function controlErrorResponse(error: unknown) {
  if (error instanceof ControlError || error instanceof DemoError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return errorResponse(error);
}
