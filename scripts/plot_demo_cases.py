"""
Sanity-check demo cases before Layer 2.

1) Plots the action frame of each saved demo case (backend/data/demo-cases).
2) Pulls EVERY 'Offside' clip from the GSR test split and evaluates whether the
   second-last defender / defensive line is in frame, so we can pick the
   best-covered offside clips.

Outputs PNGs to scripts/plots/ and prints coverage diagnostics.
Run:  python plot_demo_cases.py
"""
import glob
import json
import os

import matplotlib.pyplot as plt
from remotezip import RemoteZip

import pitch_viz
from build_demo_cases import parse_clip, OUT_DIR, URL

PLOT_DIR = os.path.join(os.path.dirname(__file__), "plots")


def frame_at(case, idx):
    for f in case["frames"]:
        if f["frame"] == idx:
            return f
    return min(case["frames"], key=lambda f: abs(f["frame"] - idx))


def save_action_plot(case, subdir=""):
    out = os.path.join(PLOT_DIR, subdir)
    os.makedirs(out, exist_ok=True)
    fr = frame_at(case, case["action_frame"])
    fig, ax = plt.subplots(figsize=(9, 6))
    title = (f"{case['id']} — {case['action_class']} @ frame "
             f"{case['action_frame']} (t={case['action_timestamp']}s)")
    pitch_viz.plot_frame(ax, fr, title)
    fig.tight_layout()
    path = os.path.join(out, f"{case['id']}.png")
    fig.savefig(path, dpi=110)
    plt.close(fig)
    return fr, path


def main():
    os.makedirs(PLOT_DIR, exist_ok=True)

    print("=== SAVED DEMO CASES (action frame) ===")
    for fn in sorted(glob.glob(os.path.join(OUT_DIR, "SNGS-*.json"))):
        case = json.load(open(fn))
        fr, path = save_action_plot(case)
        print(f"\n{case['id']} [{case['action_class']}/{case['difficulty']}]"
              f"  players={len(fr['players'])}  -> {path}")
        usable = pitch_viz.diagnose(fr)
        if case["action_class"] == "Offside":
            print(f"  OFFSIDE COVERAGE USABLE: {usable}")

    print("\n=== ALL OFFSIDE CANDIDATES IN TEST SPLIT ===")
    with RemoteZip(URL) as zf:
        clips = sorted(n.split("/")[0] for n in zf.namelist()
                       if n.endswith("Labels-GameState.json"))
        offside = []
        for clip in clips:
            info = json.loads(zf.read(f"{clip}/Labels-GameState.json"))["info"]
            if info["action_class"] == "Offside":
                offside.append(clip)
        print(f"Offside clips: {offside}\n")
        for clip in offside:
            labels = json.loads(zf.read(f"{clip}/Labels-GameState.json"))
            case = parse_clip(labels)
            fr, path = save_action_plot(case, subdir="offside_candidates")
            print(f"{case['id']}  action_frame={case['action_frame']}"
                  f"  players={len(fr['players'])}  -> {path}")
            usable = pitch_viz.diagnose(fr)
            print(f"  COVERAGE USABLE: {usable}\n")


if __name__ == "__main__":
    main()
