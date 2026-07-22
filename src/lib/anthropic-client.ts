import Anthropic from "@anthropic-ai/sdk";

export function anthropicConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export function getAnthropicModel(): string {
  return process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5";
}

export function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  return new Anthropic({ apiKey });
}

export function stripJsonFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
}

/** Best-effort repair for truncated JSON objects/arrays from max_tokens cutoffs. */
export function repairJsonText(raw: string): string {
  let s = stripJsonFence(raw).trim();
  if (!s) return s;

  // If truncated mid-string, close the quote
  let inString = false;
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\") {
      escape = true;
      continue;
    }
    if (ch === '"') inString = !inString;
  }
  if (inString) s += '"';

  // Balance braces/brackets
  const stack: string[] = [];
  inString = false;
  escape = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\") {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{" || ch === "[") stack.push(ch);
    if (ch === "}" || ch === "]") stack.pop();
  }
  // Trim trailing commas before close
  s = s.replace(/,\s*$/u, "");
  while (stack.length) {
    const open = stack.pop();
    s += open === "{" ? "}" : "]";
  }
  return s;
}

function parseJsonLoose(raw: string): unknown {
  const cleaned = stripJsonFence(raw);
  try {
    return JSON.parse(cleaned);
  } catch (first) {
    try {
      return JSON.parse(repairJsonText(cleaned));
    } catch {
      throw first;
    }
  }
}

export async function claudeText(input: {
  system: string;
  user: string | Anthropic.MessageCreateParams["messages"][0]["content"];
  maxTokens?: number;
}): Promise<{ text: string; stopReason: string | null }> {
  const client = getAnthropicClient();
  const response = await client.messages.create({
    model: getAnthropicModel(),
    max_tokens: input.maxTokens ?? 4096,
    system: input.system,
    messages: [
      {
        role: "user",
        content: input.user,
      },
    ],
  });

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("\n")
    .trim();

  return { text, stopReason: response.stop_reason ?? null };
}

export async function claudeJson<T>(input: {
  system: string;
  user: string | Anthropic.MessageCreateParams["messages"][0]["content"];
  maxTokens?: number;
  parse: (value: unknown) => T;
  retries?: number;
}): Promise<T> {
  const retries = input.retries ?? 1;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const userContent =
      attempt === 0
        ? input.user
        : typeof input.user === "string"
          ? `${input.user}\n\nRETRY: Your previous JSON was invalid or truncated. Return ONE compact valid JSON object only — no markdown, short "why" strings (≤12 words), max 5 items per list.`
          : input.user;

    const { text, stopReason } = await claudeText({
      system: input.system,
      user: userContent,
      maxTokens: input.maxTokens,
    });

    if (!text) {
      lastError = new Error("Empty Claude response");
      continue;
    }

    try {
      return input.parse(parseJsonLoose(text));
    } catch (err) {
      const base = err instanceof Error ? err.message : String(err);
      lastError = new Error(
        stopReason === "max_tokens"
          ? `Claude JSON truncated (max_tokens). ${base}`
          : `Claude JSON parse failed: ${base}`,
      );
      console.warn(
        `[claudeJson] attempt ${attempt + 1} failed:`,
        lastError instanceof Error ? lastError.message : lastError,
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError));
}
