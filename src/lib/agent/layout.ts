import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { chromium } from "playwright";
import { z } from "zod";
import { claudeJson } from "../anthropic-client";
import { dataPath } from "../paths";

export const LayoutSpecSchema = z.object({
  sourceFilename: z.string(),
  sourceUploadId: z.string().default(""),
  capturedAt: z.string(),
  fonts: z
    .object({
      heading: z.string().default("Georgia, serif"),
      body: z.string().default("Helvetica, Arial, sans-serif"),
    })
    .default({ heading: "Georgia, serif", body: "Helvetica, Arial, sans-serif" }),
  colors: z
    .object({
      ink: z.string().default("#111111"),
      accent: z.string().default("#222222"),
      muted: z.string().default("#555555"),
    })
    .default({ ink: "#111111", accent: "#222222", muted: "#555555" }),
  marginsIn: z
    .object({
      top: z.number().default(0.5),
      right: z.number().default(0.6),
      bottom: z.number().default(0.5),
      left: z.number().default(0.6),
    })
    .default({ top: 0.5, right: 0.6, bottom: 0.5, left: 0.6 }),
  columns: z.union([z.literal(1), z.literal(2)]).default(1),
  sectionOrder: z
    .array(z.string())
    .default(["summary", "skills", "experience", "education", "certifications"]),
  headerStyle: z.enum(["centered", "left", "split"]).default("left"),
  nameSizePt: z.number().default(22),
  bodySizePt: z.number().default(10.5),
  bulletMarker: z.enum(["disc", "dash", "none"]).default("disc"),
  divider: z.enum(["line", "none"]).default("line"),
  overrideCss: z.string().default(""),
  notes: z.string().default(""),
  hasTemplate: z.boolean().default(false),
});

export type LayoutSpec = z.infer<typeof LayoutSpecSchema>;

const REQUIRED_PLACEHOLDERS = [
  "{{fullName}}",
  "{{contactLine}}",
  "{{summary}}",
  "{{skillsHtml}}",
  "{{experienceHtml}}",
  "{{educationHtml}}",
  "{{certificationsHtml}}",
  "{{styles}}",
] as const;

function layoutDir(...parts: string[]): string {
  return dataPath("layout", ...parts);
}

export async function ensureLayoutDir(): Promise<void> {
  await mkdir(layoutDir(), { recursive: true });
}

