import { NextResponse } from "next/server";
import { z } from "zod";
import { ingestJobUrl, normalizeJobUrl } from "@/lib/job-intake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BodySchema = z.object({
  url: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const url = normalizeJobUrl(body.url);
    const result = await ingestJobUrl(url);
    return NextResponse.json({
      ok: Boolean(result.text && result.text.length >= 40),
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message, ok: false }, { status: 400 });
  }
}
