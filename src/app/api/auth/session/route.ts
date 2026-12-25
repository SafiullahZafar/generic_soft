import { getSession } from "@/lib/auth";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ user: null });
  const { userId: id, name, role, isDemo, isSuperAdmin, features } = session;
  return Response.json({ user: { id, name, role, isDemo, isSuperAdmin, features } });
}
