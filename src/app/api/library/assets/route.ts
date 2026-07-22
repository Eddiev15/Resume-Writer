import { NextResponse } from "next/server";
import { z } from "zod";
import { upsertAssets } from "@/lib/library-persist";
import {
  BulletAssetSchema,
  CoverLetterBlockSchema,
  RoleSchema,
  SkillGroupSchema,
  SummaryAssetSchema,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  replace: z.boolean().optional(),
  roles: z.array(RoleSchema).optional(),
  bullets: z.array(BulletAssetSchema).optional(),
  summaries: z.array(SummaryAssetSchema).optional(),
  skills: z.array(SkillGroupSchema).optional(),
  coverLetterBlocks: z.array(CoverLetterBlockSchema).optional(),
});

export async function POST(req: Request) {
  try {
    const body = BodySchema.parse(await req.json());
    const library = await upsertAssets(body);
    return NextResponse.json({ library });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
