import { CAMERA, PHYSICS } from './config.js';

const radians = Math.PI / 180;
const s = Math.sin(CAMERA.tilt * radians), c = Math.cos(CAMERA.tilt * radians);
const rim = CAMERA.lip * CAMERA.slope + CAMERA.rim;

// Right, down, up from water. CSS coordinates and tray coordinates both start
// at the far left corner. Pass C uses this same pinhole and orthonormal basis.
export class Camera {
  resize(width, height) {
    this.width = width;
    this.height = height;
    const portrait = width / height < 0.85;
    this.w = portrait ? PHYSICS.height : PHYSICS.width;
    this.h = portrait ? PHYSICS.width : PHYSICS.height;
    this.focal = height / (2 * Math.tan(0.5 * CAMERA.fov * radians));
    this.distance = (this.w + 2 * rim) * this.focal / (CAMERA.nearWidth * width)
      + c * (this.h / 2 + rim) + s * CAMERA.lip;
    // Center the projected silhouette. Back up on wide/short screens to
    // keep the complete rim clear of the navigation and the credits.
    this.cy = 0;
    const maxHeight = height - 2 * Math.min(80, height * 0.12);
    let far, near;
    for (let i = 0; i < 6; i++) {
      far = this.project(0, -rim, CAMERA.lip).y;
      near = this.project(0, this.h + rim, CAMERA.floor).y;
      if (near - far <= maxHeight) break;
      this.distance *= (near - far) / maxHeight;
    }
    this.cy = (height - near - far) / 2;
    this.eye = [this.w / 2, this.h / 2 + this.distance * c, this.distance * s];
    this.lens = [this.focal, this.cy, s, c];
  }

  project(x, y, z = 0) {
    const dy = y - this.h / 2;
    const scale = this.focal / (this.distance - c * dy - s * z);
    return {x: this.width / 2 + (x - this.w / 2) * scale, y: this.cy + (s * dy - c * z) * scale};
  }

  intersect(px, py, z = 0) {
    const v = (py - this.cy) / this.focal;
    const t = (this.eye[2] - z) / (s + c * v);
    return {x: this.eye[0] + t * (px - this.width / 2) / this.focal,
      y: this.eye[1] + t * (s * v - c)};
  }

  inside({x, y}, outset = 0) {
    const r = CAMERA.corner;
    const dx = Math.max(0, r - Math.min(x, this.w - x));
    const dy = Math.max(0, r - Math.min(y, this.h - y));
    return Math.hypot(dx, dy) < r + outset;
  }

  corners(print) {
    const cos = Math.cos(print.angle), sin = Math.sin(print.angle);
    return [0, 1, 2, 3].map(i => {
      const x = ((i & 1) - 0.5) * print.width, y = ((i >> 1) - 0.5) * print.height;
      const p = this.project(print.x + x * cos - y * sin, print.y + x * sin + y * cos);
      return [p.x, p.y];
    });
  }
}
