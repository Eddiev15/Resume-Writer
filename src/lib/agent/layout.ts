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
});

export type LayoutSpec = z.infer<typeof LayoutSpecSchema>;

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
  font-family: var(--sans);
  font-size: ${spec.bodySizePt}pt;
  color: var(--ink);
}
@page {
  margin: ${spec.marginsIn.top}in ${spec.marginsIn.right}in ${spec.marginsIn.bottom}in ${spec.marginsIn.left}in;
}
.header {
  ${headerAlign}
  ${border}
}
.header h1 {
  font-family: var(--serif);
  font-size: ${spec.nameSizePt}pt;
}
.bullets li {
  ${bullet}
}
${spec.columns === 2 ? `.doc { column-count: 2; column-gap: 1.2rem; }\n.header { column-span: all; }` : ""}
${spec.overrideCss}
`;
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
    // Chromium can open local PDFs; use file:// path
    await page.goto(`file://${tmpPdf}`, { waitUntil: "load", timeout: 30000 });
    // Give PDF viewer a moment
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
    await writeFile(
      layoutDir(`preview-${input.uploadId}.png`),
      png,
    );
  } catch (err) {
    console.warn(
      "[layout] PDF preview failed, analyzing text only:",
      err instanceof Error ? err.message : err,
    );
  }

  const system = `You analyze resume visual layout and return JSON only (no markdown fences).
Infer fonts, colors, margins, columns, header alignment, section order, and bullet style.
Prefer web-safe font stacks. Colors as hex. Never invent content — layout only.`;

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
  "overrideCss": "optional extra CSS rules only",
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

Resume text excerpt (structure cues):
${input.resumeText.slice(0, 8000)}`,
  });

  const partial = await claudeJson({
    system,
    user: userContent,
    maxTokens: 2048,
    parse: (v) => LayoutSpecSchema.partial().parse(v),
  });

  const capturedAt = new Date().toISOString();
  const base = LayoutSpecSchema.parse({
    sourceFilename: input.filename,
    sourceUploadId: input.uploadId,
    capturedAt,
    ...partial,
    fonts: partial.fonts,
    colors: partial.colors,
    marginsIn: partial.marginsIn,
  });

  const withCss: LayoutSpec = {
    ...base,
    overrideCss: buildOverrideCss({
      ...base,
      overrideCss: partial.overrideCss ?? "",
    }),
  };

  await saveActiveLayout(withCss);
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
