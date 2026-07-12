import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { listCases, getCase, analyzeCase, ingestVideo, getIngestStatus } from "./api.js";
import CaseSelector from "./components/CaseSelector.jsx";
import Pitch from "./components/Pitch.jsx";
import VerdictPanel from "./components/VerdictPanel.jsx";
import Landing from "./components/Landing.jsx";

// Code-split: the three.js 3D pitch only loads when the user picks the 3D view.
const Pitch3D = lazy(() => import("./components/Pitch3D.jsx"));

// The tracking data only labels teams by side ("left"/"right"); on the pitch
// left renders blue and right renders red, so we name them that way to users.
const TEAM_COLOR = { left: "Blue", right: "Red" };

// Attacking/defending side at the moment of the call, mirroring the backend's
// goalkeeper-based inference: the deepest visible keeper marks the defended
// goal, so the other team is attacking. Falls back to the team nearest the ball
// when no keeper is tracked (e.g. a midfield foul).
function inferTeams(frame) {
  const gks = (frame?.players || []).filter((p) => p.role === "goalkeeper");
  if (gks.length) {
    const deepest = gks.reduce((a, b) => (Math.abs(b.x) > Math.abs(a.x) ? b : a));
    const def = deepest.team;
    return { attackingTeam: def === "left" ? "right" : "left", defendingTeam: def };
  }
  const ball = frame?.ball;
  if (ball && frame?.players?.length) {
    const d = (p) => (p.x - ball.x) ** 2 + (p.y - ball.y) ** 2;
    const n = frame.players.reduce((a, b) => (d(b) < d(a) ? b : a));
    return { attackingTeam: n.team, defendingTeam: n.team === "left" ? "right" : "left" };
  }
  return { attackingTeam: "left", defendingTeam: "right" };
}

// Plain-language, colour-named summary of who the call concerns, plus how many
// players the CV engine actually tracked in the frame (context for why the ball
// can sit far from every rendered player — the real carrier may be untracked).
function describeCall(caseData, frame) {
  if (!caseData || !frame) return null;
  const { attackingTeam, defendingTeam } = inferTeams(frame);
  const att = TEAM_COLOR[attackingTeam], def = TEAM_COLOR[defendingTeam];
  const tracked = frame.players?.length ?? 0;
  let text;
  switch (caseData.action_class) {
    case "Offside":
      text = `${att} attacking — an offside call would go against ${att}, in ${def}'s favour`;
      break;
    case "Foul":
      text = `Foul contest near the ball between ${att} and ${def} — the free kick goes to the team fouled`;
      break;
    case "Clearance":
      text = `${def} defending their goal, clearing ${att}'s attack`;
      break;
    default:
      text = `${att} attacking, ${def} defending`;
  }
  return { attackingTeam, defendingTeam, att, def, text, tracked };
}

