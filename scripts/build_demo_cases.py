"""
OffSight — Layer 1 data pipeline (offline data-prep).

Pulls SoccerNet GSR label JSONs via HTTP range requests (no image download),
parses them into OffSight's clean internal schema, normalizes coordinates onto a
center-origin 105x68 m pitch (rejecting calibration outliers), derives the
"moment of the call" frame from the clip's labelled action, and writes a static
demo-case JSON per clip that the backend can serve directly.

Run:  python build_demo_cases.py
Env:  GSR_SPLIT (default "test")
"""
import json
import os
from collections import defaultdict

from remotezip import RemoteZip

SPLIT = os.environ.get("GSR_SPLIT", "test")
URL = f"https://huggingface.co/datasets/SoccerNet/SN-GSR-2025/resolve/main/{SPLIT}.zip"

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "offsight", "backend", "data", "demo-cases")

# Standard football pitch, center origin (matches GSR's native frame empirically).
PITCH_LENGTH = 105.0
PITCH_WIDTH = 68.0
X_HALF = PITCH_LENGTH / 2.0
Y_HALF = PITCH_WIDTH / 2.0
OUTLIER_MARGIN = 3.0  # metres of slack before a detection is treated as noise

# Which clips become demo cases: (action_class, how_many, difficulty label).
SELECTION = [("Foul", 1, "foul"), ("Offside", 2, "borderline"),
             ("Clearance", 1, "clear")]


def in_bounds(x, y):
    return abs(x) <= X_HALF + OUTLIER_MARGIN and abs(y) <= Y_HALF + OUTLIER_MARGIN


def clamp(v, half):
    return max(-half, min(half, v))


def parse_clip(labels):
    """Convert one Labels-GameState.json into OffSight's clean schema."""
    info = labels["info"]
    fps = int(info["frame_rate"])
    id_to_frame = {im["image_id"]: int(im["file_name"].split(".")[0])
                   for im in labels["images"]}
    by_frame = defaultdict(lambda: {"players": [], "ball": None})

    for ann in labels["annotations"]:
        pitch = ann.get("bbox_pitch")
        if not pitch:
            continue
        x, y = pitch["x_bottom_middle"], pitch["y_bottom_middle"]
        if not in_bounds(x, y):  # reject calibration outliers
            continue
        x, y = round(clamp(x, X_HALF), 3), round(clamp(y, Y_HALF), 3)
        frame = id_to_frame.get(ann["image_id"])
        if frame is None:
            continue
        role = ann.get("attributes", {}).get("role")
        slot = by_frame[frame]
        if role == "ball":
            if slot["ball"] is None:
                slot["ball"] = {"x": x, "y": y}
        elif role in ("player", "goalkeeper"):
            slot["players"].append({
                "id": ann["track_id"],
                "team": ann["attributes"].get("team"),
                "role": role, "x": x, "y": y,
            })

    frames = []
    for f in sorted(by_frame):
        s = by_frame[f]
        frames.append({"frame": f, "timestamp": round(f / fps, 3),
                       "players": sorted(s["players"], key=lambda p: p["id"]),
                       "ball": s["ball"]})

    action_pos = int(info["action_position"])
    clip_start = int(info["clip_start"])
    action_frame = round((action_pos - clip_start) / 1000.0 * fps)
    action_frame = max(1, min(len(frames), action_frame))
    return {
        "id": info["name"],
        "action_class": info["action_class"],
        "source": {"dataset": "SoccerNet-GSR", "split": SPLIT, "clip": info["name"],
                   "game_id": info["game_id"], "version": info["version"]},
        "pitch": {"length": PITCH_LENGTH, "width": PITCH_WIDTH, "origin": "center"},
        "fps": fps,
        "num_frames": len(frames),
        "action_frame": action_frame,
        "action_timestamp": round(action_frame / fps, 3),
        "frames": frames,
    }


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    print(f"Opening {URL} (range requests)...")
    with RemoteZip(URL) as zf:
        clips = sorted(n.split("/")[0] for n in zf.namelist()
                       if n.endswith("Labels-GameState.json"))
        # bucket clips by action_class (cheap: read label JSONs)
        buckets = defaultdict(list)
        for clip in clips:
            info = json.loads(zf.read(f"{clip}/Labels-GameState.json"))["info"]
            buckets[info["action_class"]].append(clip)

        index = []
        for action_class, count, difficulty in SELECTION:
            for clip in buckets.get(action_class, [])[:count]:
                labels = json.loads(zf.read(f"{clip}/Labels-GameState.json"))
                case = parse_clip(labels)
                case["difficulty"] = difficulty
                case["description"] = (
                    f"SoccerNet GSR clip {clip} — labelled '{action_class}'. "
                    f"{case['num_frames']} frames @ {case['fps']}fps; "
                    f"call at frame {case['action_frame']} "
                    f"(t={case['action_timestamp']}s).")
                with open(os.path.join(OUT_DIR, f"{case['id']}.json"), "w") as f:
                    json.dump(case, f)
                index.append({"id": case["id"], "action_class": action_class,
                              "difficulty": difficulty,
                              "num_frames": case["num_frames"],
                              "action_frame": case["action_frame"],
                              "description": case["description"]})
                print(f"  wrote {case['id']}.json  ({action_class}, "
                      f"{case['num_frames']} frames)")

    with open(os.path.join(OUT_DIR, "index.json"), "w") as f:
        json.dump({"cases": index}, f, indent=2)
    print(f"\nWrote {len(index)} demo cases + index.json to {OUT_DIR}")


if __name__ == "__main__":
    main()
