import { NextResponse } from "next/server";
import { enrichSession, requireSession } from "@/lib/auth/auth-service";
import { listActiveLives } from "@/lib/meetings/live-announce-service";
import { canApp } from "@/lib/workforce/types";

export const runtime = "nodejs";

/** Lives « en direct » de l'entreprise — alimente le bandeau EN DIRECT de l'app. */
export async function GET() {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;
  const enriched = await enrichSession(session);
  if (!enriched) {
    return NextResponse.json(
      { error: "Session expirée — reconnectez-vous." },
      { status: 401 }
    );
  }
  if (!canApp(enriched.role, "meetings:join")) {
    return NextResponse.json({ lives: [] });
  }
  const lives = await listActiveLives(enriched.companyId);
  return NextResponse.json(
    { lives },
    { headers: { "Cache-Control": "no-store" } }
  );
}
