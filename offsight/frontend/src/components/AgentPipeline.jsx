// Cluely-styled progress animation for the 5-agent referee pipeline. Shown
// while an analysis runs. The backend returns the whole result at once (no
// streaming), so the step progression is a timed visual: each agent lights up
// in turn, the last one keeps pulsing until the verdict arrives.
import { useEffect, useState } from "react";

// The real backend chain (see backend/src/agents/pipeline.js), in order.
const AGENTS = [
  { key: "fact-extraction", label: "Fact extraction", glyph: "◎",
    caption: "Reading tracked positions & velocities" },
  { key: "rule-retrieval", label: "Rule retrieval", glyph: "§",
    caption: "Pulling the relevant Laws of the Game" },
  { key: "verdict", label: "Verdict", glyph: "⚖",
    caption: "Weighing the geometry into a call" },
  { key: "challenge", label: "Challenge", glyph: "⚑",
    caption: "Stress-testing the call for errors" },
  { key: "synthesis", label: "Synthesis", glyph: "✎",
    caption: "Writing the final decision" },
];

// Roughly how long each step stays "active" before advancing. The last step
// holds (pulses) until the request resolves and the component unmounts.
const STEP_MS = 1100;

export default function AgentPipeline() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setActive((i) => Math.min(i + 1, AGENTS.length - 1));
    }, STEP_MS);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="pipeline">
      <div className="pipeline-head">
        <span className="pipeline-title">Multi-agent referee</span>
        <span className="pipeline-sub">reasoning in sequence</span>
      </div>
      <ol className="pipeline-steps">
        {AGENTS.map((a, i) => {
          const state = i < active ? "done" : i === active ? "active" : "pending";
          return (
            <li key={a.key} className={"pipe-step " + state}>
              <span className="pipe-rail" aria-hidden="true">
                <span className="pipe-node">
                  <span className="pipe-glyph">{state === "done" ? "✓" : a.glyph}</span>
                </span>
              </span>
              <span className="pipe-body">
                <span className="pipe-label">{a.label}</span>
                <span className="pipe-caption">{a.caption}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
