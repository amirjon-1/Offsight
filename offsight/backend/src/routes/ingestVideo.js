// Video->case ingest: accept a raw video clip, run the SoccerNet GSR CV engine
// to estimate per-frame pitch coordinates, convert to an OffSight case, then let
// the normal /api/analyze flow reason over it.
//
// Two modes controlled by CV_WORKER_URL:
//   unset  — run run_gsr.sh locally (original behaviour)
//   set    — proxy to a remote Colab/GPU worker; when the worker returns caseData
//            on completion, write it to UPLOAD_DIR so getDemoCase() finds it normally.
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

const CV_WORKER_URL = process.env.CV_WORKER_URL?.replace(/\/$/, "");

const router = Router();
const jobs = new Map(); // jobId -> { status, caseId, actionClass, error, startedAt, finishedAt }

const ALLOWED_ACTIONS = new Set(["Offside", "Foul", "Clearance"]);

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

if (CV_WORKER_URL) {
  // ── Proxy mode: forward to a remote CV worker (e.g. a Colab GPU session) ──────

  // POST /api/ingest-video — forward raw bytes to the worker, relay its response.
  router.post(
    "/ingest-video",
    express.raw({ type: () => true, limit: "1gb" }),
    async (req, res, next) => {
      try {
        if (!req.body || !req.body.length) {
          return res.status(400).json({ error: "empty request body — send raw video bytes" });
        }
        const actionClass = ALLOWED_ACTIONS.has(req.query.actionClass)
          ? req.query.actionClass
          : "Offside";
        const url = `${CV_WORKER_URL}/api/ingest-video?actionClass=${actionClass}`;
        console.log(`[CV proxy] POST → ${url} | body=${req.body.length}B`);
        const t0 = Date.now();
        let upstream;
        try {
          upstream = await fetch(url, {
            method: "POST",
            body: req.body,
            headers: { "content-type": "application/octet-stream" },
            signal: AbortSignal.timeout(30_000),
          });
        } catch (fetchErr) {
          const elapsed = Date.now() - t0;
          console.error(
            `[CV proxy] POST fetch threw after ${elapsed}ms | ${fetchErr.name}: ${fetchErr.message}` +
            (fetchErr.cause ? ` | cause: ${fetchErr.cause}` : "")
          );
          throw fetchErr;
        }
        const elapsed = Date.now() - t0;
        const text = await upstream.text();
        console.log(
          `[CV proxy] POST ← ${upstream.status} in ${elapsed}ms | body=${text.slice(0, 500)}`
        );
        let json;
        try { json = JSON.parse(text); } catch { json = { raw: text }; }
        res.status(upstream.status).json(json);
      } catch (err) {
        next(err);
      }
    }
  );

  // GET /api/ingest-video/:jobId — poll worker; when done, stash caseData locally.
  router.get("/ingest-video/:jobId", async (req, res, next) => {
    const pollUrl = `${CV_WORKER_URL}/api/ingest-video/${req.params.jobId}`;
    const t0 = Date.now();
    try {
      let upstream;
      try {
        upstream = await fetch(pollUrl, { signal: AbortSignal.timeout(10_000) });
      } catch (fetchErr) {
        const elapsed = Date.now() - t0;
        console.error(
          `[CV proxy] GET poll threw after ${elapsed}ms | ${fetchErr.name}: ${fetchErr.message}` +
          (fetchErr.cause ? ` | cause: ${fetchErr.cause}` : "")
        );
        throw fetchErr;
      }
      const elapsed = Date.now() - t0;
      const text = await upstream.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { raw: text }; }

      if (data.status === "error" || upstream.status >= 400) {
        console.error(
          `[CV proxy] GET ← ${upstream.status} in ${elapsed}ms | workerStatus=${data.status} | error=${data.error ?? "(none)"} | body=${text.slice(0, 500)}`
        );
      } else {
        console.log(
          `[CV proxy] GET ← ${upstream.status} in ${elapsed}ms | workerStatus=${data.status}`
        );
      }

      if (data.status === "done" && data.caseData && data.caseId) {
        await mkdir(UPLOAD_DIR, { recursive: true });
        await writeFile(
          path.join(UPLOAD_DIR, `${data.caseId}.json`),
          JSON.stringify(data.caseData)
        );
        // Strip the inline caseData before forwarding — the client only needs caseId
        // and will fetch the case through the normal /api/cases/:id route.
        const { caseData: _dropped, ...stripped } = data;
        return res.status(upstream.status).json(stripped);
      }

      res.status(upstream.status).json(data);
    } catch (err) {
      next(err);
    }
  });
} else {
  // ── Local pipeline mode: spawn run_gsr.sh as a subprocess ────────────────────

  // POST /api/ingest-video?actionClass=Offside  (body = raw video bytes)
  router.post(
    "/ingest-video",
    express.raw({ type: () => true, limit: "1gb" }),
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
}

export default router;
