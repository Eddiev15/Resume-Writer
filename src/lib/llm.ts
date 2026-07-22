import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import {
  applyTemplateVars,
  loadAssetLibrary,
  pickTopBulletsForRole,
  scoreAgainstSignals,
  type AssetLibrary,
} from "./assets";
import { loadExperienceCorpus } from "./experience-corpus";
import { loadProfile } from "./profile";
import { loadWritingSpec } from "./writing-spec";
import {
  ApplicationDraftSchema,
  JobSignalsSchema,
  type ApplicationDraft,
  type CoverLetterBlock,
  type JobSignals,
  type SelectedBlock,
  type SelectedBullet,
  type SkillGroup,
  type SummaryAsset,
} from "./types";

const THEME_LEXICON: Record<string, string[]> = {
  backend: ["backend", "api", "service", "server", "microservice", "node"],
  frontend: ["frontend", "react", "ui", "ux", "css", "next.js"],
  fullstack: ["full-stack", "fullstack", "full stack", "end-to-end"],
  performance: ["latency", "performance", "throughput", "p99", "optimize"],
  data: ["data", "pipeline", "etl", "analytics", "kafka", "sql"],
  platform: ["platform", "developer experience", "infra", "platform eng"],
  leadership: ["mentor", "lead", "leadership", "manage", "coach"],
  healthcare: ["healthcare", "clinical", "ehr", "hipaa", "patient"],
  reliability: ["reliability", "on-call", "mttr", "slo", "uptime"],
  cloud: ["aws", "cloud", "terraform", "kubernetes", "docker"],
  product: ["product", "roadmap", "customer", "user"],
  architecture: ["architecture", "design", "system design"],
  "distributed-systems": ["distributed", "event-driven", "queue", "kafka"],
  compliance: ["compliance", "security", "privacy", "audit"],
  quality: ["testing", "qa", "playwright", "jest", "ci"],
  ops: ["devops", "ci/cd", "observability", "ops"],
};

const SKILL_HINTS = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Go",
  "SQL",
  "Node.js",
  "React",
  "Next.js",
  "PostgreSQL",
  "Redis",
  "Kafka",
  "GraphQL",
  "REST",
  "AWS",
  "Docker",
  "Terraform",
  "Playwright",
  "Jest",
  "CI/CD",
];

function slugId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function inferSignals(
  postingText: string,
  hints: { title?: string; company?: string },
): JobSignals {
  const lower = postingText.toLowerCase();
  const themes: string[] = [];
  for (const [theme, words] of Object.entries(THEME_LEXICON)) {
    if (words.some((w) => lower.includes(w))) themes.push(theme);
  }

  const requiredSkills = SKILL_HINTS.filter((s) =>
    lower.includes(s.toLowerCase()),
  );

  const keywords = Array.from(
    new Set([
      ...themes,
      ...requiredSkills.map((s) => s.toLowerCase()),
      ...postingText
        .split(/\W+/)
        .map((w) => w.toLowerCase())
        .filter((w) => w.length > 5)
        .slice(0, 40),
    ]),
  ).slice(0, 60);

  let title = hints.title?.trim() || "";
  if (!title) {
    const m = postingText.match(
      /(?:job title|role|position)\s*[:\-]\s*(.+)/i,
    );
    title = m?.[1]?.split("\n")[0]?.trim() ?? "";
  }
  if (!title) {
    const firstLine = postingText.split("\n").map((l) => l.trim()).find(Boolean);
    title = firstLine && firstLine.length < 80 ? firstLine : "Software Engineer";
  }

  let company = hints.company?.trim() || "";
  if (!company) {
    const m = postingText.match(/(?:company|about)\s+([A-Z][\w&.\- ]{1,40})/);
    company = m?.[1]?.trim() ?? "";
  }

  let seniority = "";
  if (/\b(staff|principal)\b/i.test(postingText)) seniority = "staff";
  else if (/\b(senior|sr\.?)\b/i.test(postingText)) seniority = "senior";
  else if (/\b(junior|jr\.?|entry)\b/i.test(postingText)) seniority = "junior";
  else seniority = "mid";

  const summary = postingText.slice(0, 600).replace(/\s+/g, " ").trim();

  return JobSignalsSchema.parse({
    title,
    company,
    themes: themes.slice(0, 8),
    requiredSkills,
    keywords,
    seniority,
    summary,
  });
}

