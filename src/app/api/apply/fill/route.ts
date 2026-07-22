import { NextResponse } from "next/server";
import { z } from "zod";
import { canRunHeadedBrowser, isSupportedAtsUrl } from "@/lib/apply/ats";
import { startApplyFill } from "@/lib/apply/fill-application";
import { loadDraft } from "@/lib/draft";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const BodySchema = z.object({
  draftId: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const display = canRunHeadedBrowser();
    if (!display.ok) {
      return NextResponse.json({ error: display.reason }, { status: 400 });
    }

    const draft = await loadDraft(body.draftId);
    if (!draft.approved) {
      return NextResponse.json(
        { error: "Approve the draft in Review before filling an application." },
        { status: 400 },
      );
    }
    if (!isSupportedAtsUrl(draft.sourceUrl)) {
      return NextResponse.json(
        {
          error:
            "Fill application supports public Greenhouse, Lever, and Ashby job URLs only.",
        },
        { status: 400 },
      );
    }

    const { session } = await startApplyFill(draft);
    return NextResponse.json({ session });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
