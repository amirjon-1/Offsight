// Raised when a selected LLM provider is missing its API key / configuration.
// The route layer maps this to a 503 so the rest of the API stays usable.
export class LLMConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "LLMConfigError";
  }
}

// Raised when the provider rejects a call with a rate limit. `retryable` is
// false for daily/persistent budgets (which won't clear in seconds), so callers
// fail fast instead of retrying for minutes.
export class LLMRateLimitError extends Error {
  constructor(message, { retryable = true, retryAfter = null } = {}) {
    super(message);
    this.name = "LLMRateLimitError";
    this.retryable = retryable;
    this.retryAfter = retryAfter;
  }
}
