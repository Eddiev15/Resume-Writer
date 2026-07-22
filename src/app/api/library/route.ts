import { NextResponse } from "next/server";
import { loadAssetLibrary } from "@/lib/assets";
import { loadProfile } from "@/lib/profile";
import { loadWritingSpec } from "@/lib/writing-spec";
import { loadUploadManifest } from "@/lib/library-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [library, profile, writingSpec, uploads] = await Promise.all([
      loadAssetLibrary(),
      loadProfile(),
      loadWritingSpec(),
      loadUploadManifest(),
    ]);
    return NextResponse.json({
      library,
      profile,
      writingSpec,
      uploads,
      anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
