import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const models = ['villagers', ...Array.from({length:16}, (_,i) =>
  'villagers/villager-' + String(i+2).padStart(2,'0')),
  'guide-merchant', 'chef-merchant', 'tailor-merchant', 'blacksmith-merchant'];

// Flat voxel faces should keep their geometric normal after conversion to glTF Y-up.
// Allow a small slope where the arms taper towards the wrist.
it.each(models)('%s has outward-facing unit normals', name => {
  const file = readFileSync(new URL('../../models/'+name+'.glb', import.meta.url));
  const size = file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString('utf8',20,20+size));
  const prim = gltf.meshes[0].primitives[0];
  const data = (id:number) => {
    const a = gltf.accessors[id], view = gltf.bufferViews[a.bufferView];
    const start = file.byteOffset+28+size+(view.byteOffset??0)+(a.byteOffset??0);
    const Type = a.componentType===5126 ? Float32Array : a.componentType===5125 ? Uint32Array : Uint16Array;
    const width = a.type==='VEC3' ? 3 : 1;
    expect(view.byteStride ?? width*Type.BYTES_PER_ELEMENT).toBe(width*Type.BYTES_PER_ELEMENT);
    return new Type(file.buffer,start,a.count*width);
  };
  const p=data(prim.attributes.POSITION), n=data(prim.attributes.NORMAL), indices=data(prim.indices);
  let bad=0;
  for(let i=0;i<indices.length;i+=3) {
    const a=3*indices[i]!, b=3*indices[i+1]!, c=3*indices[i+2]!;
    const u=[0,1,2].map(k=>p[b+k]!-p[a+k]!);
    const v=[0,1,2].map(k=>p[c+k]!-p[a+k]!);
    const x=u[1]!*v[2]!-u[2]!*v[1]!, y=u[2]!*v[0]!-u[0]!*v[2]!, z=u[0]!*v[1]!-u[1]!*v[0]!;
    const length=Math.hypot(x,y,z);
    if(!length) continue;
    if([a,b,c].some(k=>!(Math.abs(Math.hypot(n[k]!,n[k+1]!,n[k+2]!)-1)<.001 &&
      x*n[k]!+y*n[k+1]!+z*n[k+2]! > .99*length))) bad++;
  }
  expect(bad).toBe(0);
});
