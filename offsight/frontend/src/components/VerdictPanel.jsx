// Final verdict card + Layer 4 consistency-guard status, with the full agent
// reasoning chain underneath.
import AgentTrace from "./AgentTrace.jsx";
import AgentPipeline from "./AgentPipeline.jsx";

function verdictClass(text = "") {
  const t = text.toLowerCase();
  if (t.includes("offside") && !/(no|not|non)[\s-]?offside/.test(t) && !t.includes("onside"))
    return "v-flag";
  if (t.includes("foul") && !t.includes("no foul")) return "v-flag";
  return "v-clear";
}

export default function VerdictPanel({ analysis, loading, error }) {
  if (loading) return (
    <div className="verdict-panel">
      <AgentPipeline />
    </div>
  );
  if (error) return <div className="verdict-panel"><p className="bad">Error: {error}</p></div>;
  if (!analysis) return (
    <div className="verdict-panel muted">
      <p>Press <strong>Analyze</strong> to run the multi-agent referee on this case.</p>
    </div>
  );

  const { final, consistency, provider } = analysis;
  const overridden = consistency?.overridden;
  const geom = consistency?.geometryVerdict;
  const degraded = analysis.degraded || [];
  const flagged = consistency?.ungroundedCount || 0;
  const conf = Math.round((final?.confidence ?? 0) * 100);
  return (
    <div className="verdict-panel">
      <div className={"verdict-card " + verdictClass(final?.finalVerdict)}>
        <div className="verdict-top">
          <span className="verdict-label">FINAL DECISION</span>
          <span className="provider">via {provider}</span>
        </div>
        <div className="verdict-value">{final?.finalVerdict}</div>
        <div className="verdict-conf">confidence {conf}%</div>
      </div>

      {analysis.rateLimited ? (
        <p className="bad">
          ⚠ LLM rate-limited — {analysis.rateLimitDetail} The verdict below comes
          from the deterministic geometry only (no LLM reasoning this run).
        </p>
      ) : degraded.length > 0 && (
        <p className="warn">
          ⚠ {degraded.length} reasoning step(s) fell back (model unavailable /
          rate-limited); the decision is anchored by the deterministic geometry.
        </p>
      )}

      {overridden ? (
        <div className="guard-badge">
          ⚖︎ Consistency guard overrode the LLM (was “{final.overriddenFrom}”) —
          the deterministic geometry is authoritative.
        </div>
      ) : geom?.verdict ? (
        <div className="guard-ok">
          ✓ Consistency guard: final verdict matches the deterministic geometry
          {typeof geom.margin === "number" ? ` (margin ${geom.margin} m)` : ""}.
        </div>
      ) : consistency ? (
        <div className="guard-ok">
          ✓ Consistency guard: challenge objections cross-checked against the
          computed facts{flagged ? ` (${flagged} flagged as ungrounded)` : ""}.
        </div>
      ) : null}

      {(consistency?.warnings || []).map((w, i) => (
        <p key={i} className="warn">{w}</p>
      ))}

      <p className="verdict-reason">{final?.reasoning}</p>
      {final?.keyEvidence?.length > 0 && (
        <ul className="evidence">
          {final.keyEvidence.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}
      {final?.dissent && (
        <p className="muted">Dissent (pre-guard): {final.dissent}</p>
      )}

      <AgentTrace agents={analysis.agents} consistency={consistency} />
    </div>
  );
}
