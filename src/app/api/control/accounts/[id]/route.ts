import { createSession, requireSuperAdmin } from "@/lib/auth";
import { accountUpdateInput, deleteAccount, updateAccount } from "@/server/control-service";
import { controlErrorResponse } from "../../error-response";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    const input = accountUpdateInput.parse(await request.json());
    const { user, signInAgain } = await updateAccount(authorization.session.userId, id, input);
    if (signInAgain) await createSession(user);
    return Response.json({ ok: true });
  } catch (error) {
    return controlErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    const { id } = await context.params;
    return Response.json({ result: await deleteAccount(authorization.session.userId, id) });
  } catch (error) {
    return controlErrorResponse(error);
  }
}
