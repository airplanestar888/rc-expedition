import { MathUtils } from 'three';
import { STEP } from './terrain.js';

export const drivingKeys = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);

// Latch short presses between animation frames, including on slower GPUs.
export class DriveInput {
  constructor(trail = false) {
    this.ramp = trail ? .32 : .43;
    this.held = new Set();
    this.pulses = new Map();
    this.clear();
  }
  clear() {
    this.held.clear();
    this.pulses.clear();
    this.direction = this.turn = this.gasTime = this.turnTime = 0;
  }
  down(code) {
    if (!this.held.has(code)) this.pulses.set(code, code === 'Space' ? 0.15 : 0.075);
    this.held.add(code);
  }
  up(code) { this.held.delete(code); }
  sample() {
    const pressed = (...codes) => codes.some(k => this.held.has(k) || this.pulses.has(k));
    const direction = Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown'));
    const turn = Number(pressed('KeyA', 'ArrowLeft')) - Number(pressed('KeyD', 'ArrowRight'));
    const brake = pressed('Space');
    const crawl = pressed('ShiftLeft', 'ShiftRight');
    for (const [key, left] of this.pulses) {
      if (left <= STEP) this.pulses.delete(key);
      else this.pulses.set(key, left - STEP);
    }
    this.gasTime = !brake && direction && direction === this.direction ? this.gasTime + STEP : 0;
    this.turnTime = turn && turn === this.turn ? this.turnTime + STEP : 0;
    this.turn = turn;
    this.direction = direction;
    return {
      throttle: brake ? 0 : direction * (0.26 + 0.74 * MathUtils.smoothstep(this.gasTime, 0, crawl ? 0.2 : this.ramp)),
      turn: turn * (0.5 + 0.5 * MathUtils.smoothstep(this.turnTime, 0.025, 0.21)),
      brake, crawl,
    };
  }
}