function rationaleFor(
  label: string,
  score: number,
  signals: JobSignals,
  whyNot = "",
): { whyChosen: string; whyNotOthers: string } {
  const themeHint =
    signals.themes.length > 0
      ? `Aligns with posting themes (${signals.themes.slice(0, 3).join(", ")}).`
      : "Best lexical overlap with the posting.";
  return {
    whyChosen: `${label} (fit ${score}). ${themeHint}`,
    whyNotOthers:
      whyNot ||
      "Other candidates scored lower on keyword/theme overlap or were redundant.",
  };
}

function pickSummary(
  library: AssetLibrary,
  signals: JobSignals,
  postingText: string,
): SelectedBlock {
  const ranked = library.summaries
    .map((s) => ({
      asset: s,
      fitScore: scoreAgainstSignals(s, signals, postingText),
    }))
    .sort((a, b) => b.fitScore - a.fitScore);

  const best = ranked[0]!;
  const alts = ranked.slice(1, 4);
  const why = rationaleFor("Summary asset", best.fitScore, signals);

  return {
    blockId: best.asset.id,
    kind: "summary",
    text: best.asset.text,
    whyChosen: why.whyChosen,
    whyNotOthers: why.whyNotOthers,
    fitScore: best.fitScore,
    alternates: alts.map((a) => ({
      blockId: a.asset.id,
      text: a.asset.text,
      fitScore: a.fitScore,
    })),
    locked: false,
    overridden: false,
  };
}

function pickSkills(
  library: AssetLibrary,
  signals: JobSignals,
  postingText: string,
): SelectedBlock {
  const ranked = library.skills
    .map((s) => ({
      asset: s,
      fitScore: scoreAgainstSignals(s, signals, postingText),
    }))
    .sort((a, b) => b.fitScore - a.fitScore);

  const selectedGroups = ranked.slice(0, 3).map((r) => r.asset);
  const items = selectedGroups.flatMap((g) => g.items);
  const score =
    ranked.slice(0, 3).reduce((sum, r) => sum + r.fitScore, 0) /
    Math.max(1, Math.min(3, ranked.length));
  const why = rationaleFor("Skill groups", Math.round(score * 10) / 10, signals);

  return {
    blockId: selectedGroups.map((g) => g.id).join("+") || "skills",
    kind: "skills",
    text: selectedGroups.map((g) => `${g.label}: ${g.items.join(", ")}`).join("\n"),
    whyChosen: why.whyChosen,
    whyNotOthers: why.whyNotOthers,
    fitScore: Math.round(score * 10) / 10,
    alternates: ranked.slice(3, 6).map((a) => ({
      blockId: a.asset.id,
      text: `${a.asset.label}: ${a.asset.items.join(", ")}`,
      fitScore: a.fitScore,
    })),
    locked: false,
    overridden: false,
    skillItems: items,
  };
}

function pickBulletsForRoles(
  library: AssetLibrary,
  signals: JobSignals,
  postingText: string,
): ApplicationDraft["experience"] {
  return library.roles.map((role) => {
    const { ranked, selected } = pickTopBulletsForRole(
      role.id,
      library,
      signals,
      postingText,
      4,
    );

    const bullets: SelectedBullet[] = selected.map((sel, idx) => {
      const alternates = ranked
        .filter((r) => r.bullet.id !== sel.bullet.id)
        .slice(0, 4)
        .map((r) => ({
          bulletId: r.bullet.id,
          text: r.bullet.text,
          fitScore: r.fitScore,
          whyNotChosen:
            idx === 0
              ? "Lower theme overlap or overlaps with a stronger selected bullet."
              : "Not in top slot for this role given space limits.",
        }));

      const why = rationaleFor(
        `Bullet for ${role.company}`,
        sel.fitScore,
        signals,
        alternates[0]
          ? `Skipped “${alternates[0].text.slice(0, 60)}…” — ${alternates[0].whyNotChosen}`
          : "",
      );

      return {
        bulletId: sel.bullet.id,
        roleId: role.id,
        text: sel.bullet.text,
        whyChosen: why.whyChosen,
        whyNotOthers: why.whyNotOthers,
        fitScore: sel.fitScore,
        alternates,
        locked: false,
        overridden: false,
      };
    });

    return {
      roleId: role.id,
      company: role.company,
      title: role.title,
      location: role.location ?? "",
      start: role.start,
      end: role.end,
      bullets,
    };
  });
}

