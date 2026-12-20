// Virtual clock so a 26-hour booking can be demoed in two minutes.
export class VirtualClock {
  constructor(start = Date.now(), speed = 1) { this.t0real = Date.now(); this.t0virt = start; this.speed = speed; }
  now() { return this.t0virt + (Date.now() - this.t0real) * this.speed; }
  setSpeed(speed) { const n = this.now(); this.t0real = Date.now(); this.t0virt = n; this.speed = speed; }
  jumpTo(ts) { if (ts > this.now()) { this.t0real = Date.now(); this.t0virt = ts; } }
}

export const MIN = 60_000, HOUR = 3_600_000;
export const istHour = (ts) => new Date(ts + 5.5 * HOUR).getUTCHours();
export const fmtIST = (ts) => new Date(ts + 5.5 * HOUR).toISOString().replace("T", " ").slice(0, 16) + " IST";