// Lightweight hash router: #/ -> landing page, #/analyze -> the analyzer.
// Avoids pulling in a routing dependency for a two-view app.
export default function App() {
  const [route, setRoute] = useState(
    () => (typeof window !== "undefined" ? window.location.hash : "") || "#/"
  );
  useEffect(() => {
    const onHash = () => setRoute(window.location.hash || "#/");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route.startsWith("#/analyze") ? <Analyzer /> : <Landing />;
}

function Analyzer() {
  const [cases, setCases] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [caseData, setCaseData] = useState(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [analysis, setAnalysis] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState(null);
  const [uploadAction, setUploadAction] = useState("Offside");
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState(null);
  const [view3d, setView3d] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    listCases()
      .then((d) => {
        setCases(d.cases);
        if (d.cases[0]) selectCase(d.cases[0].id);
      })
      .catch((e) => setError(e.message));
  }, []);

  const actionIdx = useMemo(() => {
    if (!caseData) return 0;
    const i = caseData.frames.findIndex((f) => f.frame === caseData.action_frame);
    return i < 0 ? Math.floor(caseData.frames.length / 2) : i;
  }, [caseData]);

  async function selectCase(id) {
    setSelectedId(id);
    setCaseData(null);
    setAnalysis(null);
    setError(null);
    try {
      const data = await getCase(id);
      setCaseData(data);
      const i = data.frames.findIndex((f) => f.frame === data.action_frame);
      setFrameIdx(i < 0 ? 0 : i);
    } catch (e) {
      setError(e.message);
    }
  }

  async function runAnalyze() {
    if (!selectedId) return;
    setAnalyzing(true);
    setError(null);
    try {
      const result = await analyzeCase(selectedId);
      setAnalysis(result);
      setFrameIdx(actionIdx); // snap to the moment of the call
    } catch (e) {
      setError(e.message);
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleUpload(e) {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = ""; // allow re-selecting same file
    if (!file) return;
    setUploading(true);
    setError(null);
    setAnalysis(null);
    setUploadMsg("Uploading clip…");
    try {
      const { jobId, caseId } = await ingestVideo(file, uploadAction);
      setUploadMsg("Analyzing video with the CV engine — this can take a few minutes…");
      // Poll until the CV pipeline finishes producing the estimated case.
      const status = await new Promise((resolve, reject) => {
        const timer = setInterval(async () => {
          try {
            const s = await getIngestStatus(jobId);
            const secs = Math.round((s.elapsedMs || 0) / 1000);
            setUploadMsg(`Analyzing video with the CV engine — ${secs}s elapsed…`);
            if (s.status === "done") { clearInterval(timer); resolve(s); }
            else if (s.status === "error") { clearInterval(timer); reject(new Error(s.error || "CV pipeline failed")); }
          } catch (err) { clearInterval(timer); reject(err); }
        }, 5000);
      });
      const label = uploadAction;
      setCases((prev) => [
        { id: caseId, action_class: label, difficulty: "estimated",
          description: "Uploaded clip — coordinates estimated from video." },
        ...prev.filter((c) => c.id !== caseId),
      ]);
      setUploadMsg(null);
      await selectCase(status.caseId || caseId);
    } catch (err) {
      setError(err.message);
      setUploadMsg(null);
    } finally {
      setUploading(false);
    }
  }

  const frame = caseData?.frames[frameIdx];
  // The CV/GT ball is missing on many frames (~11-27%), which makes it flicker
  // in and out while scrubbing. Fill the gaps: linearly interpolate between the
  // nearest known positions (hold at the ends) so the ball moves smoothly. Gap-
  // filled positions are flagged `estimated` so the pitch can render them dimmed.
  const ballTrack = useMemo(() => {
    const frames = caseData?.frames;
    if (!frames) return null;
    const n = frames.length;
    const known = frames.map((f) => (f.ball ? { x: f.ball.x, y: f.ball.y } : null));
    const out = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      if (known[i]) { out[i] = { ...known[i], estimated: false }; continue; }
      let p = i - 1; while (p >= 0 && !known[p]) p--;
      let q = i + 1; while (q < n && !known[q]) q++;
      const pv = p >= 0 ? known[p] : null;
      const qv = q < n ? known[q] : null;
      if (pv && qv) {
        const t = (i - p) / (q - p);
        out[i] = { x: pv.x + (qv.x - pv.x) * t, y: pv.y + (qv.y - pv.y) * t, estimated: true };
      } else if (pv || qv) {
        out[i] = { ...(pv || qv), estimated: true };
      }
    }
    return out;
  }, [caseData]);
  const ball = ballTrack?.[frameIdx];
  const prevFrame = frameIdx > 0 ? caseData?.frames[frameIdx - 1] : undefined;
  const atAction = frameIdx === actionIdx;
  const isOffside = caseData?.action_class === "Offside";
  const overlay = analysis && atAction && isOffside ? analysis.facts.offside : null;
  // Play the foul poses in the 3D view only around the labelled incident.
  const foulActive =
    caseData?.action_class === "Foul" && Math.abs(frameIdx - actionIdx) <= 6;
  // Per-case call summary, computed at the moment of the call so it stays stable
  // while scrubbing.
  const call = useMemo(
    () => describeCall(caseData, caseData?.frames[actionIdx]),
    [caseData, actionIdx]
  );

  return (
    <div className="app">
      <header className="app-header">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true">◎</span>
          <h1>OffSight</h1>
        </a>
        <span className="tagline">Explainable AI football referee</span>
        <a className="app-home-link" href="#/">← Home</a>
      </header>

      <div className="toolbar">
        <span className="toolbar-label">Match situations</span>
        <CaseSelector
          cases={cases}
          selectedId={selectedId}
          onSelect={selectCase}
          disabled={analyzing || uploading}
        />

        <div className="upload">
          <span className="toolbar-label">Or analyze your own clip</span>
          <div className="upload-row">
            <select
              className="upload-select"
              value={uploadAction}
              onChange={(e) => setUploadAction(e.target.value)}
              disabled={uploading}
              title="What kind of call are you checking for?"
            >
              <option value="Offside">Offside</option>
              <option value="Foul">Foul</option>
              <option value="Clearance">Clearance</option>
            </select>
            <input
              ref={fileRef}
              id="clip-input"
              type="file"
              accept="video/*"
              onChange={handleUpload}
              disabled={uploading}
              hidden
            />
            <label htmlFor="clip-input" className={"upload-btn" + (uploading ? " disabled" : "")}>
              {uploading ? "Processing…" : "Upload clip"}
            </label>
          </div>
          {uploadMsg && <p className="upload-msg">{uploadMsg}</p>}
        </div>
      </div>

      <div className="main">
        <section className="stage">
          {caseData?.estimated && (
            <div className="estimated-banner">
              ◎ Positions estimated from video by the SoccerNet GSR computer-vision
              engine — coordinates and the moment of the call are approximate.
            </div>
          )}
          {caseData && (
            <div className="view-toggle" role="tablist" aria-label="Pitch view">
              <button className={!view3d ? "active" : ""} onClick={() => setView3d(false)}>2D</button>
              <button className={view3d ? "active" : ""} onClick={() => setView3d(true)}>3D</button>
            </div>
          )}
          {call && (
            <div className="call-summary">
              <span className={"call-team call-team-" + call.attackingTeam}>{call.att}</span>
              <span className="call-text">{call.text}</span>
              <span className="call-coverage" title="Players the CV engine tracked at the moment of the call. Untracked players (incl. whoever is on the ball) are not shown.">
                {call.tracked} players tracked
              </span>
            </div>
          )}
          {view3d ? (
            <Suspense fallback={<div className="pitch3d pitch3d-loading" />}>
              <Pitch3D frame={frame} offside={overlay} ball={ball}
                prevFrame={prevFrame} foulActive={foulActive} />
            </Suspense>
          ) : (
            <Pitch frame={frame} offside={overlay} ball={ball} />
          )}
          {caseData && (
            <div className="legend">
              <span><i className="dot left" /> Blue (left){analysis && analysis.facts.attackingTeam === "left" ? " · attacking" : ""}</span>
              <span><i className="dot right" /> Red (right){analysis && analysis.facts.attackingTeam === "right" ? " · attacking" : ""}</span>
              <span><i className="dot gk" /> goalkeeper</span>
              <span><i className="dot ball" /> ball</span>
              {overlay && <span><i className="dot line" /> offside line</span>}
            </div>
          )}
          {caseData && (
            <div className="controls">
              <input
                type="range"
                min={0}
                max={caseData.frames.length - 1}
                value={frameIdx}
                onChange={(e) => setFrameIdx(Number(e.target.value))}
              />
              <div className="frame-meta">
                <span>
                  frame {frame?.frame} / {caseData.frames.length} ·{" "}
                  t={frame?.timestamp}s
                </span>
                <div className="ctrl-btns">
                  <button onClick={() => setFrameIdx(actionIdx)}>
                    jump to call
                  </button>
                  <button
                    className="analyze"
                    onClick={runAnalyze}
                    disabled={analyzing}
                  >
                    {analyzing ? "Analyzing…" : "Analyze"}
                  </button>
                </div>
              </div>
              {analysis && isOffside && !atAction && (
                <p className="hint">
                  Offside overlay shows at the moment of the call — press “jump to
                  call”.
                </p>
              )}
            </div>
          )}

          {analysis && (
            <div className="facts-bar">
              <span><b>attack</b> {analysis.facts.attackingTeam}</span>
              <span><b>defenders</b> {analysis.facts.offside.defenderCount}</span>
              {isOffside && analysis.facts.offside.attackersBeyond[0] && (
                <span><b>margin</b> +{analysis.facts.offside.attackersBeyond[0].beyondBy.toFixed(2)} m</span>
              )}
              <span><b>close pairs</b> {analysis.facts.proximity.length}</span>
              <span><b>ball</b> {analysis.facts.ball ? "tracked" : "n/a"}</span>
            </div>
          )}
        </section>

        <aside className="side">
          <VerdictPanel analysis={analysis} loading={analyzing} error={error} />
        </aside>
      </div>
    </div>
  );
}
