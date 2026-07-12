// Thin client for the OffSight backend. The frontend talks ONLY to this API;
// it never contacts the LLM provider directly.
const BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

async function request(path, opts) {
  const res = await fetch(BASE + path, opts);
  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.json();
      detail = body.detail || body.error || "";
    } catch {
      /* ignore non-JSON error bodies */
    }
    throw new Error(`${res.status} ${detail}`.trim());
  }
  return res.json();
}

export const listCases = () => request("/api/demo-cases");
export const getCase = (id) => request(`/api/demo-cases/${id}`);
export const analyzeCase = (id) =>
  request(`/api/analyze/${id}`, { method: "POST" });

// Video->call: upload a raw clip (bytes) to run the CV engine. Returns a jobId
// to poll while GSR inference runs (slow, CPU-bound).
export const ingestVideo = (file, actionClass) =>
  request(`/api/ingest-video?actionClass=${encodeURIComponent(actionClass)}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
export const getIngestStatus = (jobId) =>
  request(`/api/ingest-video/${jobId}`);
