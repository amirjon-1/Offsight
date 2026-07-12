"""Shared top-down pitch drawing + defensive-line coverage diagnostics.

Used by plot_demo_cases.py to sanity-check demo cases before Layer 2.
Pitch: center origin, X in [-52.5, 52.5] (length), Y in [-34, 34] (width).
"""
import matplotlib.pyplot as plt

X_HALF, Y_HALF = 52.5, 34.0
TEAM_COLOR = {"left": "#1f77b4", "right": "#d62728"}


def draw_pitch(ax):
    ax.set_xlim(-X_HALF - 4, X_HALF + 4)
    ax.set_ylim(-Y_HALF - 4, Y_HALF + 4)
    ax.set_aspect("equal")
    ax.set_facecolor("#2e7d32")
    line = dict(color="white", lw=1.2)
    ax.plot([-X_HALF, X_HALF, X_HALF, -X_HALF, -X_HALF],
            [-Y_HALF, -Y_HALF, Y_HALF, Y_HALF, -Y_HALF], **line)
    ax.plot([0, 0], [-Y_HALF, Y_HALF], **line)
    circ = plt.Circle((0, 0), 9.15, fill=False, color="white", lw=1.2)
    ax.add_patch(circ)
    for sx in (-1, 1):  # penalty + goal areas both ends
        ax.plot([sx * X_HALF, sx * (X_HALF - 16.5), sx * (X_HALF - 16.5), sx * X_HALF],
                [-20.15, -20.15, 20.15, 20.15], **line)
        ax.plot([sx * X_HALF, sx * (X_HALF - 5.5), sx * (X_HALF - 5.5), sx * X_HALF],
                [-9.16, -9.16, 9.16, 9.16], **line)


def plot_frame(ax, frame, title):
    draw_pitch(ax)
    for p in frame["players"]:
        color = TEAM_COLOR.get(p["team"], "#888888")
        is_gk = p["role"] == "goalkeeper"
        ax.scatter(p["x"], p["y"], c=color, s=140 if is_gk else 90,
                   marker="s" if is_gk else "o",
                   edgecolors="yellow" if is_gk else "white",
                   linewidths=1.8 if is_gk else 0.8, zorder=3)
        ax.annotate(str(p["id"]), (p["x"], p["y"]), color="white", fontsize=6,
                    ha="center", va="center", zorder=4)
    if frame.get("ball"):
        ax.scatter(frame["ball"]["x"], frame["ball"]["y"], c="black", s=60,
                   marker="o", edgecolors="white", linewidths=1.2, zorder=5)
    ax.set_title(title, fontsize=9)


def team_line(frame, team):
    """Coverage metrics if `team` were the defending side (own goal = GK side)."""
    ps = [p for p in frame["players"] if p["team"] == team]
    if not ps:
        return None
    gks = [p for p in ps if p["role"] == "goalkeeper"]
    gk_x = sum(g["x"] for g in gks) / len(gks) if gks else None
    if gk_x is None:
        return {"n": len(ps), "gk_x": None, "second_last_x": None,
                "xs": sorted(round(p["x"], 1) for p in ps)}
    sign = 1 if gk_x >= 0 else -1  # own goal direction
    depth_sorted = sorted(ps, key=lambda p: p["x"] * sign, reverse=True)
    second_last = depth_sorted[1] if len(depth_sorted) > 1 else depth_sorted[0]
    return {"n": len(ps), "gk_x": round(gk_x, 1),
            "second_last_x": round(second_last["x"], 1), "own_goal_sign": sign,
            "n_outfield": len([p for p in ps if p["role"] != "goalkeeper"]),
            "xs": sorted(round(p["x"], 1) for p in ps)}


def diagnose(frame):
    """Print per-team coverage; return a usability flag for offside geometry."""
    ball = frame.get("ball")
    print(f"  ball_x={round(ball['x'],1) if ball else 'NONE'}")
    ok_side = False
    for team in ("left", "right"):
        tl = team_line(frame, team)
        if tl is None:
            print(f"  team {team}: (none visible)")
            continue
        gk = tl["gk_x"]
        print(f"  team {team}: n={tl['n']} gk_x={gk} "
              f"second_last_x={tl.get('second_last_x')} xs={tl['xs']}")
        # A defending line is usable if GK visible and >=3 outfielders present.
        if gk is not None and tl.get("n_outfield", 0) >= 3:
            ok_side = True
    return ok_side
