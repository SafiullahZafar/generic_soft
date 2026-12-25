import { requireSuperAdmin } from "@/lib/auth";
import { messageInput, sendMessage } from "@/server/control-service";
import { controlErrorResponse } from "../error-response";

export async function POST(request: Request) {
  const authorization = await requireSuperAdmin();
  if (authorization.error) return authorization.error;
  try {
    await sendMessage(authorization.session.userId, messageInput.parse(await request.json()));
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return controlErrorResponse(error);
  }
}
