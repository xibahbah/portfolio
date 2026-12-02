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
  splatRadius: 0.004,
  baseDye: 0.2,
  speedToDye: 0.75,
  defaultInputInterval: 1 / 60,
  maxTimeStep: 1 / 30,
  pourCount: 40,
  pourDuration: 1.6,
  pourStart: [0.40, 0.79],
  pourEnd: [0.60, 0.21],
  pourBend: 0.12,
  pourRadius: 0.067,
  pourForceScale: 0.42
});

export const VIEW = {
  lightSeconds: 0.9,
  slideSeconds: 0.5,
  cachedImages: 12,
  sampleSize: 32,
  zones: ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'],
  maxDpr: 2,
  maxPhotoSide: 2048,
  orphanMaxAgeMs: 24 * 60 * 60 * 1000
};
export const INPUT = {
  holdMs: 500,
  travelPx: 6,
  tapMs: 250
};

export const PRINT = {
  stateLongSide: 1024,
  paperHeight: 0.88,
  maxPaperWidth: 0.94,
  border: 0.035,
  developmentRate: 0.25,
  luminance: [0.2126, 0.7152, 0.0722],
  thresholdRange: 0.6,
  noiseFrequency: 3,
  noiseAmplitude: 0.1,
  toneWidth: 0.4,
  safelight: [1, 0.08, 0.02],
  lightPosition: [0.85, 0.15],
  falloff: 6,
  paperGamma: 1.1,
  trayLuminance: 0.05,
  wetLow: 0.02,
  wetHigh: 0.3,
  normalStrength: 7,
  refraction: 0.006,
  specularPower: 90,
  specularStrength: 0.7,
  lightHeight: 0.7,
  wetBrightness: 0.9,
  edgeEnd: 0.09,
  stainStrength: 0.08,
  grainAmplitude: 0.035,
  grainRate: 24,
  solarCurve: 0.85,
  mackieCenter: 0.5,
  mackieWidth: 0.03,
  mackieStrength: 0.5,
  solarIncrement: 0.8,
  flashDevelopment: 0.15,
  flashDecay: 6,
  litBackground: [242 / 255, 241 / 255, 238 / 255]
};
