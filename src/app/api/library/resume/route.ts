import { NextResponse } from "next/server";
import { importResumePdf } from "@/lib/library-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    const replaceLibrary = String(form.get("replaceLibrary") || "") === "true";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing PDF file" }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json(
        { error: "Please upload a PDF resume" },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.byteLength > 12 * 1024 * 1024) {
      return NextResponse.json(
        { error: "PDF too large (max 12MB)" },
        { status: 400 },
      );
    }

    const result = await importResumePdf({
      buffer,
      filename: file.name,
      replaceLibrary,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
