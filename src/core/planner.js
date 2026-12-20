// Dispatch planner: works backward from the target time.
// placeAt = aimArrival − (handover buffer + travel ETA at P85 + prep + pickup wait + safety slack)
import { MIN, istHour } from "./clock.js";
import { trafficFactor } from "../../mock-swiggy/tools.js";

export const PLAN = {
  windowEarlyMin: 10,   // acceptable arrival window: [target−10, target]
  handoverMin: 2,       // gate / OTP handover
  p85Factor: 1.15,      // P85 travel ≈ 1.15 × quoted mean (calibrate from pilot data)
  pickupWaitMin: { instamart: 0, food: 0 }, // dark store: prep includes pickup; raise for busy kitchens
  slackMin: 1,
  lateGraceMin: 2,      // delivered up to target+2 still counts on-time
};

/**
 * @param {object} p
 * @param {number} p.target          target delivery epoch ms
 * @param {"instamart"|"food"} p.server
 * @param {number} p.travelMin       quoted store→door minutes (from get_cart / get_food_cart)
 * @param {number} p.prepMin         store/kitchen prep minutes
 * @param {number} p.observedAt      when the quote was observed (epoch ms) — used to normalise traffic
 */
export function planLeg({ target, server, travelMin, prepMin, observedAt }) {
  // Quotes reflect traffic at observation time; rescale to traffic at the rider's departure time.
  // Departure depends on placeAt, so solve in two passes (first guess: traffic at target hour).
  const base = travelMin / trafficFactor(istHour(observedAt));
  let departure = target, parts, leadMin;
  for (let pass = 0; pass < 2; pass++) {
    const travelP85 = Math.ceil(base * trafficFactor(istHour(departure)) * PLAN.p85Factor);
    parts = { handover: PLAN.handoverMin, travelP85, prep: prepMin, pickupWait: PLAN.pickupWaitMin[server], slack: PLAN.slackMin };
    leadMin = Object.values(parts).reduce((a, b) => a + b, 0);
    departure = target - (leadMin - prepMin) * MIN;
  }
  return { server, placeAt: target - leadMin * MIN, aimArrival: target, leadMin, parts };
}

export function arrivalVerdict(target, deliveredAt) {
  const deltaMin = (deliveredAt - target) / MIN;
  if (deltaMin < -PLAN.windowEarlyMin) return { onTime: false, label: `early by ${Math.round(-deltaMin)} min`, deltaMin };
  if (deltaMin > PLAN.lateGraceMin) return { onTime: false, label: `late by ${Math.round(deltaMin)} min`, deltaMin };
  return { onTime: true, label: deltaMin <= 0 ? `on time (${Math.round(-deltaMin)} min before)` : `on time (+${Math.round(deltaMin)} min)`, deltaMin };
}
