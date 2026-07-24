import { z } from "zod";
import {
  applyTemplateVars,
  loadAssetLibrary,
  scoreAgainstSignals,
  type AssetLibrary,
} from "../assets";
import { anthropicConfigured, claudeJson } from "../anthropic-client";
import { loadExperienceCorpus } from "../experience-corpus";
import { upsertAssets } from "../library-persist";
import { loadWritingSpec } from "../writing-spec";
import {
  AgentTraceSchema,
  BulletAssetSchema,
  CoverLetterBlockSchema,
  FIT_PERCENT_THRESHOLD,
  JobProfileSchema,
  SkillGroupSchema,
  SummaryAssetSchema,
  SkillStatementSchema,
  type AgentStep,
  type AgentTrace,
  type ApplicationDraft,
  type JobProfile,
  type JobSignals,
  type SelectedBlock,
  type SelectedBullet,
  type SkillGroup,
  type SkillStatement,
} from "../types";
import {
  clampPercent,
  heuristicFitPercent,
  meetsFitThreshold,
} from "./fit";
import { loadActiveLayout, type LayoutSpec } from "./layout";

/** Cap auto-revise targets — each used to be a separate Claude call. */
const MAX_QA_REVISE_TARGETS = 3;

/** Keep QA judge prompts small; huge corpus/HTML was the main latency sink. */
const QA_WRITING_SPEC_CHARS = 2500;
const QA_CORPUS_CHARS = 8000;

const QaReviseTargetSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("summary"),
    instruction: z.string(),
  }),
  z.object({
    type: z.literal("skills"),
    instruction: z.string(),
  }),
  z.object({
    type: z.literal("bullet"),
    roleId: z.string(),
    bulletId: z.string(),
    instruction: z.string(),
  }),
  z.object({
    type: z.literal("cover"),
    part: z.enum(["opener", "closer", "proof"]),
    index: z.number().int().nonnegative().optional(),
    instruction: z.string(),
  }),
]);

const QaVerdictSchema = z.object({
  pass: z.boolean(),
  groundingIssues: z.array(z.string()).default([]),
  qualityIssues: z.array(z.string()).default([]),
  aestheticIssues: z.array(z.string()).default([]),
  reviseTargets: z.array(QaReviseTargetSchema).default([]),
  notes: z.array(z.string()).default([]),
});

type QaVerdict = z.infer<typeof QaVerdictSchema>;
type QaReviseTarget = z.infer<typeof QaReviseTargetSchema>;

export type AgentGenerateInput = {
  postingText: string;
  sourceUrl?: string;
  intakeMethod?: ApplicationDraft["intakeMethod"];
  company?: string;
  roleTitle?: string;
  notes?: string;
  onProgress?: (trace: AgentTrace) => void;
};

const ScoredItemSchema = z.object({
  id: z.string(),
  fitPercent: z.number(),
  why: z.string().default(""),
});

const ScourResultSchema = z.object({
  summary: z.array(ScoredItemSchema).default([]),
  skills: z.array(ScoredItemSchema).default([]),
  bulletsByRole: z.record(z.string(), z.array(ScoredItemSchema)).default({}),
  coverOpener: z.array(ScoredItemSchema).default([]),
  coverProof: z.array(ScoredItemSchema).default([]),
  coverCloser: z.array(ScoredItemSchema).default([]),
});

type ScourResult = z.infer<typeof ScourResultSchema>;

const AuthoredPayloadSchema = z.object({
  summaries: z.array(SummaryAssetSchema).default([]),
  skills: z.array(SkillGroupSchema).default([]),
  bullets: z.array(BulletAssetSchema).default([]),
  coverLetterBlocks: z.array(CoverLetterBlockSchema).default([]),
  notes: z.array(z.string()).default([]),
});

function normalizeCoverKind(
  raw: unknown,
): "opener" | "proof" | "closer" | null {
  const value = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (value === "opener" || value === "opening" || value === "intro") {
    return "opener";
  }
  if (
    value === "proof" ||
    value === "body" ||
    value === "middle" ||
    value === "paragraph"
  ) {
    return "proof";
  }
  if (
    value === "closer" ||
    value === "closing" ||
    value === "close" ||
    value === "conclusion"
  ) {
    return "closer";
  }
  return null;
}

/** Coerce/filter Claude authored JSON so one bad field doesn't kill the run. */
function normalizeAuthoredPayload(raw: unknown): z.infer<typeof AuthoredPayloadSchema> {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const summaries = Array.isArray(obj.summaries)
    ? obj.summaries.flatMap((item) => {
        const parsed = SummaryAssetSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];

  const skills = Array.isArray(obj.skills)
    ? obj.skills.flatMap((item) => {
        const parsed = SkillGroupSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];

  const bullets = Array.isArray(obj.bullets)
    ? obj.bullets.flatMap((item) => {
        const parsed = BulletAssetSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      })
    : [];

  const coverLetterBlocks = Array.isArray(obj.coverLetterBlocks)
    ? obj.coverLetterBlocks.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const block = item as Record<string, unknown>;
        const kind = normalizeCoverKind(block.kind);
        if (!kind) return [];
        const parsed = CoverLetterBlockSchema.safeParse({ ...block, kind });
        return parsed.success ? [parsed.data] : [];
      })
    : [];

  const notes = Array.isArray(obj.notes)
    ? obj.notes.filter((n): n is string => typeof n === "string")
    : [];

  return AuthoredPayloadSchema.parse({
    summaries,
    skills,
    bullets,
    coverLetterBlocks,
    notes,
  });
}

