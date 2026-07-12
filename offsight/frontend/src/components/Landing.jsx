// OffSight landing page — Cluely-inspired: a full-bleed gradient sky that melts
// into a warm sunset, a layered mountain silhouette, a large elegant serif
// headline, a glassy blue CTA, and a floating app-window mockup with a live 3D
// juggler. Navigation is hash-based (#/analyze) so no router is needed.
import { lazy, Suspense } from "react";

// The 3D scene pulls in three.js, so load it in its own chunk — the analyzer
// route and the first paint don't have to download it.
const Juggler3D = lazy(() => import("./Juggler3D.jsx"));

const DECISIONS = ["⚑ Offside", "🟨 Foul", "✋ Handball", "🥅 Penalty", "➡️ Advantage"];

const STEPS = [
  { n: 1, title: "Pick or upload a clip", body: "Choose a sample situation or drop in your own video." },
  { n: 2, title: "We map the pitch", body: "Vision models estimate every position at the moment of the call." },
  { n: 3, title: "Agents deliberate", body: "The reasoning pipeline applies the rulebook to the spatial facts." },
  { n: 4, title: "Get the verdict", body: "A clear, explainable decision — offside, foul, or play on." },
];

export default function Landing() {
  return (
    <div className="cl">
      <div className="cl-hero-wrap">
        <svg className="cl-mountains" viewBox="0 0 1440 320" preserveAspectRatio="none" aria-hidden="true">
          <polygon className="mtn-back" points="0,320 0,205 260,95 560,185 880,80 1180,190 1440,120 1440,320" />
          <polygon className="mtn-front" points="0,320 0,255 240,165 520,245 800,150 1100,255 1440,185 1440,320" />
        </svg>

        <header className="cl-nav">
          <a className="cl-logo" href="#/"><span className="cl-logo-mark" aria-hidden="true">◎</span> OffSight</a>
          <nav className="cl-links">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#/analyze">Analyzer</a>
          </nav>
        </header>

        <section className="cl-hero">
          <h1 className="cl-headline">The AI Referee<br />That Explains Every Call</h1>
          <p className="cl-sub">
            OffSight turns raw match footage into offside, foul and handball
            decisions — with the reasoning behind every verdict.
          </p>
          <a className="cl-cta" href="#/analyze">
            <span className="cl-cta-icon" aria-hidden="true">▶</span> Launch Analyzer
          </a>
        </section>

        <div className="cl-mockup">
          <div className="cl-window">
            <div className="cl-window-bar">
              <span className="cl-dot red" /><span className="cl-dot amber" /><span className="cl-dot green" />
              <span className="cl-window-title">OffSight · Borderline Offside</span>
            </div>
            <div className="cl-window-body">
              <div className="cl-mock-pitch">
                <Suspense fallback={<div className="cl-juggler cl-juggler-loading" />}>
                  <Juggler3D />
                </Suspense>
              </div>
              <div className="cl-verdict">
                <span className="cl-verdict-tag">Verdict</span>
                <p className="cl-verdict-call">Offside — by 0.3 m</p>
                <p className="cl-verdict-reason">
                  “Attacker was ahead of the second-last defender when the ball
                  was played. Consistency guard: <strong>passed</strong>.”
                </p>
                <div className="cl-chips">
                  <span>⚽ Offside line</span>
                  <span>🛡️ Guard OK</span>
                  <span>92% confidence</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <main className="cl-main">
        <section className="cl-showcase" id="features">
          <h2 className="cl-showcase-title">Every call, fully explained</h2>
          <p className="cl-showcase-sub">A VAR room in your browser — see exactly what the AI sees, and why it ruled the way it did.</p>

          <div className="cl-showcase-grid">
            {/* Card A — the vision engine reconstructs every player */}
            <article className="cl-show-card">
              <div className="cl-mock-panel" aria-hidden="true">
                <div className="cl-mock-head"><span>Tracked players (11)</span><span className="cl-mock-pill">⚽ ball tracked</span></div>
                <ul className="cl-mock-list">
                  <li><span className="cl-av a">9</span><div><b>#9 Striker</b><small>attacking · x 41.2 m</small></div><span className="cl-mock-tag warn">check</span></li>
                  <li><span className="cl-av d">4</span><div><b>#4 Defender</b><small>second-last man</small></div></li>
                  <li><span className="cl-av d">2</span><div><b>#2 Full-back</b><small>defending</small></div></li>
                  <li><span className="cl-av gk">GK</span><div><b>Goalkeeper</b><small>last man</small></div></li>
                </ul>
              </div>
              <p className="cl-show-cap"><strong>Sees every player.</strong> From a single clip, OffSight rebuilds all 22 players, the keeper and the ball on a top-down pitch.</p>
            </article>

            {/* Card B — facts checked against the Laws of the Game */}
            <article className="cl-show-card">
              <div className="cl-mock-panel" aria-hidden="true">
                <div className="cl-mock-tabs"><span className="on">Spatial facts</span><span>Law 11</span></div>
                <div className="cl-mock-code">
                  <p><span className="k">attacker</span> +0.31 m beyond 2nd-last defender</p>
                  <p><span className="k">ball played</span> t = 3.24 s</p>
                  <p><span className="k">guard</span> <span className="ok">consistent ✓</span></p>
                </div>
                <div className="cl-mock-ai"><span className="cl-mock-ai-tag">✦ Verdict</span> Offside — the attacker was ahead of play when the pass was made.</div>
              </div>
              <p className="cl-show-cap"><strong>Explains every ruling.</strong> Agents weigh the spatial facts against the rulebook — every verdict cites its evidence.</p>
            </article>

            {/* Card C — replay any moment */}
            <article className="cl-show-card">
              <div className="cl-mock-panel cl-mock-replay" aria-hidden="true">
                <div className="cl-mock-frame">
                  <span className="cl-mf-line" />
                  <i className="cl-mf-dot a" style={{ left: "28%", top: "44%" }} />
                  <i className="cl-mf-dot a" style={{ left: "40%", top: "62%" }} />
                  <i className="cl-mf-dot d" style={{ left: "58%", top: "38%" }} />
                  <i className="cl-mf-dot d" style={{ left: "66%", top: "70%" }} />
                  <i className="cl-mf-ball" style={{ left: "46%", top: "52%" }} />
                </div>
                <div className="cl-mock-scrub"><i /></div>
                <div className="cl-mock-keys"><span className="key">⟲ jump to call</span><span className="key">◀</span><span className="key">▶</span></div>
              </div>
              <p className="cl-show-cap"><strong>Replay the moment.</strong> Scrub to the exact frame of the call and drop the offside line right where it matters.</p>
            </article>
          </div>

          <p className="cl-compat-label">Covers every decision</p>
          <div className="cl-compat-row">
            {DECISIONS.map((d) => <span key={d}>{d}</span>)}
          </div>
        </section>

        <section className="cl-section" id="how">
          <h2 className="cl-section-title">How it works</h2>
          <div className="cl-steps">
            {STEPS.map((s) => (
              <div className="cl-step" key={s.n}>
                <span className="cl-step-num">{s.n}</span>
                <h4>{s.title}</h4>
                <p>{s.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="cl-final">
          <h2>See the call. See the reasoning.</h2>
          <a className="cl-cta cl-cta-dark" href="#/analyze">
            <span className="cl-cta-icon" aria-hidden="true">▶</span> Launch Analyzer
          </a>
        </section>
      </main>

      <footer className="cl-footer">
        <a className="cl-logo" href="#/"><span className="cl-logo-mark" aria-hidden="true">◎</span> OffSight</a>
        <span>Explainable AI football referee</span>
      </footer>
    </div>
  );
}
