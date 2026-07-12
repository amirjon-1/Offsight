// Lists the precomputed demo cases and lets the user pick one.

// Curated, user-friendly names for the demo clips (raw ids like "SNGS-117"
// aren't meaningful to a general audience). Falls back to a readable label for
// uploaded clips and any id not in the map.
const FRIENDLY = {
  "SNGS-117": "Borderline Offside",
  "SNGS-134": "Tight Offside Trap",
  "SNGS-120": "Midfield Foul",
  "SNGS-119": "Goal-Line Clearance",
};

function caseTitle(c) {
  if (FRIENDLY[c.id]) return FRIENDLY[c.id];
  if (/^UPLOAD-/.test(c.id)) return "Your Uploaded Clip";
  return `${c.action_class} Situation`;
}

export default function CaseSelector({ cases, selectedId, onSelect, disabled }) {
  return (
    <div className="case-selector">
      {cases.map((c) => (
        <button
          key={c.id}
          className={"case-chip" + (c.id === selectedId ? " active" : "")}
          onClick={() => onSelect(c.id)}
          disabled={disabled}
          title={c.description || c.id}
        >
          <span className="case-id">{caseTitle(c)}</span>
          <span className={"case-tag tag-" + c.difficulty}>{c.action_class}</span>
        </button>
      ))}
    </div>
  );
}
