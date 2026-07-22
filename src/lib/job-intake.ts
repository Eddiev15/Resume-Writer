import * as cheerio from "cheerio";
import { chromium } from "playwright";
import type { IntakeResult } from "./types";

const JOB_SELECTORS = [
  "[data-testid='job-posting']",
  ".job-description",
  "#job-description",
  ".posting",
  ".content",
  "article",
  "main",
  "[role='main']",
];

function cleanText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function extractFromHtml(html: string, url: string) {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, nav, footer, header").remove();

  const title =
    $("h1").first().text().trim() ||
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("title").text().trim() ||
    "";

  let company =
    $("[data-company-name]").first().text().trim() ||
    $(".company, .company-name, [class*='company']").first().text().trim() ||
    "";

  let text = "";
  for (const selector of JOB_SELECTORS) {
    const node = $(selector).first();
    if (node.length) {
      const candidate = cleanText(node.text());
      if (candidate.length > 200) {
        text = candidate;
        break;
      }
    }
  }

  if (!text) text = cleanText($("body").text());
  if (text.length > 20000) text = text.slice(0, 20000);

  if (!company) {
    try {
      company = new URL(url).hostname.replace(/^www\./, "").split(".")[0] ?? "";
      company = company.charAt(0).toUpperCase() + company.slice(1);
    } catch {
      company = "";
    }
  }

  return { text, title, company };
}

function isUseful(text: string): boolean {
  if (text.length < 280) return false;
  const lower = text.toLowerCase();
  const blockedHints = [
    "enable javascript",
    "captcha",
    "access denied",
    "sign in to continue",
    "are you a robot",
  ];
  if (blockedHints.some((h) => lower.includes(h) && text.length < 1200)) {
    return false;
  }
  return true;
}

async function nativeFetch(url: string) {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; ResumeTailorBot/1.0; +local-dev)",
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
  });
  return { html: await res.text(), ok: res.ok, status: res.status };
}

async function browserFetch(url: string): Promise<string> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await new Promise((r) => setTimeout(r, 1500));
    return await page.content();
  } finally {
    await browser.close();
  }
}

export async function ingestJobUrl(url: string): Promise<IntakeResult> {
  let warning: string | undefined;

  try {
    const { html, ok, status } = await nativeFetch(url);
    const extracted = extractFromHtml(html, url);
    if (ok && isUseful(extracted.text)) {
      return { ...extracted, method: "fetch", sourceUrl: url };
    }
    warning = `Native fetch insufficient (status ${status}, ${extracted.text.length} chars). Trying browser…`;
  } catch (err) {
    warning = `Native fetch failed: ${err instanceof Error ? err.message : String(err)}. Trying browser…`;
  }

  try {
    const html = await browserFetch(url);
    const extracted = extractFromHtml(html, url);
    if (!isUseful(extracted.text)) {
      return {
        ...extracted,
        method: "browser",
        sourceUrl: url,
        warning:
          (warning ? warning + " " : "") +
          "Browser extraction looked thin or blocked. Paste the posting text manually if needed.",
      };
    }
    return { ...extracted, method: "browser", sourceUrl: url, warning };
  } catch (err) {
    throw new Error(
      `Could not open job URL via fetch or browser: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
