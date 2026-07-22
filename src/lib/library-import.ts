import { mkdir, readFile, readdir, writeFile } from "fs/promises";
import path from "path";
import { PDFParse } from "pdf-parse";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { dataPath } from "./paths";
import {
  BulletAssetSchema,
  CoverLetterBlockSchema,
  ProfileSchema,
  RoleSchema,
  SkillGroupSchema,
  SummaryAssetSchema,
  type Profile,
} from "./types";
import { loadProfile } from "./profile";
import { appendExperienceCorpus, type ExperienceCorpusMeta } from "./experience-corpus";
import { saveProfile, upsertAssets } from "./library-persist";
import { captureLayoutFromResume, type LayoutSpec } from "./agent/layout";
import { anthropicConfigured } from "./anthropic-client";

export type UploadRecord = {
  id: string;
  kind: "resume-pdf" | "writing-spec";
  filename: string;
  savedAt: string;
  path: string;
  textChars?: number;
  imported?: boolean;
  note?: string;
};

function uploadsDir(...parts: string[]): string {
  return dataPath("uploads", ...parts);
}

function manifestPath(): string {
  return uploadsDir("manifest.json");
}

async function ensureUploadsDir(): Promise<void> {
  await mkdir(uploadsDir(), { recursive: true });
}

export async function loadUploadManifest(): Promise<UploadRecord[]> {
  await ensureUploadsDir();
  try {
    const raw = await readFile(manifestPath(), "utf8");
    return JSON.parse(raw) as UploadRecord[];
  } catch {
    return [];
  }
}

async function saveUploadManifest(records: UploadRecord[]): Promise<void> {
  await ensureUploadsDir();
  await writeFile(manifestPath(), JSON.stringify(records, null, 2), "utf8");
}

function slugifyFilename(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export async function saveWritingSpecMarkdown(
  markdown: string,
  sourceFilename = "writing-spec.md",
): Promise<{ writingSpec: string; record: UploadRecord }> {
  const text = markdown.replace(/\r\n/g, "\n").trim();
  if (text.length < 20) {
    throw new Error("Writing guidelines look empty — paste or upload more content.");
  }

  await writeFile(dataPath("writing-spec.md"), `${text}\n`, "utf8");
  await ensureUploadsDir();

  const id = `spec_${Date.now()}`;
  const storedName = `${id}-${slugifyFilename(sourceFilename)}`;
  const rel = path.join("uploads", storedName);
  await writeFile(uploadsDir(storedName), `${text}\n`, "utf8");

  const record: UploadRecord = {
    id,
    kind: "writing-spec",
    filename: sourceFilename,
    savedAt: new Date().toISOString(),
    path: rel,
    textChars: text.length,
    imported: true,
    note: "Replaced data/writing-spec.md",
  };

  const manifest = await loadUploadManifest();
  manifest.unshift(record);
  await saveUploadManifest(manifest.slice(0, 50));

  return { writingSpec: text, record };
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const text = (result.text || "").replace(/\u00a0/g, " ").trim();
    if (text.length < 40) {
      throw new Error("Could not extract enough text from that PDF.");
    }
    return text;
  } finally {
    try {
      await (parser as { destroy?: () => Promise<void> }).destroy?.();
    } catch {
      // ignore cleanup errors
    }
  }
}

const ImportPayloadSchema = z.object({
  profile: ProfileSchema.partial().optional(),
  roles: z.array(RoleSchema).default([]),
  bullets: z.array(BulletAssetSchema).default([]),
  summaries: z.array(SummaryAssetSchema).default([]),
  skills: z.array(SkillGroupSchema).default([]),
  coverLetterBlocks: z.array(CoverLetterBlockSchema).default([]),
});

