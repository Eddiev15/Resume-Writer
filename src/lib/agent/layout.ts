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
  sectionSizePt: z.number().default(11),
  contactSizePt: z.number().default(9.5),
  datesSizePt: z.number().default(9.5),
  lineHeight: z.number().default(1.34),
  nameLetterSpacingEm: z.number().default(0.04),
  sectionLetterSpacingEm: z.number().default(0.06),
  nameTextTransform: z.enum(["none", "uppercase"]).default("none"),
  sectionGapPx: z.number().default(12),
  roleGapPx: z.number().default(9),
  bulletGapPx: z.number().default(2),
  skillsStyle: z.enum(["columns", "grid"]).default("grid"),
  bulletMarker: z.enum(["disc", "dash", "none", "square"]).default("disc"),
  divider: z.enum(["line", "none"]).default("line"),
  /** Kept for backward compatibility; printable CSS is always rebuilt from tokens. */
  overrideCss: z.string().default(""),
  notes: z.string().default(""),
  hasTemplate: z.boolean().default(false),
});

export type LayoutSpec = z.infer<typeof LayoutSpecSchema>;

/**
 * Map Word/Windows font names to metric-compatible faces available on Linux
 * Chromium (Render/Playwright). Calibri → Carlito, Arial → Liberation Sans, etc.
 */
export function resolvePrintFontStack(stack: string): string {
  const raw = stack.trim() || "sans-serif";
  const lower = raw.toLowerCase();

  if (/calibri|carlito/.test(lower)) {
    return `"Carlito", "Calibri", "Liberation Sans", "Arial", sans-serif`;
  }
  if (/segoe\s*ui|candara/.test(lower)) {
    return `"Carlito", "Segoe UI", "Candara", "Liberation Sans", "Arial", sans-serif`;
  }
  if (/arial|helvetica|verdana|tahoma|sans-serif/.test(lower) && !/serif/.test(lower.replace(/sans-serif/g, ""))) {
    return `"Liberation Sans", "Arial", "Helvetica", "Noto Sans", sans-serif`;
  }
  if (/times|georgia|garamond|cambria|serif/.test(lower)) {
    return `"Liberation Serif", "Times New Roman", "Times", "Georgia", "DejaVu Serif", serif`;
  }
  if (/courier|consolas|mono/.test(lower)) {
    return `"Liberation Mono", "Courier New", monospace`;
  }
  // Keep named stack but ensure a Linux-available fallback is present.
  if (!/liberation|dejavu|noto|carlito/i.test(raw)) {
    return `${raw.replace(/,\s*sans-serif\s*$/i, "")}, "Liberation Sans", sans-serif`;
  }
  return raw;
}

function inferNameTransform(
  notes: string | undefined,
  headerStyle: LayoutSpec["headerStyle"],
  css: string | undefined,
): "none" | "uppercase" {
  const blob = `${notes ?? ""} ${css ?? ""}`.toLowerCase();
  if (/uppercase name|name.*uppercase|text-transform:\s*uppercase[^}]*h1|h1[^}]*text-transform:\s*uppercase/.test(blob)) {
    return "uppercase";
  }
  if (headerStyle === "centered" && /consult|finance|stelvio|navy/.test(blob)) {
    return "uppercase";
  }
  return "none";
}

