import { NextResponse } from "next/server";
import { z } from "zod";
import { loadActiveLayout } from "@/lib/agent/layout";
import { loadDraft } from "@/lib/draft";
import { renderResumeHtml } from "@/lib/render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  id: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const draft = await loadDraft(body.id);
    const [html, layout] = await Promise.all([
      renderResumeHtml(draft),
      loadActiveLayout(),
    ]);
    return NextResponse.json({
      html,
      layoutSource: layout?.sourceFilename ?? null,
      layoutNotes: layout?.notes ?? "",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }
    const draft = await loadDraft(id);
    const [html, layout] = await Promise.all([
      renderResumeHtml(draft),
      loadActiveLayout(),
    ]);
    return NextResponse.json({
      html,
      layoutSource: layout?.sourceFilename ?? null,
      layoutNotes: layout?.notes ?? "",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
