import { NextResponse } from "next/server";
import { z } from "zod";
import {
  approveBlock,
  approveBullet,
  approveDraft,
  editBlockText,
  editBulletText,
  loadDraft,
  persistDraft,
  rewriteSlot,
  swapBlock,
  swapBullet,
  unapproveBlock,
  unapproveBullet,
  type BlockPath,
} from "@/lib/draft";
import { ApplicationDraftSchema } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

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

const RewriteTargetSchema = z.union([
  z.object({ type: z.literal("summary") }),
  z.object({ type: z.literal("skills") }),
  z.object({
    type: z.literal("bullet"),
    roleId: z.string(),
    bulletId: z.string(),
  }),
  z.object({
    type: z.literal("cover"),
    part: z.enum(["opener", "closer", "proof"]),
    index: z.number().int().nonnegative().optional(),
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
  z.object({
    action: z.literal("approveBlock"),
    id: z.string(),
    path: BlockPathSchema,
  }),
  z.object({
    action: z.literal("unapproveBlock"),
    id: z.string(),
    path: BlockPathSchema,
  }),
  z.object({
    action: z.literal("approveBullet"),
    id: z.string(),
    roleId: z.string(),
    bulletId: z.string(),
  }),
  z.object({
    action: z.literal("unapproveBullet"),
    id: z.string(),
    roleId: z.string(),
    bulletId: z.string(),
  }),
  z.object({
    action: z.literal("approveDraft"),
    id: z.string(),
  }),
  z.object({
    action: z.literal("rewrite"),
    id: z.string(),
    target: RewriteTargetSchema,
    hint: z.string().optional(),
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

    if (body.action === "editBlock") {
      const updated = await editBlockText(
        draft,
        body.path as BlockPath,
        body.text,
      );
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "approveBlock") {
      const updated = await approveBlock(draft, body.path as BlockPath);
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "unapproveBlock") {
      const updated = await unapproveBlock(draft, body.path as BlockPath);
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "approveBullet") {
      const updated = await approveBullet(draft, body.roleId, body.bulletId);
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "unapproveBullet") {
      const updated = await unapproveBullet(
        draft,
        body.roleId,
        body.bulletId,
      );
      return NextResponse.json({ draft: updated });
    }

    if (body.action === "approveDraft") {
      const updated = await approveDraft(draft);
      return NextResponse.json({ draft: updated });
    }

    const updated = await rewriteSlot(draft, body.target, body.hint);
    return NextResponse.json({ draft: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
