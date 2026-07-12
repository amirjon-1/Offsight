// Claude provider — Anthropic Messages API via the official SDK.
// Keys are read lazily and never logged. JSON is enforced via the prompt
// (Anthropic has no response_format flag), so the `json` arg is ignored here.
import Anthropic from "@anthropic-ai/sdk";
import { LLMConfigError } from "./errors.js";

const DEFAULT_MODEL = "claude-sonnet-4-5";

let client;

export async function claudeComplete({ system, user, temperature, maxTokens }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new LLMConfigError("ANTHROPIC_API_KEY is not set");
  const model = process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
  client ||= new Anthropic({ apiKey });

  const msg = await client.messages.create({
    model,
    max_tokens: maxTokens,
    temperature,
    system: system || undefined,
    messages: [{ role: "user", content: user }],
  });

  return msg.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("");
}
