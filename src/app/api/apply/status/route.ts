import { NextResponse } from "next/server";
import { getSession, publicSession } from "@/lib/apply/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("sessionId");
    if (!id) {
      return NextResponse.json({ error: "Missing sessionId" }, { status: 400 });
    }
    const session = getSession(id);
    if (!session) {
      return NextResponse.json(
        { error: "Session not found (closed or expired)" },
        { status: 404 },
      );
    }
    return NextResponse.json({ session: publicSession(session) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
