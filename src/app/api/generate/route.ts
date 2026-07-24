import { after, NextResponse } from "next/server";
import { z } from "zod";
import { saveDraft } from "@/lib/draft";
import { generateDraft } from "@/lib/llm";
import {
  applyTraceProgress,
  attachGenerateWork,
  completeGenerateSession,
  createGenerateSession,
  failGenerateSession,
  publicGenerateSession,
} from "@/lib/agent/sessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Allow long Compose runs (QA + Claude). Hosting may still recycle earlier. */
export const maxDuration = 800;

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
    const session = createGenerateSession();

    const work = (async () => {
      try {
        const { draft, mode, llmError } = await generateDraft({
          ...body,
          onProgress: (trace) => {
            applyTraceProgress(session.id, trace);
          },
        });
        await saveDraft(draft);
        completeGenerateSession(session.id, { draft, mode, llmError });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failGenerateSession(session.id, message);
      }
    })();

    attachGenerateWork(session.id, work);
    // Keep the run alive after the HTTP response on supported runtimes.
    after(async () => {
      await work;
    });

    return NextResponse.json({
      runId: session.id,
      session: publicGenerateSession(session),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
