import { NextResponse } from "next/server";
import { loadActiveLayout } from "@/lib/agent/layout";
import { loadAssetLibrary } from "@/lib/assets";
import { durableMemorySummary } from "@/lib/backup";
import {
  loadCorpusMeta,
  loadExperienceCorpus,
} from "@/lib/experience-corpus";
import { loadProfile } from "@/lib/profile";
import { ensureDataDirs } from "@/lib/paths";
import { loadWritingSpec } from "@/lib/writing-spec";
import { loadUploadManifest } from "@/lib/library-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureDataDirs();
    const [
      library,
      profile,
      writingSpec,
      uploads,
      corpusMeta,
      corpus,
      layout,
      durable,
    ] = await Promise.all([
      loadAssetLibrary(),
      loadProfile(),
      loadWritingSpec(),
      loadUploadManifest(),
      loadCorpusMeta(),
      loadExperienceCorpus(),
      loadActiveLayout(),
      durableMemorySummary(),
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
      layout: layout
        ? {
            sourceFilename: layout.sourceFilename,
            capturedAt: layout.capturedAt,
            headerStyle: layout.headerStyle,
            notes: layout.notes,
          }
        : null,
      durable,
      anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
