// Layer 3 API: compute deterministic facts then run the multi-agent LLM
// reasoning pipeline (Fact-Extraction -> Rule-Retrieval -> Verdict -> Challenge
// -> Synthesis) for a demo case. The LLM provider is chosen via LLM_PROVIDER.
import { Router } from "express";
import { getDemoCase } from "../dataStore.js";
import { computeFacts } from "../facts/computeFacts.js";
import { runPipeline } from "../agents/pipeline.js";
import { activeProvider } from "../llm/client.js";
import { LLMConfigError } from "../llm/errors.js";

const router = Router();

// POST /api/analyze/:caseId -> { provider, caseId, facts, agents, final, timings }.
// ?factsOnly=1 returns just the deterministic Layer 2 facts (no LLM call).
router.post("/analyze/:caseId", async (req, res, next) => {
  try {
    const data = await getDemoCase(req.params.caseId);
    if (!data) return res.status(404).json({ error: "demo case not found" });

    const facts = computeFacts(data);
    if (req.query.factsOnly) {
      return res.json({ caseId: data.id, provider: activeProvider(), facts });
    }

    const result = await runPipeline(facts);
    res.json({ provider: activeProvider(), ...result });
  } catch (err) {
    if (err instanceof LLMConfigError) {
      return res.status(503).json({
        error: "LLM provider not configured",
        detail: err.message,
      });
    }
    next(err);
  }
});

export default router;
