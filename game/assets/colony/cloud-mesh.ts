import { createMeshBuilder } from '@forgeax/engine/geometry';
import { rng } from '@forgeax/engine/math';
import { VOXEL_FACES } from '../voxel/mesh.ts';

const WIDTH = 13;
const DEPTH = 9;

export function buildCloudMesh(worldSeed: string, cloudIndex: number) {
  const random = rng.create(`${worldSeed}:cloud:${cloudIndex}`);
  const size = rng.create(`${worldSeed}:cloud-size:${cloudIndex}`);
  const width = size.range(14, 24);
  const thickness = size.range(4.5, 9);
  const depth = size.range(9, 18);
  // Three overlapping lobes span the cloud. A smaller lobe gives one flank an irregular outline.
  const lobes = [-3.3, 0, 3.3].map(x => ({
    x: x + random.range(-.45, .45), z: random.range(-1.2, 1.2),
    width: random.range(2.8, 3.5), depth: random.range(2.35, 3.55), peak: random.range(2.6, 5),
  }));
  const flank = random.pick(lobes)!;
  lobes.push({
    x: flank.x + random.range(-1, 1), z: flank.z + random.range(1.5, 2.3) * random.pick([-1, 1])!,
    width: random.range(1.7, 2.4), depth: random.range(1.8, 2.4), peak: random.range(1.3, 3.2),
  });

  let minX = WIDTH, minY = 1, minZ = DEPTH;
  let maxX = 0, maxY = 0, maxZ = 0;
  const columns = Array.from({ length: DEPTH }, (_, z) => Array.from({ length: WIDTH }, (_, x) => {
    const height = Math.max(...lobes.map(lobe => {
      const dx = (x - (WIDTH - 1) / 2 - lobe.x) / lobe.width;
      const dz = (z - (DEPTH - 1) / 2 - lobe.z) / lobe.depth;
      return lobe.peak * Math.sqrt(Math.max(0, 1 - dx * dx - dz * dz));
    }));
    const top = height > 0 ? Math.min(5, Math.max(1, Math.round(height + random.range(-1.1, 1.1)))) : 0;
    const bottom = top >= 2 && random.next() < .15 ? 0 : 1;
    if (top > 0) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x + 1);
      minY = Math.min(minY, bottom); maxY = Math.max(maxY, top + 1);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z + 1);
    }
    return { top, bottom };
  }));

  // Fit the occupied voxels to the chosen dimensions, with the bottom anchored at y = 0.
  const stepX = width / (maxX - minX), stepY = thickness / (maxY - minY), stepZ = depth / (maxZ - minZ);
  const centerX = (minX + maxX) / 2, centerZ = (minZ + maxZ) / 2;
  const position: number[] = [], normal: number[] = [], color: number[] = [], indices: number[] = [];
  for (let z = 0; z < DEPTH; z++) {
    for (let x = 0; x < WIDTH; x++) {
      const { top, bottom } = columns[z]![x]!;
      for (let y = bottom; y <= top; y++) {
        const tint = .88 + .015 * ((11 * x + 5 * y + 7 * z) % 9);
        for (const { n: [nx, ny, nz], corners } of VOXEL_FACES) {
          const neighbor = columns[z + nz]?.[x + nx];
          const neighborY = y + ny;
          if (neighbor && neighborY >= neighbor.bottom && neighborY <= neighbor.top) continue;

          const first = position.length / 3;
          for (const [dx, dy, dz] of corners) {
            position.push((x + dx - centerX) * stepX, (y + dy - minY) * stepY, (z + dz - centerZ) * stepZ);
            normal.push(nx, ny, nz);
            color.push(tint, tint, tint, 1);
          }
          indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
        }
      }
    }
  }
  return createMeshBuilder({
    attributes: {
      position: new Float32Array(position),
      normal: new Float32Array(normal),
      color: new Float32Array(color),
    },
    indices,
  }).build().unwrap();
}
