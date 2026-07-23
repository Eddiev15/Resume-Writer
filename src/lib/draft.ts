import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { applyTemplateVars, loadAssetLibrary } from "./assets";
import { applicationsPath } from "./paths";
import {
  ApplicationDraftSchema,
  type ApplicationDraft,
  type SelectedBlock,
  type SelectedBullet,
} from "./types";

function draftDir(id: string): string {
  return applicationsPath(id);
}

function draftFile(id: string): string {
  return path.join(draftDir(id), "draft.json");
}

export async function saveDraft(draft: ApplicationDraft): Promise<string> {
  const parsed = ApplicationDraftSchema.parse(draft);
  const dir = draftDir(parsed.id);
  await mkdir(dir, { recursive: true });
  const file = draftFile(parsed.id);
  await writeFile(file, JSON.stringify(parsed, null, 2), "utf8");
  return file;
}

export async function loadDraft(id: string): Promise<ApplicationDraft> {
  const raw = await readFile(draftFile(id), "utf8");
  return ApplicationDraftSchema.parse(JSON.parse(raw));
}

export async function persistDraft(
  draft: ApplicationDraft,
): Promise<ApplicationDraft> {
  const parsed = ApplicationDraftSchema.parse(draft);
  await saveDraft(parsed);
  return parsed;
}

function refreshAlternatesForBullet(
  bullet: SelectedBullet,
  pool: SelectedBullet["alternates"],
  excludeId: string,
): SelectedBullet["alternates"] {
  return pool
    .filter((a) => a.bulletId !== excludeId)
    .concat(
      bullet.bulletId !== excludeId
        ? [
            {
              bulletId: bullet.bulletId,
              text: bullet.text,
              fitScore: bullet.fitScore,
              fitPercent: bullet.fitPercent,
              whyNotChosen: "Previously selected.",
            },
          ]
        : [],
    )
    .filter(
      (a, i, arr) => arr.findIndex((x) => x.bulletId === a.bulletId) === i,
    )
    .slice(0, 5);
}

export async function swapBullet(
  draft: ApplicationDraft,
  roleId: string,
  currentBulletId: string,
  nextBulletId: string,
): Promise<ApplicationDraft> {
  const library = await loadAssetLibrary();
  const next = structuredClone(draft);

  const role = next.experience.find((r) => r.roleId === roleId);
  if (!role) throw new Error(`Role not found: ${roleId}`);

  const idx = role.bullets.findIndex((b) => b.bulletId === currentBulletId);
  if (idx < 0) throw new Error(`Bullet not found: ${currentBulletId}`);

  const current = role.bullets[idx]!;
  const fromAlt = current.alternates.find((a) => a.bulletId === nextBulletId);
  const fromLibrary = library.bullets.find(
    (b) => b.id === nextBulletId && b.roleId === roleId,
  );

  if (!fromAlt && !fromLibrary) {
    throw new Error(`Alternate bullet not found: ${nextBulletId}`);
  }

  const text = fromAlt?.text ?? fromLibrary!.text;
  const fitScore = fromAlt?.fitScore ?? current.fitScore;
  const priorPool = [
    ...current.alternates,
    {
      bulletId: current.bulletId,
      text: current.text,
      fitScore: current.fitScore,
      fitPercent: current.fitPercent,
      whyNotChosen: "Swapped out by user.",
    },
  ];

  role.bullets[idx] = {
    ...current,
    bulletId: nextBulletId,
    text,
    fitScore,
    fitPercent: fromAlt?.fitPercent ?? current.fitPercent,
    origin: "library",
    approved: false,
    whyChosen: `User selected this alternate (${fromAlt?.fitPercent ?? fitScore}% fit).`,
    whyNotOthers: `Replaced prior bullet ${currentBulletId}.`,
    alternates: refreshAlternatesForBullet(current, priorPool, nextBulletId),
    overridden: true,
    locked: current.locked,
  };

  return persistDraft(next);
}

