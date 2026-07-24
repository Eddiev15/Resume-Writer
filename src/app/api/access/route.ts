import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { dataPath } from "@/lib/paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const raw = await readFile(dataPath("public-url.json"), "utf8");
    const parsed = JSON.parse(raw) as {
      url?: string;
      via?: string;
      updatedAt?: string;
    };
    if (!parsed.url) {
      return NextResponse.json(
        {
          url: null,
          message:
            "No public URL yet. Run scripts/public-access.sh or deploy to Render.",
        },
        { status: 404 },
      );
    }
    return NextResponse.json({
      url: parsed.url,
      via: parsed.via ?? "tunnel",
      updatedAt: parsed.updatedAt ?? null,
      note:
        "Tunnel URLs change when restarted. For permanent access, deploy on Render (README).",
    });
  } catch {
    return NextResponse.json(
      {
        url: null,
        message:
          "No public URL file. For hassle-free access, deploy to Render with a fixed https://….onrender.com URL.",
      },
      { status: 404 },
    );
  }
}
