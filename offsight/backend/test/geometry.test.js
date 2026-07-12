// Layer 2 unit tests — deterministic geometry engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  getOffsideLine,
  attackersBeyondLine,
  detectProximity,
  distance,
  calculateVelocity,
  defendingGoalSign,
} from "../src/geometry/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEMO_DIR = path.join(__dirname, "..", "data", "demo-cases");

// Helper: build a frame from terse player tuples [id, team, role, x, y].
const mk = (rows, ball = null) => ({
  frame: 1, timestamp: 0,
  players: rows.map(([id, team, role, x, y]) => ({ id, team, role, x, y })),
  ball,
});

test("defendingGoalSign uses the goalkeeper when present", () => {
  assert.equal(defendingGoalSign([{ role: "goalkeeper", x: 50 }]), 1);
  assert.equal(defendingGoalSign([{ role: "goalkeeper", x: -48 }]), -1);
});

test("defendingGoalSign falls back to mean x without a GK", () => {
  assert.equal(defendingGoalSign([{ role: "player", x: 30 },
                                   { role: "player", x: 40 }]), 1);
});

test("getOffsideLine picks the second-last defender (GK deepest)", () => {
  const frame = mk([
    [1, "right", "goalkeeper", 50, 0],
    [2, "right", "player", 40, 5],
    [3, "right", "player", 30, -5],
    [4, "left", "player", 45, 0],
  ]);
  const line = getOffsideLine(frame, "left");
  assert.equal(line.defendingTeam, "right");
  assert.equal(line.ownGoalSign, 1);
  assert.equal(line.lineX, 40); // GK(50) deepest, second-last = 40
  assert.equal(line.lastDefender.id, 1);
  assert.equal(line.secondLastDefender.id, 2);
  assert.equal(line.gkPresent, true);
  assert.equal(line.complete, true);
});

test("getOffsideLine works for a left-defending team (negative goal)", () => {
  const frame = mk([
    [1, "left", "goalkeeper", -50, 0],
    [2, "left", "player", -40, 5],
    [3, "left", "player", -30, -5],
  ]);
  const line = getOffsideLine(frame, "right");
  assert.equal(line.ownGoalSign, -1);
  assert.equal(line.lineX, -40);
});

test("getOffsideLine flags incomplete coverage with <2 defenders", () => {
  const frame = mk([[1, "right", "player", 40, 0], [2, "left", "player", 45, 0]]);
  const line = getOffsideLine(frame, "left");
  assert.equal(line.lineX, null);
  assert.equal(line.complete, false);
  assert.equal(line.defenderCount, 1);
});

test("attackersBeyondLine flags only attackers past the line, goalward", () => {
  const frame = mk([
    [1, "right", "goalkeeper", 50, 0],
    [2, "right", "player", 40, 0],
    [3, "right", "player", 30, 0],
    [4, "left", "player", 45, 1],  // beyond 40 -> offside position
    [5, "left", "player", 35, -1], // behind the line -> onside
  ]);
  const { attackers } = attackersBeyondLine(frame, "left");
  assert.equal(attackers.length, 1);
  assert.equal(attackers[0].id, 4);
  assert.equal(attackers[0].beyondBy, 5);
});

test("distance and detectProximity find close pairs, closest first", () => {
  assert.equal(distance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  const frame = mk([
    [1, "left", "player", 0, 0],
    [2, "right", "player", 1, 0],   // 1.0 m from #1
    [3, "left", "player", 0.5, 0],  // 0.5 m from #1
    [4, "right", "player", 20, 20], // far away
  ]);
  const pairs = detectProximity(frame, 2.0);
  assert.equal(pairs.length, 3); // (1,3)=0.5, (1,2)=1.0, (2,3)=0.5
  assert.equal(pairs[0].distance, 0.5);
  assert.ok(pairs.every((p) => p.distance <= 2.0));
  const cross = pairs.find((p) => p.a.id === 1 && p.b.id === 2);
  assert.equal(cross.sameTeam, false);
});

test("calculateVelocity computes average m/s across the window", () => {
  const frames = [
    { timestamp: 0, players: [{ id: 7, x: 0, y: 0 }] },
    { timestamp: 0.5, players: [{ id: 7, x: 5, y: 0 }] },
    { timestamp: 1, players: [{ id: 7, x: 10, y: 0 }] },
  ];
  const v = calculateVelocity(frames, 7);
  assert.equal(v.vx, 10);
  assert.equal(v.vy, 0);
  assert.equal(v.speed, 10);
  assert.equal(v.samples, 3);
});

test("calculateVelocity returns null with insufficient samples", () => {
  const frames = [{ timestamp: 0, players: [{ id: 7, x: 0, y: 0 }] }];
  assert.equal(calculateVelocity(frames, 7), null);
});

test("smoke: real demo case SNGS-117 yields a numeric offside line", async () => {
  const raw = await readFile(path.join(DEMO_DIR, "SNGS-117.json"), "utf8");
  const data = JSON.parse(raw);
  const fr = data.frames.find((f) => f.frame === data.action_frame);
  const line = getOffsideLine(fr, "left"); // left attacks, right defends
  assert.equal(line.defendingTeam, "right");
  assert.equal(typeof line.lineX, "number");
  assert.equal(line.gkPresent, true);
});
