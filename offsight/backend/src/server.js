// OffSight backend entrypoint.
// Serves precomputed match data (Layer 1) and will host the Claude reasoning
// pipeline (Layer 3). The frontend talks to this server only; it never calls
// the Claude API or holds an API key.
import "dotenv/config";
import express from "express";
import cors from "cors";

import demoCases from "./routes/demoCases.js";
import analyze from "./routes/analyze.js";
import ingestVideo from "./routes/ingestVideo.js";

const app = express();
const PORT = process.env.PORT || 3001;
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

app.use(cors({ origin: CORS_ORIGIN === "*" ? true : CORS_ORIGIN.split(",") }));
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api", demoCases);
app.use("/api", analyze);
app.use("/api", ingestVideo);

// Central error handler.
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "internal server error" });
});

app.listen(PORT, () => {
  console.log(`OffSight backend listening on http://localhost:${PORT}`);
});
