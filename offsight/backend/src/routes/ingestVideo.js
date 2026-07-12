// Video->call ingest: accept a raw video clip, run the SoccerNet GSR CV engine
// (scripts/run_gsr.sh, a CPU subprocess) to estimate per-frame pitch coordinates,
// convert to an OffSight case, then let the normal /api/analyze flow reason over
// it. CV inference is slow, so this is an async job: POST returns a jobId, the
// client polls GET /api/ingest-video/:jobId until the case is ready.
import { Router } from "express";
import express from "express";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomBytes } from "node:crypto";

import { UPLOAD_DIR } from "../dataStore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const RUNNER = path.join(REPO_ROOT, "scripts", "run_gsr.sh");
const CLIP_DIR = path.join(REPO_ROOT, "vision", "sn-gamestate", "data", "clips", "uploads");

const router = Router();
const jobs = new Map(); // jobId -> { status, caseId, actionClass, error, startedAt, finishedAt }

const ALLOWED_ACTIONS = new Set(["Offside", "Foul", "Clearance"]);

// Human-readable messages for run_gsr.sh's distinct exit codes, so a failed
// upload surfaces an actionable hint instead of a bare "exited with code N".
const EXIT_MESSAGES = {
  2: "The CV engine did not produce a tracker state. The clip may be corrupt or unreadable.",
  3: "Could not read frames from this clip. Please upload a valid .mp4 video.",
  4: "No players could be detected on the pitch. Uploads work best with a 720p+ broadcast-style clip showing a wide view of the field — low-resolution or tightly-cropped clips can't be tracked.",
  5: "The CV engine failed while analysing this clip. Please try a different clip.",
  6: "The CV output could not be converted into a case. Please try a different clip.",
};

function tailLog(buf, next, max = 4000) {
  return (buf + next).slice(-max);
}

// POST /api/ingest-video?actionClass=Offside  (body = raw video bytes)
router.post(
  "/ingest-video",
  express.raw({ type: () => true, limit: "300mb" }),
  async (req, res, next) => {
    try {
      if (!req.body || !req.body.length) {
        return res.status(400).json({ error: "empty request body — send raw video bytes" });
      }
      const actionClass = ALLOWED_ACTIONS.has(req.query.actionClass)
        ? req.query.actionClass
        : "Offside";

      const jobId = `${Date.now()}-${randomBytes(3).toString("hex")}`;
      const caseId = `UPLOAD-${jobId}`;
      const clipPath = path.join(CLIP_DIR, `${caseId}.mp4`);
      const outCase = path.join(UPLOAD_DIR, `${caseId}.json`);

      await mkdir(CLIP_DIR, { recursive: true });
      await mkdir(UPLOAD_DIR, { recursive: true });
      await writeFile(clipPath, req.body);

      const job = { status: "running", caseId, actionClass, startedAt: Date.now(), log: "" };
      jobs.set(jobId, job);

      const child = spawn("bash", [RUNNER, clipPath, outCase, caseId, actionClass], {
        cwd: REPO_ROOT,
      });
      child.stdout.on("data", (d) => (job.log = tailLog(job.log, d.toString())));
      child.stderr.on("data", (d) => (job.log = tailLog(job.log, d.toString())));
      child.on("error", (err) => {
        job.status = "error";
        job.error = err.message;
        job.finishedAt = Date.now();
      });
      child.on("close", (code) => {
        job.finishedAt = Date.now();
        if (code === 0) {
          job.status = "done";
        } else {
          job.status = "error";
          job.error = EXIT_MESSAGES[code] ?? `CV pipeline exited with code ${code}`;
          job.exitCode = code;
        }
      });

      res.status(202).json({ jobId, caseId, actionClass, status: "running" });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/ingest-video/:jobId -> current job status.
router.get("/ingest-video/:jobId", (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: "job not found" });
  const { log, ...rest } = job;
  res.json({
    jobId: req.params.jobId,
    ...rest,
    elapsedMs: (job.finishedAt ?? Date.now()) - job.startedAt,
    logTail: log.slice(-600),
  });
});

export default router;