function newDraftId(): string {
  return `app_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const STOPWORDS = new Set([
  "with",
  "from",
  "that",
  "this",
  "have",
  "been",
  "were",
  "their",
  "about",
  "into",
  "through",
  "using",
  "across",
  "while",
  "where",
  "which",
  "would",
  "could",
  "should",
  "company",
  "role",
  "team",
  "teams",
  "product",
  "products",
  "platform",
  "systems",
  "system",
  "led",
  "built",
  "drove",
  "owned",
  "managed",
]);

function buildGroundingHaystack(
  experienceCorpus: string,
  library: AssetLibrary,
): string {
  const parts = [experienceCorpus];
  for (const role of library.roles) {
    parts.push(role.company, role.title, role.location ?? "", role.summary ?? "");
  }
  for (const s of library.summaries) parts.push(s.text);
  for (const sk of library.skills) {
    parts.push(sk.label, ...sk.items);
  }
  for (const b of library.bullets) parts.push(b.text, ...(b.metrics ?? []));
  for (const c of library.coverLetterBlocks) parts.push(c.text);
  return parts.join("\n").toLowerCase();
}

function extractDistinctiveClaims(text: string): string[] {
  const claims: string[] = [];
  const metricRe =
    /\$[\d,.]+[mkb]?|\b\d{1,3}(?:,\d{3})+(?:\+)?%?|\b\d+(?:\.\d+)?%|\b\d+\+?\s*(?:users|customers|engineers|employees|teams|years|months)/gi;
  for (const m of text.matchAll(metricRe)) {
    claims.push(m[0].trim());
  }
  const properRe =
    /\b([A-Z][a-zA-Z0-9&./-]{1,}(?:\s+[A-Z][a-zA-Z0-9&./-]{1,}){1,4})\b/g;
  for (const m of text.matchAll(properRe)) {
    const phrase = m[1]!.trim();
    if (phrase.length < 4) continue;
    if (/^(I|The|A|An|My|Our|This|That|Senior|Product|Manager)\b/.test(phrase)) {
      continue;
    }
    claims.push(phrase);
  }
  return claims;
}

function claimSupported(claim: string, haystack: string): boolean {
  const normalized = claim.toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized) return true;
  if (haystack.includes(normalized)) return true;
  const compact = normalized.replace(/[\s,]/g, "");
  if (compact.length >= 3 && haystack.replace(/[\s,]/g, "").includes(compact)) {
    return true;
  }
  // Allow soft overlap for multi-word phrases (all significant tokens present).
  const tokens = normalized
    .split(/[^a-z0-9$%+]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  if (tokens.length === 0) return true;
  const hit = tokens.filter((t) => haystack.includes(t)).length;
  return hit / tokens.length >= 0.75;
}

function textGrounded(
  text: string,
  haystack: string,
): { ok: boolean; unsupported: string[] } {
  const unsupported = extractDistinctiveClaims(text).filter(
    (c) => !claimSupported(c, haystack),
  );
  return { ok: unsupported.length === 0, unsupported };
}

function filterGroundedAuthored(
  authored: z.infer<typeof AuthoredPayloadSchema>,
  library: AssetLibrary,
  experienceCorpus: string,
): {
  kept: z.infer<typeof AuthoredPayloadSchema>;
  droppedNotes: string[];
} {
  const haystack = buildGroundingHaystack(experienceCorpus, library);
  const roleIds = new Set(library.roles.map((r) => r.id));
  const droppedNotes: string[] = [];

  const summaries = authored.summaries.filter((s) => {
    const check = textGrounded(s.text, haystack);
    if (!check.ok) {
      droppedNotes.push(
        `Dropped summary ${s.id}: unsupported claims (${check.unsupported.slice(0, 3).join("; ")}).`,
      );
      return false;
    }
    return s.text.trim().length > 0;
  });

  const skills = authored.skills.filter((sk) => {
    const check = textGrounded(
      `${sk.label}: ${sk.items.join(", ")}`,
      haystack,
    );
    if (!check.ok) {
      droppedNotes.push(
        `Dropped skills ${sk.id}: unsupported items (${check.unsupported.slice(0, 3).join("; ")}).`,
      );
      return false;
    }
    return sk.items.length > 0;
  });

  const bullets = authored.bullets.filter((b) => {
    if (!roleIds.has(b.roleId)) {
      droppedNotes.push(
        `Dropped bullet ${b.id}: unknown roleId ${b.roleId}.`,
      );
      return false;
    }
    const check = textGrounded(b.text, haystack);
    if (!check.ok) {
      droppedNotes.push(
        `Dropped bullet ${b.id}: unsupported claims (${check.unsupported.slice(0, 3).join("; ")}).`,
      );
      return false;
    }
    return b.text.trim().length > 0;
  });

  const coverLetterBlocks = authored.coverLetterBlocks.filter((c) => {
    // Template vars like {{company}} are fine; strip before check.
    const plain = c.text.replace(/\{\{[^}]+\}\}/g, " ");
    const check = textGrounded(plain, haystack);
    if (!check.ok) {
      droppedNotes.push(
        `Dropped cover ${c.id}: unsupported claims (${check.unsupported.slice(0, 3).join("; ")}).`,
      );
      return false;
    }
    return c.text.trim().length > 0;
  });

  return {
    kept: AuthoredPayloadSchema.parse({
      summaries,
      skills,
      bullets,
      coverLetterBlocks,
      notes: [...authored.notes, ...droppedNotes],
    }),
    droppedNotes,
  };
}

function step(
  id: string,
  label: string,
  status: AgentStep["status"],
  detail = "",
): AgentStep {
  return {
    id,
    label,
    status,
    detail,
    at: new Date().toISOString(),
  };
}

function upsertStep(
  trace: AgentTrace,
  next: AgentStep,
  onProgress?: (trace: AgentTrace) => void,
): void {
  const idx = trace.steps.findIndex((s) => s.id === next.id);
  if (idx >= 0) trace.steps[idx] = next;
  else trace.steps.push(next);
  try {
    onProgress?.(trace);
  } catch (err) {
    console.warn(
      "[pipeline] onProgress failed:",
      err instanceof Error ? err.message : err,
    );
  }
}

function signalsFromProfile(profile: JobProfile): JobSignals {
  return {
    title: profile.title,
    company: profile.company,
    themes: profile.themes,
    requiredSkills: profile.requiredSkills,
    keywords: profile.keywords,
    seniority: profile.seniority,
    summary: profile.summary,
  };
}

async function buildJobProfile(
  input: AgentGenerateInput,
): Promise<JobProfile> {
  return claudeJson({
    system: `You build a targeting job profile from a posting for resume tailoring.
Return JSON only. Be specific about must-haves vs nice-to-haves. Do not invent company facts beyond the posting.`,
    user: JSON.stringify(
      {
        hints: {
          title: input.roleTitle,
          company: input.company,
          notes: input.notes,
        },
        postingText: input.postingText.slice(0, 14000),
        shape: {
          title: "",
          company: "",
          themes: [],
          requiredSkills: [],
          keywords: [],
          seniority: "",
          summary: "",
          mustHaves: [],
          niceToHaves: [],
          targetNarrative: "1-3 sentences on how a strong candidate should position",
        },
      },
      null,
      2,
    ),
    parse: (v) =>
      JobProfileSchema.parse({
        ...(typeof v === "object" && v ? v : {}),
        title:
          (v as { title?: string })?.title ||
          input.roleTitle ||
          "",
        company:
          (v as { company?: string })?.company ||
          input.company ||
          "",
      }),
  });
}

async function scourInventory(
  library: AssetLibrary,
  profile: JobProfile,
  postingText: string,
): Promise<ScourResult> {
  const signals = signalsFromProfile(profile);
  const pre = heuristicScour(library, profile, postingText);

  const clip = (text: string, n = 160) =>
    text.length > n ? `${text.slice(0, n)}…` : text;

  const takeIds = (items: { id: string }[], n: number) =>
    new Set(items.slice(0, n).map((i) => i.id));

  const summaryIds = takeIds(pre.summary, 6);
  const skillIds = takeIds(pre.skills, 8);
  const openerIds = takeIds(pre.coverOpener, 4);
  const proofIds = takeIds(pre.coverProof, 6);
  const closerIds = takeIds(pre.coverCloser, 4);

  const bulletIds = new Set<string>();
  for (const role of library.roles) {
    for (const item of (pre.bulletsByRole[role.id] ?? []).slice(0, 8)) {
      bulletIds.add(item.id);
    }
  }

  // Compact candidate pool so Claude's scoring JSON cannot blow max_tokens.
  const compact = {
    summaries: library.summaries
      .filter((s) => summaryIds.has(s.id))
      .map((s) => ({
        id: s.id,
        text: clip(s.text),
        themes: s.themes.slice(0, 6),
        keywords: s.keywords.slice(0, 8),
        heuristicFit: pre.summary.find((x) => x.id === s.id)?.fitPercent ?? 0,
      })),
    skills: library.skills
      .filter((s) => skillIds.has(s.id))
      .map((s) => ({
        id: s.id,
        label: s.label,
        items: s.items.slice(0, 12),
        themes: s.themes.slice(0, 6),
        keywords: s.keywords.slice(0, 8),
        heuristicFit: pre.skills.find((x) => x.id === s.id)?.fitPercent ?? 0,
      })),
    roles: library.roles.map((r) => ({
      id: r.id,
      company: r.company,
      title: r.title,
    })),
    bullets: library.bullets
      .filter((b) => bulletIds.has(b.id))
      .map((b) => ({
        id: b.id,
        roleId: b.roleId,
        text: clip(b.text),
        themes: b.themes.slice(0, 6),
        keywords: b.keywords.slice(0, 8),
        heuristicFit:
          (pre.bulletsByRole[b.roleId] ?? []).find((x) => x.id === b.id)
            ?.fitPercent ?? 0,
      })),
    coverLetterBlocks: library.coverLetterBlocks
      .filter(
        (b) =>
          (b.kind === "opener" && openerIds.has(b.id)) ||
          (b.kind === "proof" && proofIds.has(b.id)) ||
          (b.kind === "closer" && closerIds.has(b.id)),
      )
      .map((b) => ({
        id: b.id,
        kind: b.kind,
        text: clip(b.text),
        themes: b.themes.slice(0, 6),
        keywords: b.keywords.slice(0, 8),
      })),
  };

  void signals;

  return claudeJson({
    system: `You score recyclable resume components for fit to a job profile.
Return ONE compact JSON object only (no markdown). fitPercent is 0-100.
Be strict: 80+ means clear evidence from the component text. Score only provided ids.
Keep each "why" ≤12 words. At most 5 items per list (and ≤4 bullets per role).`,
    maxTokens: 12288,
    retries: 1,
    user: JSON.stringify({
      fitThreshold: FIT_PERCENT_THRESHOLD,
      jobProfile: profile,
      postingText: postingText.slice(0, 6000),
      library: compact,
      shape: {
        summary: [{ id: "", fitPercent: 0, why: "" }],
        skills: [{ id: "", fitPercent: 0, why: "" }],
        bulletsByRole: { roleId: [{ id: "", fitPercent: 0, why: "" }] },
        coverOpener: [{ id: "", fitPercent: 0, why: "" }],
        coverProof: [{ id: "", fitPercent: 0, why: "" }],
        coverCloser: [{ id: "", fitPercent: 0, why: "" }],
      },
      instructions:
        "Score the provided candidates. Prefer high-evidence assets. Compact JSON.",
    }),
    parse: (v) => {
      const parsed = ScourResultSchema.parse(v);
      const clampList = (items: z.infer<typeof ScoredItemSchema>[]) =>
        items
          .map((i) => ({ ...i, fitPercent: clampPercent(i.fitPercent) }))
          .sort((a, b) => b.fitPercent - a.fitPercent)
          .slice(0, 5);
      const bulletsByRole: ScourResult["bulletsByRole"] = {};
      for (const [roleId, items] of Object.entries(parsed.bulletsByRole)) {
        bulletsByRole[roleId] = clampList(items).slice(0, 4);
      }
      // Ensure every role has at least heuristic fallbacks if Claude omitted it
      for (const role of library.roles) {
        if (!bulletsByRole[role.id]?.length) {
          bulletsByRole[role.id] = (pre.bulletsByRole[role.id] ?? []).slice(
            0,
            4,
          );
        }
      }
      return {
        summary: clampList(parsed.summary).length
          ? clampList(parsed.summary)
          : pre.summary.slice(0, 5),
        skills: clampList(parsed.skills).length
          ? clampList(parsed.skills)
          : pre.skills.slice(0, 5),
        bulletsByRole,
        coverOpener: clampList(parsed.coverOpener).length
          ? clampList(parsed.coverOpener)
          : pre.coverOpener.slice(0, 5),
        coverProof: clampList(parsed.coverProof).length
          ? clampList(parsed.coverProof)
          : pre.coverProof.slice(0, 5),
        coverCloser: clampList(parsed.coverCloser).length
          ? clampList(parsed.coverCloser)
          : pre.coverCloser.slice(0, 5),
      };
    },
  });
}

function heuristicScour(
  library: AssetLibrary,
  profile: JobProfile,
  postingText: string,
): ScourResult {
  const signals = signalsFromProfile(profile);
  const rank = <T extends { id: string }>(
    items: T[],
    toAsset: (item: T) => {
      themes?: string[];
      keywords?: string[];
      text?: string;
      items?: string[];
    },
  ) =>
    items
      .map((item) => {
        const asset = toAsset(item);
        return {
          id: item.id,
          fitPercent: heuristicFitPercent(asset, signals, postingText),
          why: `Heuristic lexical fit ${heuristicFitPercent(asset, signals, postingText)}%.`,
        };
      })
      .sort((a, b) => b.fitPercent - a.fitPercent);

  const bulletsByRole: ScourResult["bulletsByRole"] = {};
  for (const role of library.roles) {
    bulletsByRole[role.id] = rank(
      library.bullets.filter((b) => b.roleId === role.id),
      (b) => b,
    );
  }

  return {
    summary: rank(library.summaries, (s) => s),
    skills: rank(library.skills, (s) => s),
    bulletsByRole,
    coverOpener: rank(
      library.coverLetterBlocks.filter((b) => b.kind === "opener"),
      (b) => b,
    ),
    coverProof: rank(
      library.coverLetterBlocks.filter((b) => b.kind === "proof"),
      (b) => b,
    ),
    coverCloser: rank(
      library.coverLetterBlocks.filter((b) => b.kind === "closer"),
      (b) => b,
    ),
  };
}

type GapSlot =
  | { kind: "summary" }
  | { kind: "skills" }
  | { kind: "bullet"; roleId: string; slotIndex: number }
  | { kind: "cover"; coverKind: "opener" | "proof" | "closer" };

function collectGaps(
  library: AssetLibrary,
  scour: ScourResult,
): GapSlot[] {
  const gaps: GapSlot[] = [];
  if (!scour.summary.some((s) => meetsFitThreshold(s.fitPercent))) {
    gaps.push({ kind: "summary" });
  }
  if (!scour.skills.some((s) => meetsFitThreshold(s.fitPercent))) {
    gaps.push({ kind: "skills" });
  }

  // Cap roles/gaps so Claude authoring stays within reliable JSON size.
  // Prefer roles that already have some inventory (recyclable), then fill.
  const rolesRanked = [...library.roles].sort((a, b) => {
    const aPass = (scour.bulletsByRole[a.id] ?? []).filter((x) =>
      meetsFitThreshold(x.fitPercent),
    ).length;
    const bPass = (scour.bulletsByRole[b.id] ?? []).filter((x) =>
      meetsFitThreshold(x.fitPercent),
    ).length;
    // Roles with some passers first (easier to complete), then others.
    if (aPass !== bPass) return bPass - aPass;
    const aCount = (scour.bulletsByRole[a.id] ?? []).length;
    const bCount = (scour.bulletsByRole[b.id] ?? []).length;
    return bCount - aCount;
  });

  const MAX_ROLES_TO_FILL = 6;
  const TARGET_BULLETS = 3;
  for (const role of rolesRanked.slice(0, MAX_ROLES_TO_FILL)) {
    const ranked = scour.bulletsByRole[role.id] ?? [];
    const passing = ranked.filter((b) => meetsFitThreshold(b.fitPercent));
    for (let i = passing.length; i < TARGET_BULLETS; i++) {
      gaps.push({ kind: "bullet", roleId: role.id, slotIndex: i });
    }
  }

  if (!scour.coverOpener.some((s) => meetsFitThreshold(s.fitPercent))) {
    gaps.push({ kind: "cover", coverKind: "opener" });
  }
  if (!scour.coverProof.some((s) => meetsFitThreshold(s.fitPercent))) {
    gaps.push({ kind: "cover", coverKind: "proof" });
  }
  if (!scour.coverCloser.some((s) => meetsFitThreshold(s.fitPercent))) {
    gaps.push({ kind: "cover", coverKind: "closer" });
  }

  const MAX_GAPS = 18;
  return gaps.slice(0, MAX_GAPS);
}

async function authorGapComponents(input: {
  draftId: string;
  gaps: GapSlot[];
  library: AssetLibrary;
  profile: JobProfile;
  postingText: string;
  writingSpec: string;
  experienceCorpus: string;
  hint?: string;
}): Promise<{
  library: AssetLibrary;
  authoredIds: string[];
  notes: string[];
}> {
  if (input.gaps.length === 0) {
    return { library: input.library, authoredIds: [], notes: [] };
  }

  const prefix = `agent_${input.draftId}`;
  const roles = input.library.roles.map((r) => ({
    id: r.id,
    company: r.company,
    title: r.title,
  }));

  const coverGaps = input.gaps.filter((g) => g.kind === "cover");
  const authoredRaw = await claudeJson({
    system: `You author recyclable resume components grounded ONLY in the experience corpus and writing guidelines (Resume Chess).
STRICT GROUNDING:
- Never invent employers, titles, degrees, tools, products, customers, or metrics.
- Every employer/title must match an existing role in "roles" or appear verbatim in the experience corpus.
- Every metric/number must appear in the experience corpus (rephrase wording, do not invent figures).
- Prefer omission over invention. If evidence is weak, omit the claim or write a weaker truthful line and note it in notes[].
- Do not copy job-posting requirements as if they were accomplishments.
CHESS SHAPE:
- summaries[].text = Career Mission as two lines separated by \\n (Line1: "{Role} | {hook}"; Line2: action + mission + outcome + company). 200-250 chars total.
- skills[]: prefer one SkillGroup whose items are exactly 5 strings formatted "{N}) {Label}: {Statement}" (Bishop rules).
- bullets[].text MUST be "{Skill Label}: {STAR-compressed sentence}" (150-180 chars after the label). No semicolons. No first person.
Return ONE compact JSON object only (no markdown). Use new ids prefixed with "${prefix}_". frozen=false. source="${prefix}".
HARD RULE: coverLetterBlocks[].kind must be exactly one of: "opener", "proof", "closer".`,
    maxTokens: 12288,
    retries: 1,
    user: JSON.stringify({
      writingSpec: input.writingSpec.slice(0, 6000),
      jobProfile: input.profile,
      postingText: input.postingText.slice(0, 6000),
      experienceCorpus: input.experienceCorpus.slice(0, 35000),
      roles,
      gaps: input.gaps,
      requiredCoverKinds: coverGaps.map((g) =>
        g.kind === "cover" ? g.coverKind : null,
      ).filter(Boolean),
      userHint: input.hint || "",
      shape: {
        summaries: [
          {
            id: `${prefix}_sum_1`,
            text: "",
            themes: [],
            keywords: [],
            frozen: false,
          },
        ],
        skills: [
          {
            id: `${prefix}_sk_1`,
            label: "",
            items: [],
            themes: [],
            keywords: [],
          },
        ],
        bullets: [
          {
            id: `${prefix}_b_1`,
            roleId: "existing-role-id",
            text: "",
            themes: [],
            keywords: [],
            metrics: [],
            source: prefix,
            frozen: false,
          },
        ],
        coverLetterBlocks: [
          {
            id: `${prefix}_c_1`,
            kind: "opener",
            text: "",
            themes: [],
            keywords: [],
            frozen: false,
          },
        ],
        notes: ["optional honesty notes"],
      },
    }),
    parse: (v) => normalizeAuthoredPayload(v),
  });

  const { kept: authored, droppedNotes } = filterGroundedAuthored(
    authoredRaw,
    input.library,
    input.experienceCorpus,
  );

  if (
    authored.summaries.length === 0 &&
    authored.skills.length === 0 &&
    authored.bullets.length === 0 &&
    authored.coverLetterBlocks.length === 0
  ) {
    return {
      library: input.library,
      authoredIds: [],
      notes: [
        ...authored.notes,
        "All authored components failed grounding checks; kept library matches.",
      ],
    };
  }

  const library = await upsertAssets({
    summaries: authored.summaries.map((s) => ({
      ...s,
      frozen: false,
    })),
    skills: authored.skills,
    bullets: authored.bullets.map((b) => ({
      ...b,
      source: b.source || prefix,
      frozen: false,
    })),
    coverLetterBlocks: authored.coverLetterBlocks.map((b) => ({
      ...b,
      frozen: false,
    })),
  });

  const authoredIds = [
    ...authored.summaries.map((s) => s.id),
    ...authored.skills.map((s) => s.id),
    ...authored.bullets.map((b) => b.id),
    ...authored.coverLetterBlocks.map((b) => b.id),
  ];

  return {
    library,
    authoredIds,
    notes: [...authored.notes, ...droppedNotes],
  };
}

function pickPassing<T extends { id: string }>(
  scored: { id: string; fitPercent: number; why: string }[],
  resolve: (id: string) => T | undefined,
  authoredIds: Set<string>,
): {
  chosen: T;
  fitPercent: number;
  why: string;
  origin: "library" | "authored";
  alternates: { id: string; fitPercent: number; why: string }[];
} | null {
  const passing = scored.filter((s) => meetsFitThreshold(s.fitPercent));
  for (const cand of passing) {
    const asset = resolve(cand.id);
    if (!asset) continue;
    return {
      chosen: asset,
      fitPercent: cand.fitPercent,
      why: cand.why,
      origin: authoredIds.has(cand.id) ? "authored" : "library",
      alternates: passing
        .filter((p) => p.id !== cand.id)
        .slice(0, 4)
        .map((p) => ({ id: p.id, fitPercent: p.fitPercent, why: p.why })),
    };
  }
  // Prefer newly authored even if scorer hasn't re-ranked them yet
  for (const id of authoredIds) {
    const asset = resolve(id);
    if (!asset) continue;
    return {
      chosen: asset,
      fitPercent: FIT_PERCENT_THRESHOLD,
      why: "Newly authored from experience corpus to meet the 80% fit gate.",
      origin: "authored",
      alternates: [],
    };
  }
  // Last resort: best below threshold (flag later)
  const best = scored[0];
  if (best) {
    const asset = resolve(best.id);
    if (asset) {
      return {
        chosen: asset,
        fitPercent: best.fitPercent,
        why: `${best.why} (below ${FIT_PERCENT_THRESHOLD}% — closest available)`,
        origin: authoredIds.has(best.id) ? "authored" : "library",
        alternates: [],
      };
    }
  }
  return null;
}

function emptyBlock(
  kind: SelectedBlock["kind"],
  reason: string,
): SelectedBlock {
  return {
    blockId: `missing_${kind}`,
    kind,
    text: "",
    whyChosen: reason,
    whyNotOthers: "",
    fitScore: 0,
    fitPercent: 0,
    origin: "library",
    approved: false,
    alternates: [],
    locked: false,
    overridden: false,
  };
}

const MAX_DRAFT_ROLES = 5;

function normalizeRoleKey(company: string, title: string): string {
  return `${company.trim().toLowerCase()}|${title.trim().toLowerCase()}`;
}

function roleEndSortKey(end: string): number {
  const value = end.trim();
  if (!value || /present|current/i.test(value)) return 999999;
  const iso = value.match(/^(\d{4})-(\d{2})/);
  if (iso) return Number(iso[1]) * 100 + Number(iso[2]);
  const months: Record<string, number> = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
  };
  const named = value.match(/^([A-Za-z]+)\s+(\d{4})/);
  if (named) {
    const m = months[named[1]!.toLowerCase()] ?? 0;
    return Number(named[2]) * 100 + m;
  }
  const year = value.match(/(\d{4})/);
  return year ? Number(year[1]) * 100 : 0;
}

/** Merge duplicate company|title roles; keep richest canonical + all roleIds for bullet lookup. */
function dedupeLibraryRoles(
  library: AssetLibrary,
): { role: (typeof library.roles)[number]; roleIds: string[] }[] {
  const groups = new Map<string, (typeof library.roles)[number][]>();
  for (const role of library.roles) {
    const key = normalizeRoleKey(role.company, role.title);
    const list = groups.get(key) ?? [];
    list.push(role);
    groups.set(key, list);
  }

  const result: { role: (typeof library.roles)[number]; roleIds: string[] }[] =
    [];
  for (const roles of groups.values()) {
    const roleIds = roles.map((r) => r.id);
    const bulletCount = (id: string) =>
      library.bullets.filter((b) => b.roleId === id).length;
    const canonical = [...roles].sort((a, b) => {
      const byBullets = bulletCount(b.id) - bulletCount(a.id);
      if (byBullets !== 0) return byBullets;
      return roleEndSortKey(b.end) - roleEndSortKey(a.end);
    })[0]!;
    result.push({ role: canonical, roleIds });
  }
  return result;
}

function normalizeBulletText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Exact or near-duplicate bullets (common when the same resume was imported twice). */
export function bulletsAreRedundant(a: string, b: string): boolean {
  const na = normalizeBulletText(a);
  const nb = normalizeBulletText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const prefixLen = 72;
  if (
    na.length >= prefixLen &&
    nb.length >= prefixLen &&
    na.slice(0, prefixLen) === nb.slice(0, prefixLen)
  ) {
    return true;
  }
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 60 && longer.includes(shorter)) return true;
  return false;
}

function isRedundantWithSelected(
  text: string,
  selected: { text: string }[],
): boolean {
  return selected.some((s) => bulletsAreRedundant(s.text, text));
}

function dedupeExperienceBulletsInDraft(
  draft: ApplicationDraft,
): ApplicationDraft {
  const next = structuredClone(draft);
  for (const role of next.experience) {
    const kept: typeof role.bullets = [];
    for (const bullet of role.bullets) {
      if (isRedundantWithSelected(bullet.text, kept)) continue;
      kept.push(bullet);
    }
    role.bullets = kept;
  }
  return next;
}

function assembleDraft(input: {
  draftId: string;
  meta: AgentGenerateInput;
  profile: JobProfile;
  library: AssetLibrary;
  scour: ScourResult;
  authoredIds: string[];
  trace: AgentTrace;
}): ApplicationDraft {
  const signals = signalsFromProfile(input.profile);
  const authored = new Set(input.authoredIds);
  const vars = {
    company: input.meta.company?.trim() || input.profile.company || "Company",
    roleTitle:
      input.meta.roleTitle?.trim() || input.profile.title || "Role",
  };

  const summaryPick = pickPassing(
    input.scour.summary,
    (id) => input.library.summaries.find((s) => s.id === id),
    authored,
  );
  const summary: SelectedBlock = summaryPick
    ? {
        blockId: summaryPick.chosen.id,
        kind: "summary",
        text: summaryPick.chosen.text,
        whyChosen: summaryPick.why,
        whyNotOthers:
          summaryPick.alternates.length > 0
            ? `Other ≥${FIT_PERCENT_THRESHOLD}% options available as alternates.`
            : "No other ≥80% summary assets.",
        fitScore: scoreAgainstSignals(
          summaryPick.chosen,
          signals,
          input.meta.postingText,
        ),
        fitPercent: summaryPick.fitPercent,
        origin: summaryPick.origin,
        approved: false,
        alternates: summaryPick.alternates
          .map((a) => {
            const asset = input.library.summaries.find((s) => s.id === a.id);
            if (!asset) return null;
            return {
              blockId: asset.id,
              text: asset.text,
              fitScore: scoreAgainstSignals(
                asset,
                signals,
                input.meta.postingText,
              ),
              fitPercent: a.fitPercent,
            };
          })
          .filter(Boolean) as SelectedBlock["alternates"],
        locked: false,
        overridden: false,
      }
    : emptyBlock("summary", "No summary asset available.");

  const skillPicks = input.scour.skills
    .filter((s) => meetsFitThreshold(s.fitPercent))
    .map((s) => ({
      scored: s,
      asset: input.library.skills.find((g) => g.id === s.id),
    }))
    .filter((x): x is { scored: (typeof input.scour.skills)[0]; asset: SkillGroup } =>
      Boolean(x.asset),
    )
    .slice(0, 3);

  let skills: SelectedBlock;
  if (skillPicks.length > 0) {
    const items = skillPicks.flatMap((p) => p.asset.items);
    const avg =
      skillPicks.reduce((sum, p) => sum + p.scored.fitPercent, 0) /
      skillPicks.length;
    skills = {
      blockId: skillPicks.map((p) => p.asset.id).join("+"),
      kind: "skills",
      text: skillPicks
        .map((p) => `${p.asset.label}: ${p.asset.items.join(", ")}`)
        .join("\n"),
      whyChosen: skillPicks.map((p) => p.scored.why).join(" "),
      whyNotOthers: "Other skill groups scored lower or were redundant.",
      fitScore:
        skillPicks.reduce(
          (sum, p) =>
            sum +
            scoreAgainstSignals(p.asset, signals, input.meta.postingText),
          0,
        ) / skillPicks.length,
      fitPercent: Math.round(avg),
      origin: skillPicks.some((p) => authored.has(p.asset.id))
        ? "authored"
        : "library",
      approved: false,
      alternates: input.scour.skills
        .filter(
          (s) =>
            meetsFitThreshold(s.fitPercent) &&
            !skillPicks.some((p) => p.asset.id === s.id),
        )
        .slice(0, 4)
        .map((s) => {
          const asset = input.library.skills.find((g) => g.id === s.id);
          if (!asset) return null;
          return {
            blockId: asset.id,
            text: `${asset.label}: ${asset.items.join(", ")}`,
            fitScore: scoreAgainstSignals(
              asset,
              signals,
              input.meta.postingText,
            ),
            fitPercent: s.fitPercent,
          };
        })
        .filter(Boolean) as SelectedBlock["alternates"],
      locked: false,
      overridden: false,
      skillItems: items,
    };
  } else {
    const fallback = pickPassing(
      input.scour.skills,
      (id) => input.library.skills.find((s) => s.id === id),
      authored,
    );
    skills = fallback
      ? {
          blockId: fallback.chosen.id,
          kind: "skills",
          text: `${fallback.chosen.label}: ${fallback.chosen.items.join(", ")}`,
          whyChosen: fallback.why,
          whyNotOthers: "",
          fitScore: scoreAgainstSignals(
            fallback.chosen,
            signals,
            input.meta.postingText,
          ),
          fitPercent: fallback.fitPercent,
          origin: fallback.origin,
          approved: false,
          alternates: [],
          locked: false,
          overridden: false,
          skillItems: fallback.chosen.items,
        }
      : emptyBlock("skills", "No skills asset available.");
  }

  const experience = dedupeLibraryRoles(input.library)
    .map(({ role, roleIds }) => {
      const roleIdSet = new Set(roleIds);
      const ranked = roleIds
        .flatMap((id) => input.scour.bulletsByRole[id] ?? [])
        .sort((a, b) => b.fitPercent - a.fitPercent);
      const selected: SelectedBullet[] = [];
      const used = new Set<string>();

      for (const cand of ranked) {
        if (selected.length >= 4) break;
        if (!meetsFitThreshold(cand.fitPercent)) continue;
        const bullet = input.library.bullets.find(
          (b) => b.id === cand.id && roleIdSet.has(b.roleId),
        );
        if (!bullet || used.has(bullet.id)) continue;
        if (isRedundantWithSelected(bullet.text, selected)) continue;
        used.add(bullet.id);
        const split = splitLabeledText(bullet.text);
        selected.push({
          bulletId: bullet.id,
          roleId: role.id,
          label: split.label,
          text: formatLabeledBullet(split.label, split.body),
          whyChosen: cand.why,
          whyNotOthers: "Other bullets were weaker matches or redundant.",
          fitScore: scoreAgainstSignals(
            bullet,
            signals,
            input.meta.postingText,
          ),
          fitPercent: cand.fitPercent,
          origin: authored.has(bullet.id) ? "authored" : "library",
          approved: false,
          alternates: ranked
            .filter((r) => {
              if (r.id === bullet.id || !meetsFitThreshold(r.fitPercent)) {
                return false;
              }
              if (used.has(r.id)) return false;
              const alt = input.library.bullets.find((b) => b.id === r.id);
              if (!alt) return false;
              if (isRedundantWithSelected(alt.text, selected)) return false;
              if (bulletsAreRedundant(alt.text, bullet.text)) return false;
              return true;
            })
            .slice(0, 4)
            .map((r) => {
              const alt = input.library.bullets.find((b) => b.id === r.id);
              if (!alt) return null;
              return {
                bulletId: alt.id,
                text: alt.text,
                fitScore: scoreAgainstSignals(
                  alt,
                  signals,
                  input.meta.postingText,
                ),
                fitPercent: r.fitPercent,
                whyNotChosen: "Not selected for this draft slot.",
              };
            })
            .filter(Boolean) as SelectedBullet["alternates"],
          locked: false,
          overridden: false,
        });
      }

      // Fill with authored bullets for this role cluster not yet used
      if (selected.length < 3) {
        for (const bullet of input.library.bullets.filter(
          (b) =>
            roleIdSet.has(b.roleId) && authored.has(b.id) && !used.has(b.id),
        )) {
          if (selected.length >= 4) break;
          if (isRedundantWithSelected(bullet.text, selected)) continue;
          used.add(bullet.id);
          const split = splitLabeledText(bullet.text);
          selected.push({
            bulletId: bullet.id,
            roleId: role.id,
            label: split.label,
            text: formatLabeledBullet(split.label, split.body),
            whyChosen:
              "Authored from experience corpus to meet the 80% fit gate for this role.",
            whyNotOthers: "",
            fitScore: scoreAgainstSignals(
              bullet,
              signals,
              input.meta.postingText,
            ),
            fitPercent: FIT_PERCENT_THRESHOLD,
            origin: "authored",
            approved: false,
            alternates: [],
            locked: false,
            overridden: false,
          });
        }
      }

      return {
        roleId: role.id,
        company: role.company,
        title: role.title,
        location: role.location ?? "",
        start: role.start,
        end: role.end,
        companyDescription: role.companyDescription ?? "",
        roleSummary: role.summary ?? "",
        bullets: selected,
      };
    })
    .filter((role) => role.bullets.length > 0)
    .sort((a, b) => roleEndSortKey(b.end) - roleEndSortKey(a.end))
    .slice(0, MAX_DRAFT_ROLES);

  const coverPick = (
    kind: "opener" | "proof" | "closer",
    scored: ScourResult["coverOpener"],
  ): SelectedBlock => {
    const pick = pickPassing(
      scored,
      (id) =>
        input.library.coverLetterBlocks.find(
          (b) => b.id === id && b.kind === kind,
        ),
      authored,
    );
    if (!pick) return emptyBlock(kind, `No ${kind} cover block available.`);
    return {
      blockId: pick.chosen.id,
      kind,
      text: applyTemplateVars(pick.chosen.text, vars),
      whyChosen: pick.why,
      whyNotOthers:
        pick.alternates.length > 0
          ? `Other ≥${FIT_PERCENT_THRESHOLD}% ${kind} blocks listed as alternates.`
          : "",
      fitScore: scoreAgainstSignals(
        pick.chosen,
        signals,
        input.meta.postingText,
      ),
      fitPercent: pick.fitPercent,
      origin: pick.origin,
      approved: false,
      alternates: pick.alternates
        .map((a) => {
          const asset = input.library.coverLetterBlocks.find(
            (b) => b.id === a.id,
          );
          if (!asset) return null;
          return {
            blockId: asset.id,
            text: applyTemplateVars(asset.text, vars),
            fitScore: scoreAgainstSignals(
              asset,
              signals,
              input.meta.postingText,
            ),
            fitPercent: a.fitPercent,
          };
        })
        .filter(Boolean) as SelectedBlock["alternates"],
      locked: false,
      overridden: false,
    };
  };

  const proofBlocks: SelectedBlock[] = [];
  const proofPassing = input.scour.coverProof.filter((p) =>
    meetsFitThreshold(p.fitPercent),
  );
  for (const p of proofPassing.slice(0, 2)) {
    const asset = input.library.coverLetterBlocks.find(
      (b) => b.id === p.id && b.kind === "proof",
    );
    if (!asset) continue;
    proofBlocks.push({
      blockId: asset.id,
      kind: "proof",
      text: applyTemplateVars(asset.text, vars),
      whyChosen: p.why,
      whyNotOthers: "",
      fitScore: scoreAgainstSignals(asset, signals, input.meta.postingText),
      fitPercent: p.fitPercent,
      origin: authored.has(asset.id) ? "authored" : "library",
      approved: false,
      alternates: [],
      locked: false,
      overridden: false,
    });
  }
  if (proofBlocks.length === 0) {
    proofBlocks.push(coverPick("proof", input.scour.coverProof));
  }

  const layout = input.trace.layoutSource
    ? { layoutApplied: input.trace.layoutApplied, source: input.trace.layoutSource }
    : null;
  void layout;

  return dedupeExperienceBulletsInDraft({
    id: input.draftId,
    createdAt: new Date().toISOString(),
    sourceUrl: input.meta.sourceUrl,
    intakeMethod: input.meta.intakeMethod ?? "paste",
    company: vars.company,
    roleTitle: vars.roleTitle,
    notes: input.meta.notes ?? "",
    postingText: input.meta.postingText,
    signals,
    summary,
    skills,
    experience,
    coverLetter: {
      opener: coverPick("opener", input.scour.coverOpener),
      proof: proofBlocks,
      closer: coverPick("closer", input.scour.coverCloser),
    },
    agentTrace: input.trace,
    approved: false,
  });
}

function splitLabeledText(text: string): { label: string; body: string } {
  const trimmed = text.trim();
  const m = trimmed.match(/^([A-Za-z0-9][A-Za-z0-9 &/+-]{1,48}):\s+(.+)$/);
  if (!m) return { label: "", body: trimmed };
  return { label: m[1]!.trim(), body: m[2]!.trim() };
}

function formatLabeledBullet(label: string, body: string): string {
  const cleanLabel = label.trim();
  const cleanBody = body.trim();
  if (!cleanLabel) return cleanBody;
  if (cleanBody.toLowerCase().startsWith(`${cleanLabel.toLowerCase()}:`)) {
    return cleanBody;
  }
  return `${cleanLabel}: ${cleanBody}`;
}

const ChessComposeSchema = z.object({
  missionLine1: z.string(),
  missionLine2: z.string(),
  skillStatements: z.array(SkillStatementSchema).min(1).max(5),
  roles: z
    .array(
      z.object({
        roleId: z.string(),
        companyDescription: z.string().default(""),
        roleSummary: z.string().default(""),
        bullets: z
          .array(
            z.object({
              label: z.string().default(""),
              text: z.string(),
            }),
          )
          .max(5)
          .default([]),
      }),
    )
    .default([]),
  notes: z.array(z.string()).default([]),
});

/**
 * Rewrite assembled draft into Resume Chess shape: mission, 5 Bishop skills,
 * and Proof roles (company blurb + role summary + labeled STAR bullets).
 */
async function composeChessDraft(input: {
  draft: ApplicationDraft;
  writingSpec: string;
  experienceCorpus: string;
  library: AssetLibrary;
  track: (next: AgentStep) => void;
  trace: AgentTrace;
}): Promise<ApplicationDraft> {
  input.track(
    step("composeChess", "Compose Chess mission / Bishop / Proof", "running"),
  );

  if (!anthropicConfigured()) {
    input.track(
      step(
        "composeChess",
        "Compose Chess mission / Bishop / Proof",
        "skipped",
        "No API key.",
      ),
    );
    return input.draft;
  }

  const rolePayload = input.draft.experience.map((r) => {
    const lib = input.library.roles.find((x) => x.id === r.roleId);
    return {
      roleId: r.roleId,
      company: r.company,
      title: r.title,
      location: r.location,
      start: r.start,
      end: r.end,
      librarySummary: lib?.summary ?? "",
      libraryCompanyDescription: lib?.companyDescription ?? "",
      currentBullets: r.bullets.map((b) => ({
        bulletId: b.bulletId,
        text: b.text,
        label: b.label,
      })),
    };
  });

  try {
    const composed = await claudeJson({
      system: `You rewrite a tailored resume draft into RESUME CHESS shape.
Follow writingSpec exactly for Mission, Bishop (exactly 5 skill statements), and Proof.
GROUNDING: use only experienceCorpus + provided role/bullet facts. Never invent employers, tools, metrics, or outcomes.
ATS-safe characters only. No semicolons. No first person except roleSummary may start with "I was responsible for".
Return ONE JSON object only.`,
      maxTokens: 8192,
      retries: 1,
      user: JSON.stringify({
        writingSpec: input.writingSpec.slice(0, 9000),
        targetRole: input.draft.roleTitle,
        targetCompany: input.draft.company,
        postingLead: input.draft.postingText.slice(0, 2500),
        experienceCorpus: input.experienceCorpus.slice(0, 22000),
        roles: rolePayload,
        shape: {
          missionLine1: "{Target Role Title} | {Mission-aligned hook}",
          missionLine2:
            "Action verb + mission language + outcome at/for {Company}",
          skillStatements: [
            {
              n: 1,
              label: "Process Optimization",
              statement:
                "Designing … (180-200 chars, present participle, STAR-compressed)",
            },
          ],
          roles: [
            {
              roleId: "existing-role-id",
              companyDescription: "170-200 chars about the employer/practice",
              roleSummary:
                "I was responsible for … (170-200 chars, scope of the role)",
              bullets: [
                {
                  label: "Pipeline Reliability",
                  text: "STAR-compressed sentence 150-180 chars without repeating the label",
                },
              ],
            },
          ],
          notes: ["optional honesty notes"],
        },
      }),
      parse: (v) => ChessComposeSchema.parse(v),
    });

    const next = structuredClone(input.draft);
    const statements = composed.skillStatements
      .slice(0, 5)
      .map((s, i) => SkillStatementSchema.parse({ ...s, n: i + 1 }));
    while (statements.length < 5 && statements.length > 0) {
      // Prefer exactly 5; if model returns fewer, keep what we have rather than inventing.
      break;
    }

    const missionText = [composed.missionLine1, composed.missionLine2]
      .map((s) => s.trim())
      .filter(Boolean)
      .join("\n");

    next.summary = {
      ...next.summary,
      text: missionText || next.summary.text,
      missionLine1: composed.missionLine1.trim(),
      missionLine2: composed.missionLine2.trim(),
      origin: "authored",
      whyChosen: "Composed Career Mission Statement per Resume Chess.",
    };

    const skillsText = statements
      .map((s) => `${s.n}) ${s.label}: ${s.statement}`)
      .join("\n");
    next.skills = {
      ...next.skills,
      text: skillsText || next.skills.text,
      skillStatements: statements,
      skillItems: statements.map((s) => `${s.label}: ${s.statement}`),
      origin: "authored",
      fitPercent: Math.max(next.skills.fitPercent, FIT_PERCENT_THRESHOLD),
      whyChosen: "Composed five Bishop skill statements mapped to JD duties.",
    };

    const byId = new Map(composed.roles.map((r) => [r.roleId, r]));
    next.experience = next.experience.map((role) => {
      const chess = byId.get(role.roleId);
      if (!chess) {
        const lib = input.library.roles.find((x) => x.id === role.roleId);
        return {
          ...role,
          companyDescription:
            role.companyDescription || lib?.companyDescription || "",
          roleSummary: role.roleSummary || lib?.summary || "",
          bullets: role.bullets.map((b) => {
            const split = splitLabeledText(b.text);
            return {
              ...b,
              label: b.label || split.label,
              text: formatLabeledBullet(b.label || split.label, split.body),
            };
          }),
        };
      }

      const bullets = chess.bullets.slice(0, 5).map((b, idx) => {
        const split = splitLabeledText(
          b.label ? `${b.label}: ${b.text}` : b.text,
        );
        const label = (b.label || split.label).trim();
        const body = split.body;
        const prior = role.bullets[idx];
        return {
          bulletId: prior?.bulletId ?? `chess_${role.roleId}_${idx}`,
          roleId: role.roleId,
          label,
          text: formatLabeledBullet(label, body),
          whyChosen: prior?.whyChosen ?? "Composed Proof bullet per Resume Chess.",
          whyNotOthers: prior?.whyNotOthers ?? "",
          fitScore: prior?.fitScore ?? 0,
          fitPercent: Math.max(prior?.fitPercent ?? 0, FIT_PERCENT_THRESHOLD),
          origin: "authored" as const,
          approved: false,
          alternates: prior?.alternates ?? [],
          locked: false,
          overridden: true,
        };
      });

      return {
        ...role,
        companyDescription: chess.companyDescription.trim(),
        roleSummary: chess.roleSummary.trim(),
        bullets: bullets.length ? bullets : role.bullets,
      };
    });

    // Prefer recent real roles: drop empty-bullet roles already filtered, keep order.
    next.experience = next.experience.filter((r) => r.bullets.length > 0);
    next.approved = false;

    if (!next.agentTrace) next.agentTrace = AgentTraceSchema.parse({});
    if (composed.notes.length) {
      next.agentTrace.flags = [
        ...(next.agentTrace.flags ?? []),
        ...composed.notes.slice(0, 4).map((n) => `Chess: ${n}`),
      ];
      input.trace.flags = next.agentTrace.flags;
    }

    input.track(
      step(
        "composeChess",
        "Compose Chess mission / Bishop / Proof",
        "done",
        `Mission + ${statements.length} skill statement(s) + ${next.experience.length} proof role(s).`,
      ),
    );
    return dedupeExperienceBulletsInDraft(next);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    input.trace.flags.push(`Chess compose degraded: ${message.slice(0, 200)}`);
    input.track(
      step(
        "composeChess",
        "Compose Chess mission / Bishop / Proof",
        "done",
        `Compose failed — keeping assembled draft. (${message.slice(0, 120)})`,
      ),
    );
    return input.draft;
  }
}

async function selfReview(
  draft: ApplicationDraft,
  _writingSpec: string,
): Promise<{ notes: string[]; flags: string[]; draft: ApplicationDraft }> {
  // Heuristic-only: Claude QA judge covers deep checks; avoid a redundant slow call.
  const notes: string[] = [];
  const flags: string[] = [];

  if (!meetsFitThreshold(draft.summary.fitPercent)) {
    flags.push(`Summary fit ${draft.summary.fitPercent}% below threshold.`);
  }
  if (!meetsFitThreshold(draft.skills.fitPercent)) {
    flags.push(`Skills fit ${draft.skills.fitPercent}% below threshold.`);
  }
  if (draft.experience.length === 0) {
    flags.push("No experience roles in draft.");
  }
  for (const role of draft.experience) {
    if (role.bullets.length === 0) {
      flags.push(`Empty bullets for ${role.company} / ${role.title}.`);
    }
    for (let i = 0; i < role.bullets.length; i++) {
      const b = role.bullets[i]!;
      if (!meetsFitThreshold(b.fitPercent)) {
        flags.push(
          `Bullet below threshold (${b.fitPercent}%): ${role.company}.`,
        );
      }
      for (let j = 0; j < i; j++) {
        if (bulletsAreRedundant(b.text, role.bullets[j]!.text)) {
          flags.push(`Repeated bullet under ${role.company}.`);
          break;
        }
      }
    }
  }
  if (flags.length === 0) {
    notes.push("Heuristic self-review: fit thresholds and role shape look OK.");
  } else {
    notes.push(
      `Heuristic self-review found ${flags.length} item(s) for QA to address.`,
    );
  }

  const next = structuredClone(draft);
  if (!next.agentTrace) next.agentTrace = AgentTraceSchema.parse({});
  next.agentTrace.selfReviewNotes = notes;
  next.agentTrace.flags = [
    ...(next.agentTrace.flags ?? []),
    ...flags,
  ];
  return { notes, flags, draft: next };
}

/** Prefer sections that mention draft employers/titles; fall back to head of corpus. */
function excerptCorpusForDraft(
  corpus: string,
  draft: ApplicationDraft,
  maxChars: number,
): string {
  const needles = [
    ...new Set(
      draft.experience
        .flatMap((r) => [r.company, r.title])
        .map((s) => s.trim())
        .filter((s) => s.length >= 3),
    ),
  ];
  const parts = corpus.split(/\n(?=#{1,3}\s)/);
  const matched: string[] = [];
  if (needles.length && parts.length > 1) {
    for (const part of parts) {
      const lower = part.toLowerCase();
      if (needles.some((n) => lower.includes(n.toLowerCase()))) {
        matched.push(part.trim());
      }
    }
  }
  const focused = matched.join("\n\n").trim();
  const base = focused || corpus;
  return base.slice(0, maxChars);
}

async function runQaJudge(input: {
  draft: ApplicationDraft;
  writingSpec: string;
  experienceCorpus: string;
  layout: LayoutSpec | null;
}): Promise<QaVerdict> {
  const layoutSummary = input.layout
    ? {
        sourceFilename: input.layout.sourceFilename,
        fonts: input.layout.fonts,
        columns: input.layout.columns,
        headerStyle: input.layout.headerStyle,
        bodySizePt: input.layout.bodySizePt,
        nameSizePt: input.layout.nameSizePt,
        bulletMarker: input.layout.bulletMarker,
        divider: input.layout.divider,
        sectionOrder: input.layout.sectionOrder,
        marginsIn: input.layout.marginsIn,
        notes: input.layout.notes,
        hasTemplate: input.layout.hasTemplate,
      }
    : null;

  return claudeJson({
    system: `You are a strict QA judge for a tailored resume/cover letter draft.
