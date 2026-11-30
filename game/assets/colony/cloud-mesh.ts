import { createMeshBuilder } from '@forgeax/engine/geometry';
import { VOXEL_FACES } from '../voxel/mesh.ts';

// Each digit is the height of a voxel column. The scattered peaks and exposed
// edges keep individual blocks visible across the top of the cloud.
const PROFILE = [
  '....1..1.....',
  '...232121....',
  '..234323221..',
  '.12353434321.',
  '1234554342321',
  '.234343545321',
  '..1234323432.',
  '....1221231..',
  '......1..1...',
];
const WIDTH = PROFILE[0]!.length;
const DEPTH = PROFILE.length;

const heightAt = (x: number, z: number) => Number(PROFILE[z]?.[x]) || 0;
const bottomAt = (x: number, z: number, height: number) =>
  height >= 2 && (3 * x + 5 * z) % 7 === 0 ? 0 : 1;

export function buildCloudMesh() {
  const position: number[] = [], normal: number[] = [], color: number[] = [], indices: number[] = [];
  for (let z = 0; z < DEPTH; z++) {
    for (let x = 0; x < WIDTH; x++) {
      const height = heightAt(x, z);
      for (let y = bottomAt(x, z, height); y <= height; y++) {
        const tint = .88 + .015 * ((11 * x + 5 * y + 7 * z) % 9);
        for (const { n: [nx, ny, nz], corners } of VOXEL_FACES) {
          const neighborHeight = heightAt(x + nx, z + nz);
          const neighborY = y + ny;
          if (neighborY <= neighborHeight && neighborY >= bottomAt(x + nx, z + nz, neighborHeight)) continue;

          const first = position.length / 3;
          for (const [dx, dy, dz] of corners) {
            position.push((x + dx) / WIDTH - .5, y + dy, (z + dz) / DEPTH - .5);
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
