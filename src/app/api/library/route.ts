import { NextResponse } from "next/server";
import { loadAssetLibrary } from "@/lib/assets";
import { loadProfile } from "@/lib/profile";
import { loadWritingSpec } from "@/lib/writing-spec";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [library, profile, writingSpec] = await Promise.all([
      loadAssetLibrary(),
      loadProfile(),
      loadWritingSpec(),
    ]);
    return NextResponse.json({ library, profile, writingSpec });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
