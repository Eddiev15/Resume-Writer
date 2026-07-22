import { NextResponse } from "next/server";
import {
  canRunHeadedBrowser,
  detectAtsProvider,
  isSupportedAtsUrl,
} from "@/lib/apply/ats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Capability probe for the Export UI (local headed fill). */
export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url") || "";
  const display = canRunHeadedBrowser();
  const supported = isSupportedAtsUrl(url);
  return NextResponse.json({
    canRunHeaded: display.ok,
    reason: display.reason ?? null,
    supportedAts: supported,
    provider: supported ? detectAtsProvider(url) : null,
  });
}
