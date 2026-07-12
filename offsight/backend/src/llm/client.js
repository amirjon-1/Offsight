// Provider-agnostic LLM entry point for the Layer 3 agent chain.
// Agents call `callAgent({ system, user, ... })` and receive plain text back;
// the concrete provider is chosen at runtime via LLM_PROVIDER (groq | claude).
// No provider-specific formatting leaks into the agent/prompt code.
import { groqComplete } from "./groqProvider.js";
import { claudeComplete } from "./claudeProvider.js";

const PROVIDERS = { groq: groqComplete, claude: claudeComplete };

export function activeProvider() {
  return (process.env.LLM_PROVIDER || "groq").toLowerCase();
}

export async function callAgent({
  system,
  user,
  temperature = 0.2,
  maxTokens = 1024,
  json = false,
}) {
  const name = activeProvider();
  const impl = PROVIDERS[name];
  if (!impl) {
    throw new Error(`Unknown LLM_PROVIDER '${name}' (expected groq | claude)`);
  }
  return impl({ system, user, temperature, maxTokens, json });
}
