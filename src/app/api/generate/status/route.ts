import { NextResponse } from "next/server";
import {
  getGenerateSession,
  publicGenerateSession,
} from "@/lib/agent/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const runId = new URL(req.url).searchParams.get("runId");
    if (!runId) {
      return NextResponse.json({ error: "Missing runId" }, { status: 400 });
    }
    const session = getGenerateSession(runId);
    if (!session) {
      return NextResponse.json(
        {
          error:
            "Generate run not found (expired or unknown). The server likely restarted or slept during a long run — please generate again.",
        },
        { status: 404 },
      );
    }
    return NextResponse.json({ session: publicGenerateSession(session) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
