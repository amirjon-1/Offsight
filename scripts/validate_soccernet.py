"""
OffSight — SoccerNet data-pull validation script.

Goal: confirm we can extract per-frame player/ball (x, y) pitch coordinates and
event timestamps from SoccerNet BEFORE building any pipeline code.

Key finding driving this script: the plain SoccerNet "tracking" task only gives
pixel-space bounding boxes (MOT20 gt.txt). The dataset that actually provides
2D PITCH coordinates in metres is Game State Reconstruction (GSR). Its split
zips are 9-11 GB each (they bundle 1080p frames we don't need), so we use HTTP
range requests to pull ONLY the small Labels-GameState.json files.

Run:  python validate_soccernet.py
"""
import json
import os
from collections import Counter

from remotezip import RemoteZip

SPLIT = os.environ.get("GSR_SPLIT", "test")
URL = f"https://huggingface.co/datasets/SoccerNet/SN-GSR-2025/resolve/main/{SPLIT}.zip"
SAMPLE_DIR = os.path.join(os.path.dirname(__file__), "sample_data")
N_DEEP_DIVE = 3  # how many clip label files to save locally for reference


def load_labels(zf, clip_dir):
    return json.loads(zf.read(f"{clip_dir}/Labels-GameState.json"))


def extract_frame(labels, image_id):
    """Map raw GSR labels -> OffSight schema for a single frame."""
    fps = labels["info"]["frame_rate"]
    frame_idx = int(str(image_id)[-6:])  # last 6 digits = frame number
    players, ball = [], None
    for ann in labels["annotations"]:
        if ann["image_id"] != image_id:
            continue
        role = ann.get("attributes", {}).get("role")
        pitch = ann.get("bbox_pitch")
        if not pitch:  # some detections lack a pitch projection
            continue
        x, y = pitch["x_bottom_middle"], pitch["y_bottom_middle"]
        if role == "ball":
            ball = {"x": x, "y": y}
        elif role in ("player", "goalkeeper"):
            players.append({
                "id": ann["track_id"], "team": ann["attributes"].get("team"),
                "role": role, "x": x, "y": y,
            })
    return {"frame": frame_idx, "timestamp": round(frame_idx / fps, 3),
            "players": players, "ball": ball}


def main():
    os.makedirs(SAMPLE_DIR, exist_ok=True)
    print(f"Opening remote zip (range requests): {URL}\n")
    with RemoteZip(URL) as zf:
        names = zf.namelist()
        clips = sorted(n.split("/")[0] for n in names if n.endswith("Labels-GameState.json"))
        print(f"SPLIT '{SPLIT}': {len(clips)} clips, {len(names)} total zip entries\n")

        # --- Scan info of every clip (cheap: label JSONs only) ---
        action_classes, all_roles, all_cats = Counter(), set(), set()
        print("Scanning per-clip metadata (action_class, fps, frames)...")
        for i, clip in enumerate(clips):
            labels = load_labels(zf, clip)
            info = labels["info"]
            action_classes[info.get("action_class")] += 1
            for c in labels["categories"]:
                all_cats.add(c["name"])
            for a in labels["annotations"][:200]:
                r = a.get("attributes", {}).get("role")
                if r:
                    all_roles.add(r)
            if i < N_DEEP_DIVE:
                out = os.path.join(SAMPLE_DIR, f"{clip}-Labels-GameState.json")
                with open(out, "w") as f:
                    json.dump(labels, f)
                print(f"  saved sample: {out}")

        print("\n=== ACTION CLASS DISTRIBUTION (one labelled action per clip) ===")
        for cls, n in action_classes.most_common():
            print(f"  {n:3d}  {cls}")
        print(f"\nCATEGORIES present: {sorted(all_cats)}")
        print(f"ROLES present:      {sorted(all_roles)}")

        # --- Deep dive on first clip ---
        clip = clips[0]
        labels = load_labels(zf, clip)
        info = labels["info"]
        print(f"\n=== DEEP DIVE: {clip} ===")
        print(f"  game_id={info['game_id']}  fps={info['frame_rate']}  "
              f"frames={info['seq_length']}  tracklets={info['num_tracklets']}")
        print(f"  action_class={info['action_class']}  action_position(ms)={info['action_position']}")
        print(f"  clip_start(ms)={info['clip_start']}  clip_stop(ms)={info['clip_stop']}")
        print(f"  images={len(labels['images'])}  annotations={len(labels['annotations'])}")

        # coordinate ranges (sanity-check pitch dimensions)
        xs, ys = [], []
        for a in labels["annotations"]:
            p = a.get("bbox_pitch")
            if p:
                xs.append(p["x_bottom_middle"])
                ys.append(p["y_bottom_middle"])
        print(f"  pitch X range: {min(xs):.1f} .. {max(xs):.1f} m")
        print(f"  pitch Y range: {min(ys):.1f} .. {max(ys):.1f} m")

        # extract a representative frame into the OffSight schema
        mid_image_id = labels["images"][len(labels["images"]) // 2]["image_id"]
        frame = extract_frame(labels, mid_image_id)
        print(f"\n=== EXTRACTED FRAME (OffSight schema) image_id={mid_image_id} ===")
        print(f"  frame={frame['frame']}  timestamp={frame['timestamp']}s  "
              f"players={len(frame['players'])}  ball={'yes' if frame['ball'] else 'NONE'}")
        print(json.dumps({"frame": frame["frame"], "timestamp": frame["timestamp"],
                          "players": frame["players"][:3], "ball": frame["ball"]}, indent=2))


if __name__ == "__main__":
    main()