function pickCoverBlocks(
  library: AssetLibrary,
  signals: JobSignals,
  postingText: string,
  vars: Record<string, string>,
) {
  const byKind = (kind: CoverLetterBlock["kind"]) =>
    library.coverLetterBlocks
      .filter((b) => b.kind === kind)
      .map((b) => ({
        asset: b,
        fitScore: scoreAgainstSignals(b, signals, postingText),
      }))
      .sort((a, b) => b.fitScore - a.fitScore);

  const toSelected = (
    ranked: ReturnType<typeof byKind>,
    kind: SelectedBlock["kind"],
  ): SelectedBlock => {
    const best = ranked[0]!;
    const why = rationaleFor(`${kind} block`, best.fitScore, signals);
    return {
      blockId: best.asset.id,
      kind,
      text: applyTemplateVars(best.asset.text, vars),
      whyChosen: why.whyChosen,
      whyNotOthers: why.whyNotOthers,
      fitScore: best.fitScore,
      alternates: ranked.slice(1, 4).map((a) => ({
        blockId: a.asset.id,
        text: applyTemplateVars(a.asset.text, vars),
        fitScore: a.fitScore,
      })),
      locked: false,
      overridden: false,
    };
  };

  const openers = byKind("opener");
  const proofs = byKind("proof");
  const closers = byKind("closer");

  return {
    opener: toSelected(openers, "opener"),
    proof: proofs.slice(0, 2).map((p, i) => {
      const alts = proofs.filter((x) => x.asset.id !== p.asset.id).slice(0, 3);
      const why = rationaleFor(`Proof paragraph ${i + 1}`, p.fitScore, signals);
      return {
        blockId: p.asset.id,
        kind: "proof" as const,
        text: applyTemplateVars(p.asset.text, vars),
        whyChosen: why.whyChosen,
        whyNotOthers: why.whyNotOthers,
        fitScore: p.fitScore,
        alternates: alts.map((a) => ({
          blockId: a.asset.id,
          text: applyTemplateVars(a.asset.text, vars),
          fitScore: a.fitScore,
        })),
        locked: false,
        overridden: false,
      };
    }),
    closer: toSelected(closers, "closer"),
  };
}

function heuristicDraft(input: {
  postingText: string;
  sourceUrl?: string;
  intakeMethod: ApplicationDraft["intakeMethod"];
  company?: string;
  roleTitle?: string;
  notes?: string;
  library: AssetLibrary;
}): ApplicationDraft {
  const signals = inferSignals(input.postingText, {
    title: input.roleTitle,
    company: input.company,
  });
  const company = input.company?.trim() || signals.company || "Company";
  const roleTitle = input.roleTitle?.trim() || signals.title || "Role";
  const vars = { company, roleTitle };

  const draft = {
    id: slugId("app"),
    createdAt: new Date().toISOString(),
    sourceUrl: input.sourceUrl,
    intakeMethod: input.intakeMethod,
    company,
    roleTitle,
    notes: input.notes ?? "",
    postingText: input.postingText,
    signals: { ...signals, company, title: roleTitle },
    summary: pickSummary(input.library, signals, input.postingText),
    skills: pickSkills(input.library, signals, input.postingText),
    experience: pickBulletsForRoles(input.library, signals, input.postingText),
    coverLetter: pickCoverBlocks(
      input.library,
      signals,
      input.postingText,
      vars,
    ),
  };

  return ApplicationDraftSchema.parse(draft);
}

const LlmSelectionSchema = z.object({
  signals: JobSignalsSchema,
  summaryId: z.string(),
  skillGroupIds: z.array(z.string()).min(1).max(4),
  bulletsByRole: z.record(z.string(), z.array(z.string())),
  coverOpenerId: z.string(),
  coverProofIds: z.array(z.string()).min(1).max(2),
  coverCloserId: z.string(),
  rationales: z
    .object({
      summary: z.string().optional(),
      skills: z.string().optional(),
      bullets: z.record(z.string(), z.string()).optional(),
      cover: z.string().optional(),
    })
    .optional(),
});

