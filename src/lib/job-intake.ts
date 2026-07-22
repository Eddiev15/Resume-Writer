import * as cheerio from "cheerio";
import { chromium } from "playwright";
import type { IntakeResult } from "./types";

const JOB_SELECTORS = [
  // Greenhouse
  "#content",
  ".job__description",
  "[data-qa='job-description']",
  "#app_body",
  // Lever
  ".posting-page",
  ".section-wrapper",
  "[data-qa='posting-description']",
  ".posting",
  // Ashby
  "[class*='JobPosting']",
  "[class*='job-description']",
  "div[class*='ashby']",
  // Workable / generic ATS
  ".job-description",
  "#job-description",
  "[data-testid='job-posting']",
  "[itemprop='description']",
  ".content",
  "article",
  "main",
  "[role='main']",
];

const TITLE_SELECTORS = [
  "h1.app-title",
  "h1.posting-headline",
  "[data-qa='job-title']",
  "[data-testid='job-title']",
  "h1",
];

const LOGIN_WALL_HINTS = [
  "sign in to continue",
  "log in to continue",
  "join linkedin",
  "create an account",
  "authwall",
  "checkpoint/challenge",
  "are you a robot",
  "enable javascript",
  "access denied",
  "captcha",
  "cf-challenge",
];

export function normalizeJobUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("URL is empty");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\/\//.test(trimmed)) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

function cleanText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function cleanTitle(raw: string): string {
  let t = raw.trim();
  t = t.replace(
    /\s*[\|–—\-]\s*(Greenhouse|Lever|Ashby|Workday|LinkedIn|Indeed|Jobs?|Careers).*$/i,
    "",
  );
  t = t.replace(/\s+at\s+[A-Z][\w&.\- ]{1,60}$/u, "");
  t = t.replace(/^(Job(s)?|Careers|Open Roles)\s*[:\-–—]?\s*/i, "");
  t = t.replace(/\s+/g, " ").trim();
  return t.slice(0, 120);
}

function looksLikeLoginWall(text: string, url: string): boolean {
  const lower = `${url}\n${text}`.toLowerCase();
  if (/linkedin\.com\/.+authwall|linkedin\.com\/login/i.test(lower)) return true;
  return LOGIN_WALL_HINTS.some(
    (h) => lower.includes(h) && text.length < 2500,
  );
}

function extractFromHtml(html: string, url: string) {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg").remove();

  let title = "";
  for (const selector of TITLE_SELECTORS) {
    const candidate = cleanTitle($(selector).first().text());
    if (candidate.length >= 3 && candidate.length <= 120) {
      title = candidate;
      break;
    }
  }
  if (!title) {
    title = cleanTitle(
      $('meta[property="og:title"]').attr("content") ||
        $("title").text() ||
        "",
    );
  }

  let company =
    $("[data-company-name]").first().text().trim() ||
    $(".company, .company-name, [class*='companyName']").first().text().trim() ||
    $('meta[property="og:site_name"]').attr("content")?.trim() ||
    "";

  // Prefer the longest useful block among ATS selectors (avoids short nav matches)
  let text = "";
  let bestLen = 0;
  for (const selector of JOB_SELECTORS) {
    $(selector).each((_, el) => {
      const candidate = cleanText($(el).text());
      if (candidate.length > bestLen && candidate.length > 200) {
        bestLen = candidate.length;
        text = candidate;
      }
    });
  }

  if (!text) {
    $("nav, footer, header").remove();
    text = cleanText($("body").text());
  }
  if (text.length > 50000) text = text.slice(0, 50000);

  if (!company) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, "");
      const base = host.split(".")[0] ?? "";
      company = base ? base.charAt(0).toUpperCase() + base.slice(1) : "";
    } catch {
      company = "";
    }
  }

  return { text, title, company };
}

function isUseful(text: string): boolean {
  if (text.length < 280) return false;
  if (looksLikeLoginWall(text, "")) return false;
  return true;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function nativeFetch(url: string) {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  return { html: await res.text(), ok: res.ok, status: res.status };
}

async function browserFetch(url: string): Promise<string> {
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    // Wait for common job description containers to appear when JS-rendered
    try {
      await page.waitForSelector(
        "h1, .job-description, #content, .posting, [data-qa='job-description'], main",
        { timeout: 8000 },
      );
    } catch {
      // proceed with whatever loaded
    }
    await new Promise((r) => setTimeout(r, 1500));
    // Expand "show more" style buttons when present
    try {
      await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll("button, a"));
        for (const el of buttons) {
          const label = (el.textContent || "").toLowerCase();
          if (
            label.includes("show more") ||
            label.includes("read more") ||
            label.includes("see more")
          ) {
            (el as HTMLElement).click();
          }
        }
      });
      await new Promise((r) => setTimeout(r, 500));
    } catch {
      // ignore
    }
    return await page.content();
  } finally {
    await browser.close();
  }
}

const TOTAL_BUDGET_MS = 50000;

export async function ingestJobUrl(rawUrl: string): Promise<IntakeResult> {
  const url = normalizeJobUrl(rawUrl);
  const started = Date.now();
  let warning: string | undefined;

  const remaining = () => Math.max(3000, TOTAL_BUDGET_MS - (Date.now() - started));

  try {
    const { html, ok, status } = await withTimeout(
      nativeFetch(url),
      Math.min(15000, remaining()),
      "Native fetch",
    );
    const extracted = extractFromHtml(html, url);

    if (looksLikeLoginWall(extracted.text, url)) {
      return {
        ...extracted,
        method: "fetch",
        sourceUrl: url,
        warning:
          "This URL looks login-walled (e.g. LinkedIn auth). Public Greenhouse/Lever/Ashby and company career pages work best — paste the posting if fetch stays empty.",
      };
    }

    if (ok && isUseful(extracted.text)) {
      return { ...extracted, method: "fetch", sourceUrl: url };
    }
    warning = `Native fetch insufficient (status ${status}, ${extracted.text.length} chars). Trying browser…`;
  } catch (err) {
    warning = `Native fetch failed: ${err instanceof Error ? err.message : String(err)}. Trying browser…`;
  }

  try {
    const html = await withTimeout(
      browserFetch(url),
      Math.min(30000, remaining()),
      "Browser fetch",
    );
    const extracted = extractFromHtml(html, url);

    if (looksLikeLoginWall(extracted.text, url)) {
      return {
        ...extracted,
        method: "browser",
        sourceUrl: url,
        warning:
          (warning ? warning + " " : "") +
          "Page appears login-walled or bot-blocked. Use a public ATS link (Greenhouse, Lever, Ashby) or paste the description.",
      };
    }

    if (!isUseful(extracted.text)) {
      return {
        ...extracted,
        method: "browser",
        sourceUrl: url,
        warning:
          (warning ? warning + " " : "") +
          "Browser extraction looked thin or blocked. Public career/ATS pages work best; otherwise paste the posting text.",
      };
    }
    return { ...extracted, method: "browser", sourceUrl: url, warning };
  } catch (err) {
    throw new Error(
      `Could not open job URL via fetch or browser: ${
        err instanceof Error ? err.message : String(err)
      }. Prefer public Greenhouse/Lever/Ashby links, or paste the posting.`,
    );
  }
}
