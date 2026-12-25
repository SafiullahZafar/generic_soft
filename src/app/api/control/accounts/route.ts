import { requireSuperAdmin } from "@/lib/auth";
import { accountCreateInput, createAccount, listAccounts } from "@/server/control-service";
import { controlErrorResponse } from "../error-response";

export async function GET() {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    return Response.json(await listAccounts());
  } catch (error) {
    return controlErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    await createAccount(accountCreateInput.parse(await request.json()));
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return controlErrorResponse(error);
  }
}
