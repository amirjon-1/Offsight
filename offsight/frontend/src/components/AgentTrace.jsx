// Collapsible view of the multi-agent reasoning chain + Layer 4 objection
// grounding checks. Purely presentational.
import { useState } from "react";

function Step({ title, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="trace-step">
      <button className="trace-head" onClick={() => setOpen((o) => !o)}>
        <span>{open ? "▾" : "▸"}</span> {title}
      </button>
      {open && <div className="trace-body">{children}</div>}
    </div>
  );
}

const List = ({ items }) => (
  <ul>{(items || []).map((t, i) => <li key={i}>{t}</li>)}</ul>
);

export default function AgentTrace({ agents, consistency }) {
  if (!agents) return null;
  const { factExtraction: fx, ruleRetrieval: rr, verdict: vd, challenge: ch } = agents;
  const checks = consistency?.objectionChecks || [];
  return (
    <div className="agent-trace">
      <h3>Reasoning chain</h3>
      <Step title="1 · Fact extraction" defaultOpen>
        <p>{fx?.summary}</p>
        <List items={fx?.keyFacts} />
        {fx?.uncertainties?.length > 0 && (
          <p className="muted">Uncertainties: {fx.uncertainties.join("; ")}</p>
        )}
      </Step>
      <Step title="2 · Rule retrieval">
        {(rr?.laws || []).map((l, i) => (
          <p key={i}><strong>{l.id} {l.title}</strong> — {l.whyRelevant}</p>
        ))}
      </Step>
      <Step title="3 · Verdict">
        <p><strong>{vd?.verdict}</strong> (confidence {vd?.confidence})</p>
        <p>{vd?.reasoning}</p>
        {vd?.decisiveFactor && <p className="muted">Decisive: {vd.decisiveFactor}</p>}
      </Step>
      <Step title={`4 · Challenge (${ch?.challengeStrength || "n/a"})`}>
        {checks.length > 0 ? (
          <ul className="checks">
            {checks.map((c, i) => (
              <li key={i} className={c.grounded ? "ok" : "bad"}>
                {c.grounded ? "✓ grounded" : "✗ " + c.issue}: {c.objection}
              </li>
            ))}
          </ul>
        ) : (
          <List items={ch?.objections} />
        )}
        {ch?.strongestCounter && <p className="muted">{ch.strongestCounter}</p>}
      </Step>
    </div>
  );
}
