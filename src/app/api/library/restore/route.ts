import { NextResponse } from "next/server";
import { restoreBackupZip } from "@/lib/backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing backup zip file" }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      return NextResponse.json(
        { error: "Please upload a .zip backup from Download backup" },
        { status: 400 },
      );
    }
    if (file.size > 80 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Backup too large (max 80MB)" },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await restoreBackupZip(buffer);
    return NextResponse.json({
      ok: true,
      ...result,
      message: `Restored ${result.dataFiles} data file(s) and ${result.applicationFiles} application file(s).`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
