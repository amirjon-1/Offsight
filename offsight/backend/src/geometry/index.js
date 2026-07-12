// Layer 2 geometry engine — deterministic spatial facts for the reasoning
// pipeline. Pure functions only; these feed both the API payload and the
// Layer 3 fact-extraction agent.
export {
  defendingGoalSign,
  getOffsideLine,
  attackersBeyondLine,
} from "./offside.js";
export { distance, detectProximity } from "./proximity.js";
export { calculateVelocity } from "./velocity.js";
