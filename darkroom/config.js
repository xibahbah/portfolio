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
  maxDpr: 2,
  maxPhotoSide: 2048,
  mobileWidth: 700
};
