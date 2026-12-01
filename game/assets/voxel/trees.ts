import balance from '../colony/resource-balance.json';
/** Natural vegetation has one identity; branches and crown are model parts, never loose blocks. */
export interface TreeInstance {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly trunkHeight: number;
  readonly crownRadius: number;
  readonly variant: number;
  readonly rotation: 0 | 1 | 2 | 3;
  readonly shape?: TreeShape;
}
export function treeWoodYield(tree: Pick<TreeInstance, 'trunkHeight'>): number {
  return tree.trunkHeight * balance.woodPerTrunkLevel;
}

export type TreeRole = 'trunk' | 'branch' | 'crown';
export const TREE_SHAPES = ['layered', 'broad', 'spire', 'leaning', 'forked'] as const;
export type TreeShape = typeof TREE_SHAPES[number];
export type TreePoint = [number, number, number];
export interface TreePart { min: TreePoint; max: TreePoint; role: TreeRole; tone: number }
export interface TreeCell { x: number; y: number; z: number; role: TreeRole }

/** Shared voxel-style model recipe. All positions are world-space and use 1/16-unit steps. */
export function treeParts(tree: TreeInstance): TreePart[] {
  const result: TreePart[] = [], h = tree.trunkHeight;
  const rotate = (x: number, z: number): [number, number] => {
    switch (tree.rotation) {
      case 1: return [-z, x];
      case 2: return [-x, -z];
      case 3: return [z, -x];
      default: return [x, z];
    }
  };
  const part = (x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,role:TreeRole,tone=0) => {
    const a=rotate(x0,z0),b=rotate(x1,z1);
    result.push({min:[tree.x+.5+Math.min(a[0],b[0]),tree.y+y0,tree.z+.5+Math.min(a[1],b[1])],
      max:[tree.x+.5+Math.max(a[0],b[0]),tree.y+y1,tree.z+.5+Math.max(a[1],b[1])],role,tone});
  };
  // A clipped tier uses a rectangular center and two smaller rectangular wings.
  const scale = tree.crownRadius / 2;
  const crown = (x0: number, z0: number, x1: number, z1: number, bottom: number, top: number, band: number, trim = 0, mottled = false) => {
    const tone = (band + tree.variant) % 3;
    part((x0 + trim) * scale, h + bottom, z0 * scale, (x1 - trim) * scale, h + top, z1 * scale, 'crown', tone);
    if (!trim) return;
    part(x0 * scale, h + bottom, (z0 + trim) * scale, (x0 + trim) * scale, h + top, (z1 - trim) * scale, 'crown', mottled ? (tone + 1) % 3 : tone);
    part((x1 - trim) * scale, h + bottom, (z0 + trim) * scale, x1 * scale, h + top, (z1 - trim) * scale, 'crown', mottled ? (tone + 2) % 3 : tone);
  };
  part(-.375, 0, -.3125, .375, .375, .3125, 'trunk');
  switch (tree.shape) {
    case 'broad':
      part(-.3125, .375, -.25, .3125, h + .125, .25, 'trunk', 1);
      part(-1.25, h - .875, -.1875, 1.25, h - .5625, .1875, 'branch', 1);
      crown(-1.5, -1.25, 1.5, 1.25, -.625, .125, 0, .375);
      crown(-2.125, -1.75, 2.125, 1.75, .125, .75, 1, .625);
      crown(-1.375, -1.25, 1.375, 1.25, .75, 1.125, 2);
      break;
    case 'spire':
      part(-.1875, .375, -.1875, .1875, h + .25, .1875, 'trunk', 1);
      part(-.125, h - .8125, -.6875, .125, h - .5625, .8125, 'branch');
      crown(-1.125, -1.375, 1.125, 1.375, -.625, .0625, 0, .375);
      crown(-.8125, -.875, .8125, .875, .0625, .5, 1);
      crown(-.9375, -1.0625, .9375, 1.0625, .5, 1.0625, 1);
      crown(-.625, -.6875, .625, .6875, 1.0625, 1.625, 2);
      crown(-.3125, -.375, .3125, .375, 1.625, 2, 2);
      break;
    case 'leaning':
      part(-.25, .375, -.25, .25, h - .4375, .25, 'trunk', 1);
      part(.125, h - .875, -.1875, 1.25, h - .4375, .1875, 'branch');
      part(.625, h - .625, -.1875, .9375, h + .125, .1875, 'branch', 1);
      crown(-1.375, -.875, .375, .875, -.6875, .0625, 0);
      crown(-.6875, -1.375, 1.875, 1.125, -.25, .75, 1, .375);
      crown(.0625, -1.125, 1.75, .875, .75, 1.4375, 2);
      crown(.4375, -.625, 1.125, .5, 1.4375, 1.75, 2);
      break;
    case 'forked':
      part(-.25, .375, -.25, .25, h - .5, .25, 'trunk', 1);
      part(-1.1875, h - 1, -.1875, 1.125, h - .75, .1875, 'branch');
      part(-1.1875, h - 1, -.1875, -.875, h + .125, .1875, 'branch', 1);
      part(.8125, h - 1, -.1875, 1.125, h + .5, .1875, 'branch', 1);
      crown(-1.875, -1.125, -.1875, 1.125, -.25, .5, 0);
      crown(-1.75, -.875, -.375, .875, .5, 1.25, 1);
      crown(.125, -1.375, 1.875, 1.375, .25, 1, 1);
      crown(.375, -1.125, 1.6875, .9375, 1, 1.5, 2);
      crown(.5625, -.625, 1.1875, .625, 1.5, 1.875, 2);
      break;
    default:
      part(-.25, .375, -.25, .25, h + .25, .25, 'trunk', 1);
      part(-1.0625,h-1.125,-.125,.125,h-.875,.125,'branch',0);
      part(-.125,h-.6875,-.125,1.125,h-.4375,.125,'branch',1);
      part(-.125,h-.375,-.125,.125,h-.125,.9375,'branch',0);
      crown(-1.5, -1.5, 1.5, 1.5, -1, -.25, 0, .5, true);
      crown(-2.125, -2.125, 2.125, 2.125, -.25, .75, 1, .625, true);
      crown(-1.75, -1.75, 1.75, 1.75, .75, 1.5, 2, .5, true);
      crown(-1.125, -1.125, 1.125, 1.125, 1.5, 2, 3, .375, true);
  }
  return result;
}