async function llmSelect(
  postingText: string,
  library: AssetLibrary,
  writingSpec: string,
  experienceCorpus: string,
  hints: { title?: string; company?: string; notes?: string },
): Promise<z.infer<typeof LlmSelectionSchema> | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";
  const client = new Anthropic({ apiKey });

  const compactLibrary = {
    summaries: library.summaries.map((s: SummaryAsset) => ({
      id: s.id,
      themes: s.themes,
      keywords: s.keywords,
      text: s.text,
    })),
    skills: library.skills.map((s: SkillGroup) => ({
      id: s.id,
      label: s.label,
      items: s.items,
      themes: s.themes,
      keywords: s.keywords,
    })),
    roles: library.roles.map((r) => ({
      id: r.id,
      company: r.company,
      title: r.title,
    })),
    bullets: library.bullets.map((b) => ({
      id: b.id,
      roleId: b.roleId,
      themes: b.themes,
      keywords: b.keywords,
      text: b.text,
    })),
    coverLetterBlocks: library.coverLetterBlocks.map((b) => ({
      id: b.id,
      kind: b.kind,
      themes: b.themes,
      keywords: b.keywords,
      text: b.text,
    })),
  };

  const system = `You are a resume tailor assembling a new version from a recyclable asset library.
Select ONLY existing asset IDs from the library — never invent employers, metrics, or skills.
Use the experience corpus as career ground truth: it is the accumulated text from the candidate's uploaded resumes. Prefer library assets that best evidence fit for THIS posting based on that real experience.
Follow the writing spec for voice and rationales. Prefer frozen assets as-is.

Respond with a single JSON object only (no markdown fences) using this shape:
{
  "signals": { "title": "", "company": "", "themes": [], "requiredSkills": [], "keywords": [], "seniority": "", "summary": "" },
  "summaryId": "string",
  "skillGroupIds": ["string"],
  "bulletsByRole": { "roleId": ["bulletId"] },
  "coverOpenerId": "string",
  "coverProofIds": ["string"],
  "coverCloserId": "string",
  "rationales": { "summary": "", "skills": "", "bullets": { "bulletId": "" }, "cover": "" }
}`;

  const user = JSON.stringify(
    {
      writingSpec,
      hints,
      postingText: postingText.slice(0, 12000),
      experienceCorpus: experienceCorpus.slice(0, 50000),
      library: compactLibrary,
      instructions: {
        summaryId: "one summary asset id",
        skillGroupIds: "1-4 skill group ids",
        bulletsByRole: "map roleId -> 3-4 bullet ids belonging to that role",
        coverOpenerId: "one opener block id",
        coverProofIds: "1-2 proof block ids",
        coverCloserId: "one closer block id",
        signals: "extract job signals from the posting",
        experienceCorpus:
          "full career context from uploaded resumes — use to judge which recyclable components fit this role",
      },
    },
    null,
    2,
  );

  try {
    const response = await client.messages.create({
      model,
      max_tokens: 4096,
      system,
      messages: [
        {
          role: "user",
          content: `${user}\n\nRespond with a single JSON object matching the selection schema.`,
        },
      ],
    });

    const raw = response.content
      .filter((block) => block.type === "text")
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n")
      .trim();
    if (!raw) return null;

    const jsonText = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
    return LlmSelectionSchema.parse(JSON.parse(jsonText));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[llmSelect] failed:", message);
    throw new Error(`Anthropic selection failed: ${message}`);
  }
}

