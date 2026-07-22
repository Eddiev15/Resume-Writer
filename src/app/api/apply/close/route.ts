import { NextResponse } from "next/server";
import { z } from "zod";
import { closeSession, getSession, publicSession } from "@/lib/apply/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  sessionId: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const existing = getSession(body.sessionId);
    await closeSession(body.sessionId);
    return NextResponse.json({
      closed: true,
      session: existing
        ? { ...publicSession(existing), status: "closed" as const }
        : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