function extractTypographyHints(css: string): Partial<LayoutSpec> {
  if (!css.trim()) return {};
  const num = (re: RegExp, fallback?: number) => {
    const m = css.match(re);
    return m ? Number(m[1]) : fallback;
  };
  const lineHeight = num(/line-height:\s*([\d.]+)/);
  const sectionSizePt = num(/h2[^;{}]*font-size:\s*([\d.]+)pt/i) ??
    num(/section-title[^;{}]*font-size:\s*([\d.]+)pt/i);
  const contactSizePt = num(/contact[^;{}]*font-size:\s*([\d.]+)pt/i);
  const datesSizePt = num(/dates[^;{}]*font-size:\s*([\d.]+)pt/i);
  const roleGapPx = num(/\.role[^;{}]*margin-bottom:\s*([\d.]+)px/i);
  const sectionGapPx = num(/section\.block[^;{}]*margin-top:\s*([\d.]+)px/i) ??
    num(/\.block[^;{}]*margin-bottom:\s*([\d.]+)px/i);
  const nameLetter = num(/h1[^;{}]*letter-spacing:\s*([\d.]+)(?:px|em)/i);
  const hints: Partial<LayoutSpec> = {};
  if (lineHeight && lineHeight >= 1.1 && lineHeight <= 2) hints.lineHeight = lineHeight;
  if (sectionSizePt) hints.sectionSizePt = sectionSizePt;
  if (contactSizePt) hints.contactSizePt = contactSizePt;
  if (datesSizePt) hints.datesSizePt = datesSizePt;
  if (roleGapPx) hints.roleGapPx = roleGapPx;
  if (sectionGapPx) hints.sectionGapPx = sectionGapPx;
  if (nameLetter && nameLetter > 0 && nameLetter < 1) {
    hints.nameLetterSpacingEm = nameLetter;
  } else if (nameLetter && nameLetter >= 1) {
    // px → rough em at 24pt (~32px)
    hints.nameLetterSpacingEm = Number((nameLetter / 32).toFixed(3));
  }
  if (/ul\.skills[^}]*grid-template-columns|display:\s*grid[^}]*skills/i.test(css)) {
    hints.skillsStyle = "grid";
  }
  if (/content:\s*['"]?\\25AA|content:\s*['"]▪|square/i.test(css)) {
    hints.bulletMarker = "square";
  }
  return hints;
}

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
  const finalized: LayoutSpec = {
    ...parsed,
    fonts: {
      heading: resolvePrintFontStack(parsed.fonts.heading),
      body: resolvePrintFontStack(parsed.fonts.body),
    },
    overrideCss: "",
  };
  finalized.overrideCss = buildOverrideCss(finalized);
  await writeFile(
    layoutDir("active-layout.json"),
    `${JSON.stringify(finalized, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    layoutDir("resume-overrides.css"),
    finalized.overrideCss,
    "utf8",
  );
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

/** Build printable CSS solely from layout tokens (no conflicting Claude CSS append). */
export function buildOverrideCss(spec: LayoutSpec): string {
  const heading = resolvePrintFontStack(spec.fonts.heading);
  const body = resolvePrintFontStack(spec.fonts.body);
  const bulletMarker = spec.bulletMarker;
  const skillsGrid = spec.skillsStyle === "grid";

  const bulletLi =
    bulletMarker === "none"
      ? "list-style: none; padding-left: 0;"
      : bulletMarker === "disc"
        ? "list-style-type: disc;"
        : "list-style: none; position: relative; padding-left: 4px;";

  const bulletBefore =
    bulletMarker === "dash"
      ? `content: "–"; position: absolute; left: -12px; color: var(--accent);`
      : bulletMarker === "square"
        ? `content: "▪"; position: absolute; left: -12px; color: var(--accent);`
        : "";

  const headerAlign =
    spec.headerStyle === "centered"
      ? "text-align: center;"
      : "text-align: left;";
  const border =
    spec.divider === "line"
      ? `border-bottom: 1px solid ${spec.colors.ink};`
      : "border-bottom: none;";
  const nameTransform =
    spec.nameTextTransform === "uppercase"
      ? "text-transform: uppercase;"
      : "text-transform: none;";

  const skillsCss = skillsGrid
    ? `ul.skills {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px 24px;
}
ul.skills li {
  position: relative;
  padding-left: 14px;
  font-size: ${Math.max(9, spec.bodySizePt - 0.5)}pt;
  margin: 0;
  list-style: none;
}
ul.skills li::before {
  content: "▪";
  position: absolute;
  left: 0;
  color: var(--accent);
}`
    : `ul.skills {
  margin: 0;
  padding-left: 1.1rem;
  column-count: 2;
  column-gap: 1.5rem;
}
ul.skills li {
  ${bulletMarker === "disc" ? "list-style-type: disc;" : "list-style: none;"}
  margin-bottom: ${spec.bulletGapPx}px;
}`;

  return `/* Auto-generated from ${spec.sourceFilename} — token-driven, print-faithful */
:root {
  --ink: ${spec.colors.ink};
  --muted: ${spec.colors.muted};
  --accent: ${spec.colors.accent};
  --serif: ${heading};
  --sans: ${body};
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  font-family: var(--sans);
  font-size: ${spec.bodySizePt}pt;
  color: var(--ink);
  line-height: ${spec.lineHeight};
  -webkit-font-smoothing: antialiased;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
@page {
  size: Letter;
  margin: ${spec.marginsIn.top}in ${spec.marginsIn.right}in ${spec.marginsIn.bottom}in ${spec.marginsIn.left}in;
}
.doc,
.page {
  max-width: 8.5in;
  margin: 0 auto;
}
.header,
.resume-header {
  ${headerAlign}
  ${border}
  padding-bottom: 8px;
  margin-bottom: ${Math.max(10, spec.sectionGapPx)}px;
}
.header h1,
.resume-header h1,
.resume-header .name,
.resume-header .full-name,
.name,
.full-name {
  font-family: var(--serif);
  font-size: ${spec.nameSizePt}pt;
  margin: 0 0 4px;
  font-weight: 700;
  letter-spacing: ${spec.nameLetterSpacingEm}em;
  ${nameTransform}
  color: var(--ink);
  display: block;
}
.contact,
.contact-line {
  color: var(--muted);
  font-size: ${spec.contactSizePt}pt;
  margin: 0;
  font-family: var(--sans);
}
.mission {
  margin-top: 10px;
}
.mission-line {
  margin: 0;
  text-align: center;
  font-family: var(--sans);
}
.mission-line-1 {
  font-weight: 700;
  font-size: ${spec.bodySizePt}pt;
  color: var(--ink);
}
.mission-line-2 {
  font-style: italic;
  font-size: ${Math.max(9, spec.bodySizePt - 0.5)}pt;
  color: var(--ink);
  margin-top: 2px;
}
.block,
.summary-section,
.skills-section,
.experience,
section.summary,
section.education,
section.certifications {
  margin-bottom: ${spec.sectionGapPx}px;
}
.block h2,
h2.section,
.section-title {
  font-family: var(--serif);
  font-size: ${spec.sectionSizePt}pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: ${spec.sectionLetterSpacingEm}em;
  margin: 0 0 6px;
  padding-bottom: 2px;
  border-bottom: 1px solid ${spec.colors.ink};
  color: var(--ink);
}
.summary {
  margin: 0;
  text-align: justify;
  hyphens: auto;
}
.skills-line {
  margin: 0 0 4px;
}
ol.skill-statements {
  list-style: none;
  margin: 0;
  padding: 0;
  counter-reset: skill;
}
ol.skill-statements li {
  counter-increment: skill;
  margin: 0 0 ${spec.bulletGapPx + 2}px;
  font-size: ${spec.bodySizePt}pt;
  padding-left: 0;
}
ol.skill-statements li::before {
  content: counter(skill) ") ";
  font-weight: 700;
}
ol.skill-statements .skill-label {
  font-weight: 700;
}
${skillsCss}
.role,
.job {
  margin-bottom: ${spec.roleGapPx}px;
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
  font-size: ${spec.bodySizePt}pt;
  font-weight: 700;
  font-family: var(--sans);
  color: var(--ink);
  flex: 1;
}
.company {
  margin: 0;
  color: var(--muted);
  font-size: ${spec.bodySizePt}pt;
  font-family: var(--sans);
}
.company-description {
  margin: 2px 0 0;
  font-style: italic;
  font-size: ${Math.max(9, spec.bodySizePt - 0.5)}pt;
  color: var(--ink);
}
.role-summary {
  margin: 3px 0 0;
  font-size: ${spec.bodySizePt}pt;
  color: var(--ink);
}
.dates,
.job-meta {
  margin: 0;
  color: var(--ink);
  white-space: nowrap;
  font-size: ${spec.datesSizePt}pt;
  font-weight: 700;
  font-family: var(--sans);
}
.bullets,
ul.bullets {
  margin: 3px 0 0;
  padding-left: ${bulletMarker === "none" ? "0" : "1.15rem"};
}
.bullets li,
ul.bullets li {
  ${bulletLi}
  margin-bottom: ${spec.bulletGapPx}px;
  font-size: ${spec.bodySizePt}pt;
}
.bullets .bullet-label,
ul.bullets .bullet-label {
  font-weight: 700;
}
${
  bulletBefore
    ? `.bullets li::before,
ul.bullets li::before {
  ${bulletBefore}
}`
    : ""
}
.edu-item,
.cert-item {
  margin-bottom: 5px;
}
${spec.columns === 2 ? `.doc, .page { column-count: 2; column-gap: 1.2rem; }\n.header, .resume-header { column-span: all; }` : ""}
`;
}

/** Consulting/finance default shell matching Stelvio-style captures + Chess content. */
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
        <div class="mission">
{{summary}}
        </div>
      </header>

      <section class="block">
        <h2>Core Competencies &amp; Technical Skills</h2>
        {{skillsHtml}}
      </section>

      <section class="block">
        <h2>Professional Experience</h2>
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

  const system = `You measure and describe a fillable resume shell that visually matches the uploaded resume.
Return ONE JSON object only (no markdown fences).

Rules:
- Infer fonts, colors, margins, columns, header alignment, section order, bullet style, and typography sizes in pt.
- Prefer naming the true source fonts (e.g. Calibri, Arial, Georgia) — the server remaps them to print-safe equivalents.
- Colors as hex. Measure margins in inches as closely as possible from the page image.
- Set lineHeight from vertical density (typical 1.25–1.4).
- Set nameTextTransform to "uppercase" when the name is clearly all-caps.
- Set skillsStyle to "grid" for two-column skill lists, else "columns".
- Set bulletMarker to "square" for filled square markers, "disc" for rounds, "dash" for en-dashes.
- templateHtml MUST be a full HTML document using ONLY these placeholders:
  {{styles}} {{fullName}} {{contactLine}} {{summary}} {{skillsHtml}} {{experienceHtml}} {{educationHtml}} {{certificationsHtml}}
- Do NOT invent resume content. Use the placeholders for content slots.
- Experience slots use classes: .role/.job, .job-header/.role-header, .job-title, .company, .dates/.job-meta, ul.bullets.
- Skills are filled as <ul class="skills"><li>…</li></ul>.
- Do NOT include Google Fonts links or a "Tailored for…" meta line.
- css is optional reference only (may be ignored); prioritize numeric fields for fidelity.
- Match density: section gaps, role gaps, bullet gaps, name/section letter-spacing.`;

  const schemaHint = `{
  "fonts": { "heading": "Calibri, sans-serif", "body": "Calibri, sans-serif" },
  "colors": { "ink": "#111111", "accent": "#222222", "muted": "#555555" },
  "marginsIn": { "top": 0.5, "right": 0.6, "bottom": 0.5, "left": 0.6 },
  "columns": 1,
  "sectionOrder": ["summary","skills","experience","education","certifications"],
  "headerStyle": "left|centered|split",
  "nameSizePt": 22,
  "bodySizePt": 10.5,
  "sectionSizePt": 11,
  "contactSizePt": 9.5,
  "datesSizePt": 9.5,
  "lineHeight": 1.34,
  "nameLetterSpacingEm": 0.04,
  "sectionLetterSpacingEm": 0.06,
  "nameTextTransform": "none|uppercase",
  "sectionGapPx": 12,
  "roleGapPx": 9,
  "bulletGapPx": 2,
  "skillsStyle": "grid|columns",
  "bulletMarker": "disc|dash|none|square",
  "divider": "line|none",
  "css": "optional reference CSS",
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
  const cssBlob = [partial.css?.trim() || "", partial.overrideCss?.trim() || ""]
    .filter(Boolean)
    .join("\n");
  const hints = extractTypographyHints(cssBlob);
  const nameTextTransform =
    partial.nameTextTransform ??
    inferNameTransform(partial.notes, partial.headerStyle ?? "left", cssBlob);

  const base = LayoutSpecSchema.parse({
    sourceFilename: input.filename,
    sourceUploadId: input.uploadId,
    capturedAt,
    ...partial,
    ...hints,
    fonts: {
      heading: resolvePrintFontStack(
        partial.fonts?.heading || "Calibri, sans-serif",
      ),
      body: resolvePrintFontStack(
        partial.fonts?.body || "Calibri, sans-serif",
      ),
    },
    nameTextTransform,
    // Never persist Claude's free-form CSS — tokens drive a single coherent sheet.
    overrideCss: "",
    hasTemplate: true,
  });

  // Canonical injectable shell (stable fragment slots).
  const templateHtml = defaultResumeTemplateHtml();
  if (partial.templateHtml?.trim()) {
    await writeFile(
      layoutDir("resume.template.claude.html"),
      ensurePlaceholders(partial.templateHtml.trim()),
      "utf8",
    );
  }

  const withCss: LayoutSpec = {
    ...base,
    hasTemplate: true,
    overrideCss: buildOverrideCss(base),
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
