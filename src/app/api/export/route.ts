import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { NextResponse } from "next/server";
import { z } from "zod";
import { loadDraft } from "@/lib/draft";
import { exportPdfs } from "@/lib/pdf";
import path from "path";
import { Readable } from "stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  id: z.string(),
  file: z.enum(["resume.pdf", "cover-letter.pdf", "both"]).default("both"),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const draft = await loadDraft(body.id);
    const exported = await exportPdfs(draft);

    if (body.file === "resume.pdf" || body.file === "cover-letter.pdf") {
      const filePath =
        body.file === "resume.pdf"
          ? exported.resumePdfPath
          : exported.coverPdfPath;
      const data = await stat(filePath);
      const stream = Readable.toWeb(
        createReadStream(filePath),
      ) as ReadableStream;
      return new NextResponse(stream, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(data.size),
          "Content-Disposition": `attachment; filename="${path.basename(filePath)}"`,
        },
      });
    }

    return NextResponse.json({
      id: draft.id,
      resumePdf: `/api/export?id=${draft.id}&file=resume.pdf`,
      coverPdf: `/api/export?id=${draft.id}&file=cover-letter.pdf`,
      paths: exported,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    const file = url.searchParams.get("file") ?? "resume.pdf";
    if (!id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }
    if (file !== "resume.pdf" && file !== "cover-letter.pdf") {
      return NextResponse.json({ error: "Invalid file" }, { status: 400 });
    }

    const draft = await loadDraft(id);
    const exported = await exportPdfs(draft);
    const filePath =
      file === "resume.pdf" ? exported.resumePdfPath : exported.coverPdfPath;
    const data = await stat(filePath);
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new NextResponse(stream, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(data.size),
        "Content-Disposition": `attachment; filename="${path.basename(filePath)}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