export async function editBulletText(
  draft: ApplicationDraft,
  roleId: string,
  bulletId: string,
  text: string,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  const role = next.experience.find((r) => r.roleId === roleId);
  if (!role) throw new Error(`Role not found: ${roleId}`);
  const bullet = role.bullets.find((b) => b.bulletId === bulletId);
  if (!bullet) throw new Error(`Bullet not found: ${bulletId}`);
  if (bullet.locked) throw new Error("Bullet is locked.");

  bullet.text = text.trim();
  bullet.overridden = true;
  bullet.whyChosen = `${bullet.whyChosen} (text edited by user)`;
  return persistDraft(next);
}

type BlockPath =
  | { section: "summary" }
  | { section: "skills" }
  | { section: "cover"; part: "opener" | "closer" }
  | { section: "cover"; part: "proof"; index: number };

function resolveBlock(
  draft: ApplicationDraft,
  path: BlockPath,
): SelectedBlock {
  if (path.section === "summary") return draft.summary;
  if (path.section === "skills") return draft.skills;
  if (path.section === "cover" && path.part === "opener") {
    return draft.coverLetter.opener;
  }
  if (path.section === "cover" && path.part === "closer") {
    return draft.coverLetter.closer;
  }
  if (path.section === "cover" && path.part === "proof") {
    const block = draft.coverLetter.proof[path.index];
    if (!block) throw new Error(`Proof block index out of range: ${path.index}`);
    return block;
  }
  throw new Error(`Unknown block path: ${JSON.stringify(path)}`);
}

function setBlock(
  draft: ApplicationDraft,
  path: BlockPath,
  block: SelectedBlock,
) {
  if (path.section === "summary") {
    draft.summary = block;
    return;
  }
  if (path.section === "skills") {
    draft.skills = block;
    return;
  }
  if (path.section === "cover" && path.part === "opener") {
    draft.coverLetter.opener = block;
    return;
  }
  if (path.section === "cover" && path.part === "closer") {
    draft.coverLetter.closer = block;
    return;
  }
  if (path.section === "cover" && path.part === "proof") {
    draft.coverLetter.proof[path.index] = block;
    return;
  }
  throw new Error(`Unknown block path: ${JSON.stringify(path)}`);
}

export async function swapBlock(
  draft: ApplicationDraft,
  path: BlockPath,
  nextBlockId: string,
): Promise<ApplicationDraft> {
  const library = await loadAssetLibrary();
  const next = structuredClone(draft);
  const current = resolveBlock(next, path);
  if (current.locked) throw new Error("Block is locked.");

  const fromAlt = current.alternates.find((a) => a.blockId === nextBlockId);
  const vars = {
    company: next.company || "Company",
    roleTitle: next.roleTitle || "Role",
  };

  let text = fromAlt?.text;
  const fitScore = fromAlt?.fitScore ?? current.fitScore;

  if (!text) {
    if (path.section === "summary") {
      const asset = library.summaries.find((s) => s.id === nextBlockId);
      if (!asset) throw new Error(`Summary not found: ${nextBlockId}`);
      text = asset.text;
    } else if (path.section === "skills") {
      const asset = library.skills.find((s) => s.id === nextBlockId);
      if (!asset) throw new Error(`Skill group not found: ${nextBlockId}`);
      text = `${asset.label}: ${asset.items.join(", ")}`;
    } else {
      const asset = library.coverLetterBlocks.find((b) => b.id === nextBlockId);
      if (!asset) throw new Error(`Cover block not found: ${nextBlockId}`);
      text = applyTemplateVars(asset.text, vars);
    }
  }

  const priorAlt = {
    blockId: current.blockId,
    text: current.text,
    fitScore: current.fitScore,
    fitPercent: current.fitPercent,
  };

  const updated: SelectedBlock = {
    ...current,
    blockId: nextBlockId,
    text,
    fitScore,
    fitPercent: fromAlt?.fitPercent ?? current.fitPercent,
    origin: "library",
    approved: false,
    whyChosen: `User selected this alternate (${fromAlt?.fitPercent ?? fitScore}% fit).`,
    whyNotOthers: `Replaced prior block ${current.blockId}.`,
    alternates: [
      priorAlt,
      ...current.alternates.filter((a) => a.blockId !== nextBlockId),
    ]
      .filter(
        (a, i, arr) => arr.findIndex((x) => x.blockId === a.blockId) === i,
      )
      .slice(0, 5),
    overridden: true,
  };

  if (path.section === "skills") {
    const asset = library.skills.find((s) => s.id === nextBlockId);
    if (asset) updated.skillItems = asset.items;
  }

  setBlock(next, path, updated);
  return persistDraft(next);
}

