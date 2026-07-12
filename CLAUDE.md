# OffSight — Claude Code Project Instructions

## Architecture in one sentence

Explainable AI football referee: deterministic geometry (Layer 2) feeds a 5-agent Claude pipeline (Layer 3), with a consistency guard (Layer 4) that overrides any LLM verdict that contradicts what geometry already proved.

## Directory layout that matters

```
offsight/backend/src/
  agents/        5-agent pipeline — fact-extraction → rule-retrieval → verdict → challenge → synthesis
  geometry/      Law 11 offside line + proximity/velocity engine (pure JS, no LLM)
  routes/        ingestVideo.js, analyze.js, cases.js

scripts/
  run_gsr.sh     CV entrypoint: calls sn-gamestate venv, produces .pklz tracker state
  pklz_to_case.py .pklz → OffSight case JSON

vision-config/   Only tracked CV files — these get copied into sn-gamestate after cloning
  sn-gamestate/sn_gamestate/configs/customvideo.yaml
  sn-gamestate/sn_gamestate/configs/dataset/uploadvideo.yaml
  sn-gamestate/sn_gamestate/configs/modules/tracklet_agg/voting_role.yaml
  sn-gamestate/sn_gamestate/calibration/nbjw_calib.py

vision/          GITIGNORED — clone fresh per machine
  sn-gamestate/  SoccerNet GSR (sn-gamestate repo)
  tracklab/      TrackLab upstream

colab/
  offsight_cv_worker.ipynb   Colab notebook that runs CV on T4 GPU + exposes via ngrok
```

## Critical constraints

**Python 3.9 exact** — `sn-gamestate/pyproject.toml` declares `requires-python = ">=3.9,<3.10"`. Never suggest 3.10+.

**torch==1.13.1** — pinned by sn-gamestate. Install the CUDA wheel first (`torch==1.13.1+cu117`) so pip resolves it as satisfying the plain `torch==1.13.1` requirement.

**tracklab from PyPI** — `sn-gamestate` lists `tracklab==1.3.24` as a dependency; `pip install -e sn-gamestate` pulls it automatically. Do NOT clone tracklab separately.

**Never edit `vision/` directly** — it's gitignored and re-cloned fresh on each machine. All OffSight customisations live in `vision-config/` and are copied in by `scripts/run_gsr.sh` or manual setup.

**Consistency guard is a hard override** — geometry takes precedence over the LLM verdict. Do not loosen this; it's the core correctness guarantee of the system.

## CV_WORKER_URL proxy pattern

When `CV_WORKER_URL` is set in the backend `.env`:
- `POST /api/ingest-video` → proxies raw bytes to the remote worker
- `GET /api/ingest-video/:jobId` → polls the worker; when `status === "done"`, writes `caseData` to `UPLOAD_DIR/{caseId}.json` and strips it from the response forwarded to the client

This lets the demo run on a free hosting tier (Render, Fly.io) while GPU inference runs on a Colab T4.

## LLM providers

`LLM_PROVIDER=groq` uses Groq (llama-3.3-70b-versatile) — cheaper for dev.  
`LLM_PROVIDER=claude` uses Anthropic (ANTHROPIC_MODEL, default: claude-sonnet-4-5).  
The agent prompts are provider-agnostic; only the client call in `agents/pipeline.js` differs.

## Running locally

```bash
# Backend
cd offsight/backend && npm install && npm start   # :3001

# Frontend
cd offsight/frontend && npm install && npm run dev  # :5173

# CV pipeline (Python 3.9 venv inside vision/sn-gamestate)
# See README.md §Video upload — local CV pipeline for full setup steps
```

## Colab worker (hosted CV)

Open `colab/offsight_cv_worker.ipynb` on a T4 runtime, run all cells, copy the ngrok URL, set `CV_WORKER_URL=<url>` in the backend. Tunnel lasts 8 h; restart procedure is in the notebook's final cell.

## Things NOT to do

- Do not commit or modify `.claude/settings.local.json` — it is gitignored (per-machine only)
- Do not add the `vision/` directories to git even if they are present locally
- Do not change the consistency guard logic to let LLM verdicts override geometry
- Do not upgrade the Python requirement above 3.9
