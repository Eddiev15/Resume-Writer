import type { AgentStep, AgentTrace, ApplicationDraft } from "../types";

export const AGENT_STEP_IDS = [
  "ingestRole",
  "buildJobProfile",
  "scourInventory",
  "fillGaps",
  "draftWithLayout",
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
  mode?: "llm" | "heuristic" | "agent";
  llmError?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  /** Keep the running promise referenced so work isn't dropped mid-flight. */
  work?: Promise<void>;
};

const sessions = new Map<string, GenerateRunSession>();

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
  };
  sessions.set(id, session);
  return session;
}

export function getGenerateSession(
  id: string,
): GenerateRunSession | undefined {
  return sessions.get(id);
}

export function publicGenerateSession(session: GenerateRunSession) {
  return {
    id: session.id,
    status: session.status,
    steps: session.steps,
    percent: session.percent,
    currentLabel: session.currentLabel,
    draft: session.draft,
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
  const session = sessions.get(id);
  if (!session) throw new Error(`Generate session not found: ${id}`);
  const { percent, currentLabel } = computeProgress(trace.steps);
  session.steps = structuredClone(trace.steps);
  session.percent = percent;
  session.currentLabel = currentLabel;
  session.updatedAt = new Date().toISOString();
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
  const session = sessions.get(id);
  if (!session) throw new Error(`Generate session not found: ${id}`);
  session.status = "done";
  session.draft = result.draft;
  session.mode = result.mode;
  session.llmError = result.llmError;
  session.percent = 100;
  session.currentLabel = "Done";
  if (result.draft.agentTrace?.steps) {
    session.steps = structuredClone(result.draft.agentTrace.steps);
  }
  session.updatedAt = new Date().toISOString();
  return session;
}

export function failGenerateSession(
  id: string,
  error: string,
): GenerateRunSession {
  const session = sessions.get(id);
  if (!session) throw new Error(`Generate session not found: ${id}`);
  session.status = "error";
  session.error = error;
  session.updatedAt = new Date().toISOString();
  return session;
}

export function attachGenerateWork(
  id: string,
  work: Promise<void>,
): void {
  const session = sessions.get(id);
  if (!session) return;
  session.work = work;
}
