// Grid sizes are independent of the canvas device pixel ratio.
export const FLUID = Object.freeze({
  velocityShortSide: 256,
  dyeLongSide: 1024,
  vorticity: 20,
  pressureRetention: 0.8,
  pressureIterations: 20,
  velocityDissipation: 0.2,
  dyeDissipation: 0.35,
  splatForce: 3600,
  splatRadius: 0.038,
  baseDye: 0.2,
  speedToDye: 0.75,
  defaultInputInterval: 1 / 60,
  maxTimeStep: 1 / 30,
  pourCount: 40,
  pourDuration: 1.6,
  pourInset: 0.055,
  pourTop: 0.2,
  pourBottom: 0.78,
  pourRadius: 0.19,
  pourForceScale: 0.075
});

export const SORT_BY_TONE = false;
export const SHEET = {
  desktopColumns: 6,
  mobileColumns: 3,
  mobileWidth: 700,
  width: 0.92,
  maxWidth: 1400,
  margin: 0.03,
  gutter: 0.012,
  cellAspect: 4 / 5,
  groupGap: 0.022,
  headingHeight: 0.28,
  numberHeight: 0.18,
  thumbnailSize: 512,
  atlasMaxSide: 4096,
  concurrency: 4,
  sampleSize: 32,
  readyBatch: 6,
  uploadIntervalMs: 450
};
export const VIEW = {
  lightSeconds: 0.9,
  maxDpr: 2,
  orphanMaxAgeMs: 24 * 60 * 60 * 1000
};
export const INPUT = {
  holdMs: 500,
  travelPx: 6,
  tapMs: 250,
  swipePx: 48
};

export const SAFELIGHT_PRESET = 'amber';

export const SAFELIGHTS = {
  amber: {
    paper: [0.93, 0.86, 0.72],
    ink: [0.06, 0.04, 0.03],
    light: [1, 0.78, 0.50],
    tray: [0.05, 0.035, 0.02],
    ui: 'rgb(240, 180, 110)'
  },
  red: {
    paper: [0.95, 0.80, 0.76],
    ink: [0.07, 0.02, 0.02],
    light: [1, 0.30, 0.22],
    tray: [0.05, 0.01, 0.01],
    ui: 'rgb(255, 90, 70)'
  }
};

export const PRINT = {
  stateLongSide: 2048,
  paperHeight: 0.88,
  maxPaperWidth: 0.94,
  border: 0.035,
  developmentRate: 0.5,
  luminance: [0.2126, 0.7152, 0.0722],
  thresholdRange: 0.3,
  noiseFrequency: 3,
  noiseAmplitude: 0.1,
  toneWidth: 0.5,
  lightPosition: [0.85, 0.15],
  falloff: 0.28,
  ambient: 0.1,
  wetLow: 0.02,
  wetHigh: 0.3,
  normalStrength: 7,
  refraction: 0.006,
  specularPower: 90,
  specularStrength: 0.7,
  lightHeight: 0.7,
  wetDarkening: 0.05,
  edgeEnd: 0.09,
  stainStrength: 0.025,
  grainAmplitude: 0.035,
  grainRate: 24,
  solarCurve: 0.85,
  mackieCenter: 0.5,
  mackieWidth: 0.03,
  mackieStrength: 0.5,
  solarIncrement: 0.8,
  flashDevelopment: 0.15,
  flashDecay: 6
};
