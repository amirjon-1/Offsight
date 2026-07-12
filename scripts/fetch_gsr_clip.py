"""
OffSight — fetch a short, real SoccerNet GSR clip for testing the video->call path.

Pulls a small window of full-resolution frames from ONE sequence inside the
SN-GSR-2025 `valid.zip` using HTTP range requests (RemoteZip) — no 35 GB / 8 GB
full-split download — and assembles them into an .mp4 in the exact broadcast
format the sn-gamestate baseline expects.

Run (scripts venv, which has remotezip + opencv):
  python fetch_gsr_clip.py --seq SNGS-021 --start 1 --count 30 \
      --out ../vision/sn-gamestate/data/clips/gsr_sample.mp4 --fps 25
"""
import argparse
import io
import os

import cv2
import numpy as np
from remotezip import RemoteZip

VALID_URL = "https://huggingface.co/datasets/SoccerNet/SN-GSR-2025/resolve/main/valid.zip"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seq", default="SNGS-021", help="sequence id, e.g. SNGS-021")
    ap.add_argument("--start", type=int, default=1, help="first frame number (1-based)")
    ap.add_argument("--count", type=int, default=30, help="how many frames to pull")
    ap.add_argument("--out", required=True)
    ap.add_argument("--fps", type=float, default=25.0)
    ap.add_argument("--url", default=VALID_URL)
    args = ap.parse_args()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)

    with RemoteZip(args.url) as z:
        writer = None
        written = 0
        for i in range(args.start, args.start + args.count):
            name = f"{args.seq}/img1/{i:06d}.jpg"
            try:
                raw = z.read(name)
            except KeyError:
                print(f"  (missing {name}, stopping)")
                break
            arr = np.frombuffer(raw, dtype=np.uint8)
            img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if img is None:
                print(f"  (failed to decode {name}, skipping)")
                continue
            if writer is None:
                h, w = img.shape[:2]
                writer = cv2.VideoWriter(
                    args.out, cv2.VideoWriter_fourcc(*"mp4v"), args.fps, (w, h)
                )
                print(f"resolution {w}x{h} @ {args.fps}fps")
            writer.write(img)
            written += 1
        if writer is not None:
            writer.release()
    print(f"wrote {written} frames -> {args.out}")


if __name__ == "__main__":
    main()
