export const SPEEDS = [
  { value: "1", seconds: 30.44 * 86_400, label: "1×", words: "a month a second" },
  { value: "4", seconds: 4 * 30.44 * 86_400, label: "4×", words: "four months a second" },
] as const;

export type Speed = (typeof SPEEDS)[number]["value"];

/** The replay's time: where it stands, and whether it plays, a month at a time with reduced motion. */
export class Clock {
  readonly state: { current: { at: number; playing: boolean; speed: number } };
  private listeners = new Set<() => void>();
  private frame = 0;
  private last = 0;
  private stepper: ReturnType<typeof setInterval> | null = null;
  private readonly first: number;
  private readonly end: number;

  constructor(at: number, first: number, end: number) {
    this.first = first;
    this.end = end;
    this.state = { current: { at, playing: false, speed: SPEEDS[0].seconds } };
  }

  get at(): number {
    return this.state.current.at;
  }

  get playing(): boolean {
    return this.state.current.playing;
  }

  listen(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private tell(): void {
    for (const l of this.listeners) l();
  }

  set(at: number): void {
    this.state.current.at = Math.max(this.first, Math.min(this.end, at));
    this.tell();
  }

  speed(seconds: number): void {
    this.state.current.speed = seconds;
    this.tell();
  }

  play(steps = false): void {
    const s = this.state.current;
    if (s.at >= this.end - 3600) s.at = this.first;
    s.playing = true;
    this.last = performance.now();
    if (steps) {
      this.stepper = setInterval(() => this.advance(s.speed), 1000);
    } else {
      const tick = (t: number) => {
        const dt = Math.min(0.1, (t - this.last) / 1000);
        this.last = t;
        this.advance(dt * s.speed);
        if (s.playing) this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }
    this.tell();
  }

  private advance(by: number): void {
    const s = this.state.current;
    s.at = Math.min(this.end, s.at + by);
    if (s.at >= this.end) this.pause();
    this.tell();
  }

  pause(): void {
    this.state.current.playing = false;
    cancelAnimationFrame(this.frame);
    if (this.stepper) clearInterval(this.stepper);
    this.stepper = null;
    this.tell();
  }
}
