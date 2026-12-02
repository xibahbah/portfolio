export const SPACE = {
  fog: 0.22,
  blur: 5,
  particles: 900,
  shafts: 0.14,
  grain: 0.03,
  slowFrameMs: 20,
  slowSeconds: 2
};

export const VIEW = {
  maxDpr: 2,
  thumbnailSize: 768,
  focusedSize: 2048,
  concurrency: 4,
  initialPrints: 5,
  finishDelay: 0.4,
  lightSeconds: 0.9,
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
    paper: [1.00, 0.86, 0.82],
    ink: [0.06, 0.02, 0.02],
    light: [1, 0.34, 0.26],
    ui: 'rgb(255, 90, 70)'
  },
  amber: {
    paper: [0.93, 0.86, 0.72],
    ink: [0.06, 0.04, 0.03],
    light: [1, 0.78, 0.50],
    ui: 'rgb(240, 180, 110)'
  }
};

export const PRINT = {
  border: 0.05,
  litBackground: [242 / 255, 241 / 255, 238 / 255],
  developmentRate: 0.6,
  ghost: 0.07,
  thresholdRange: 0.3,
  noiseFrequency: 4,
  noiseAmplitude: 0.10,
  toneWidth: 0.5,
  luminance: [0.2126, 0.7152, 0.0722],
  solarCurve: 0.85,
  mackieCenter: 0.5,
  mackieWidth: 0.03,
  mackieStrength: 0.5,
  flashDecay: 6
};
