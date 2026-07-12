"""
OffSight — frame sampler for the GSR pipeline.

The CPU CV pipeline (detection, reid, tracking and the HRNet calibration
bottleneck) is dominated by per-frame cost, so the fewer frames we feed it the
faster it runs. For an offside/foul decision we only need accurate positions
around the moment of the call, not full per-frame tracking, so this sampler
supports two modes:

  window mode (default, fastest): keep a short run of CONSECUTIVE frames centred
    on the call. Uses frame seeking so even long clips are cheap to sample, and
    timestamps stay real (run_gsr.sh keeps the source fps since no frames are
    dropped within the window).

  stride mode: keep every STRIDE-th frame across the whole clip. Cuts work
    proportionally but loses temporal density; run_gsr.sh feeds the converter
    the effective fps (source fps / stride) so timestamps stay real.

Usage:
  sample_frames.py <src.mp4> <dst.mp4|""> [--window N --center F | --stride N]

An empty dst probes dimensions/frame-count only (nothing is written). Prints
"<width> <height> <kept>" on the last stdout line for the caller to parse.
"""
import argparse

import cv2


def frame_count(cap, src):
    """Total frame count, falling back to a decode pass if the header lies."""
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    if total > 0:
        return total
    probe = cv2.VideoCapture(src)
    total = 0
    while True:
        ret, _ = probe.read()
        if not ret:
            break
        total += 1
    probe.release()
    return total


def make_writer(dst, width, height):
    # fps here is cosmetic: ExternalVideo reads frame-by-frame and ignores it.
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    return cv2.VideoWriter(dst, fourcc, 25, (width, height))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst", help='output clip, or "" to probe only')
    ap.add_argument("--stride", type=int, default=1)
    ap.add_argument("--window", type=int, default=0,
                    help="frames to keep around --center (0 = stride mode)")
    ap.add_argument("--center", type=float, default=0.5,
                    help="fractional position of the call in the clip (0..1)")
    args = ap.parse_args()

    cap = cv2.VideoCapture(args.src)
    if not cap.isOpened():
        raise SystemExit(f"cannot open video: {args.src}")

    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    writer = None
    kept = 0

    if args.window > 0:
        total = frame_count(cap, args.src)
        start = max(0, int(args.center * total) - args.window // 2)
        start = min(start, max(0, total - args.window))
        cap.set(cv2.CAP_PROP_POS_FRAMES, start)
        while kept < args.window:
            ret, frame = cap.read()
            if not ret:
                break
            if width == 0 or height == 0:
                height, width = frame.shape[:2]
            if args.dst:
                if writer is None:
                    writer = make_writer(args.dst, width, height)
                writer.write(frame)
            kept += 1
    else:
        idx = 0
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            if width == 0 or height == 0:
                height, width = frame.shape[:2]
            if idx % args.stride == 0:
                if args.dst:
                    if writer is None:
                        writer = make_writer(args.dst, width, height)
                    writer.write(frame)
                kept += 1
            idx += 1

    cap.release()
    if writer is not None:
        writer.release()

    print(f"{width} {height} {kept}")


if __name__ == "__main__":
    main()
