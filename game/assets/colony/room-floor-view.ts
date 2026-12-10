import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import { MeshFilter, MeshRenderer, ShadowParticipation } from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import { BLOCK, type VoxelWorld } from '../voxel/model.ts';
import type { BuildingView, RoomFloorPlan } from './contracts.ts';

type FloorTile = readonly [x: number, y: number, z: number];
type Building = Pick<BuildingView, 'x' | 'y' | 'z' | 'complete'> & { kind: string };

function createFloorMesh(terrain: VoxelWorld, plan: RoomFloorPlan, covered: Set<string>, tiles: FloorTile[]) {
  const position: number[] = [], normal: number[] = [], color: number[] = [], indices: number[] = [];
  const addQuad = (left: number, right: number, front: number, back: number, y: number, tint: number) => {
    const first = position.length / 3;
    position.push(left,y,back, right,y,back, right,y,front, left,y,front);
    for (let i=0; i<4; i++) {
      normal.push(0,1,0);
      color.push(.44*tint,.24*tint,.115*tint,1);
    }
    indices.push(first,first+1,first+2,first,first+2,first+3);
  };
  const plankArea = (left: number, right: number, front: number, back: number, y: number) => {
    for (let row=front*4; row<back*4; row++) {
      const z = row/4;
      const offset = row % 2 ? .5 : 0;
      let x = left;
      while (x < right) {
        const board = Math.floor(x - offset);
        const end = Math.min(right, board + 1 + offset);
        const tint = .83 + ((Math.imul(board, 37) ^ Math.imul(row, 83)) >>> 0) % 18 / 100;
        addQuad(x,end,z+.018,z+.25,y,tint);
        addQuad(x,end,z,z+.018,y,tint*.61);
        x = end;
      }
    }
  };
  for (const [x,z] of plan.cells) {
    const y = terrain.terrainHeight(x,z);
    if (y < 1 || terrain.get(x,y,z) === BLOCK.Water) continue;
    const reachesWall = (dx: number, dz: number) => plan.boundaries.has(x+dx+(z+dz)*terrain.width) && terrain.terrainHeight(x+dx,z+dz) === y;
    const west = reachesWall(-1,0), east = reachesWall(1,0), north = reachesWall(0,-1), south = reachesWall(0,1);
    const surface = y + .009;
    if (!covered.has(`${x},${y},${z}`)) {
      tiles.push([x,y,z]);
      plankArea(x,x+1,z,z+1,surface);
    }
    if (west) plankArea(x-.5,x,z,z+1,surface);
    if (east) plankArea(x+1,x+1.5,z,z+1,surface);
    if (north) plankArea(x,x+1,z-.5,z,surface);
    if (south) plankArea(x,x+1,z+1,z+1.5,surface);
    if (west && north && reachesWall(-1,-1)) plankArea(x-.5,x,z-.5,z,surface);
    if (east && north && reachesWall(1,-1)) plankArea(x+1,x+1.5,z-.5,z,surface);
    if (west && south && reachesWall(-1,1)) plankArea(x-.5,x,z+1,z+1.5,surface);
    if (east && south && reachesWall(1,1)) plankArea(x+1,x+1.5,z+1,z+1.5,surface);
  }
  if (!position.length) return;
  return createMeshBuilder({ attributes: {
    position: new Float32Array(position), normal: new Float32Array(normal), color: new Float32Array(color),
  }, indices }).build().unwrap();
}

/** One decorative, shadow-receiving surface for all rooms in the current world. */
export class RoomFloorView {
  private source?: VoxelWorld;
  private revision = -1;
  private plan?: RoomFloorPlan;
  private placedFloors = '';
  private tiles: FloorTile[] = [];
  private mesh?: AssetHandle<'mesh'>;
  private entity?: EntityHandle;

  constructor(private readonly world: World, private readonly assets: AssetRegistry,
    private readonly material: AssetHandle<'material'>) {}

  update(terrain: VoxelWorld, plan: RoomFloorPlan | undefined, buildings: readonly Building[]) {
    const placedFloors = plan?.cells.length ? buildings.filter(b => b.complete && b.kind === 'floor')
      .map(b => `${b.x},${b.y},${b.z}`).join(';') : '';
    if (this.source === terrain && this.revision === terrain.revision && plan === this.plan && placedFloors === this.placedFloors) return;
    const tiles: FloorTile[] = [];
    const data = plan && createFloorMesh(terrain,plan,new Set(placedFloors.split(';')),tiles);
    if (!data) this.dispose();
    else if (this.mesh !== undefined) this.assets.replace(this.mesh,data).unwrap();
    else {
      this.mesh = this.assets.create(data).unwrap();
      this.entity = this.world.spawn(
        { component: Name, data: { value: '室内装饰木地板' } },
        { component: Transform, data: {} },
        { component: MeshFilter, data: { assetHandle: this.mesh } },
        { component: MeshRenderer, data: { materials: [this.material] } },
        { component: ShadowParticipation, data: { cast: false, receive: true } },
      ).unwrap();
    }
    this.source = terrain;
    this.revision = terrain.revision;
    this.plan = plan;
    this.placedFloors = placedFloors;
    this.tiles = tiles;
  }

  read() { return { tiles: this.tiles, mesh: this.mesh ?? null }; }

  dispose() {
    if (this.entity !== undefined) this.world.despawn(this.entity).unwrap();
    if (this.mesh !== undefined) this.assets.release(this.mesh).unwrap();
    this.entity = undefined;
    this.mesh = undefined;
    this.tiles = [];
  }
}
