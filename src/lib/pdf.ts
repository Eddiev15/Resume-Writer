import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { chromium } from "playwright";
import { applicationsPath } from "./paths";
import { renderCoverLetterHtml, renderResumeHtml } from "./render";
import type { ApplicationDraft } from "./types";
import { loadProfile } from "./profile";

export type ExportResult = {
  dir: string;
  resumeHtmlPath: string;
  coverHtmlPath: string;
  resumePdfPath: string;
  coverPdfPath: string;
};

async function htmlToPdf(html: string, outPath: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.pdf({
      path: outPath,
      format: "Letter",
      printBackground: true,
      margin: { top: "0.55in", right: "0.6in", bottom: "0.55in", left: "0.6in" },
    });
  } finally {
    await browser.close();
  }
}

export async function exportPdfs(
  draft: ApplicationDraft,
): Promise<ExportResult> {
  const profile = await loadProfile();
  const dir = applicationsPath(draft.id);
  await mkdir(dir, { recursive: true });

  const resumeHtml = await renderResumeHtml(draft, profile);
  const coverHtml = await renderCoverLetterHtml(draft, profile);

  const resumeHtmlPath = path.join(dir, "resume.html");
  const coverHtmlPath = path.join(dir, "cover-letter.html");
  const resumePdfPath = path.join(dir, "resume.pdf");
  const coverPdfPath = path.join(dir, "cover-letter.pdf");

  await writeFile(resumeHtmlPath, resumeHtml, "utf8");
  await writeFile(coverHtmlPath, coverHtml, "utf8");
  await writeFile(path.join(dir, "draft.json"), JSON.stringify(draft, null, 2));

  await htmlToPdf(resumeHtml, resumePdfPath);
  await htmlToPdf(coverHtml, coverPdfPath);

  return {
    dir,
    resumeHtmlPath,
    coverHtmlPath,
    resumePdfPath,
    coverPdfPath,
  };
}
