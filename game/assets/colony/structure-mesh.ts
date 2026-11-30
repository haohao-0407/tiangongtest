import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import { Materials } from '@forgeax/engine/render';
import type { AssetHandle, MeshAsset, TextureAsset } from '@forgeax/engine/types';
import { VOXEL_FACES } from '../voxel/mesh.ts';

type Point = [number, number, number];
type Color = [number, number, number, number];
type Box = { min: Point; max: Point };
type Vertex = { p: Point; n: Point; c: Color };
type Polygon = readonly Vertex[];
const EPSILON = 1e-6;

function vertexReader(mesh: MeshAsset) {
  const { position, normal, color } = mesh.attributes;
  if (!(position instanceof Float32Array) || !(normal instanceof Float32Array) || !(color instanceof Float32Array)) {
    throw new Error('Structure mesh must have float position, normal and RGBA color attributes');
  }
  return (i: number): Vertex => ({
    p: [position[3*i]!, position[3*i+1]!, position[3*i+2]!],
    n: [normal[3*i]!, normal[3*i+1]!, normal[3*i+2]!],
    c: [color[4*i]!, color[4*i+1]!, color[4*i+2]!, color[4*i+3]!],
  });
}

function triangleAt(mesh: MeshAsset, vertex: ReturnType<typeof vertexReader>, i: number) {
  return [vertex(mesh.indices![i]!), vertex(mesh.indices![i+1]!), vertex(mesh.indices![i+2]!)] as const;
}

function lerp<T extends Point | Color>(a: T, b: T, t: number): T {
  return a.map((value, i) => value + (b[i]! - value)*t) as T;
}

/** Clip through the authored swatches instead of resizing them at a cut. */
function clip(poly: Polygon, axis: 0 | 1 | 2, limit: number, sign: -1 | 1): Polygon {
  if (poly.every(v => (v.p[axis] - limit)*sign >= -EPSILON)) return poly;
  const result: Vertex[] = [];
  let a = poly[poly.length-1]!;
  for (const b of poly) {
    const aIn = (a.p[axis] - limit)*sign >= -EPSILON;
    const bIn = (b.p[axis] - limit)*sign >= -EPSILON;
    if (aIn !== bIn) {
      const t = (limit - a.p[axis]) / (b.p[axis] - a.p[axis]);
      if (t > 0 && t < 1) result.push({ p: lerp(a.p,b.p,t), n: lerp(a.n,b.n,t), c: lerp(a.c,b.c,t) });
    }
    if (bIn) result.push(b);
    a = b;
  }
  return result;
}

function mirror(poly: Polygon, x: 1 | -1, z: 1 | -1): Polygon {
  const result = poly.map(({p,n,c}): Vertex => ({ p:[p[0]*x,p[1],p[2]*z], n:[n[0]*x,n[1],n[2]*z], c }));
  return x === z ? result : result.reverse();
}

function recut(source: MeshAsset, cut: (triangle: Polygon) => Polygon[]): MeshAsset {
  const position: number[] = [], normal: number[] = [], color: number[] = [], indices: number[] = [];
  const submeshes = [];
  const vertices = new Map<string,number>();
  const addVertex = ({p,n,c}: Vertex) => {
    const key = `${p}/${n}/${c}`;
    const existing = vertices.get(key);
    if (existing !== undefined) return existing;
    const index = position.length / 3;
    position.push(...p); normal.push(...n); color.push(...c);
    vertices.set(key,index);
    return index;
  };
  const vertex = vertexReader(source);
  for (const section of source.submeshes) {
    const indexOffset = indices.length;
    for (let i = section.indexOffset; i < section.indexOffset + section.indexCount; i += 3) {
      for (const poly of cut(triangleAt(source,vertex,i))) {
        if (poly.length < 3) continue;
        const corners = poly.map(addVertex);
        for (let j = 1; j+1 < corners.length; j++) indices.push(corners[0]!,corners[j]!,corners[j+1]!);
      }
    }
    if (indices.length > indexOffset) submeshes.push({ indexOffset, indexCount: indices.length-indexOffset,
      topology: section.topology, materialSlot: section.materialSlot });
  }
  return createMeshBuilder({ attributes: { position: new Float32Array(position), normal: new Float32Array(normal),
    color: new Float32Array(color) }, indices, submeshes, materialSlots: source.materialSlots }).build().unwrap();
}

function onMirrorPlane(poly: Polygon, axis: 0 | 2): boolean {
  return poly.every(v => Math.abs(v.p[axis]) <= EPSILON);
}

