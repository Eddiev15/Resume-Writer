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

export async function claudeText(input: {
  system: string;
  user: string | Anthropic.MessageCreateParams["messages"][0]["content"];
  maxTokens?: number;
}): Promise<string> {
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

  return response.content
    .filter((b) => b.type === "text")
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("\n")
    .trim();
}

export async function claudeJson<T>(input: {
  system: string;
  user: string | Anthropic.MessageCreateParams["messages"][0]["content"];
  maxTokens?: number;
  parse: (value: unknown) => T;
}): Promise<T> {
  const raw = await claudeText(input);
  if (!raw) throw new Error("Empty Claude response");
  return input.parse(JSON.parse(stripJsonFence(raw)));
}
