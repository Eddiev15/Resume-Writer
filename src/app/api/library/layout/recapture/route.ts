import { NextResponse } from "next/server";
import { recaptureLayoutFromLastUpload } from "@/lib/agent/layout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function POST() {
  try {
    const layout = await recaptureLayoutFromLastUpload();
    return NextResponse.json({
      layout: {
        sourceFilename: layout.sourceFilename,
        capturedAt: layout.capturedAt,
        headerStyle: layout.headerStyle,
        notes: layout.notes,
        hasTemplate: layout.hasTemplate,
      },
      message: `Format guide re-captured from ${layout.sourceFilename}.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
