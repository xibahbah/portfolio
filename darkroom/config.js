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
  pourRadius: 0.09,
  pourForceScale: 0.16
});

export const VIEW = {
  liftSeconds: 0.6,
  lightSeconds: 0.9,
  dimSeconds: 0.22,
  dropSeconds: 0.5,
  maxDpr: 2,
  thumbnailSize: 512,
  concurrency: 4
};

export const INPUT = {
  holdMs: 500,
  tapMs: 250,
  travelPx: 6,
  swipePx: 48
};

export const SAFELIGHT_PRESET = 'red';

export const SAFELIGHTS = {
  red: {
    paper: [0.95, 0.80, 0.76],
    ink: [0.07, 0.02, 0.02],
    light: [1, 0.30, 0.22],
    tray: [6 / 255, 1 / 255, 1 / 255],
    ui: 'rgb(255, 90, 70)'
  },
  amber: {
    paper: [0.93, 0.86, 0.72],
    ink: [0.06, 0.04, 0.03],
    light: [1, 0.78, 0.50],
    tray: [6 / 255, 3 / 255, 1 / 255],
    ui: 'rgb(240, 180, 110)'
  }
};

export const PRINT = {
  paperHeight: 0.88,
  maxPaperWidth: 0.94,
  border: 0.05,
  lightPosition: [0.85, 0.15],
  litBackground: [242 / 255, 241 / 255, 238 / 255],
  poolRadius: 0.24,
  ambient: 0.30,
  developmentRate: 0.5,
  spread: 1.6,
  thresholdRange: 0.3,
  noiseFrequency: 4,
  noiseAmplitude: 0.2,
  toneWidth: 0.5,
  luminance: [0.2126, 0.7152, 0.0722],
  solarCurve: 0.85,
  mackieCenter: 0.5,
  mackieWidth: 0.03,
  mackieStrength: 0.5,
  flashDecay: 6,
  shadowRadius: 0.035,
  shadowStrength: 0.82,
  grainAmplitude: 0.035,
  grainRate: 24,
  wetLow: 0.02,
  wetHigh: 0.3,
  normalStrength: 7,
  refraction: 0.006,
  specularPower: 260,
  specularStrength: 0.82,
  lightHeight: 0.42,
  vignette: 0.48,
  rippleSpeed: 0.58,
  rippleDecay: 1.7,
  rippleStrength: 0.64,
  rippleWidth: 0.07
};
export const PHYSICS = {
  coverage: 0.40,
  minSide: 0.12,
  maxSide: 0.26,
  maxAngle: 7 * Math.PI / 180,
  seed: 1014,
  candidates: 8,
  relaxationSteps: 24,
  spacing: 0.98,
  separationRate: 5,
  edgePadding: 0.018,
  headerSpace: 0.10,
  footerSpace: 0.09,
  wallRate: 5,
  dragDamping: 2.4,
  angularDamping: 3,
  driftSpeed: 0.003,
  driftRate: 0.32,
  idleSpin: 0.004,
  impulse: 1.3,
  torque: 0.65,
  maxSpeed: 0.28,
  introDuration: 2.5,
  introStart: [0.12, 0.17],
  introEnd: [0.78, 0.73],
  introTravel: 0.58,
  introShare: 0.5,
  introEdgeDev: 0.82
};
