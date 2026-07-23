import { readFile } from "fs/promises";
import { z } from "zod";
import { dataPath } from "./paths";
import {
  BulletAssetSchema,
  CoverLetterBlockSchema,
  RoleSchema,
  SkillGroupSchema,
  SummaryAssetSchema,
  type BulletAsset,
  type CoverLetterBlock,
  type JobSignals,
  type Role,
  type SkillGroup,
  type SummaryAsset,
} from "./types";

export type AssetLibrary = {
  roles: Role[];
  bullets: BulletAsset[];
  summaries: SummaryAsset[];
  skills: SkillGroup[];
  coverLetterBlocks: CoverLetterBlock[];
};

const SAMPLE_ROLE_IDS = new Set([
  "role_northstar",
  "role_brightline",
  "role_orbit",
]);

const SAMPLE_COMPANY_MARKERS = [
  "northstar analytics",
  "brightline health",
  "orbit labs",
];

function isSampleText(text: string): boolean {
  const lower = text.toLowerCase();
  return SAMPLE_COMPANY_MARKERS.some((m) => lower.includes(m));
}

/** Drop leftover demo/seed assets so they never enter drafts. */
export function filterSampleAssets(library: AssetLibrary): AssetLibrary {
  const roles = library.roles.filter((r) => !SAMPLE_ROLE_IDS.has(r.id));
  const roleIds = new Set(roles.map((r) => r.id));
  const bullets = library.bullets.filter(
    (b) =>
      b.source !== "sample" &&
      !SAMPLE_ROLE_IDS.has(b.roleId) &&
      roleIds.has(b.roleId) &&
      !isSampleText(b.text),
  );
  const summaries = library.summaries.filter((s) => !isSampleText(s.text));
  const coverLetterBlocks = library.coverLetterBlocks.filter(
    (c) => !isSampleText(c.text),
  );
  return {
    roles,
    bullets,
    summaries,
    skills: library.skills,
    coverLetterBlocks,
  };
}

export async function loadAssetLibrary(): Promise<AssetLibrary> {
  const [rolesRaw, bulletsRaw, summariesRaw, skillsRaw, coverRaw] =
    await Promise.all([
      readFile(dataPath("assets", "experience.json"), "utf8"),
      readFile(dataPath("assets", "bullets.json"), "utf8"),
      readFile(dataPath("assets", "summaries.json"), "utf8"),
      readFile(dataPath("assets", "skills.json"), "utf8"),
      readFile(dataPath("assets", "cover-letter-blocks.json"), "utf8"),
    ]);

  const loaded: AssetLibrary = {
    roles: z.array(RoleSchema).parse(JSON.parse(rolesRaw)),
    bullets: z.array(BulletAssetSchema).parse(JSON.parse(bulletsRaw)),
    summaries: z.array(SummaryAssetSchema).parse(JSON.parse(summariesRaw)),
    skills: z.array(SkillGroupSchema).parse(JSON.parse(skillsRaw)),
    coverLetterBlocks: z
      .array(CoverLetterBlockSchema)
      .parse(JSON.parse(coverRaw)),
  };
  return filterSampleAssets(loaded);
}

function normalize(text: string): string {
  return text.toLowerCase();
}

function tokenOverlap(haystack: string, needles: string[]): number {
  const h = normalize(haystack);
  let score = 0;
  for (const needle of needles) {
    const n = normalize(needle).trim();
    if (!n) continue;
    if (h.includes(n)) score += n.length > 6 ? 2 : 1;
  }
  return score;
}

export function scoreAgainstSignals(
  asset: {
    themes?: string[];
    keywords?: string[];
    text?: string;
    items?: string[];
  },
  signals: JobSignals,
  postingText: string,
): number {
  const corpus = [
    postingText,
    signals.summary,
    signals.title,
    ...signals.themes,
    ...signals.keywords,
    ...signals.requiredSkills,
  ].join(" ");

  const themes = asset.themes ?? [];
  const keywords = [...(asset.keywords ?? []), ...(asset.items ?? [])];
  const text = asset.text ?? (asset.items ?? []).join(" ");

  let score = 0;
  score += tokenOverlap(corpus, themes) * 3;
  score += tokenOverlap(corpus, keywords) * 2;
  score +=
    tokenOverlap(
      corpus,
      text.split(/\W+/).filter((w) => w.length > 4),
    ) * 0.25;

  for (const theme of themes) {
    if (signals.themes.map(normalize).includes(normalize(theme))) score += 4;
  }
  for (const skill of signals.requiredSkills) {
    if (normalize(text).includes(normalize(skill))) score += 3;
    if (keywords.some((k) => normalize(k).includes(normalize(skill)))) score += 2;
  }

  return Math.round(score * 10) / 10;
}

export function pickTopBulletsForRole(
  roleId: string,
  library: AssetLibrary,
  signals: JobSignals,
  postingText: string,
  limit = 4,
) {
  const ranked = library.bullets
    .filter((b) => b.roleId === roleId)
    .map((b) => ({
      bullet: b,
      fitScore: scoreAgainstSignals(b, signals, postingText),
    }))
    .sort((a, b) => b.fitScore - a.fitScore);

  return { ranked, selected: ranked.slice(0, limit) };
}

export function applyTemplateVars(
  text: string,
  vars: Record<string, string>,
): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "");
}