Enforce THREE guardrails:

1) GROUNDING — Employers, titles, tools, degrees, customers, metrics must be supportable from the experience corpus. Flag invention. Prefer fail if unsure.
2) QUALITY — Follow Resume Chess writing spec: Mission (2 lines), exactly 5 Bishop skill statements when present, Proof roles with company description + role summary + labeled STAR bullets. Reject filler, hype, semicolons, invented metrics, and unlabeled verb-only bullets. Components below ${FIT_PERCENT_THRESHOLD}% fit are defects. Duplicate employers/roles, empty experience, and repeated/near-duplicate bullets in the same role are defects.
3) AESTHETIC — Match layoutGuide (density, bullet length, section voice, header). Flag oversized bullets or density that would break the captured format.

Return ONE compact JSON object only:
{ "pass": boolean, "groundingIssues": string[], "qualityIssues": string[], "aestheticIssues": string[], "reviseTargets": [...], "notes": string[] }

reviseTargets entries must be one of:
{ "type":"summary", "instruction":"..." }
{ "type":"skills", "instruction":"..." }
{ "type":"bullet", "roleId":"...", "bulletId":"...", "instruction":"..." }
{ "type":"cover", "part":"opener"|"proof"|"closer", "index"?: number, "instruction":"..." }

If pass=false, reviseTargets MUST be non-empty. Cap reviseTargets at ${MAX_QA_REVISE_TARGETS} highest-priority fixes.
Keep issue strings ≤20 words. Do not rewrite the full resume in notes.`,
    maxTokens: 2048,
    retries: 1,
    user: JSON.stringify({
      writingSpec: input.writingSpec.slice(0, QA_WRITING_SPEC_CHARS),
      experienceCorpus: excerptCorpusForDraft(
        input.experienceCorpus,
        input.draft,
        QA_CORPUS_CHARS,
      ),
      layoutGuide: layoutSummary,
      fitThreshold: FIT_PERCENT_THRESHOLD,
      draft: {
        company: input.draft.company,
        roleTitle: input.draft.roleTitle,
        summary: {
          text: input.draft.summary.text,
          fitPercent: input.draft.summary.fitPercent,
          origin: input.draft.summary.origin,
        },
        skills: {
          text: input.draft.skills.text,
          fitPercent: input.draft.skills.fitPercent,
          origin: input.draft.skills.origin,
        },
        experience: input.draft.experience.map((r) => ({
          roleId: r.roleId,
          company: r.company,
          title: r.title,
          bullets: r.bullets.map((b) => ({
            bulletId: b.bulletId,
            text: b.text,
            fitPercent: b.fitPercent,
            origin: b.origin,
          })),
        })),
        coverLetter: {
          opener: input.draft.coverLetter.opener.text,
          proof: input.draft.coverLetter.proof.map((p) => p.text),
          closer: input.draft.coverLetter.closer.text,
        },
      },
    }),
    parse: (v) => {
      const verdict = QaVerdictSchema.parse(v);
      const capped = {
        ...verdict,
        reviseTargets: verdict.reviseTargets.slice(0, MAX_QA_REVISE_TARGETS),
      };
      if (
        !capped.pass &&
        capped.reviseTargets.length === 0 &&
        (capped.groundingIssues.length > 0 ||
          capped.qualityIssues.length > 0 ||
          capped.aestheticIssues.length > 0)
      ) {
        return {
          ...capped,
          reviseTargets: [
            {
              type: "summary" as const,
              instruction:
                "Revise using only corpus-supported facts; remove any invented claims.",
            },
          ],
        };
      }
      return capped;
    },
  });
}

async function applyQaRevisions(
  draft: ApplicationDraft,
  targets: QaReviseTarget[],
  ctx: { writingSpec: string; experienceCorpus: string },
): Promise<ApplicationDraft> {
  const unique = targets.slice(0, MAX_QA_REVISE_TARGETS);
  if (unique.length === 0) return draft;

  if (!anthropicConfigured()) {
    const next = structuredClone(draft);
    if (!next.agentTrace) next.agentTrace = AgentTraceSchema.parse({});
    next.agentTrace.flags = [
      ...(next.agentTrace.flags ?? []),
      "QA revise skipped: no ANTHROPIC_API_KEY.",
    ];
    return next;
  }

  const gaps: GapSlot[] = [];
  const hintLines: string[] = [];
  for (const target of unique) {
    hintLines.push(`${target.type}: ${target.instruction}`);
    if (target.type === "summary") gaps.push({ kind: "summary" });
    else if (target.type === "skills") gaps.push({ kind: "skills" });
    else if (target.type === "bullet") {
      gaps.push({
        kind: "bullet",
        roleId: target.roleId,
        slotIndex: 0,
      });
    } else {
      gaps.push({
        kind: "cover",
        coverKind: target.part === "proof" ? "proof" : target.part,
      });
    }
  }

  let library = await loadAssetLibrary();
  const profile =
    draft.agentTrace?.jobProfile ??
    JobProfileSchema.parse({
      ...draft.signals,
      title: draft.roleTitle || draft.signals.title,
      company: draft.company || draft.signals.company,
    });

  const filled = await authorGapComponents({
    draftId: draft.id,
    gaps,
    library,
    profile,
    postingText: draft.postingText,
    writingSpec: ctx.writingSpec.slice(0, QA_WRITING_SPEC_CHARS),
    experienceCorpus: excerptCorpusForDraft(
      ctx.experienceCorpus,
      draft,
      Math.max(QA_CORPUS_CHARS, 12000),
    ),
    hint: `QA batch fixes:\n${hintLines.join("\n")}`,
  });
  library = filled.library;

  const next = structuredClone(draft);
  if (!next.agentTrace) next.agentTrace = AgentTraceSchema.parse({});
  next.agentTrace.gapsFilled = [
    ...(next.agentTrace.gapsFilled ?? []),
    ...filled.authoredIds,
  ];

  const usedBulletIds = new Set<string>();
  const usedCoverIds = new Set<string>();

  for (const target of unique) {
    if (target.type === "summary") {
      const asset = library.summaries.find((s) =>
        filled.authoredIds.includes(s.id),
      );
      if (asset) {
        next.summary = {
          ...next.summary,
          blockId: asset.id,
          text: asset.text,
          fitPercent: FIT_PERCENT_THRESHOLD,
          origin: "authored",
          approved: false,
          overridden: true,
          whyChosen: `QA fix: ${target.instruction}`,
        };
      }
    } else if (target.type === "skills") {
      const asset = library.skills.find((s) =>
        filled.authoredIds.includes(s.id),
      );
      if (asset) {
        next.skills = {
          ...next.skills,
          blockId: asset.id,
          text: `${asset.label}: ${asset.items.join(", ")}`,
          skillItems: asset.items,
          fitPercent: FIT_PERCENT_THRESHOLD,
          origin: "authored",
          approved: false,
          overridden: true,
          whyChosen: `QA fix: ${target.instruction}`,
        };
      }
    } else if (target.type === "bullet") {
      const asset = library.bullets.find(
        (b) =>
          filled.authoredIds.includes(b.id) &&
          b.roleId === target.roleId &&
          !usedBulletIds.has(b.id),
      );
      const role = next.experience.find((r) => r.roleId === target.roleId);
      const idx = role?.bullets.findIndex((b) => b.bulletId === target.bulletId);
      if (asset && role && idx !== undefined && idx >= 0) {
        usedBulletIds.add(asset.id);
        role.bullets[idx] = {
          ...role.bullets[idx]!,
          bulletId: asset.id,
          text: asset.text,
          fitPercent: FIT_PERCENT_THRESHOLD,
          origin: "authored",
          approved: false,
          overridden: true,
          whyChosen: `QA fix: ${target.instruction}`,
        };
      }
    } else {
      const kind = target.part === "proof" ? "proof" : target.part;
      const asset = library.coverLetterBlocks.find(
        (b) =>
          filled.authoredIds.includes(b.id) &&
          b.kind === kind &&
          !usedCoverIds.has(b.id),
      );
      if (asset) {
        usedCoverIds.add(asset.id);
        const vars = {
          company: next.company || "Company",
          roleTitle: next.roleTitle || "Role",
        };
        const block: SelectedBlock = {
          blockId: asset.id,
          kind,
          text: applyTemplateVars(asset.text, vars),
          whyChosen: `QA fix: ${target.instruction}`,
          whyNotOthers: "",
          fitScore: 0,
          fitPercent: FIT_PERCENT_THRESHOLD,
          origin: "authored",
          approved: false,
          alternates: [],
          locked: false,
          overridden: true,
        };
        if (target.part === "opener") next.coverLetter.opener = block;
        else if (target.part === "closer") next.coverLetter.closer = block;
        else {
          const i = target.index ?? 0;
          if (next.coverLetter.proof[i]) next.coverLetter.proof[i] = block;
          else next.coverLetter.proof.push(block);
        }
      }
    }
  }

  if (filled.notes.length) {
    next.agentTrace.flags = [
      ...(next.agentTrace.flags ?? []),
      ...filled.notes.slice(0, 4).map((n) => `QA revise: ${n}`),
    ];
  }

  next.approved = false;
  return dedupeExperienceBulletsInDraft(next);
}

async function qaJudgeAndRevise(input: {
  draft: ApplicationDraft;
  writingSpec: string;
  experienceCorpus: string;
  layout: LayoutSpec | null;
  track: (next: AgentStep) => void;
  trace: AgentTrace;
}): Promise<ApplicationDraft> {
  let draft = input.draft;

  input.track(
    step("qaJudge", "QA judge (grounding / quality / aesthetic)", "running"),
  );

  let lastVerdict: QaVerdict;
  try {
    lastVerdict = await runQaJudge({
      draft,
      writingSpec: input.writingSpec,
      experienceCorpus: input.experienceCorpus,
      layout: input.layout,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!draft.agentTrace) draft.agentTrace = AgentTraceSchema.parse({});
    draft.agentTrace.qaNotes = [`QA judge error: ${message}`];
    draft.agentTrace.qaAttempts = 0;
    draft.agentTrace.flags = [
      ...(draft.agentTrace.flags ?? []),
      `QA judge skipped: ${message.slice(0, 200)}`,
    ];
    input.trace.qaNotes = draft.agentTrace.qaNotes;
    input.trace.qaAttempts = 0;
    input.trace.flags = draft.agentTrace.flags;
    input.track(
      step(
        "qaJudge",
        "QA judge (grounding / quality / aesthetic)",
        "done",
        `Judge error — presenting with flags. (${message.slice(0, 120)})`,
      ),
    );
    return draft;
  }

  const issueCount =
    lastVerdict.groundingIssues.length +
    lastVerdict.qualityIssues.length +
    lastVerdict.aestheticIssues.length;

  const qaNotes = [
    ...lastVerdict.notes,
    ...lastVerdict.groundingIssues.map((i) => `Grounding: ${i}`),
    ...lastVerdict.qualityIssues.map((i) => `Quality: ${i}`),
    ...lastVerdict.aestheticIssues.map((i) => `Aesthetic: ${i}`),
  ];

  if (!draft.agentTrace) draft.agentTrace = AgentTraceSchema.parse({});
  draft.agentTrace.qaNotes = qaNotes;
  draft.agentTrace.qaAttempts = 0;
  input.trace.qaNotes = qaNotes;
  input.trace.qaAttempts = 0;

  if (lastVerdict.pass || issueCount === 0) {
    input.track(
      step(
        "qaJudge",
        "QA judge (grounding / quality / aesthetic)",
        "done",
        "Passed.",
      ),
    );
    return draft;
  }

  const targets = lastVerdict.reviseTargets.slice(0, MAX_QA_REVISE_TARGETS);
  if (targets.length === 0) {
    draft.agentTrace.flags = [
      ...(draft.agentTrace.flags ?? []),
      ...[
        ...lastVerdict.groundingIssues,
        ...lastVerdict.qualityIssues,
        ...lastVerdict.aestheticIssues,
      ]
        .slice(0, 8)
        .map((f) => `QA remain: ${f}`),
    ];
    input.trace.flags = draft.agentTrace.flags;
    input.track(
      step(
        "qaJudge",
        "QA judge (grounding / quality / aesthetic)",
        "done",
        `${issueCount} issue(s); no revise targets — presenting with flags.`,
      ),
    );
    return draft;
  }

  input.track(
    step(
      "qaJudge",
      "QA judge (grounding / quality / aesthetic)",
      "running",
      `Batch-revising ${targets.length} slot(s) in one Claude call…`,
    ),
  );

  draft = await applyQaRevisions(draft, targets, {
    writingSpec: input.writingSpec,
    experienceCorpus: input.experienceCorpus,
  });

  if (!draft.agentTrace) draft.agentTrace = AgentTraceSchema.parse({});
  draft.agentTrace.qaAttempts = 1;
  draft.agentTrace.qaNotes = [
    ...qaNotes,
    `Auto-revised ${targets.length} slot(s); re-judge skipped for speed — review carefully.`,
  ];
  draft.agentTrace.flags = [
    ...(draft.agentTrace.flags ?? []),
    ...[
      ...lastVerdict.groundingIssues,
      ...lastVerdict.qualityIssues,
      ...lastVerdict.aestheticIssues,
    ]
      .slice(0, 6)
      .map((f) => `QA pre-revise: ${f}`),
  ];
  input.trace.qaNotes = draft.agentTrace.qaNotes;
  input.trace.qaAttempts = 1;
  input.trace.flags = draft.agentTrace.flags;

  input.track(
    step(
      "qaJudge",
      "QA judge (grounding / quality / aesthetic)",
      "done",
      `Revised ${targets.length} slot(s); ready for review.`,
    ),
  );
  return draft;
}

export type AgentGenerateResult = {
  draft: ApplicationDraft;
  mode: "agent" | "heuristic";
  llmError?: string;
};

export async function runAgentPipeline(
  input: AgentGenerateInput,
): Promise<AgentGenerateResult> {
  const draftId = newDraftId();
  const trace: AgentTrace = AgentTraceSchema.parse({
    steps: [],
    gapsFilled: [],
    selfReviewNotes: [],
    qaNotes: [],
    qaAttempts: 0,
    flags: [],
  });

  const track = (next: AgentStep) =>
    upsertStep(trace, next, input.onProgress);

  track(step("ingestRole", "Pull in the role", "running"));
  const postingText = input.postingText.trim();
  if (postingText.length < 40) {
    throw new Error("Job posting text is too short.");
  }
  track(step(
      "ingestRole",
      "Pull in the role",
      "done",
      `Ingested ${postingText.length} chars${input.sourceUrl ? ` from ${input.sourceUrl}` : ""}.`,
    ),
  );

  let library = await loadAssetLibrary();
  const [writingSpec, experienceCorpus, layout] = await Promise.all([
    loadWritingSpec(),
    loadExperienceCorpus(),
    loadActiveLayout(),
  ]);

  if (layout) {
    trace.layoutSource = layout.sourceFilename;
    trace.layoutApplied = true;
  }

  if (!anthropicConfigured()) {
    track(step(
        "buildJobProfile",
        "Build job profile",
        "skipped",
        "No ANTHROPIC_API_KEY — heuristic path.",
      ),
    );
    const profile = JobProfileSchema.parse({
      title: input.roleTitle || "",
      company: input.company || "",
      themes: [],
      requiredSkills: [],
      keywords: [],
      seniority: "",
      summary: postingText.slice(0, 400),
      mustHaves: [],
      niceToHaves: [],
      targetNarrative: "",
    });
    trace.jobProfile = profile;
    const scour = heuristicScour(library, profile, postingText);
    track(step(
        "scourInventory",
        "Scour component inventory (≥80%)",
        "done",
        "Heuristic scoring only.",
      ),
    );
    track(step(
        "fillGaps",
        "Author missing components",
        "skipped",
        "Requires Claude to author grounded components.",
      ),
    );
    const draft = assembleDraft({
      draftId,
      meta: input,
      profile,
      library,
      scour,
      authoredIds: [],
      trace,
    });
    track(step(
        "draftWithLayout",
        "Draft resume with prior format",
        "done",
        layout
          ? `Applied layout from ${layout.sourceFilename}.`
          : "Default template (no captured layout).",
      ),
    );
    track(step("selfReview", "Self-review checklist", "skipped", "No API key."),
    );
    track(
      step(
        "qaJudge",
        "QA judge (grounding / quality / aesthetic)",
        "skipped",
        "No API key.",
      ),
    );
    track(step("present", "Present for approval", "done", "Heuristic draft ready."),
    );
    draft.agentTrace = trace;
    return {
      draft,
      mode: "heuristic",
      llmError:
        "ANTHROPIC_API_KEY not loaded. Restart the dev server after editing .env.local.",
    };
  }

  try {
    track(step("buildJobProfile", "Build job profile", "running"));
    const profile = await buildJobProfile(input);
    trace.jobProfile = profile;
    track(step(
        "buildJobProfile",
        "Build job profile",
        "done",
        profile.targetNarrative.slice(0, 180) ||
          `${profile.title} @ ${profile.company}`,
      ),
    );

    track(step("scourInventory", "Scour component inventory (≥80%)", "running"),
    );
    let scour = await scourInventory(library, profile, postingText);
    track(step(
        "scourInventory",
        "Scour component inventory (≥80%)",
        "done",
        `Scored library against ${FIT_PERCENT_THRESHOLD}% gate.`,
      ),
    );

    const gaps = collectGaps(library, scour);
    track(step(
        "fillGaps",
        "Author missing components",
        gaps.length ? "running" : "done",
        gaps.length
          ? `${gaps.length} slot(s) below ${FIT_PERCENT_THRESHOLD}%.`
          : "All slots have ≥80% library components.",
      ),
    );

    let authoredIds: string[] = [];
    if (gaps.length > 0) {
      try {
        const filled = await authorGapComponents({
          draftId,
          gaps,
          library,
          profile,
          postingText,
          writingSpec,
          experienceCorpus,
        });
        library = filled.library;
        authoredIds = filled.authoredIds;
        trace.gapsFilled = authoredIds;
        if (filled.notes.length) {
          trace.flags.push(...filled.notes);
        }
        // Re-scour lightly with heuristic for new ids so they appear in ranks
        const heuristic = heuristicScour(library, profile, postingText);
        scour = mergeScourPreferringHigh(scour, heuristic, authoredIds);
        track(
          step(
            "fillGaps",
            "Author missing components",
            "done",
            `Saved ${authoredIds.length} grounded component(s) to library.`,
          ),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        trace.flags.push(`Gap authoring degraded: ${message}`);
        track(
          step(
            "fillGaps",
            "Author missing components",
            "done",
            `Authoring failed; continuing with best ≥80% library matches. (${message.slice(0, 160)})`,
          ),
        );
      }
    }

    track(step("draftWithLayout", "Draft resume with prior format", "running"),
    );
    let draft = assembleDraft({
      draftId,
      meta: input,
      profile,
      library,
      scour,
      authoredIds,
      trace,
    });
    track(step(
        "draftWithLayout",
        "Draft resume with prior format",
        "done",
        layout
          ? `Format guide: ${layout.sourceFilename}.`
          : "Default template (upload a resume PDF to capture format).",
      ),
    );
    draft.agentTrace = trace;

    draft = await composeChessDraft({
      draft,
      writingSpec,
      experienceCorpus,
      library,
      track,
      trace,
    });
    if (draft.agentTrace) draft.agentTrace.steps = trace.steps;

    track(step("selfReview", "Self-review checklist", "running", "Heuristic checks…"));
    const reviewed = await selfReview(draft, writingSpec);
    draft = reviewed.draft;
    track(step(
        "selfReview",
        "Self-review checklist",
        "done",
        reviewed.flags.length
          ? `${reviewed.flags.length} flag(s) (heuristic).`
          : "Heuristic checklist passed.",
      ),
    );
    if (draft.agentTrace) draft.agentTrace.steps = trace.steps;

    draft = await qaJudgeAndRevise({
      draft,
      writingSpec,
      experienceCorpus,
      layout,
      track,
      trace,
    });
    if (draft.agentTrace) draft.agentTrace.steps = trace.steps;

    track(step(
        "present",
        "Present for approval",
        "done",
        "Draft ready — approve, swap (≥80% alts), or rewrite.",
      ),
    );
    if (draft.agentTrace) draft.agentTrace.steps = trace.steps;

    return { draft, mode: "agent" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[runAgentPipeline] failed:", message);
    track(step("present", "Present for approval", "error", message),
    );

    // Fallback heuristic assemble
    const profile = JobProfileSchema.parse({
      title: input.roleTitle || "",
      company: input.company || "",
      summary: postingText.slice(0, 400),
    });
    trace.jobProfile = profile;
    const scour = heuristicScour(library, profile, postingText);
    const draft = assembleDraft({
      draftId,
      meta: input,
      profile,
      library,
      scour,
      authoredIds: [],
      trace,
    });
    draft.agentTrace = trace;
    return {
      draft,
      mode: "heuristic",
      llmError: `Claude started but failed mid-run (${message}). Fell back to heuristic selection.`,
    };
  }
}

function mergeScourPreferringHigh(
  primary: ScourResult,
  secondary: ScourResult,
  authoredIds: string[],
): ScourResult {
  const mergeList = (
    a: ScourResult["summary"],
    b: ScourResult["summary"],
  ) => {
    const map = new Map<string, (typeof a)[0]>();
    for (const item of [...b, ...a]) {
      const prev = map.get(item.id);
      if (!prev || item.fitPercent >= prev.fitPercent) map.set(item.id, item);
    }
    for (const id of authoredIds) {
      if (!map.has(id)) {
        map.set(id, {
          id,
          fitPercent: FIT_PERCENT_THRESHOLD,
          why: "Newly authored grounded component.",
        });
      } else {
        const cur = map.get(id)!;
        if (cur.fitPercent < FIT_PERCENT_THRESHOLD) {
          map.set(id, {
            ...cur,
            fitPercent: FIT_PERCENT_THRESHOLD,
            why: "Newly authored grounded component.",
          });
        }
      }
    }
    return Array.from(map.values()).sort(
      (x, y) => y.fitPercent - x.fitPercent,
    );
  };

  const bulletsByRole: ScourResult["bulletsByRole"] = {
    ...secondary.bulletsByRole,
  };
  for (const [roleId, items] of Object.entries(primary.bulletsByRole)) {
    bulletsByRole[roleId] = mergeList(
      items,
      secondary.bulletsByRole[roleId] ?? [],
    );
  }

  return {
    summary: mergeList(primary.summary, secondary.summary),
    skills: mergeList(primary.skills, secondary.skills),
    bulletsByRole,
    coverOpener: mergeList(primary.coverOpener, secondary.coverOpener),
    coverProof: mergeList(primary.coverProof, secondary.coverProof),
    coverCloser: mergeList(primary.coverCloser, secondary.coverCloser),
  };
}

/** Rewrite one draft slot with optional user hint; saves to library. */
export async function rewriteDraftSlot(input: {
  draft: ApplicationDraft;
  target:
    | { type: "summary" }
    | { type: "skills" }
    | { type: "bullet"; roleId: string; bulletId: string }
    | {
        type: "cover";
        part: "opener" | "closer" | "proof";
        index?: number;
      };
  hint?: string;
}): Promise<ApplicationDraft> {
  if (!anthropicConfigured()) {
    throw new Error("ANTHROPIC_API_KEY required to rewrite components.");
  }

  const writingSpec = await loadWritingSpec();
  const experienceCorpus = await loadExperienceCorpus();
  let library = await loadAssetLibrary();
  const profile =
    input.draft.agentTrace?.jobProfile ??
    JobProfileSchema.parse({
      ...input.draft.signals,
      title: input.draft.roleTitle || input.draft.signals.title,
      company: input.draft.company || input.draft.signals.company,
    });

  let gaps: GapSlot[] = [];
  if (input.target.type === "summary") gaps = [{ kind: "summary" }];
  else if (input.target.type === "skills") gaps = [{ kind: "skills" }];
  else if (input.target.type === "bullet") {
    gaps = [
      {
        kind: "bullet",
        roleId: input.target.roleId,
        slotIndex: 0,
      },
    ];
  } else {
    gaps = [
      {
        kind: "cover",
        coverKind:
          input.target.part === "proof" ? "proof" : input.target.part,
      },
    ];
  }

  const filled = await authorGapComponents({
    draftId: input.draft.id,
    gaps,
    library,
    profile,
    postingText: input.draft.postingText,
    writingSpec,
    experienceCorpus,
    hint: input.hint,
  });
  library = filled.library;

  const next = structuredClone(input.draft);
  if (!next.agentTrace) next.agentTrace = AgentTraceSchema.parse({});
  next.agentTrace.gapsFilled = [
    ...(next.agentTrace.gapsFilled ?? []),
    ...filled.authoredIds,
  ];

  if (input.target.type === "summary") {
    const asset = library.summaries.find((s) =>
      filled.authoredIds.includes(s.id),
    );
    if (asset) {
      next.summary = {
        ...next.summary,
        blockId: asset.id,
        text: asset.text,
        fitPercent: FIT_PERCENT_THRESHOLD,
        origin: "authored",
        approved: false,
        overridden: true,
        whyChosen: input.hint
          ? `Rewritten per your note: ${input.hint}`
          : "Rewritten from experience corpus to better fit the role.",
      };
    }
  } else if (input.target.type === "skills") {
    const asset = library.skills.find((s) =>
      filled.authoredIds.includes(s.id),
    );
    if (asset) {
      next.skills = {
        ...next.skills,
        blockId: asset.id,
        text: `${asset.label}: ${asset.items.join(", ")}`,
        skillItems: asset.items,
        fitPercent: FIT_PERCENT_THRESHOLD,
        origin: "authored",
        approved: false,
        overridden: true,
        whyChosen: input.hint
          ? `Rewritten per your note: ${input.hint}`
          : "Rewritten skills group from experience corpus.",
      };
    }
  } else if (input.target.type === "bullet") {
    const target = input.target;
    const asset = library.bullets.find(
      (b) => filled.authoredIds.includes(b.id) && b.roleId === target.roleId,
    );
    const role = next.experience.find((r) => r.roleId === target.roleId);
    const idx = role?.bullets.findIndex((b) => b.bulletId === target.bulletId);
    if (asset && role && idx !== undefined && idx >= 0) {
      role.bullets[idx] = {
        ...role.bullets[idx]!,
        bulletId: asset.id,
        text: asset.text,
        fitPercent: FIT_PERCENT_THRESHOLD,
        origin: "authored",
        approved: false,
        overridden: true,
        whyChosen: input.hint
          ? `Rewritten per your note: ${input.hint}`
          : "Rewritten bullet from experience corpus.",
      };
    }
  } else if (input.target.type === "cover") {
    const target = input.target;
    const kind = target.part === "proof" ? "proof" : target.part;
    const asset = library.coverLetterBlocks.find(
      (b) => filled.authoredIds.includes(b.id) && b.kind === kind,
    );
    if (asset) {
      const vars = {
        company: next.company || "Company",
        roleTitle: next.roleTitle || "Role",
      };
      const block: SelectedBlock = {
        blockId: asset.id,
        kind,
        text: applyTemplateVars(asset.text, vars),
        whyChosen: input.hint
          ? `Rewritten per your note: ${input.hint}`
          : "Rewritten cover block from experience corpus.",
        whyNotOthers: "",
        fitScore: 0,
        fitPercent: FIT_PERCENT_THRESHOLD,
        origin: "authored",
        approved: false,
        alternates: [],
        locked: false,
        overridden: true,
      };
      if (target.part === "opener") next.coverLetter.opener = block;
      else if (target.part === "closer") next.coverLetter.closer = block;
      else {
        const i = target.index ?? 0;
        if (next.coverLetter.proof[i]) next.coverLetter.proof[i] = block;
        else next.coverLetter.proof.push(block);
      }
    }
  }

  next.approved = false;
  return next;
}
