export const SPACE = {
  fog: 0.22,
  blur: 5,
  particles: 900,
  shafts: 0.14,
  grain: 0.03,
  slowFrameMs: 20,
  slowSeconds: 2
};

export const ALPHA_FROM_LUMA = true;
export const FABRIC = {
  edge: 0.02, haloScale: 2.2, haloAlpha: 0.18, tintRadius: 2
};

export const VIEW = {
  maxDpr: 2,
  thumbnailSize: 768,
  focusedSize: 2048,
  concurrency: 4,
  lightSeconds: 0.15,
  dimSeconds: 0.32
};

export const INPUT = {
  holdMs: 500,
  travelPx: 6,
  swipePx: 48,
  wheelUnits: 0.005,
  swipeUnits: 0.009
};

export const SAFELIGHT_PRESET = 'red';

export const SAFELIGHTS = {
  red: {
    ui: 'rgb(255, 90, 70)'
  },
  amber: {
    ui: 'rgb(240, 180, 110)'
  }
};

export const PRINT = {
  litBackground: [242 / 255, 241 / 255, 238 / 255],
  flashDecay: 6
};
