// Layer 1 API: serve precomputed demo cases to the frontend.
import { Router } from "express";
import { listDemoCases, getDemoCase } from "../dataStore.js";

const router = Router();

// GET /api/demo-cases -> list of available precomputed demo cases (metadata only).
router.get("/demo-cases", async (_req, res, next) => {
  try {
    res.json({ cases: await listDemoCases() });
  } catch (err) {
    next(err);
  }
});

// GET /api/demo-cases/:id -> full Layer 1 data for one case (frames, positions...).
// Layer 2 geometry (offside line etc.) will be merged into this payload later.
router.get("/demo-cases/:id", async (req, res, next) => {
  try {
    const data = await getDemoCase(req.params.id);
    if (!data) return res.status(404).json({ error: "demo case not found" });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
