export const SPACE = {
  blur: 3,
  particles: 400,
  slowFrameMs: 20,
  slowSeconds: 2
};

// Opaque panels always cover the entire photograph, including pure black.
export const ALPHA_FROM_LUMA = false;
export const REFLECTION = true;
export const WATER = {height: -1.4, brightness: 0.35, ripple: 0.012, far: 10};

export const VIEW = {
  maxDpr: 2,
  thumbnailSize: 768,
  focusedSize: 4096,
  concurrency: 4,
  lightSeconds: 0.15,
  dimSeconds: 0.32
};

export const INPUT = {
  travelPx: 6,
  swipePx: 48,
  wheelUnits: 0.005,
  swipeUnits: 0.009
};

export const PRINT = {litBackground: [242 / 255, 241 / 255, 238 / 255]};
