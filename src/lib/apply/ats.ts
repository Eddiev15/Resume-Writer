export type AtsProvider = "greenhouse" | "lever" | "ashby";

export type AtsDetection = {
  provider: AtsProvider;
  applyUrl: string;
  jobUrl: string;
};

export function detectAtsProvider(rawUrl: string): AtsProvider | null {
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }

  if (
    host.includes("greenhouse.io") ||
    host.includes("greenhouse.com") ||
    host.includes("grnh.se")
  ) {
    return "greenhouse";
  }
  if (host.includes("lever.co") || host.includes("jobs.lever.co")) {
    return "lever";
  }
  if (host.includes("ashbyhq.com") || host.includes("ashby")) {
    return "ashby";
  }
  return null;
}

/** Normalize a job posting URL into the best apply-form URL for known ATS hosts. */
export function resolveApplyUrl(rawUrl: string): AtsDetection {
  const jobUrl = rawUrl.trim();
  const provider = detectAtsProvider(jobUrl);
  if (!provider) {
    throw new Error(
      "Unsupported ATS. Fill application supports public Greenhouse, Lever, and Ashby URLs only.",
    );
  }

  const url = new URL(jobUrl);

  if (provider === "lever") {
    // https://jobs.lever.co/{company}/{id} → …/apply
    if (!/\/apply\/?$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/$/, "") + "/apply";
    }
    return { provider, applyUrl: url.toString(), jobUrl };
  }

  if (provider === "ashby") {
    // Ashby application is usually on the same job page (embedded form / #application)
    if (!url.hash) url.hash = "application";
    return { provider, applyUrl: url.toString(), jobUrl };
  }

  // Greenhouse: boards / job-boards URLs already host the apply form on the job page
  // Ensure we land on the job posting (not the board index)
  if (/\/jobs\/?$/i.test(url.pathname) || url.pathname === "/") {
    throw new Error(
      "Greenhouse URL looks like a board index — open a specific job posting URL first.",
    );
  }
  return { provider, applyUrl: url.toString(), jobUrl };
}

export function isSupportedAtsUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl?.trim()) return false;
  try {
    return detectAtsProvider(rawUrl) !== null;
  } catch {
    return false;
  }
}

export function canRunHeadedBrowser(): { ok: boolean; reason?: string } {
  if (process.env.RENDER || process.env.RENDER_SERVICE_ID) {
    return {
      ok: false,
      reason:
        "Fill application needs a visible browser and only runs locally (npm run dev), not on Render.",
    };
  }
  if (process.env.APPLY_FILL_FORCE === "1") {
    return { ok: true };
  }
  // Linux without DISPLAY cannot show headed Chromium
  if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    return {
      ok: false,
      reason:
        "No display available for headed Chromium. Run locally on a machine with a desktop session.",
    };
  }
  return { ok: true };
}
