import { NextResponse } from "next/server";
import { loadAssetLibrary } from "@/lib/assets";
import {
  loadCorpusMeta,
  loadExperienceCorpus,
} from "@/lib/experience-corpus";
import { loadProfile } from "@/lib/profile";
import { loadWritingSpec } from "@/lib/writing-spec";
import { loadUploadManifest } from "@/lib/library-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [library, profile, writingSpec, uploads, corpusMeta, corpus] =
      await Promise.all([
        loadAssetLibrary(),
        loadProfile(),
        loadWritingSpec(),
        loadUploadManifest(),
        loadCorpusMeta(),
        loadExperienceCorpus(),
      ]);
    return NextResponse.json({
      library,
      profile,
      writingSpec,
      uploads,
      corpus: {
        ...corpusMeta,
        preview: corpus.slice(0, 500),
        hasContent: corpus.trim().length > 0,
      },
      anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
