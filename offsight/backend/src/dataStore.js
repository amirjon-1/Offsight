// Loads and caches the precomputed Layer 1 demo-case JSON produced by
// scripts/build_demo_cases.py. The backend never touches SoccerNet directly.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.join(__dirname, "..", "data", "demo-cases");
// Cases produced on-the-fly from uploaded video (Video->call, CV-estimated).
export const UPLOAD_DIR = path.join(__dirname, "..", "data", "uploads");

const cache = new Map();

async function loadJson(file) {
  if (cache.has(file)) return cache.get(file);
  const raw = await readFile(path.join(DEMO_DIR, file), "utf8");
  const data = JSON.parse(raw);
  cache.set(file, data);
  return data;
}

export async function listDemoCases() {
  const index = await loadJson("index.json");
  return index.cases;
}

export async function getDemoCase(id) {
  // Uploaded (CV-estimated) case: id shaped UPLOAD-<token>, stored separately.
  if (/^UPLOAD-[A-Za-z0-9_-]+$/.test(id)) {
    try {
      const raw = await readFile(path.join(UPLOAD_DIR, `${id}.json`), "utf8");
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  // Guard against path traversal: only allow the ids present in the index.
  const cases = await listDemoCases();
  if (!cases.some((c) => c.id === id)) return null;
  try {
    return await loadJson(`${id}.json`);
  } catch {
    return null;
  }
}
