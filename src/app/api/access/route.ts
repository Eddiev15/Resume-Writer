import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { dataPath } from "@/lib/paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AccessPayload = {
  url: string | null;
  via: "render" | "public_env" | "tunnel" | "none";
  updatedAt: string | null;
  permanent: boolean;
  note: string;
};

function permanentUrl(): { url: string; via: "render" | "public_env" } | null {
  const explicit = process.env.PUBLIC_APP_URL?.trim();
  if (explicit) return { url: explicit.replace(/\/$/, ""), via: "public_env" };
  const render = process.env.RENDER_EXTERNAL_URL?.trim();
  if (render) return { url: render.replace(/\/$/, ""), via: "render" };
  return null;
}

export async function GET() {
  const permanent = permanentUrl();
  if (permanent) {
    const body: AccessPayload = {
      url: permanent.url,
      via: permanent.via,
      updatedAt: new Date().toISOString(),
      permanent: true,
      note: "Bookmark this URL. Open it whenever you need the app (Render cold start may take 30–60s on Free).",
    };
    return NextResponse.json(body);
  }

  try {
    const raw = await readFile(dataPath("public-url.json"), "utf8");
    const parsed = JSON.parse(raw) as {
      url?: string;
      via?: string;
      updatedAt?: string;
    };
    if (parsed.url) {
      const body: AccessPayload = {
        url: parsed.url,
        via: "tunnel",
        updatedAt: parsed.updatedAt ?? null,
        permanent: false,
        note: "Temporary agent/dev tunnel only — not for daily use. Deploy to Render for a permanent bookmark (see DEPLOY.md).",
      };
      return NextResponse.json(body);
    }
  } catch {
    // no tunnel file
  }

  const body: AccessPayload = {
    url: null,
    via: "none",
    updatedAt: null,
    permanent: false,
    note: "No permanent URL configured. Deploy with render.yaml (DEPLOY.md), or set PUBLIC_APP_URL.",
  };
  return NextResponse.json(body, { status: 404 });
}