export function treeBounds(tree: TreeInstance): {min:TreePoint;max:TreePoint} {
  const parts=treeParts(tree);
  return {min:[0,1,2].map(i=>Math.min(...parts.map(p=>p.min[i]!))) as TreePoint,
    max:[0,1,2].map(i=>Math.max(...parts.map(p=>p.max[i]!))) as TreePoint};
}

/** Conservative grid occupancy for navigation/building checks; the renderer and picking use exact part boxes. */
export function treeCells(tree: TreeInstance): TreeCell[] {
  const cells=new Map<string,TreeCell>();
  for(const part of treeParts(tree))for(let y=Math.floor(part.min[1]);y<Math.ceil(part.max[1]-1e-8);y++)
    for(let z=Math.floor(part.min[2]);z<Math.ceil(part.max[2]-1e-8);z++)for(let x=Math.floor(part.min[0]);x<Math.ceil(part.max[0]-1e-8);x++){
      const key=`${x},${y},${z}`,existing=cells.get(key);
      if(!existing||existing.role==='crown'&&part.role!=='crown')cells.set(key,{x,y,z,role:part.role});
    }
  return [...cells.values()].sort((a,b)=>a.y-b.y||a.z-b.z||a.x-b.x);
}

/** Exact original generated vegetation footprint, used only to migrate v1/v2 voxel saves. */
export function legacyTreeCells(tree: TreeInstance): TreeCell[] {
  const cells=new Map<string,TreeCell>(),put=(x:number,y:number,z:number,role:TreeRole)=>cells.set(`${x},${y},${z}`,{x,y,z,role});
  for(let y=tree.y;y<tree.y+tree.trunkHeight;y++)put(tree.x,y,tree.z,'trunk');
  for(let dy=-1;dy<=2;dy++){
    const radius=dy===2?1:2,y=tree.y+tree.trunkHeight-1+dy;
    for(let dz=-radius;dz<=radius;dz++)for(let dx=-radius;dx<=radius;dx++)if(Math.abs(dx)+Math.abs(dz)<=radius+1&&!cells.has(`${tree.x+dx},${y},${tree.z+dz}`))put(tree.x+dx,y,tree.z+dz,'crown');
  }
  return [...cells.values()];
}
