/**
 * Minimal interruptible spring, parameterised the way Apple describes it:
 * `damping` is the damping ratio (1 = no overshoot, < 1 = bounce) and
 * `response` is roughly how many seconds it takes to get there.
 * Re-targeting keeps the current value and velocity, so motion never jumps.
 */
export interface SpringConfig {
  damping: number;
  response: number;
}

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  config: SpringConfig;

  constructor(value: number, config: SpringConfig) {
    this.value = value;
    this.target = value;
    this.config = config;
  }

  to(target: number, config?: SpringConfig) {
    this.target = target;
    if (config) this.config = config;
  }

  /** Jump straight to a value (used for reduced motion). */
  set(value: number) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  get settled() {
    return Math.abs(this.value - this.target) < 0.01 && Math.abs(this.velocity) < 0.01;
  }

  step(seconds: number) {
    if (this.settled) {
      this.value = this.target;
      this.velocity = 0;
      return;
    }
    const { damping, response } = this.config;
    const stiffness = (2 * Math.PI / response) ** 2;
    const friction = (4 * Math.PI * damping) / response;
    // Fixed small sub-steps keep stiff springs stable on slow frames.
    let remaining = Math.min(seconds, 0.064);
    while (remaining > 0) {
      const dt = Math.min(remaining, 1 / 240);
      const accel = -stiffness * (this.value - this.target) - friction * this.velocity;
      this.velocity += accel * dt;
      this.value += this.velocity * dt;
      remaining -= dt;
    }
  }
}
