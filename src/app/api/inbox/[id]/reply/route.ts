import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/require-permission";
import { prepareReply, replyToEmail } from "@/lib/email/reply-service";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** Valeurs préremplies (À, Objet, citation) — réservé aux utilisateurs de la boîte courriel. */
export async function GET(_request: Request, ctx: Ctx) {
  const auth = await requirePermission("crm:read");
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const result = await prepareReply(auth.companyId, id);
  if ("error" in result && result.error) {
    const status = "notFound" in result && result.notFound ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}

/** Envoie une réponse à un courriel reçu (companyId toujours issu de la session). */
export async function POST(request: Request, ctx: Ctx) {
  const auth = await requirePermission("crm:write");
  if (auth instanceof NextResponse) return auth;
  const { id } = await ctx.params;
  const body = await request.json().catch(() => ({}));
  const result = await replyToEmail({
    companyId: auth.companyId,
    emailId: id,
    body: typeof body.body === "string" ? body.body : "",
    subject: typeof body.subject === "string" ? body.subject : undefined,
  });
  if ("error" in result && result.error) {
    const status = "notFound" in result && result.notFound ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json(result);
}
