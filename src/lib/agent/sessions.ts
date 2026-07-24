import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { applicationsPath } from "../paths";
import type { AgentStep, AgentTrace, ApplicationDraft } from "../types";

export const AGENT_STEP_IDS = [
  "ingestRole",
  "buildJobProfile",
  "scourInventory",
  "fillGaps",
  "draftWithLayout",
  "composeChess",
  "selfReview",
  "qaJudge",
  "present",
] as const;

export type GenerateRunStatus = "running" | "done" | "error";

export type GenerateRunSession = {
  id: string;
  status: GenerateRunStatus;
  steps: AgentStep[];
  percent: number;
  currentLabel: string;
  draft?: ApplicationDraft;
  draftId?: string;
  mode?: "llm" | "heuristic" | "agent";
  llmError?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  /** Identifies the Node process that owns an in-flight run. */
  processBootId: string;
  /** Keep the running promise referenced so work isn't dropped mid-flight. */
  work?: Promise<void>;
};

type PersistedGenerateSession = Omit<GenerateRunSession, "work">;

/** Stable for the life of this Node process; changes on restart/redeploy/sleep wake. */
const PROCESS_BOOT_ID = `boot_${process.pid}_${Date.now().toString(36)}`;

const sessions = new Map<string, GenerateRunSession>();

const ORPHAN_ERROR =
  "Server restarted during generate (common on free hosting after long runs or idle sleep). Progress cannot resume mid-flight — please generate again.";

function runsDir(): string {
  return applicationsPath("generate-runs");
}

function runFile(id: string): string {
  return path.join(runsDir(), `${sanitizeRunId(id)}.json`);
}

function sanitizeRunId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function persistSession(session: GenerateRunSession): void {
  mkdirSync(runsDir(), { recursive: true });
  const { work: _work, ...rest } = session;
  const payload: PersistedGenerateSession = {
    ...rest,
    draftId: rest.draftId ?? rest.draft?.id,
  };
  writeFileSync(runFile(session.id), JSON.stringify(payload), "utf8");
}

function markOrphaned(raw: PersistedGenerateSession): GenerateRunSession {
  const orphaned: GenerateRunSession = {
    ...raw,
    status: "error",
    error: ORPHAN_ERROR,
    updatedAt: new Date().toISOString(),
  };
  persistSession(orphaned);
  return orphaned;
}

function loadFromDisk(id: string): GenerateRunSession | undefined {
  const file = runFile(id);
  if (!existsSync(file)) return undefined;
  try {
    const raw = JSON.parse(
      readFileSync(file, "utf8"),
    ) as PersistedGenerateSession;
    if (!raw?.id || raw.id !== id) return undefined;

    if (raw.status === "running" && raw.processBootId !== PROCESS_BOOT_ID) {
      return markOrphaned(raw);
    }

    return { ...raw };
  } catch {
    return undefined;
  }
}

export function computeProgress(steps: AgentStep[]): {
  percent: number;
  currentLabel: string;
} {
  const byId = new Map(steps.map((s) => [s.id, s]));
  let doneCount = 0;
  let currentLabel = "Starting…";

  for (const id of AGENT_STEP_IDS) {
    const s = byId.get(id);
    if (!s) {
      if (currentLabel === "Starting…") {
        // keep starting until first step appears
      }
      continue;
    }
    if (s.status === "done" || s.status === "skipped") {
      doneCount += 1;
      currentLabel = s.label;
    } else if (s.status === "running") {
      currentLabel = s.label;
      break;
    } else if (s.status === "error") {
      currentLabel = s.label;
      break;
    }
  }

  // If all complete, show last label
  if (doneCount >= AGENT_STEP_IDS.length) {
    const last = byId.get(AGENT_STEP_IDS[AGENT_STEP_IDS.length - 1]!);
    currentLabel = last?.label || "Done";
  }

  const percent = Math.round((100 * doneCount) / AGENT_STEP_IDS.length);
  return { percent, currentLabel };
}

export function createGenerateSession(): GenerateRunSession {
  const id = `gen_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date().toISOString();
  const session: GenerateRunSession = {
    id,
    status: "running",
    steps: [],
    percent: 0,
    currentLabel: "Starting…",
    createdAt: now,
    updatedAt: now,
    processBootId: PROCESS_BOOT_ID,
  };
  sessions.set(id, session);
  persistSession(session);
  return session;
}

export function getGenerateSession(
  id: string,
): GenerateRunSession | undefined {
  const mem = sessions.get(id);
  if (mem) {
    // Same process: live session wins.
    return mem;
  }
  const disk = loadFromDisk(id);
  if (disk) {
    sessions.set(id, disk);
    return disk;
  }
  return undefined;
}

export function publicGenerateSession(session: GenerateRunSession) {
  return {
    id: session.id,
    status: session.status,
    steps: session.steps,
    percent: session.percent,
    currentLabel: session.currentLabel,
    draft: session.draft,
    draftId: session.draftId ?? session.draft?.id,
    mode: session.mode,
    llmError: session.llmError,
    error: session.error,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export function applyTraceProgress(
  id: string,
  trace: AgentTrace,
): GenerateRunSession {
  const session = getGenerateSession(id);
  if (!session) throw new Error(`Generate session not found: ${id}`);
  if (session.status !== "running") return session;
  const { percent, currentLabel } = computeProgress(trace.steps);
  session.steps = structuredClone(trace.steps);
  session.percent = percent;
  session.currentLabel = currentLabel;
  session.updatedAt = new Date().toISOString();
  sessions.set(id, session);
  persistSession(session);
  return session;
}

export function completeGenerateSession(
  id: string,
  result: {
    draft: ApplicationDraft;
    mode: "llm" | "heuristic" | "agent";
    llmError?: string;
  },
): GenerateRunSession {
  const session = getGenerateSession(id);
  if (!session) throw new Error(`Generate session not found: ${id}`);
  session.status = "done";
  session.draft = result.draft;
  session.draftId = result.draft.id;
  session.mode = result.mode;
  session.llmError = result.llmError;
  session.percent = 100;
  session.currentLabel = "Done";
  if (result.draft.agentTrace?.steps) {
    session.steps = structuredClone(result.draft.agentTrace.steps);
  }
  session.updatedAt = new Date().toISOString();
  sessions.set(id, session);
  persistSession(session);
  return session;
}

export function failGenerateSession(
  id: string,
  error: string,
): GenerateRunSession {
  const session = getGenerateSession(id);
  if (!session) throw new Error(`Generate session not found: ${id}`);
  session.status = "error";
  session.error = error;
  session.updatedAt = new Date().toISOString();
  sessions.set(id, session);
  persistSession(session);
  return session;
}

export function attachGenerateWork(
  id: string,
  work: Promise<void>,
): void {
  const session = sessions.get(id) ?? getGenerateSession(id);
  if (!session) return;
  session.work = work;
  sessions.set(id, session);
}

/** Test helper: clear in-memory map so the next get loads from disk. */
export function __resetGenerateSessionsMemoryForTests(): void {
  sessions.clear();
}

export function __processBootIdForTests(): string {
  return PROCESS_BOOT_ID;
}
