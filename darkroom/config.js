// World units: 3 by 2. The water surface is at z = 0.
export const CAMERA = {
  fov: 35, tilt: 58, nearWidth: 0.85,
  lip: 0.108, floor: -0.072, slope: 0.22, rim: 0.067, corner: 0.115
};

export const WATER = {
  floorPixels: 2048, wavePixels: 384,
  waveSpeed: 0.58, damping: 0.992,
  refract: 0.13,
  caustic: 0.055,
  reflection: 12,
  glint: 0.32,
  roughness: 0.025,
  grain: 0.03,
  vignette: 0.28,
  slowFrameMs: 20, slowSeconds: 2
};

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
  paperHeight: 0.88,
  maxPaperWidth: 0.94,
  border: 0.05,
  litBackground: [242 / 255, 241 / 255, 238 / 255],
  poolRadius: 0.24,
  ambient: 0.60,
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
  shadowStrength: 0.82
};

export const PHYSICS = {
  width: 3,
  height: 2,
  coverage: 0.55,
  sizes: [1, 0.80, 0.62],
  maxAngle: 18 * Math.PI / 180,
  minDepth: 0.15,
  seed: 276,
  pileCenters: [[0.22, 0.27], [0.50, 0.44], [0.79, 0.26], [0.27, 0.73], [0.75, 0.72]],
  pileDeviation: 0.20,
  relaxationSteps: 24,
  centerClearance: 0.32,
  separationRate: 5,
  edgePadding: 0.07,
  wallCushion: 0.04,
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
