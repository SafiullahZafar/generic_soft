import { getSession } from "@/lib/auth";
import { MAIN_SHOP, shopDb } from "@/lib/shop-db";
import { errorResponse, logoDataUrlPattern } from "@/lib/validation";

async function serveLogo(includeBody: boolean) {
  const session = await getSession();
  try {
    const settings = await shopDb(session?.shopId ?? MAIN_SHOP).storeSettings.findFirst({
      select: { logoUrl: true },
    });
    if (!settings?.logoUrl) {
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const match = logoDataUrlPattern.exec(settings.logoUrl);
    if (!match) {
      return Response.json(
        { error: "The saved business logo is not a supported image." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    const image = Buffer.from(match[2], "base64");
    if (image.length === 0) {
      return Response.json(
        { error: "The saved business logo is empty." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    return new Response(includeBody ? new Uint8Array(image) : null, {
      headers: {
        "Cache-Control": "private, no-cache",
        "Content-Length": String(image.length),
        "Content-Type": match[1],
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET() {
  return serveLogo(true);
}

export async function HEAD() {
  return serveLogo(false);
}