export function symmetricFence(source: MeshAsset, corner: boolean): MeshAsset {
  return recut(source, triangle => {
    const half = clip(triangle,2,0,-1);
    if (half.length < 3 || onMirrorPlane(half,2)) return [];
    if (!corner) return [half,mirror(half,1,-1)];

    // The elbow opens toward +X/-Z. Its inner quarter contains both rails and
    // one quarter of the centre post. The post limits keep the mirrored rails on their own arms.
    const inner = clip(half,0,0,1);
    if (inner.length < 3 || onMirrorPlane(inner,0)) return [];
    const minX = source.aabb![0]!, maxZ = source.aabb![5]!;
    const xArm = clip(inner,2,minX,1);
    const zArm = clip(inner,0,maxZ,-1);
    const post = clip(zArm,2,minX,1);
    return [inner,mirror(xArm,1,-1),mirror(zArm,-1,1),mirror(post,-1,-1)];
  });
}

export function greenhouseSection(source: MeshAsset, fit: Point, length: number): MeshAsset {
  const jamb = .14;
  const end = length/2, middle = end-jamb;
  const inset = .5-end;
  const bands = [[-.5,-.5+jamb,inset],[-middle,middle,0],[.5-jamb,.5,-inset]] as const;
  return recut(source, triangle => {
    const front = clip(triangle,2,0,1);
    if (front.length < 3 || onMirrorPlane(front,2)) return [];
    const fitted = front.map(({p,n,c}): Vertex => {
      const outward = n.map((component, i) => component / fit[i]!) as Point;
      const magnitude = Math.hypot(...outward);
      return { p:p.map((v,i)=>v*fit[i]!) as Point, n:outward.map(v=>v/magnitude) as Point, c };
    });
    // Keep both outer posts at their full width and remove length from the panes.
    const sections = length >= 1-EPSILON ? [fitted] : bands.map(([lo,hi,shift]) =>
      clip(clip(fitted,0,lo,1),0,hi,-1).map(({p,n,c}): Vertex => ({p:[p[0]+shift,p[1],p[2]],n,c})));
    return sections.flatMap(poly => [poly,mirror(poly,1,-1)]);
  });
}

const WHITE: Color = [1,1,1,1];
const WALL_TILE_SIZE = 128;
const srgbByte = (linear: number) => Math.round(255 * (linear <= .0031308 ? linear*12.92 : 1.055*linear**(1/2.4)-.055));

export function wallPattern(source: MeshAsset): { texture: TextureAsset; cap: Color } {
  const size = WALL_TILE_SIZE;
  const data = new Uint8Array(size*size*4), depth = new Float32Array(size*size).fill(-Infinity);
  const vertex = vertexReader(source);
  const [x0,y0,,x1,y1] = source.aabb!;
  const toPixel = ({p}: Vertex) => [(p[0]-x0)/(x1-x0)*size, (y1-p[1])/(y1-y0)*size] as const;
  let cap = WHITE;
  for (let i = 0; i < source.indices!.length; i += 3) {
    const [a,b,c] = triangleAt(source,vertex,i);
    if (a.n[1] > .99 && a.p[1] >= y1-EPSILON) cap = a.c;
    if (a.n[2] <= 0) continue;
    const [ax,ay] = toPixel(a), [bx,by] = toPixel(b), [cx,cy] = toPixel(c);
    const area = (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
    if (Math.abs(area) < EPSILON) continue;
    const left = Math.max(0,Math.floor(Math.min(ax,bx,cx))), right = Math.min(size,Math.ceil(Math.max(ax,bx,cx)));
    const top = Math.max(0,Math.floor(Math.min(ay,by,cy))), bottom = Math.min(size,Math.ceil(Math.max(ay,by,cy)));
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const px = x+.5-ax, py = y+.5-ay;
      const v = (px*(cy-ay)-py*(cx-ax))/area, w = ((bx-ax)*py-(by-ay)*px)/area, u = 1-v-w;
      if (u < -EPSILON || v < -EPSILON || w < -EPSILON) continue;
      const pixel = y*size+x, z = u*a.p[2]+v*b.p[2]+w*c.p[2];
      if (z < depth[pixel]!-EPSILON) continue;
      depth[pixel] = z;
      for (let k = 0; k < 3; k++) data[4*pixel+k] = srgbByte(u*a.c[k]!+v*b.c[k]!+w*c.c[k]!);
      data[4*pixel+3] = 255;
    }
  }
  for (let i = 0; i < depth.length; i++) if (depth[i] === -Infinity) {
    data.set([srgbByte(cap[0]),srgbByte(cap[1]),srgbByte(cap[2]),255],i*4);
  }
  return { texture: { kind:'texture', shape:{viewDimension:'2d',extent:{width:size,height:size}},
    format:'rgba8unorm-srgb', colorSpace:'srgb', mips:{kind:'generate'}, data }, cap };
}