export async function loadActiveLayout(): Promise<LayoutSpec | null> {
  try {
    const raw = await readFile(layoutDir("active-layout.json"), "utf8");
    const parsed = LayoutSpecSchema.parse(JSON.parse(raw));
    if (!parsed.sourceFilename.trim()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveActiveLayout(spec: LayoutSpec): Promise<void> {
  await ensureLayoutDir();
  const parsed = LayoutSpecSchema.parse(spec);
  await writeFile(
    layoutDir("active-layout.json"),
    `${JSON.stringify(parsed, null, 2)}\n`,
    "utf8",
  );
  await writeFile(layoutDir("resume-overrides.css"), parsed.overrideCss, "utf8");
}

export async function saveResumeTemplate(html: string): Promise<void> {
  await ensureLayoutDir();
  await writeFile(layoutDir("resume.template.html"), html, "utf8");
}

export async function loadResumeTemplate(): Promise<string | null> {
  try {
    const html = await readFile(layoutDir("resume.template.html"), "utf8");
    if (!html.includes("{{styles}}") || !html.includes("{{experienceHtml}}")) {
      return null;
    }
    return html;
  } catch {
    return null;
  }
}

export function buildOverrideCss(spec: LayoutSpec): string {
  const bullet =
    spec.bulletMarker === "dash"
      ? `list-style-type: "– ";`
      : spec.bulletMarker === "none"
        ? "list-style: none; padding-left: 0;"
        : "list-style-type: disc;";
  const headerAlign =
    spec.headerStyle === "centered"
      ? "text-align: center;"
      : spec.headerStyle === "split"
        ? "text-align: left;"
        : "text-align: left;";
  const border =
    spec.divider === "line"
      ? `border-bottom: 1.5px solid ${spec.colors.accent};`
      : "border-bottom: none;";

  return `/* Auto-generated from ${spec.sourceFilename} */
:root {
  --ink: ${spec.colors.ink};
  --muted: ${spec.colors.muted};
  --accent: ${spec.colors.accent};
  --serif: ${spec.fonts.heading};
  --sans: ${spec.fonts.body};
}
html, body {
  margin: 0;
  padding: 0;
  font-family: var(--sans);
  font-size: ${spec.bodySizePt}pt;
  color: var(--ink);
  line-height: 1.4;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
@page {
  size: Letter;
  margin: ${spec.marginsIn.top}in ${spec.marginsIn.right}in ${spec.marginsIn.bottom}in ${spec.marginsIn.left}in;
}
.doc {
  max-width: 7.5in;
  margin: 0 auto;
}
.header {
  ${headerAlign}
  ${border}
  padding-bottom: 8px;
  margin-bottom: 14px;
}
.header h1 {
  font-family: var(--serif);
  font-size: ${spec.nameSizePt}pt;
  margin: 0 0 4px;
  font-weight: 700;
}
.contact {
  color: var(--muted);
  font-size: 9.5pt;
  margin: 0;
}
.block {
  margin-bottom: 12px;
}
.block h2,
h2.section {
  font-family: var(--serif);
  font-size: 11pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin: 0 0 6px;
  padding-bottom: 2px;
  border-bottom: 1px solid ${spec.colors.accent};
  color: var(--ink);
}
.summary {
  margin: 0;
}
.skills ul,
ul.skills {
  margin: 0;
  padding-left: 1.1rem;
  column-count: 2;
  column-gap: 1.5rem;
}
.skills-line {
  margin: 0 0 4px;
}
.role,
.job {
  margin-bottom: 10px;
}
.role-header,
.job-header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: baseline;
}
.role-header h3,
.job-header h3,
.job-title {
  margin: 0;
  font-size: 10.5pt;
  font-weight: 700;
}
.company {
  margin: 0;
  color: var(--muted);
}
.dates,
.job-meta {
  margin: 0;
  color: var(--muted);
  white-space: nowrap;
  font-size: 9.5pt;
}
.bullets {
  margin: 4px 0 0;
  padding-left: 1.15rem;
}
.bullets li {
  ${bullet}
  margin-bottom: 2px;
}
/* Aliases for Claude-captured class names */
.page { max-width: 7.5in; margin: 0 auto; }
.resume-header {
  ${headerAlign}
  ${border}
  padding-bottom: 8px;
  margin-bottom: 14px;
}
.resume-header .name,
.resume-header .full-name,
.name,
.full-name {
  font-family: var(--serif);
  font-size: ${spec.nameSizePt}pt;
  margin: 0 0 4px;
  font-weight: 700;
  display: block;
}
.contact-line {
  color: var(--muted);
  font-size: 9.5pt;
  margin: 0;
}
.section-title {
  font-family: var(--serif);
  font-size: 11pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin: 0 0 6px;
  padding-bottom: 2px;
  border-bottom: 1px solid ${spec.colors.accent};
  color: var(--ink);
}
.summary-section,
.skills-section,
.experience,
section.summary,
section.education,
section.certifications {
  margin-bottom: 12px;
}
${spec.columns === 2 ? `.doc, .page { column-count: 2; column-gap: 1.2rem; }\n.header, .resume-header { column-span: all; }` : ""}
${spec.overrideCss}
`;
}

/** Consulting/finance default shell matching Stelvio-style captures. */
export function defaultResumeTemplateHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>{{fullName}} — Resume</title>
    <style>
{{styles}}
    </style>
  </head>
  <body>
    <article class="doc">
      <header class="header">
        <h1>{{fullName}}</h1>
        <p class="contact">{{contactLine}}</p>
      </header>

      <section class="block">
        <h2>Summary</h2>
        <p class="summary">{{summary}}</p>
      </section>

      <section class="block">
        <h2>Skills</h2>
        {{skillsHtml}}
      </section>

      <section class="block">
        <h2>Experience</h2>
        {{experienceHtml}}
      </section>

      {{educationHtml}}
      {{certificationsHtml}}
    </article>
  </body>
</html>
`;
}

function ensurePlaceholders(html: string): string {
  let next = html.trim();
  if (!next.includes("<html")) {
    next = defaultResumeTemplateHtml().replace(
      "{{experienceHtml}}",
      next.includes("{{experienceHtml}}") ? "{{experienceHtml}}" : next,
    );
  }
  for (const token of REQUIRED_PLACEHOLDERS) {
    if (!next.includes(token)) {
      if (token === "{{styles}}") {
        next = next.replace(
          /<\/head>/i,
          `<style>\n{{styles}}\n    </style>\n  </head>`,
        );
        if (!next.includes("{{styles}}")) {
          next = `<style>{{styles}}</style>\n${next}`;
        }
      }
    }
  }
  // Still missing critical body placeholders → fall back.
  for (const token of [
    "{{fullName}}",
    "{{summary}}",
    "{{skillsHtml}}",
    "{{experienceHtml}}",
  ] as const) {
    if (!next.includes(token)) return defaultResumeTemplateHtml();
  }
  // Strip Google Fonts / tailored meta unless already part of a deliberate template.
  next = next
    .replace(/<link[^>]+fonts\.googleapis[^>]*>/gi, "")
    .replace(/<link[^>]+fonts\.gstatic[^>]*>/gi, "");
  return next;
}

/** Render first page of a PDF buffer to PNG via Playwright. */
export async function pdfFirstPagePng(pdfBuffer: Buffer): Promise<Buffer> {
  await ensureLayoutDir();
  const tmpPdf = layoutDir(`_preview_${Date.now()}.pdf`);
  await writeFile(tmpPdf, pdfBuffer);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 850, height: 1100 },
    });
    await page.goto(`file://${tmpPdf}`, { waitUntil: "load", timeout: 30000 });
    await new Promise((r) => setTimeout(r, 800));
    const shot = await page.screenshot({ type: "png", fullPage: false });
    return Buffer.from(shot);
  } finally {
    await browser.close();
    try {
      const { unlink } = await import("fs/promises");
      await unlink(tmpPdf);
    } catch {
      // ignore
    }
  }
}

const CapturePayloadSchema = LayoutSpecSchema.partial().extend({
  templateHtml: z.string().optional(),
  css: z.string().optional(),
});

export async function captureLayoutFromResume(input: {
  pdfBuffer: Buffer;
  filename: string;
  uploadId: string;
  resumeText: string;
}): Promise<LayoutSpec> {
  let imageBase64: string | null = null;
  try {
    const png = await pdfFirstPagePng(input.pdfBuffer);
    imageBase64 = png.toString("base64");
    await ensureLayoutDir();
    await writeFile(layoutDir(`preview-${input.uploadId}.png`), png);
  } catch (err) {
    console.warn(
      "[layout] PDF preview failed, analyzing text only:",
      err instanceof Error ? err.message : err,
    );
  }

  const system = `You recreate a fillable HTML/CSS resume shell that visually matches the uploaded resume.
Return ONE JSON object only (no markdown fences).

Rules:
- Infer fonts, colors, margins, columns, header alignment, section order, bullet style.
- Prefer web-safe font stacks. Colors as hex.
- templateHtml MUST be a full HTML document using ONLY these placeholders:
  {{styles}} {{fullName}} {{contactLine}} {{summary}} {{skillsHtml}} {{experienceHtml}} {{educationHtml}} {{certificationsHtml}}
- Do NOT invent resume content. Use the placeholders for content slots.
- Experience slots will be filled with HTML that uses classes: .role (or .job), .job-header (or .role-header), .company, .dates/.job-meta, ul.bullets.
- Skills will be filled as <ul class="skills"><li>…</li></ul> (two-column friendly).
- Do NOT include Google Fonts links or a "Tailored for…" meta line.
- css should be complete printable CSS for that template (Letter size).
- Match the uploaded look: centered/left header, uppercase section titles with rules, date alignment, density.`;

  const schemaHint = `{
  "fonts": { "heading": "font stack", "body": "font stack" },
  "colors": { "ink": "#111111", "accent": "#222222", "muted": "#555555" },
  "marginsIn": { "top": 0.5, "right": 0.6, "bottom": 0.5, "left": 0.6 },
  "columns": 1,
  "sectionOrder": ["summary","skills","experience","education","certifications"],
  "headerStyle": "left|centered|split",
  "nameSizePt": 22,
  "bodySizePt": 10.5,
  "bulletMarker": "disc|dash|none",
  "divider": "line|none",
  "css": "full CSS for the template",
  "templateHtml": "<!DOCTYPE html>...with required placeholders...",
  "notes": "short description of the look"
}`;

  type Content = Array<
    | { type: "text"; text: string }
    | {
        type: "image";
        source: { type: "base64"; media_type: "image/png"; data: string };
      }
  >;

  const userContent: Content = [];
  if (imageBase64) {
    userContent.push({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/png",
        data: imageBase64,
      },
    });
  }
  userContent.push({
    type: "text",
    text: `Resume filename: ${input.filename}

Return JSON matching:
${schemaHint}

Resume text excerpt (structure cues only — do not copy as fixed content):
${input.resumeText.slice(0, 8000)}`,
  });

  let partial: z.infer<typeof CapturePayloadSchema> = {};
  try {
    partial = await claudeJson({
      system,
      user: userContent,
      maxTokens: 8192,
      retries: 1,
      parse: (v) => CapturePayloadSchema.parse(v),
    });
  } catch (err) {
    console.warn(
      "[layout] Claude template capture failed, using defaults:",
      err instanceof Error ? err.message : err,
    );
  }

  const capturedAt = new Date().toISOString();
  const base = LayoutSpecSchema.parse({
    sourceFilename: input.filename,
    sourceUploadId: input.uploadId,
    capturedAt,
    ...partial,
    fonts: partial.fonts,
    colors: partial.colors,
    marginsIn: partial.marginsIn,
    hasTemplate: true,
  });

  // Canonical injectable shell (stable fragment slots). Aesthetic fidelity comes
  // from Claude CSS (and optional captured template cues in notes/css).
  const templateHtml = defaultResumeTemplateHtml();
  if (partial.templateHtml?.trim()) {
    // Keep Claude's proposed shell for debugging/inspection alongside active template.
    await writeFile(
      layoutDir("resume.template.claude.html"),
      ensurePlaceholders(partial.templateHtml.trim()),
      "utf8",
    );
  }

  const extraCss = [partial.css?.trim() || "", partial.overrideCss?.trim() || ""]
    .filter(Boolean)
    .join("\n");

  const withCss: LayoutSpec = {
    ...base,
    hasTemplate: true,
    overrideCss: buildOverrideCss({
      ...base,
      overrideCss: extraCss,
    }),
  };

  await saveActiveLayout(withCss);
  await saveResumeTemplate(templateHtml);
  return withCss;
}

