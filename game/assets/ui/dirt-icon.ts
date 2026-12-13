import { dirtBlockMesh } from '../voxel/mesh.ts';

// Project the carried terrain mesh once per HUD, then reuse it at every icon size.
export function dirtIcon(doc: Document): string {
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d')!;
  const { position, normal, color } = dirtBlockMesh().attributes as Record<'position' | 'normal' | 'color', Float32Array>;
  // Terrain emits four consecutive vertices per exposed face.
  for (let v = 0; v < position.length / 3; v += 4) {
    const [nx, ny, nz] = [normal[3*v]!, normal[3*v+1]!, normal[3*v+2]!];
    if (nx + ny + nz < 0) continue;
    const light = ny ? 1.65 : nz ? 1 : .56;
    const rgb = [0,1,2].map(i => Math.round(255 * (1.055 * (color[4*v+i]! * light) ** (1/2.4) - .055)));
    ctx.fillStyle = ctx.strokeStyle = `rgb(${rgb.join(',')})`;
    ctx.lineWidth = .65;
    ctx.beginPath();
    for (let i = 3*v; i < 3*v+12; i += 3) {
      const x = position[i]!, y = position[i+1]!, z = position[i+2]!;
      ctx.lineTo(16 + 14*(x-z), 18 + 6*(x+z) - 16*y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  return canvas.toDataURL();
}
