import { mkdir, readFile, writeFile } from "fs/promises";
import { dataPath } from "./paths";

export type CorpusSource = {
  id: string;
  filename: string;
  savedAt: string;
  chars: number;
};

export type ExperienceCorpusMeta = {
  sources: CorpusSource[];
  totalChars: number;
  updatedAt: string | null;
};

function corpusDir(): string {
  return dataPath("context");
}

function corpusPath(): string {
  return dataPath("context", "experience-corpus.md");
}

function metaPath(): string {
  return dataPath("context", "corpus-meta.json");
}

async function ensureCorpusDir(): Promise<void> {
  await mkdir(corpusDir(), { recursive: true });
}

export async function loadExperienceCorpus(): Promise<string> {
  try {
    return await readFile(corpusPath(), "utf8");
  } catch {
    return "";
  }
}

export async function loadCorpusMeta(): Promise<ExperienceCorpusMeta> {
  try {
    const raw = await readFile(metaPath(), "utf8");
    return JSON.parse(raw) as ExperienceCorpusMeta;
  } catch {
    return { sources: [], totalChars: 0, updatedAt: null };
  }
}

async function saveCorpusMeta(meta: ExperienceCorpusMeta): Promise<void> {
  await ensureCorpusDir();
  await writeFile(metaPath(), `${JSON.stringify(meta, null, 2)}\n`, "utf8");
}

function sectionHeader(source: {
  id: string;
  filename: string;
  savedAt: string;
}): string {
  return [
    "",
    "---",
    "",
    `## Source: ${source.filename}`,
    `- uploadId: ${source.id}`,
    `- savedAt: ${source.savedAt}`,
    "",
  ].join("\n");
}

/**
 * Append (or replace) extracted resume text into the lasting experience corpus.
 * This raw career context is injected into Claude on every tailored generate.
 */
export async function appendExperienceCorpus(input: {
  id: string;
  filename: string;
  text: string;
  replace?: boolean;
}): Promise<ExperienceCorpusMeta> {
  await ensureCorpusDir();
  const savedAt = new Date().toISOString();
  const cleaned = input.text.replace(/\r\n/g, "\n").trim();
  const header = sectionHeader({
    id: input.id,
    filename: input.filename,
    savedAt,
  });
  const section = `${header}${cleaned}\n`;

  let nextBody: string;
  let meta: ExperienceCorpusMeta;

  if (input.replace) {
    nextBody = `# Experience corpus\n\nAccumulated from uploaded resumes. Used as career context when tailoring new versions.\n${section}`;
    meta = {
      sources: [
        {
          id: input.id,
          filename: input.filename,
          savedAt,
          chars: cleaned.length,
        },
      ],
      totalChars: cleaned.length,
      updatedAt: savedAt,
    };
  } else {
    const existing = await loadExperienceCorpus();
    const base =
      existing.trim().length > 0
        ? existing.trimEnd()
        : `# Experience corpus\n\nAccumulated from uploaded resumes. Used as career context when tailoring new versions.`;
    nextBody = `${base}\n${section}`;
    const prev = await loadCorpusMeta();
    const sources = [
      {
        id: input.id,
        filename: input.filename,
        savedAt,
        chars: cleaned.length,
      },
      ...prev.sources.filter((s) => s.id !== input.id),
    ].slice(0, 40);
    meta = {
      sources,
      totalChars: sources.reduce((sum, s) => sum + s.chars, 0),
      updatedAt: savedAt,
    };
  }

  await writeFile(corpusPath(), nextBody, "utf8");
  await saveCorpusMeta(meta);
  return meta;
}