export function patternedWall(box: Box, cap: Color, material: AssetHandle<'material'>,
  capMaterial: MeshAsset['materialSlots'][number]['defaultMaterial']): MeshAsset {
  const position: number[] = [], normal: number[] = [], color: number[] = [], uv: number[] = [], indices: number[] = [];
  const sides = VOXEL_FACES.filter(({n}) => n[1] === 0), caps = VOXEL_FACES.filter(({n}) => n[1] !== 0);
  for (const {n,corners} of [...sides,...caps]) {
    const first = position.length / 3;
    for (const [dx,dy,dz] of corners) {
      const x = dx ? box.max[0] : box.min[0], y = dy ? box.max[1] : box.min[1], z = dz ? box.max[2] : box.min[2];
      position.push(x,y,z); normal.push(...n); color.push(...(n[1] ? cap : WHITE));
      // X/Z are relative to the full cell and Y to the wall base, also for window cuts.
      // Opposing faces use the same coordinates even though their outward normals differ.
      uv.push((n[0] ? z : x)+.5,1-y);
    }
    indices.push(first,first+1,first+2,first,first+2,first+3);
  }
  return createMeshBuilder({ attributes:{position:new Float32Array(position),normal:new Float32Array(normal),
    color:new Float32Array(color),uv:new Float32Array(uv)}, indices,
    submeshes:[{indexOffset:0,indexCount:24,materialSlot:0},{indexOffset:24,indexCount:12,materialSlot:1}],
    materialSlots:[{slotName:'Wall facing',defaultMaterial:material},{slotName:'Wall caps',defaultMaterial:capMaterial}],
  }).build().unwrap();
}

/** Reuse derived geometry across buildings, including matching window and connection cuts. */
export class StructureMeshes {
  private readonly meshes = new Map<string,AssetHandle<'mesh'>>();
  private readonly patterns = new Map<AssetHandle<'mesh'>,{texture:AssetHandle<'texture'>; material:AssetHandle<'material'>; cap:Color}>();
  private sampler?: AssetHandle<'sampler'>;

  constructor(private readonly assets: AssetRegistry) {}

  wall(handle: AssetHandle<'mesh'>, box: Box): AssetHandle<'mesh'> {
    const key = `wall:${handle}:${box.min}:${box.max}`;
    const cached = this.meshes.get(key);
    if (cached !== undefined) return cached;
    const source = this.assets.read(handle).unwrap();
    let pattern = this.patterns.get(handle);
    if (!pattern) {
      const {texture,cap} = wallPattern(source);
      const sampled = this.assets.create(texture).unwrap();
      this.sampler ??= this.assets.create({kind:'sampler',addressModeU:'repeat',addressModeV:'mirror-repeat',
        magFilter:'nearest',minFilter:'nearest',mipmapFilter:'linear'}).unwrap();
      const material = this.assets.create(Materials.standard({baseColor:[1,1,1,1],roughness:.88,metallic:0,
        baseColorTexture:{texture:sampled,sampler:this.sampler}})).unwrap();
      pattern = {texture:sampled,material,cap};
      this.patterns.set(handle,pattern);
    }
    const caps = source.materialSlots[source.submeshes[0]!.materialSlot]?.defaultMaterial;
    return this.add(key,patternedWall(box,pattern.cap,pattern.material,caps));
  }

  greenhouse(handle: AssetHandle<'mesh'>, fit: Point, length: number): AssetHandle<'mesh'> {
    const key = `greenhouse:${handle}:${length}`;
    return this.meshes.get(key) ?? this.add(key,greenhouseSection(this.assets.read(handle).unwrap(),fit,length));
  }

  fence(handle: AssetHandle<'mesh'>, corner: boolean): AssetHandle<'mesh'> {
    const key = `fence:${handle}`;
    return this.meshes.get(key) ?? this.add(key,symmetricFence(this.assets.read(handle).unwrap(),corner));
  }

  private add(key: string, mesh: MeshAsset): AssetHandle<'mesh'> {
    const handle = this.assets.create(mesh).unwrap();
    this.meshes.set(key,handle);
    return handle;
  }

  dispose() {
    for (const mesh of this.meshes.values()) this.assets.release(mesh).unwrap();
    for (const {material,texture} of this.patterns.values()) {
      this.assets.release(material).unwrap();
      this.assets.release(texture).unwrap();
    }
    if (this.sampler !== undefined) this.assets.release(this.sampler).unwrap();
    this.meshes.clear();
    this.patterns.clear();
  }
}
