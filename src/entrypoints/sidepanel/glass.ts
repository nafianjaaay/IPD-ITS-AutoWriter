export function buildBevelMapUrl(width: number, height: number, radius: number, bevelPx: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const hw = width / 2;
  const hh = height / 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = Math.abs(x + 0.5 - hw) - (hw - radius);
      const py = Math.abs(y + 0.5 - hh) - (hh - radius);
      const ox = Math.max(px, 0);
      const oy = Math.max(py, 0);
      const outside = Math.hypot(ox, oy);
      const inside = Math.min(Math.max(px, py), 0);
      const sdf = outside + inside - radius;

      let nx = 0;
      let ny = 0;
      if (sdf < 0 && sdf > -bevelPx) {
        const curve = Math.pow(1 + sdf / bevelPx, 2.2);
        let gx = 0;
        let gy = 0;
        if (ox > 0 || oy > 0) {
          const len = Math.max(outside, 0.001);
          gx = (ox / len) * Math.sign(x + 0.5 - hw);
          gy = (oy / len) * Math.sign(y + 0.5 - hh);
        } else if (px > py) {
          gx = Math.sign(x + 0.5 - hw);
        } else {
          gy = Math.sign(y + 0.5 - hh);
        }
        nx = gx * curve;
        ny = gy * curve;
      }

      const idx = (y * width + x) * 4;
      data[idx] = Math.round(128 + nx * 127);
      data[idx + 1] = Math.round(128 + ny * 127);
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
