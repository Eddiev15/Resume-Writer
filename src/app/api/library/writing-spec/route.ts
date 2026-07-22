import { NextResponse } from "next/server";
import { saveWritingSpecMarkdown } from "@/lib/library-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Missing file" }, { status: 400 });
      }
      const text = await file.text();
      const result = await saveWritingSpecMarkdown(text, file.name || "writing-spec.md");
      return NextResponse.json(result);
    }

    const body = (await req.json()) as { markdown?: string; filename?: string };
    if (!body.markdown) {
      return NextResponse.json({ error: "Missing markdown" }, { status: 400 });
    }
    const result = await saveWritingSpecMarkdown(
      body.markdown,
      body.filename || "writing-spec.md",
    );
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