async function importResumeWithClaude(
  resumeText: string,
  sourceName: string,
): Promise<z.infer<typeof ImportPayloadSchema>> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY required to import resume structure into the asset library.",
    );
  }

  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";
  const client = new Anthropic({ apiKey });
  const prefix = slugifyFilename(sourceName).replace(/\.[^.]+$/, "") || "resume";

  const system = `You turn resume text into recyclable modular assets for a personal career library.
Return JSON only (no markdown fences). Use stable string ids prefixed with "${prefix}_".
Never invent employers, dates, metrics, or skills that are not supported by the text.
Prefer atomic, reusable bullets (one achievement each) tagged with themes/keywords so they can be reassembled for new roles.
Bullets must each belong to a roleId you also return.
frozen should be true for all bullets/summaries/cover blocks.
Cover letter blocks can be drafted from real experience (opener/proof/closer) without inventing facts.`;

  const user = `Resume source: ${sourceName}

Decompose into recyclable components:
{
  "profile": { "fullName", "email", "phone", "location", "links":[{"label","url"}], "targetRoles":[], "education":[{"id","school","degree","field","start","end","details":[]}], "certifications":[{"id","name","issuer","year"}] },
  "roles": [{"id","company","title","location","start","end","summary"}],
  "bullets": [{"id","roleId","text","themes":[],"keywords":[],"metrics":[],"source":"${sourceName}","frozen":true}],
  "summaries": [{"id","text","themes":[],"keywords":[],"frozen":true}],
  "skills": [{"id","label","items":[],"themes":[],"keywords":[]}],
  "coverLetterBlocks": [{"id","kind":"opener|proof|closer","text","themes":[],"keywords":[],"frozen":true}]
}

Resume text:
${resumeText.slice(0, 40000)}`;

  const response = await client.messages.create({
    model,
    max_tokens: 8192,
    system,
    messages: [{ role: "user", content: user }],
  });

  const raw = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("\n")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  return ImportPayloadSchema.parse(JSON.parse(raw));
}

export async function importResumePdf(input: {
  buffer: Buffer;
  filename: string;
  replaceLibrary?: boolean;
}): Promise<{
  record: UploadRecord;
  extractedChars: number;
  profile: Profile;
  corpus: ExperienceCorpusMeta;
  layout: LayoutSpec | null;
  layoutError?: string;
  counts: {
    roles: number;
    bullets: number;
    summaries: number;
    skills: number;
    coverLetterBlocks: number;
  };
}> {
  const text = await extractPdfText(input.buffer);
  await ensureUploadsDir();

  const id = `resume_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const storedName = `${id}-${slugifyFilename(input.filename)}`;
  await writeFile(uploadsDir(storedName), input.buffer);
  await writeFile(uploadsDir(`${id}.txt`), text, "utf8");

  const corpus = await appendExperienceCorpus({
    id,
    filename: input.filename,
    text,
    replace: Boolean(input.replaceLibrary),
  });

  const imported = await importResumeWithClaude(text, input.filename);
  const existingProfile = await loadProfile();

  const nextProfile = ProfileSchema.parse({
    ...existingProfile,
    ...Object.fromEntries(
      Object.entries(imported.profile ?? {}).filter(
        ([, v]) =>
          v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0),
      ),
    ),
    education:
      imported.profile?.education && imported.profile.education.length > 0
        ? imported.profile.education
        : existingProfile.education,
    certifications:
      imported.profile?.certifications &&
      imported.profile.certifications.length > 0
        ? imported.profile.certifications
        : existingProfile.certifications,
    links:
      imported.profile?.links && imported.profile.links.length > 0
        ? imported.profile.links
        : existingProfile.links,
  });

  const replace = Boolean(input.replaceLibrary);
  await saveProfile(nextProfile);
  const library = await upsertAssets({
    roles: imported.roles,
    bullets: imported.bullets,
    summaries: imported.summaries,
    skills: imported.skills,
    coverLetterBlocks: imported.coverLetterBlocks,
    replace,
  });

  let layout: LayoutSpec | null = null;
  let layoutError: string | undefined;
  if (anthropicConfigured()) {
    try {
      layout = await captureLayoutFromResume({
        pdfBuffer: input.buffer,
        filename: input.filename,
        uploadId: id,
        resumeText: text,
      });
    } catch (err) {
      layoutError = err instanceof Error ? err.message : String(err);
      console.warn("[importResumePdf] layout capture failed:", layoutError);
    }
  } else {
    layoutError = "ANTHROPIC_API_KEY required to capture resume format.";
  }

  const record: UploadRecord = {
    id,
    kind: "resume-pdf",
    filename: input.filename,
    savedAt: new Date().toISOString(),
    path: path.join("uploads", storedName),
    textChars: text.length,
    imported: true,
    note: replace
      ? "Replaced library + corpus; format guide updated"
      : layout
        ? "Merged assets + corpus; format guide updated"
        : "Merged assets + corpus; format capture skipped",
  };

  const manifest = await loadUploadManifest();
  manifest.unshift(record);
  await saveUploadManifest(manifest.slice(0, 50));

  return {
    record,
    extractedChars: text.length,
    profile: nextProfile,
    corpus,
    layout,
    layoutError,
    counts: {
      roles: library.roles.length,
      bullets: library.bullets.length,
      summaries: library.summaries.length,
      skills: library.skills.length,
      coverLetterBlocks: library.coverLetterBlocks.length,
    },
  };
}

export async function listUploadFiles(): Promise<string[]> {
  await ensureUploadsDir();
  const files = await readdir(uploadsDir());
  return files.filter((f) => f !== "manifest.json");
}
