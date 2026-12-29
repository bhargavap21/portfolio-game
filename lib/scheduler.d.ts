declare module "scheduler" {
  /** How long React works before it lets a frame through: a thousandth of `fps`; 0 goes back to its own 5 ms. */
  export function unstable_forceFrameRate(fps: number): void;
}
