import { NextResponse } from "next/server";
import { z } from "zod";
import { saveDraft } from "@/lib/draft";
import { generateDraft } from "@/lib/llm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BodySchema = z.object({
  postingText: z.string().min(40),
  sourceUrl: z.string().url().optional(),
  intakeMethod: z.enum(["paste", "fetch", "browser"]).optional(),
  company: z.string().optional(),
  roleTitle: z.string().optional(),
  notes: z.string().optional(),
  preferLlm: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const { draft, mode, llmError } = await generateDraft(body);
    await saveDraft(draft);
    return NextResponse.json({
      draft,
      mode,
      llmError,
      agentTrace: draft.agentTrace ?? null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
