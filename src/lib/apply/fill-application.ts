import { access } from "fs/promises";
import { chromium } from "playwright";
import { canRunHeadedBrowser, resolveApplyUrl } from "./ats";
import { exportPdfs } from "../pdf";
import { loadProfile } from "../profile";
import type { ApplicationDraft } from "../types";
import { fillAshby } from "./providers/ashby";
import { fillGreenhouse } from "./providers/greenhouse";
import { fillLever } from "./providers/lever";
import {
  createSession,
  publicSession,
  updateSession,
  type ApplySession,
} from "./sessions";

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function startApplyFill(draft: ApplicationDraft): Promise<{
  session: ReturnType<typeof publicSession>;
}> {
  if (!draft.approved) {
    throw new Error("Approve the draft in Review before filling an application.");
  }
  if (!draft.sourceUrl?.trim()) {
    throw new Error(
      "This draft has no source job URL. Compose from a Greenhouse, Lever, or Ashby link.",
    );
  }

  const display = canRunHeadedBrowser();
  if (!display.ok) {
    throw new Error(display.reason || "Headed browser unavailable.");
  }

  const { provider, applyUrl } = resolveApplyUrl(draft.sourceUrl);
  const exported = await exportPdfs(draft);
  if (!(await fileExists(exported.resumePdfPath))) {
    throw new Error("Resume PDF missing after export.");
  }

  const profile = await loadProfile();
  const session = createSession({
    draftId: draft.id,
    provider,
    applyUrl,
  });

  // Run fill without blocking the HTTP response forever — kick off async work.
  void runFill(session, draft, profile, exported.resumePdfPath, exported.coverPdfPath);

  return { session: publicSession(session) };
}

async function runFill(
  session: ApplySession,
  draft: ApplicationDraft,
  profile: Awaited<ReturnType<typeof loadProfile>>,
  resumePdfPath: string,
  coverPdfPath: string,
): Promise<void> {
  try {
    updateSession(session.id, { status: "filling" });

    const browser = await chromium.launch({
      headless: false,
      slowMo: 40,
      args: ["--start-maximized"],
    });
    const context = await browser.newContext({
      viewport: null,
      acceptDownloads: true,
    });
    const page = await context.newPage();
    updateSession(session.id, { browser, page });

    await page.goto(session.applyUrl, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);

    const ctx = {
      page,
      profile,
      draft,
      resumePdfPath,
      coverPdfPath,
    };

    const result =
      session.provider === "greenhouse"
        ? await fillGreenhouse(ctx)
        : session.provider === "lever"
          ? await fillLever(ctx)
          : await fillAshby(ctx);

    updateSession(session.id, {
      status: "ready_for_review",
      filled: result.filled,
      uploaded: result.uploaded,
      warnings: [
        ...result.warnings,
        "Browser left open — review the form, complete remaining questions, then Submit yourself.",
      ],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    updateSession(session.id, {
      status: "error",
      error: message,
      warnings: [
        ...(session.warnings || []),
        "Fill failed — you can still use the open window or retry.",
      ],
    });
  }
}
