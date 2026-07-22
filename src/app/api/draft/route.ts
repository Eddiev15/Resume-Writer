import { NextResponse } from "next/server";
import { z } from "zod";
import {
  editBlockText,
  editBulletText,
  loadDraft,
  persistDraft,
  swapBlock,
  swapBullet,
  type BlockPath,
} from "@/lib/draft";
import { ApplicationDraftSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BlockPathSchema = z.union([
  z.object({ section: z.literal("summary") }),
  z.object({ section: z.literal("skills") }),
  z.object({
    section: z.literal("cover"),
    part: z.enum(["opener", "closer"]),
  }),
  z.object({
    section: z.literal("cover"),
    part: z.literal("proof"),
    index: z.number().int().nonnegative(),
  }),
]);

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("load"),
    id: z.string(),
  }),
  z.object({
    action: z.literal("save"),
    draft: ApplicationDraftSchema,
  }),
  z.object({
    action: z.literal("swapBullet"),
    id: z.string(),
    roleId: z.string(),
    currentBulletId: z.string(),
    nextBulletId: z.string(),
  }),
  z.object({
    action: z.literal("editBullet"),
    id: z.string(),
    roleId: z.string(),
    bulletId: z.string(),
    text: z.string().min(1),
  }),
  z.object({
    action: z.literal("swapBlock"),
    id: z.string(),
    path: BlockPathSchema,
    nextBlockId: z.string(),
  }),
  z.object({
    action: z.literal("editBlock"),
    id: z.string(),
    path: BlockPathSchema,
    text: z.string().min(1),
  }),
]);

export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }
    const draft = await loadDraft(id);
    return NextResponse.json({ draft });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 404 });
  }
}

export async function POST(req: Request) {
  try {
    const body = ActionSchema.parse(await req.json());

    if (body.action === "load") {
      const draft = await loadDraft(body.id);
      return NextResponse.json({ draft });
    }

    if (body.action === "save") {
      const draft = await persistDraft(body.draft);
      return NextResponse.json({ draft });
    }

    const draft = await loadDraft(body.id);

    if (body.action === "swapBullet") {
      const updated = await swapBullet(
        draft,
        body.roleId,
        body.currentBulletId,
        body.nextBulletId,
      );
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "editBullet") {
      const updated = await editBulletText(
        draft,
        body.roleId,
        body.bulletId,
        body.text,
      );
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "swapBlock") {
      const updated = await swapBlock(
        draft,
        body.path as BlockPath,
        body.nextBlockId,
      );
      return NextResponse.json({ draft: updated });
    }

    const updated = await editBlockText(
      draft,
      body.path as BlockPath,
      body.text,
    );
    return NextResponse.json({ draft: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