export async function editBlockText(
  draft: ApplicationDraft,
  path: BlockPath,
  text: string,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  const block = resolveBlock(next, path);
  if (block.locked) throw new Error("Block is locked.");
  block.text = text.trim();
  block.overridden = true;
  block.whyChosen = `${block.whyChosen} (text edited by user)`;
  setBlock(next, path, block);
  return persistDraft(next);
}

export async function approveBlock(
  draft: ApplicationDraft,
  path: BlockPath,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  const block = resolveBlock(next, path);
  block.approved = true;
  block.locked = true;
  setBlock(next, path, block);
  return persistDraft(next);
}

export async function unapproveBlock(
  draft: ApplicationDraft,
  path: BlockPath,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  const block = resolveBlock(next, path);
  block.approved = false;
  block.locked = false;
  setBlock(next, path, block);
  next.approved = false;
  return persistDraft(next);
}

export async function approveBullet(
  draft: ApplicationDraft,
  roleId: string,
  bulletId: string,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  const role = next.experience.find((r) => r.roleId === roleId);
  if (!role) throw new Error(`Role not found: ${roleId}`);
  const bullet = role.bullets.find((b) => b.bulletId === bulletId);
  if (!bullet) throw new Error(`Bullet not found: ${bulletId}`);
  bullet.approved = true;
  bullet.locked = true;
  return persistDraft(next);
}

export async function unapproveBullet(
  draft: ApplicationDraft,
  roleId: string,
  bulletId: string,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  const role = next.experience.find((r) => r.roleId === roleId);
  if (!role) throw new Error(`Role not found: ${roleId}`);
  const bullet = role.bullets.find((b) => b.bulletId === bulletId);
  if (!bullet) throw new Error(`Bullet not found: ${bulletId}`);
  bullet.approved = false;
  bullet.locked = false;
  next.approved = false;
  return persistDraft(next);
}

export async function approveDraft(
  draft: ApplicationDraft,
): Promise<ApplicationDraft> {
  const next = structuredClone(draft);
  next.approved = true;
  next.summary.approved = true;
  next.summary.locked = true;
  next.skills.approved = true;
  next.skills.locked = true;
  next.coverLetter.opener.approved = true;
  next.coverLetter.opener.locked = true;
  next.coverLetter.closer.approved = true;
  next.coverLetter.closer.locked = true;
  for (const proof of next.coverLetter.proof) {
    proof.approved = true;
    proof.locked = true;
  }
  for (const role of next.experience) {
    for (const bullet of role.bullets) {
      bullet.approved = true;
      bullet.locked = true;
    }
  }
  return persistDraft(next);
}

export async function rewriteSlot(
  draft: ApplicationDraft,
  target: Parameters<
    typeof import("./agent/pipeline").rewriteDraftSlot
  >[0]["target"],
  hint?: string,
): Promise<ApplicationDraft> {
  const { rewriteDraftSlot } = await import("./agent/pipeline");
  const updated = await rewriteDraftSlot({ draft, target, hint });
  return persistDraft(updated);
}

export type { BlockPath };
