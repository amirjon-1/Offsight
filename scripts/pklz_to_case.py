"""
OffSight — TrackLab tracker-state -> OffSight case JSON converter.

Reads a SoccerNet GSR (sn-gamestate/TrackLab) `.pklz` tracker state produced by
running the GSR pipeline on an uploaded clip, and writes an OffSight demo-case
JSON with the exact schema the backend agents consume (see build_demo_cases.py):
center-origin 105x68 m pitch, per-frame players (team/role/x/y) + ball.

Unlike build_demo_cases.py there is no ground-truth action label, so the caller
supplies --action-class and (optionally) --action-frame; otherwise the action
frame defaults to the middle of the clip.

Run (inside the sn-gamestate venv, which has pandas):
  python pklz_to_case.py --pklz <state.pklz> --out <case.json> \
      --id UPLOAD-1 --action-class Offside --fps 25 [--action-frame N]
"""
import argparse
import json
import zipfile

import pandas as pd

PITCH_LENGTH = 105.0
PITCH_WIDTH = 68.0
X_HALF = PITCH_LENGTH / 2.0
Y_HALF = PITCH_WIDTH / 2.0
OUTLIER_MARGIN = 3.0  # metres of slack before a detection is treated as noise


def in_bounds(x, y):
    return abs(x) <= X_HALF + OUTLIER_MARGIN and abs(y) <= Y_HALF + OUTLIER_MARGIN


def clamp(v, half):
    return max(-half, min(half, v))


def load_state(pklz_path):
    """Return (detections_df, image_metadatas_df) from a TrackLab .pklz."""
    with zipfile.ZipFile(pklz_path, "r") as zf:
        names = zf.namelist()
        det_files = [n for n in names if n.endswith(".pkl") and not n.endswith("_image.pkl")]
        if not det_files:
            raise SystemExit(f"No detections .pkl found in {pklz_path} (contents: {names})")
        det_name = det_files[0]
        with zf.open(det_name, "r") as fp:
            detections = pd.read_pickle(fp)
        img_name = det_name.replace(".pkl", "_image.pkl")
        images = None
        if img_name in names:
            with zf.open(img_name, "r") as fp:
                images = pd.read_pickle(fp)
    return detections, images


def frame_lookup(images):
    """image_id -> frame number. Falls back to identity when unavailable."""
    if images is None or "frame" not in images.columns:
        return None
    return images["frame"].to_dict()


def build_frames(detections, images):
    by_frame = {}
    id_to_frame = frame_lookup(images)

    for _, det in detections.iterrows():
        pitch = det.get("bbox_pitch")
        if not isinstance(pitch, dict):
            continue
        x, y = pitch.get("x_bottom_middle"), pitch.get("y_bottom_middle")
        if x is None or y is None or not in_bounds(x, y):
            continue
        x, y = round(clamp(x, X_HALF), 3), round(clamp(y, Y_HALF), 3)

        image_id = det.get("image_id")
        frame = int(id_to_frame.get(image_id, image_id)) if id_to_frame else int(image_id)

        role = det.get("role")
        slot = by_frame.setdefault(frame, {"players": [], "ball": None})
        if role == "ball":
            if slot["ball"] is None:
                slot["ball"] = {"x": x, "y": y}
        elif role in ("player", "goalkeeper"):
            team = det.get("team")
            slot["players"].append({
                "id": int(det.get("track_id")),
                "team": team if team in ("left", "right") else None,
                "role": role, "x": x, "y": y,
            })

    frames = []
    for f in sorted(by_frame):
        s = by_frame[f]
        frames.append({"frame": f, "players": sorted(s["players"], key=lambda p: p["id"]),
                       "ball": s["ball"]})
    fill_ball(frames)
    return frames


def fill_ball(frames):
    """Make the ball optional: YOLO frequently misses the small ball object, so
    linearly interpolate its position across frames where it is absent (and
    nearest-fill at the ends). Frames without a ball on either side stay None.
    Filled positions are tagged estimated=True so downstream reasoning can tell
    them apart from directly-detected ones. Mutates `frames` in place."""
    seen = [i for i, fr in enumerate(frames) if fr.get("ball")]
    if not seen:
        return
    for idx, fr in enumerate(frames):
        if fr.get("ball"):
            continue
        prev = max((i for i in seen if i < idx), default=None)
        nxt = min((i for i in seen if i > idx), default=None)
        if prev is not None and nxt is not None:
            b0, b1 = frames[prev]["ball"], frames[nxt]["ball"]
            t = (idx - prev) / (nxt - prev)
            fr["ball"] = {"x": round(b0["x"] + (b1["x"] - b0["x"]) * t, 3),
                          "y": round(b0["y"] + (b1["y"] - b0["y"]) * t, 3),
                          "estimated": True}
        else:
            src = frames[prev if prev is not None else nxt]["ball"]
            fr["ball"] = {"x": src["x"], "y": src["y"], "estimated": True}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pklz", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--id", default="UPLOAD-1")
    ap.add_argument("--action-class", default="Offside")
    ap.add_argument("--difficulty", default="borderline")
    ap.add_argument("--fps", type=float, default=25.0)
    ap.add_argument("--action-frame", type=int, default=None)
    args = ap.parse_args()

    detections, images = load_state(args.pklz)
    frames = build_frames(detections, images)
    if not frames:
        raise SystemExit("No usable frames (no in-bounds pitch detections). "
                         "Calibration may have failed on this clip.")

    fps = args.fps
    for fr in frames:
        fr["timestamp"] = round(fr["frame"] / fps, 3)

    frame_ids = [fr["frame"] for fr in frames]
    action_frame = args.action_frame if args.action_frame is not None else frame_ids[len(frame_ids) // 2]

    case = {
        "id": args.id,
        "action_class": args.action_class,
        "difficulty": args.difficulty,
        "source": {"dataset": "uploaded-video", "engine": "sn-gamestate/TrackLab GSR"},
        "pitch": {"length": PITCH_LENGTH, "width": PITCH_WIDTH, "origin": "center"},
        "estimated": True,
        "fps": fps,
        "num_frames": len(frames),
        "action_frame": action_frame,
        "action_timestamp": round(action_frame / fps, 3),
        "description": (f"Uploaded clip — action '{args.action_class}' estimated from video via "
                        f"SoccerNet GSR. {len(frames)} frames @ {fps}fps; call at frame {action_frame}."),
        "frames": frames,
    }

    with open(args.out, "w") as f:
        json.dump(case, f)
    print(f"wrote {args.out}: {len(frames)} frames, action_frame={action_frame}, "
          f"players@action={len(next((fr['players'] for fr in frames if fr['frame']==action_frame), []))}")


if __name__ == "__main__":
    main()
