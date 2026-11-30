import { readFile } from 'node:fs/promises';
import { meshIrToMeshAsset, parseGlb } from '@forgeax/engine/gltf';
import type { AssetHandle, MeshAsset } from '@forgeax/engine/types';
import { describe, expect, it } from 'vitest';
import { greenhouseSection, patternedWall, symmetricFence, wallPattern } from '../structure-mesh.ts';

async function modelFile(file: string) {
  const path = new URL(`../../models/${file}.glb`, import.meta.url);
  const bytes = await readFile(path);
  const doc = (await parseGlb(new Uint8Array(bytes).buffer,path.pathname)).unwrap();
  return (name: string) => {
    const node = doc.nodes.find(node => node.name === name)!;
    return meshIrToMeshAsset(doc.meshes.filter(mesh => mesh.meshIndex === node.meshIndex)).unwrap();
  };
}

function assertMirrored(mesh: MeshAsset, axis: 0 | 2, subset: (x: number, z: number) => boolean) {
  const { position, normal, color } = mesh.attributes as Record<'position' | 'normal' | 'color',Float32Array>;
  const key = (i: number, sign: -1 | 1) => {
    const p = position.slice(3*i,3*i+3), n = normal.slice(3*i,3*i+3);
    p[axis] *= sign; n[axis] *= sign;
    return [...p,...n,...color.slice(4*i,4*i+4)].map(value => Math.round(value*1e5)).join(',');
  };
  const original = new Set<string>(), mirrored = new Set<string>();
  for (let i = 0; i < position.length/3; i++) {
    if (!subset(position[3*i]!, position[3*i+2]!)) continue;
    original.add(key(i,1)); mirrored.add(key(i,-1));
  }
  expect(original.size).toBeGreaterThan(20);
  expect(mirrored).toEqual(original);
}

describe('two-sided building meshes', () => {
  it('keeps the authored fence rails, posts and color swatches on both sides of each arm', async () => {
    const model = await modelFile('homestead');
    const straight = symmetricFence(model('fence'),false);
    assertMirrored(straight,2,()=>true);
    expect(Array.from(straight.aabb!)).toEqual(Array.from(model('fence').aabb!).map((v,i,a)=>i===5?-a[2]!:v));

    const corner = symmetricFence(model('fenceCorner'),true);
    assertMirrored(corner,2,x=>x>.2);
    assertMirrored(corner,0,(_x,z)=>z<-.2);
    expect(corner.aabb![3]).toBeCloseTo(1.76);
    expect(corner.aabb![2]).toBeCloseTo(-1.76);
  });

  it('preserves the greenhouse glass slot and mirrored frame in short sections', async () => {
    const source = (await modelFile('buildings'))('greenhouseWall');
    const fit: [number,number,number] = [1/1.3,2/1.9,.375/.3];
    const cornerBranch = greenhouseSection(source,fit,.3125);
    expect(cornerBranch.submeshes.map(mesh => mesh.materialSlot)).toEqual(source.submeshes.map(mesh => mesh.materialSlot));
    expect(cornerBranch.aabb![0]).toBeCloseTo(-.15625);
    expect(cornerBranch.aabb![3]).toBeCloseTo(.15625);
    assertMirrored(cornerBranch,2,()=>true);
  });

  it('projects each original wall palette at the same scale through turns and window cuts', async () => {
    const model = await modelFile('buildings');
    const patterns = ['wall','woodWall','brickWall'].map(kind => wallPattern(model(kind)));
    for (const {texture} of patterns) {
      const colors = new Set<number>();
      for (let i = 0; i < texture.data.length; i += 4) {
        const [r,g,b,a] = texture.data.subarray(i,i+4);
        colors.add((r!<<16)|(g!<<8)|b!);
        if (a !== 255) throw new Error(`Wall tile has an unpainted texel ${i/4}`);
      }
      expect(colors.size).toBeGreaterThan(8);
    }
    const [stone,wood,brick] = patterns.map(({texture}) => texture.data);
    expect(Buffer.compare(stone!,wood!)).not.toBe(0);
    expect(Buffer.compare(stone!,brick!)).not.toBe(0);

    const boxes = [
      {min:[-.5,0,-.1875],max:[.5,1.8125,.1875]},
      {min:[-.1875,0,.1875],max:[.1875,1.8125,.5]},
      {min:[-.375,1.5,-.1875],max:[.125,1.8125,.1875]},
    ] as const;
    for (const {min,max} of boxes) {
      const mesh = patternedWall({min:[...min],max:[...max]},patterns[0]!.cap,42 as AssetHandle<'material'>,undefined);
      const {position,normal,uv} = mesh.attributes as Record<'position' | 'normal' | 'uv',Float32Array>;
      for (let i = 0; i < 16; i++) {
        const [x,y,z] = position.subarray(3*i,3*i+3);
        expect([uv[2*i],uv[2*i+1]]).toEqual([(normal[3*i] ? z! : x!)+.5,1-y!]);
      }
      expect(Array.from(mesh.aabb!)).toEqual([...min,...max]);
    }
  });
});
