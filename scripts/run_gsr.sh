#!/usr/bin/env bash
# OffSight — single entrypoint: run the SoccerNet GSR pipeline on one clip and
# convert the resulting TrackLab state to an OffSight case JSON.
#
# Usage: run_gsr.sh <clip.mp4> <out_case.json> <case_id> <action_class> [fps] [stride]
#
# MPS is disabled (torch 1.13 has hard MPS assertion bugs on Apple Silicon), so
# this runs on CPU with num_workers=0. To keep CPU runtime usable we sample every
# STRIDE-th frame before inference (default 5): we only need accurate positions
# around the moment of the call, not full per-frame tracking. Timestamps stay
# real because the converter is fed the effective fps (source fps / stride).
# Override the stride via the 6th arg or the GSR_STRIDE env var.
set -euo pipefail

CLIP="$1"; OUT_CASE="$2"; CASE_ID="$3"; ACTION_CLASS="${4:-Offside}"; FPS="${5:-25}"
# Sampling mode (tunable via env):
#   window (default, fastest) — process GSR_WINDOW consecutive frames centred at
#     GSR_CENTER (fraction of the clip). Best for a single-moment call.
#   stride — process every GSR_STRIDE-th frame across the whole clip.
MODE="${GSR_MODE:-window}"
WINDOW="${GSR_WINDOW:-9}"
CENTER="${GSR_CENTER:-0.5}"
STRIDE="${6:-${GSR_STRIDE:-5}}"

# Resolve paths to absolute BEFORE changing directory (clip/out may be relative
# to the caller's CWD, not the GSR dir).
CLIP_ABS="$(cd "$(dirname "$CLIP")" && pwd)/$(basename "$CLIP")"
case "$OUT_CASE" in
  /*) OUT_ABS="$OUT_CASE" ;;
  *)  OUT_ABS="$(pwd)/$OUT_CASE" ;;
esac

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GSR_DIR="$REPO_ROOT/vision/sn-gamestate"
RUN_DIR="$GSR_DIR/outputs/uploads/$CASE_ID"

cd "$GSR_DIR"
# shellcheck disable=SC1091
source .venv/bin/activate

rm -rf "$RUN_DIR"
mkdir -p "$RUN_DIR"

# --- Frame sampling -------------------------------------------------------
# Build a small temp clip so every CV module (detection, reid, tracking and
# especially the HRNet calibration) processes far fewer frames. The sampler
# prints "<width> <height> <kept_frames>" on its last line.
SAMPLER="$REPO_ROOT/scripts/sample_frames.py"
if [ "$MODE" = "window" ]; then
  VIDEO_ABS="$RUN_DIR/sampled.mp4"
  echo "[run_gsr] window mode: ${WINDOW} frames @ center=${CENTER}: $CLIP_ABS -> $VIDEO_ABS"
  SAMPLE_INFO="$(python "$SAMPLER" "$CLIP_ABS" "$VIDEO_ABS" \
    --window "$WINDOW" --center "$CENTER" 2>/dev/null | tail -n 1)"
  # Consecutive frames -> real fps preserved.
  EFF_FPS="$FPS"
elif [ "$STRIDE" -gt 1 ]; then
  VIDEO_ABS="$RUN_DIR/sampled.mp4"
  echo "[run_gsr] stride mode: every ${STRIDE}th frame: $CLIP_ABS -> $VIDEO_ABS"
  SAMPLE_INFO="$(python "$SAMPLER" "$CLIP_ABS" "$VIDEO_ABS" \
    --stride "$STRIDE" 2>/dev/null | tail -n 1)"
  EFF_FPS="$(python -c "print($FPS / $STRIDE)")"
else
  VIDEO_ABS="$CLIP_ABS"
  SAMPLE_INFO="$(python "$SAMPLER" "$CLIP_ABS" "" --stride 1 2>/dev/null | tail -n 1)"
  EFF_FPS="$FPS"
fi
IMG_W="$(echo "$SAMPLE_INFO" | cut -d' ' -f1)"
IMG_H="$(echo "$SAMPLE_INFO" | cut -d' ' -f2)"
KEPT="$(echo "$SAMPLE_INFO" | cut -d' ' -f3)"
if ! [ "$IMG_W" -gt 0 ] 2>/dev/null || ! [ "$KEPT" -gt 0 ] 2>/dev/null; then
  echo "[run_gsr] ERROR: frame sampling failed for $CLIP_ABS (got '$SAMPLE_INFO')" >&2
  exit 3
fi
echo "[run_gsr] processing ${KEPT} frames @ ${IMG_W}x${IMG_H}, effective fps=${EFF_FPS}"

echo "[run_gsr] GSR inference on $VIDEO_ABS -> $RUN_DIR"
# Capture inference output so we can translate common failures (chiefly the
# "zero detections" edge case, which surfaces deep in TrackLab as a
# KeyError: 'video_id') into a clear, actionable message instead of a raw
# stack trace. Distinct exit codes let the backend map to a user hint:
#   4 = no usable detections (clip too low-res / not a broadcast pitch view)
#   5 = other inference failure
INFER_LOG="$RUN_DIR/inference.log"
set +e
python -c "
import torch
torch.backends.mps.is_available = lambda: False
torch.backends.mps.is_built = lambda: False
import sys
sys.argv = ['tracklab','-cn','customvideo',
  'dataset.video_path=$VIDEO_ABS',
  'engine.num_workers=0',
  'hydra.run.dir=$RUN_DIR',
  'modules.calibration.image_width=$IMG_W','modules.calibration.image_height=$IMG_H']
from tracklab.main import main
main()
" 2>&1 | tee "$INFER_LOG"
INFER_RC=${PIPESTATUS[0]}
set -e

if [ "$INFER_RC" -ne 0 ]; then
  if grep -qiE "KeyError: .video_id.|no detection|empty detection|0 detection" "$INFER_LOG"; then
    echo "[run_gsr] ERROR: no players detected in this clip — the CV engine found nothing to track. This usually means the video is too low-resolution or is not a broadcast-style wide view of the pitch. Try a 720p+ clip with a wide field view." >&2
    exit 4
  fi
  echo "[run_gsr] ERROR: GSR inference failed (exit $INFER_RC). See log above." >&2
  exit 5
fi

STATE="$RUN_DIR/states/sn-gamestate-video.pklz"
if [ ! -s "$STATE" ]; then
  echo "[run_gsr] ERROR: tracker state not produced at $STATE" >&2
  exit 2
fi

echo "[run_gsr] converting state -> $OUT_ABS"
# pklz_to_case exits non-zero with "No usable frames" when the state has no
# in-bounds pitch detections (calibration failed / nothing on the pitch); treat
# that as the same no-detections case so the user gets one consistent hint.
set +e
python "$REPO_ROOT/scripts/pklz_to_case.py" \
  --pklz "$STATE" --out "$OUT_ABS" \
  --id "$CASE_ID" --action-class "$ACTION_CLASS" --fps "$EFF_FPS" 2>&1 | tee "$RUN_DIR/convert.log"
CONV_RC=${PIPESTATUS[0]}
set -e
if [ "$CONV_RC" -ne 0 ]; then
  if grep -qiE "No usable frames" "$RUN_DIR/convert.log"; then
    echo "[run_gsr] ERROR: no usable pitch positions from this clip — calibration likely failed or no players were on the visible pitch. Try a 720p+ broadcast clip with a wide field view." >&2
    exit 4
  fi
  echo "[run_gsr] ERROR: state->case conversion failed (exit $CONV_RC). See log above." >&2
  exit 6
fi

echo "[run_gsr] done"