function draftFromSelection(
  selection: z.infer<typeof LlmSelectionSchema>,
  library: AssetLibrary,
  meta: {
    postingText: string;
    sourceUrl?: string;
    intakeMethod: ApplicationDraft["intakeMethod"];
    company?: string;
    roleTitle?: string;
    notes?: string;
  },
): ApplicationDraft {
  const signals = selection.signals;
  const company =
    meta.company?.trim() || signals.company || "Company";
  const roleTitle =
    meta.roleTitle?.trim() || signals.title || "Role";
  const vars = { company, roleTitle };

  const summaryAsset =
    library.summaries.find((s) => s.id === selection.summaryId) ??
    library.summaries[0]!;
  const summaryScore = scoreAgainstSignals(
    summaryAsset,
    signals,
    meta.postingText,
  );
  const summaryAlts = library.summaries
    .filter((s) => s.id !== summaryAsset.id)
    .map((s) => ({
      blockId: s.id,
      text: s.text,
      fitScore: scoreAgainstSignals(s, signals, meta.postingText),
    }))
    .sort((a, b) => b.fitScore - a.fitScore)
    .slice(0, 3);

  const skillGroups = selection.skillGroupIds
    .map((id) => library.skills.find((s) => s.id === id))
    .filter((s): s is SkillGroup => Boolean(s));
  const skillsFallback =
    skillGroups.length > 0 ? skillGroups : library.skills.slice(0, 3);
  const skillScore =
    skillsFallback.reduce(
      (sum, s) => sum + scoreAgainstSignals(s, signals, meta.postingText),
      0,
    ) / skillsFallback.length;

  const experience = library.roles.map((role) => {
    const requested = selection.bulletsByRole[role.id] ?? [];
    const { ranked } = pickTopBulletsForRole(
      role.id,
      library,
      signals,
      meta.postingText,
      8,
    );
    const chosenIds =
      requested.length > 0
        ? requested
        : ranked.slice(0, 4).map((r) => r.bullet.id);

    const bullets = chosenIds
      .flatMap((id) => {
        const bullet = library.bullets.find(
          (b) => b.id === id && b.roleId === role.id,
        );
        if (!bullet) return [];
        const fitScore = scoreAgainstSignals(bullet, signals, meta.postingText);
        const alternates = ranked
          .filter((r) => r.bullet.id !== bullet.id)
          .slice(0, 4)
          .map((r) => ({
            bulletId: r.bullet.id,
            text: r.bullet.text,
            fitScore: r.fitScore,
            whyNotChosen: "Not selected for this tailored draft.",
          }));
        const selected: SelectedBullet = {
          bulletId: bullet.id,
          roleId: role.id,
          text: bullet.text,
          whyChosen:
            selection.rationales?.bullets?.[bullet.id] ??
            rationaleFor(`Bullet for ${role.company}`, fitScore, signals)
              .whyChosen,
          whyNotOthers: "Other bullets were weaker matches or redundant.",
          fitScore,
          alternates,
          locked: false,
          overridden: false,
        };
        return [selected];
      })
      .slice(0, 4);

    const ensured =
      bullets.length > 0
        ? bullets
        : ranked.slice(0, 4).map((sel) => ({
            bulletId: sel.bullet.id,
            roleId: role.id,
            text: sel.bullet.text,
            whyChosen: rationaleFor(
              `Bullet for ${role.company}`,
              sel.fitScore,
              signals,
            ).whyChosen,
            whyNotOthers: "Fallback heuristic selection.",
            fitScore: sel.fitScore,
            alternates: ranked
              .filter((r) => r.bullet.id !== sel.bullet.id)
              .slice(0, 4)
              .map((r) => ({
                bulletId: r.bullet.id,
                text: r.bullet.text,
                fitScore: r.fitScore,
                whyNotChosen: "Not in selected set.",
              })),
            locked: false,
            overridden: false,
          }));

    return {
      roleId: role.id,
      company: role.company,
      title: role.title,
      location: role.location ?? "",
      start: role.start,
      end: role.end,
      bullets: ensured,
    };
  });

  const findBlock = (id: string, kind: CoverLetterBlock["kind"]) =>
    library.coverLetterBlocks.find((b) => b.id === id && b.kind === kind) ??
    library.coverLetterBlocks.find((b) => b.kind === kind)!;

  const openerAsset = findBlock(selection.coverOpenerId, "opener");
  const closerAsset = findBlock(selection.coverCloserId, "closer");
  const proofAssets = selection.coverProofIds
    .map((id) => findBlock(id, "proof"))
    .filter(Boolean)
    .slice(0, 2);

  const blockSelected = (
    asset: CoverLetterBlock,
    kind: SelectedBlock["kind"],
  ): SelectedBlock => {
    const fitScore = scoreAgainstSignals(asset, signals, meta.postingText);
    const alts = library.coverLetterBlocks
      .filter((b) => b.kind === asset.kind && b.id !== asset.id)
      .map((b) => ({
        blockId: b.id,
        text: applyTemplateVars(b.text, vars),
        fitScore: scoreAgainstSignals(b, signals, meta.postingText),
      }))
      .sort((a, b) => b.fitScore - a.fitScore)
      .slice(0, 3);
    return {
      blockId: asset.id,
      kind,
      text: applyTemplateVars(asset.text, vars),
      whyChosen:
        selection.rationales?.cover ??
        rationaleFor(`${kind} block`, fitScore, signals).whyChosen,
      whyNotOthers: "Other blocks scored lower for this posting.",
      fitScore,
      alternates: alts,
      locked: false,
      overridden: false,
    };
  };

  return ApplicationDraftSchema.parse({
    id: slugId("app"),
    createdAt: new Date().toISOString(),
    sourceUrl: meta.sourceUrl,
    intakeMethod: meta.intakeMethod,
    company,
    roleTitle,
    notes: meta.notes ?? "",
    postingText: meta.postingText,
    signals: { ...signals, company, title: roleTitle },
    summary: {
      blockId: summaryAsset.id,
      kind: "summary",
      text: summaryAsset.text,
      whyChosen:
        selection.rationales?.summary ??
        rationaleFor("Summary asset", summaryScore, signals).whyChosen,
      whyNotOthers: "Other summaries were a weaker domain match.",
      fitScore: summaryScore,
      alternates: summaryAlts,
      locked: false,
      overridden: false,
    },
    skills: {
      blockId: skillsFallback.map((g) => g.id).join("+"),
      kind: "skills",
      text: skillsFallback
        .map((g) => `${g.label}: ${g.items.join(", ")}`)
        .join("\n"),
      whyChosen:
        selection.rationales?.skills ??
        rationaleFor("Skill groups", Math.round(skillScore * 10) / 10, signals)
          .whyChosen,
      whyNotOthers: "Other skill groups were less relevant.",
      fitScore: Math.round(skillScore * 10) / 10,
      alternates: library.skills
        .filter((s) => !skillsFallback.some((g) => g.id === s.id))
        .map((s) => ({
          blockId: s.id,
          text: `${s.label}: ${s.items.join(", ")}`,
          fitScore: scoreAgainstSignals(s, signals, meta.postingText),
        }))
        .slice(0, 3),
      locked: false,
      overridden: false,
      skillItems: skillsFallback.flatMap((g) => g.items),
    },
    experience,
    coverLetter: {
      opener: blockSelected(openerAsset, "opener"),
      proof: proofAssets.map((a) => blockSelected(a, "proof")),
      closer: blockSelected(closerAsset, "closer"),
    },
  });
}

