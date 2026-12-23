export const DURATION = {
  instant: 0.1,
  fast: 0.15,
  exit: 0.15,
  base: 0.3,
  slow: 0.6,
  reveal: 0.8,
  scene: 1.2,
} as const;

export const EASE = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
  in: [0.55, 0, 1, 0.45],
  emphasized: [0.2, 0, 0, 1],
} as const;

export const MOVE = { quick: 0.12, calm: 0.24, far: 0.48 } as const;

export const CURVE = {
  arrive: [0.16, 1, 0.3, 1],
  change: [0.65, 0, 0.35, 1],
  leave: [0.4, 0, 1, 1],
} as const;
