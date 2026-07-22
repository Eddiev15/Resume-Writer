import type { AgentTrace, ApplicationDraft } from "./types";

export type GenerateDraftInput = {
  postingText: string;
  sourceUrl?: string;
  intakeMethod?: ApplicationDraft["intakeMethod"];
  company?: string;
  roleTitle?: string;
  notes?: string;
  preferLlm?: boolean;
  onProgress?: (trace: AgentTrace) => void;
};

export type GenerateDraftResult = {
  draft: ApplicationDraft;
  mode: "llm" | "heuristic" | "agent";
  llmError?: string;
};

/** Runs the agentic resume pipeline (profile → scour ≥80% → fill gaps → draft → review). */
export async function generateDraft(
  input: GenerateDraftInput,
): Promise<GenerateDraftResult> {
  const { runAgentPipeline } = await import("./agent/pipeline");
  const result = await runAgentPipeline({
    postingText: input.postingText,
    sourceUrl: input.sourceUrl,
    intakeMethod: input.intakeMethod,
    company: input.company,
    roleTitle: input.roleTitle,
    notes: input.notes,
    onProgress: input.onProgress,
  });

  return {
    draft: result.draft,
    mode: result.mode,
    llmError: result.llmError,
  };
}