export type GenerateDraftInput = {
  postingText: string;
  sourceUrl?: string;
  intakeMethod?: ApplicationDraft["intakeMethod"];
  company?: string;
  roleTitle?: string;
  notes?: string;
  preferLlm?: boolean;
};

export type GenerateDraftResult = {
  draft: ApplicationDraft;
  mode: "llm" | "heuristic";
  llmError?: string;
};

export async function generateDraft(
  input: GenerateDraftInput,
): Promise<GenerateDraftResult> {
  const [library, writingSpec, experienceCorpus] = await Promise.all([
    loadAssetLibrary(),
    loadWritingSpec(),
    loadExperienceCorpus(),
    loadProfile(), // validate profile exists for PDF render later
  ]).then(([lib, spec, corpus]) => [lib, spec, corpus] as const);

  const meta = {
    postingText: input.postingText,
    sourceUrl: input.sourceUrl,
    intakeMethod: input.intakeMethod ?? "paste",
    company: input.company,
    roleTitle: input.roleTitle,
    notes: input.notes,
  };

  if (input.preferLlm !== false && process.env.ANTHROPIC_API_KEY?.trim()) {
    try {
      const selection = await llmSelect(
        input.postingText,
        library,
        writingSpec,
        experienceCorpus,
        {
          title: input.roleTitle,
          company: input.company,
          notes: input.notes,
        },
      );
      if (selection) {
        return {
          draft: draftFromSelection(selection, library, meta),
          mode: "llm",
        };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[generateDraft] LLM path failed, using heuristic:", message);
      return {
        draft: heuristicDraft({ ...meta, library }),
        mode: "heuristic",
        llmError: message,
      };
    }
  }

  return {
    draft: heuristicDraft({ ...meta, library }),
    mode: "heuristic",
    llmError: process.env.ANTHROPIC_API_KEY?.trim()
      ? undefined
      : "ANTHROPIC_API_KEY not loaded. Restart the dev server after editing .env.local.",
  };
}