export async function loadLayoutOverrideCss(): Promise<string> {
  try {
    return await readFile(layoutDir("resume-overrides.css"), "utf8");
  } catch {
    return "";
  }
}

export function layoutPreviewPath(uploadId: string): string {
  return path.join("layout", `preview-${uploadId}.png`);
}

/** Find a prior resume PDF upload to re-capture layout from (prefer active source). */
export async function resolveLayoutSourcePdf(): Promise<{
  pdfPath: string;
  filename: string;
  uploadId: string;
  resumeText: string;
} | null> {
  const { loadUploadManifest } = await import("../library-import");
  const manifest = await loadUploadManifest();
  const resumes = manifest.filter((u) => u.kind === "resume-pdf");
  if (resumes.length === 0) return null;

  const layout = await loadActiveLayout();
  let chosen =
    resumes.find((u) => u.id === layout?.sourceUploadId) ||
    resumes.find((u) =>
      u.filename.toLowerCase().includes("stelvio"),
    ) ||
    resumes[0]!;

  if (layout?.sourceFilename) {
    const byName = resumes.find(
      (u) => u.filename === layout.sourceFilename,
    );
    if (byName) chosen = byName;
  }

  // manifest path is like uploads/foo.pdf relative to data dir
  const abs = chosen.path.startsWith("uploads/")
    ? dataPath(...chosen.path.split("/"))
    : dataPath("uploads", path.basename(chosen.path));

  let resumeText = "";
  try {
    const txtPath = abs.replace(/\.pdf$/i, ".txt");
    resumeText = await readFile(txtPath, "utf8");
  } catch {
    resumeText = "";
  }

  try {
    await readFile(abs);
  } catch {
    return null;
  }

  return {
    pdfPath: abs,
    filename: chosen.filename,
    uploadId: chosen.id,
    resumeText,
  };
}

export async function recaptureLayoutFromLastUpload(): Promise<LayoutSpec> {
  const source = await resolveLayoutSourcePdf();
  if (!source) {
    throw new Error("No uploaded resume PDF found to re-capture layout from.");
  }
  const pdfBuffer = await readFile(source.pdfPath);
  return captureLayoutFromResume({
    pdfBuffer,
    filename: source.filename,
    uploadId: source.uploadId,
    resumeText: source.resumeText,
  });
}
