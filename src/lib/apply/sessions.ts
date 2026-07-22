import type { Browser, Page } from "playwright";

export type ApplySessionStatus =
  | "starting"
  | "filling"
  | "ready_for_review"
  | "error"
  | "closed";

export type ApplySession = {
  id: string;
  draftId: string;
  provider: string;
  applyUrl: string;
  status: ApplySessionStatus;
  filled: string[];
  uploaded: string[];
  warnings: string[];
  error?: string;
  createdAt: string;
  updatedAt: string;
  browser: Browser | null;
  page: Page | null;
  idleTimer?: ReturnType<typeof setTimeout>;
};

const sessions = new Map<string, ApplySession>();

const IDLE_MS = 45 * 60 * 1000;

export function createSession(partial: {
  draftId: string;
  provider: string;
  applyUrl: string;
}): ApplySession {
  const id = `apply_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const session: ApplySession = {
    id,
    draftId: partial.draftId,
    provider: partial.provider,
    applyUrl: partial.applyUrl,
    status: "starting",
    filled: [],
    uploaded: [],
    warnings: [],
    createdAt: now,
    updatedAt: now,
    browser: null,
    page: null,
  };
  sessions.set(id, session);
  bumpIdle(session);
  return session;
}

export function getSession(id: string): ApplySession | undefined {
  return sessions.get(id);
}

export function publicSession(session: ApplySession) {
  return {
    id: session.id,
    draftId: session.draftId,
    provider: session.provider,
    applyUrl: session.applyUrl,
    status: session.status,
    filled: session.filled,
    uploaded: session.uploaded,
    warnings: session.warnings,
    error: session.error,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export function updateSession(
  id: string,
  patch: Partial<
    Pick<
      ApplySession,
      | "status"
      | "filled"
      | "uploaded"
      | "warnings"
      | "error"
      | "browser"
      | "page"
    >
  >,
): ApplySession {
  const session = sessions.get(id);
  if (!session) throw new Error(`Apply session not found: ${id}`);
  Object.assign(session, patch, { updatedAt: new Date().toISOString() });
  bumpIdle(session);
  return session;
}

function bumpIdle(session: ApplySession): void {
  if (session.idleTimer) clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => {
    void closeSession(session.id).catch(() => undefined);
  }, IDLE_MS);
}

export async function closeSession(id: string): Promise<void> {
  const session = sessions.get(id);
  if (!session) return;
  if (session.idleTimer) clearTimeout(session.idleTimer);
  try {
    await session.browser?.close();
  } catch {
    // ignore
  }
  session.browser = null;
  session.page = null;
  session.status = "closed";
  session.updatedAt = new Date().toISOString();
  sessions.delete(id);
}
