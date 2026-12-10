import { footprintCells, type Footprint } from './zone-cells.ts';
import { buildCloudMesh } from './cloud-mesh.ts';
import { planningHeightColor } from './planning-height.ts';
import { PlanningGridPoses, type PlanningGridEntrance, type PlanningTilePose } from './planning-grid-entrance.ts';
import type { World, EntityHandle } from '@forgeax/engine/ecs';
import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import { createBoxGeometry } from '@forgeax/engine/geometry';
import { Materials, MeshFilter, MeshRenderer, ShadowParticipation } from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import { RenderQueue, type AssetHandle } from '@forgeax/engine/types';
import { CharacterView } from './character-view.ts';
import { extractionStationModel, type ColonyModels } from './colony-models.ts';
import { FARM_SOIL_HEIGHT, type CropCards } from './crop-cards.ts';
import { BLOCK, depositResource, type VoxelWorld } from '../voxel/model.ts';
import { buildChunkMesh } from '../voxel/mesh.ts';
import type { WallPanel } from '../voxel/pcg/facade.ts';
import { WALL_HEIGHT } from '../voxel/pcg/rules.ts';
import { BUILDING_DEFS, STORAGE_QUARTERS, buildingItemKind, isToolKind, type BuildingKind, type BuildingView, type CropKind, type PlayerInventorySlot, type StoredStack } from './contracts.ts';
import { buildingDimensions, CARDINALS, isRoomDoor, isRoomStructure, WALL_THICKNESS, wallSpans } from './buildings.ts';
import { StructureMeshes } from './structure-mesh.ts';
import { RoomFloorView } from './room-floor-view.ts';
import { cardLayers, isWarehouseCard, packageSize, warehouseSlotContents } from './warehouse.ts';
import { PLAZA_LAYERS, plazaPoint, smooth } from './plaza.ts';
import type { FinaleView, MerchantHousing, MerchantId, RoomFloorPlan, ZoneView } from './contracts.ts';
import { PointLight } from '@forgeax/engine/render';

type V3=[number,number,number];
type Rotation=[number,number,number,number];
const IDENTITY:Rotation=[0,0,0,1];
type Part = { material?: AssetHandle<'material'>; pendingDemolition?: true; light?: { intensity:number; range:number }; p: V3; s: V3; shadow?: boolean; receiveShadow?: boolean; rotation?: Rotation } &
  ({ c: string; mesh?: undefined } | { mesh: AssetHandle<'mesh'>; c?: undefined });
type ItemVisual = {
  mesh: AssetHandle<'mesh'>;
  material?: AssetHandle<'material'>;
  visual: 'card' | 'dirt-voxel' | 'building' | 'tool' | 'model';
};
type HeldItem = Pick<ItemVisual, 'mesh' | 'visual'> & { resource: string };
type PlanningTile = { entity: EntityHandle; transform: number[] };
type RenderPawn={id:string;name:string;position:V3;health:number;facing?:number;task?:string;job?:string;bag?:readonly PlayerInventorySlot[];bagSelected?:number;carrying?:Partial<Record<string,number>>};
type RenderBuilding={id:string;kind:string;x:number;y:number;z:number;w?:number;d?:number;h?:number;rotation?:number;connections?:number;doorOpen?:boolean;complete:boolean;progress:number;powered?:boolean;phase?:string;previousBoundary?:BuildingView['previousBoundary'];pendingDemolition?:true};
export type ColonyRenderState={
  merchants?: readonly MerchantHousing[];
  roomFloor?: RoomFloorPlan;
  colonists:RenderPawn[]; buildings:RenderBuilding[]; finale?:FinaleView;
  zones:(Pick<ZoneView,'id'|'kind'|'y'|'anchorHeight'> & Footprint)[];
  crops:{id?:string;x:number;y:number;z:number;growth:number;kind?:CropKind;planted?:boolean}[];
  items:{id:string;resource:string;amount:number;x:number;y:number;z:number;age?:number;scatter?:boolean}[];
  warehouseStacks:StoredStack[];
  selectedColonistId?:string|null;
  selectedBuildingId?:string|null;
  buildPreview?:RenderBuilding|null;
  showPlanningGrid?:boolean;
  hideClouds?:boolean;
};
const COLORS:Record<string,string>={
  wood:'#a97943',plank:'#c6995c',stoneBrick:'#8c928b',pigIron:'#684f4b',stone:'#9ca9a5',steel:'#899fae',medicine:'#ecf4dd',cloth:'#c2b3d9',silver:'#e5d69b',components:'#d0ad45',
  dark:'#2e4247',cream:'#f0ddba',blanket:'#568b9b',white:'#fff3d5',green:'#63935e',gold:'#e5c66f',blue:'#4d7d96',black:'#233135',
  light:'#c5e4cd',soil:'#7e563b',
  blueprint:'#75cece',zoneStock:'#75baca',selected:'#ecd78c',health:'#9fc174',bad:'#c56b55',
  playerMark:'#ffd76e', luggageStrap:'#473327', luggageTrim:'#987044',
};
const rgba=(hex:string):[number,number,number,number]=>{
  const n=parseInt(hex.slice(1),16);const f=(v:number)=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  return [f(((n>>16)&255)/255),f(((n>>8)&255)/255),f((n&255)/255),1];
};
// Tops of the three shelf boards in the authored mesh, from bottom to top.
const SHELF_BOARD_HEIGHTS = [.25,.80,1.35] as const;
const shelfFit = (w:number,d:number) => Math.max(w,d) === 1 ? 1/1.8 : 1;

const CLOUD_BASE_HEIGHT = 42;
const CLOUD_OFFSETS = [
  [0,0],
  [46,34],
  [-40,-32],
  [24,-50],
  [-52,40],
  [64,-8],
  [-8,54],
  [78,50],
  [-74,-10],
] as const;

/** Native meshes only. The simulation remains the authority; this layer never changes it. */
export class ColonyView {
  private cube:AssetHandle<'mesh'>;
  private readonly dirt: ItemVisual;
  private readonly itemBounds = new Map<AssetHandle<'mesh'>, { center: V3; size: number }>();
  private readonly residentItems = new Map<string, HeldItem>();
  private readonly structureMeshes:StructureMeshes;
  readonly roomFloor: RoomFloorView;
  private clouds?: { seed:string; meshes:AssetHandle<'mesh'>[] };
  private materials=new Map<string,AssetHandle<'material'>>();
  private groups=new Map<string,{signature:string;entities:EntityHandle[];transforms:number[][]}>();
  private planningTiles = new Map<number, PlanningTile>();
  private planningPoses = new PlanningGridPoses();
  private residents = new Map<string, CharacterView>();
  private merchants = new Map<MerchantId, CharacterView>();
  private cast?: Pick<ColonyRenderState,'colonists'|'merchants'|'selectedColonistId'|'finale'>;
  private plazaLights=new Map<string,EntityHandle[]>();
  constructor(private world:World, private assets:AssetRegistry, private terrain:()=>VoxelWorld,
    private readonly models:ColonyModels, private readonly cropCards:CropCards,
    private readonly windowedWalls:ReadonlyMap<string,WallPanel[]>, terrainMaterial:AssetHandle<'material'>){
    this.cube=assets.create(createBoxGeometry(1,1,1).unwrap()).unwrap();
    this.structureMeshes=new StructureMeshes(assets);
    this.roomFloor=new RoomFloorView(world,assets,terrainMaterial);
    const dirt = buildChunkMesh({ width: 1, height: 1, depth: 1,
      get: (x, y, z) => x === 0 && y === 0 && z === 0 ? BLOCK.Dirt : BLOCK.Air,
    }, { x: 0, y: 0, z: 0 })!;
    this.dirt = { mesh: assets.create(dirt).unwrap(), material: terrainMaterial, visual: 'dirt-voxel' };
  }
  private inventoryModel(resource: string): ItemVisual | undefined {
    if (resource === 'dirt') return this.dirt;
    const building = buildingItemKind(resource);
    if (building) {
      const model = this.models.building(building === 'extractionStation' ? extractionStationModel() : building);
      return model && { mesh: model.mesh, material: model.material, visual: 'building' };
    }
    const card = this.cropCards.carriedItemModel(resource);
    if (card) return { mesh: card.mesh, visual: 'card' };
    const mesh = this.cropCards.itemProp(resource);
    return mesh === undefined ? undefined : { mesh, visual: isToolKind(resource) ? 'tool' : 'model' };
  }
  private itemPart(item: ItemVisual, [x, y, z]: V3, span: number, facing: number, shadow = true): Part {
    let bounds = this.itemBounds.get(item.mesh);
    if (!bounds) {
      const [x0, y0, z0, x1, y1, z1] = this.assets.read(item.mesh).unwrap().aabb ?? [-.5, -.5, -.5, .5, .5, .5];
      bounds = { center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], size: Math.max(x1 - x0, y1 - y0, z1 - z0, .001) };
      this.itemBounds.set(item.mesh, bounds);
    }
    const [cx, cy, cz] = bounds.center;
    const scale = span / bounds.size, sin = Math.sin(facing), cos = Math.cos(facing);
    return { mesh: item.mesh, material: item.material, shadow,
      p: [x - scale * (cx * cos + cz * sin), y - cy * scale, z - scale * (cz * cos - cx * sin)],
      s: [scale, scale, scale], rotation: [0, Math.sin(facing / 2), 0, Math.cos(facing / 2)],
    };
  }
  private material(key:string):AssetHandle<'material'>{
    const existing=this.materials.get(key);if(existing)return existing;
    if (key.startsWith('demolition:')) {
      const source = key.slice('demolition:'.length);
      const original = rgba(source === 'mesh' ? '#ffffff' : COLORS[source] ?? source.replace('glow:', ''));
      const pink = rgba('#f69d9e');
      const mix = (channel:number) => original[channel]! * .24 + pink[channel]! * .76;
      const tinted = Materials.standard({baseColor:[mix(0),mix(1),mix(2),1],roughness:.86,
        emissive:[1,.32,.34],emissiveIntensity:.28});
      const handle = this.assets.create(tinted).unwrap();
      this.materials.set(key,handle);return handle;
    }
    const heat=key.startsWith('height:');
    const translucent=heat||['blueprint','zoneStock','selected'].includes(key);
    const c:[number,number,number,number]=key==='cloudHigh'?[.93,.95,.97,1]:rgba(heat?key.slice(7):COLORS[key]??key);
    if (key.startsWith('glow:')) {
      const glow=this.assets.create(Materials.unlit(rgba(key.slice(5)))).unwrap();
      this.materials.set(key,glow);return glow;
    }
    if(translucent)c[3]=heat?.85:key==='blueprint'?.35:.28;
    const value=translucent?Materials.unlit(c,{queue:RenderQueue.Transparent,renderState:{depthWriteEnabled:false,cullMode:'none',blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha',operation:'add'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}}}}):Materials.standard({baseColor:c,roughness:.86,metallic:key==='steel'?.3:0});
    const handle=this.assets.create(value).unwrap();this.materials.set(key,handle);return handle;
  }
  private partMaterials(p:Part):AssetHandle<'material'>[]{
    if (!p.pendingDemolition) return p.mesh===undefined ? [this.material(p.c)] : p.material===undefined ? [] : [p.material];
    const tinted = this.material(`demolition:${p.c ?? 'mesh'}`);
    // Mesh slots without an explicit override keep their authored material.
    const slots = p.mesh===undefined ? 1 : this.assets.read(p.mesh).unwrap().materialSlots.length;
    return Array.from({length:Math.max(1,slots)},()=>tinted);
  }
  private put(key:string,parts:Part[],active?:Set<string>,signature='',rotation=IDENTITY){
    active?.add(key);let group=this.groups.get(key);
    const sig=signature||parts.map(p=>`${p.pendingDemolition?'demolition:':''}${p.mesh??p.c}`).join('|');
    if(group&&(group.signature!==sig||group.entities.length!==parts.length)){for(const e of group.entities)this.world.despawn(e).unwrap();this.groups.delete(key);group=undefined;}
    if(!group){
      group={signature:sig,transforms:parts.map(p=>[...p.p,...p.s,...(p.rotation??rotation)]),entities:parts.map((p,i)=>this.world.spawn(
        {component:Name,data:{value:`${key}/${i}`}},{component:Transform,data:{pos:p.p,scale:p.s,quat:p.rotation??rotation}},
        {component:MeshFilter,data:{assetHandle:p.mesh??this.cube}},{component:MeshRenderer,data:{materials:this.partMaterials(p)}},
        {component:ShadowParticipation,data:{cast:p.shadow!==false,receive:p.receiveShadow!==false}},
        ...(p.light ? [{component:PointLight,data:{color:[1,.57,.24],...p.light}}] : []),
      ).unwrap())};this.groups.set(key,group);
    }else for(let i=0;i<parts.length;i++){
      const p=parts[i]!,q=p.rotation??rotation,next=[...p.p,...p.s,...q];
      if(next.some((n,j)=>n!==group!.transforms[i]![j])){this.world.set(group.entities[i]!,Transform,{pos:p.p,scale:p.s,quat:q}).unwrap();group.transforms[i]=next;}
    }
  }
  private renderClouds(time:number,active:Set<string>){
    const DRIFT_X=1.1, DRIFT_Z=0.4;
    const CX=128, CZ=128;
    const seed=this.terrain().seed;
    const previous=this.clouds;
    const clouds=previous?.seed===seed ? previous : {
      seed,
      meshes:CLOUD_OFFSETS.map((_,index)=>this.assets.create(buildCloudMesh(seed,index)).unwrap()),
    };
    const wrap=(v:number)=>((v%256)+256)%256;
    const material=this.material('cloudHigh');
    const parts=CLOUD_OFFSETS.map(([x,z],index):Part=>({
      p:[wrap(CX+x+time*DRIFT_X),CLOUD_BASE_HEIGHT,wrap(CZ+z+time*DRIFT_Z)],
      s:[1,1,1],
      mesh:clouds.meshes[index]!,
      material,
      shadow:false,
      receiveShadow:false,
    }));
    this.put('云影',parts,active,seed);
    this.clouds=clouds;
    if(previous!==clouds) for(const mesh of previous?.meshes??[]) this.assets.release(mesh).unwrap();
  }

  private buildingGeometry(b: RenderBuilding, scale=1, fenceConnections=0): Part[] {
    const w=b.w??1,d=b.d??1,h=b.h??1,x=b.x+w/2,y=b.y,z=b.z+d/2;
    const rotation=b.rotation??0,ghost=b.id==='placement-preview';
    const parts:Part[]=[];
    if (b.kind==='campfirePlaza') {
      const q:Rotation=[0,Math.sin(-rotation*Math.PI/4),0,Math.cos(-rotation*Math.PI/4)];
      for (const [layer,at] of PLAZA_LAYERS) if (ghost || b.complete || b.progress>=at) {
        const mesh = this.models.plaza(layer);
        if (mesh !== undefined) parts.push({mesh,p:[x,y+.065*scale,z],s:[scale,scale,scale],rotation:rotation ? q : undefined,shadow:!ghost});
      }
      if (!parts.length || !b.complete && !ghost) {
        parts.push({p:[x,y+.031,z],s:[w,.055,d],c:'blueprint',shadow:false});
      }
      return parts;
    }
    let modelKind=b.kind;
    if(b.kind==='extractionStation'){
      const block=this.terrain().get(Math.floor(b.x),Math.floor(y)-1,Math.floor(b.z));
      modelKind=extractionStationModel(depositResource(block));
    } else if(b.kind==='door' && b.doorOpen) modelKind='doorOpen';
    const model=this.models.building(modelKind);
    const plan=ghost || !b.complete;
    const wallPart=(mesh:AssetHandle<'mesh'>,min:V3,max:V3):Part=>({
      mesh:this.structureMeshes.wall(mesh,{min:[min[0]-x,min[1]-y,min[2]-z],max:[max[0]-x,max[1]-y,max[2]-z]}),
      p:[x,y,z],s:[scale,scale,scale],shadow:!ghost,
    });
    if(b.connections!==undefined && !isRoomDoor(b.kind)){
      const stone=b.kind==='wall',height=stone?WALL_HEIGHT:h;
      const thickness=WALL_THICKNESS;
      const panels=stone && !plan && this.windowedWalls.get(b.id);
      for(const {axis,offset,length} of wallSpans(b.connections,rotation,thickness)){
        const alongX=axis==='x',cx=x+(alongX?offset:0),cz=z+(alongX?0:offset);
        const width=alongX?length:thickness,depth=alongX?thickness:length;
        if(plan || !model){
          parts.push({p:[cx,y+height/2,cz],s:[width,height,depth],c:'blueprint',shadow:false});
        }else if(b.kind==='greenhouseWall'){
          parts.push({mesh:this.structureMeshes.greenhouse(model.mesh,model.scale,length),p:[cx,y,cz],s:[1,1,1],
            rotation:alongX?undefined:[0,-Math.SQRT1_2,0,Math.SQRT1_2]});
        }else if(panels){
          // Intersect every branch with the original facade solids. Even a new tee
          // entering a window cell must leave its glass and opening exposed.
          for(const {min,max} of panels){
            const x0=Math.max(min[0],cx-width/2),x1=Math.min(max[0],cx+width/2);
            const z0=Math.max(min[2],cz-depth/2),z1=Math.min(max[2],cz+depth/2);
            if(x0<x1 && z0<z1) parts.push(wallPart(model.mesh,[x0,min[1],z0],[x1,max[1],z1]));
          }
        }else{
          parts.push(wallPart(model.mesh,[cx-width/2,y,cz-depth/2],[cx+width/2,y+height,cz+depth/2]));
        }
      }
      if(!plan) return parts;
    }
    if(plan && b.connections!==undefined && isRoomDoor(b.kind)){
      // The two jambs and lintel distinguish a door in a continuous blueprint.
      const vertical=rotation%2===1;
      for(const [along,up,width,height] of [[-.43,h/2,.14,h],[.43,h/2,.14,h],[0,h-.09,.72,.18]] as const)
        parts.push({p:[x+(vertical?0:along),y+up,z+(vertical?along:0)],
          s:[vertical?.2:width,height,vertical?width:.2],c:'blueprint',shadow:false});
    }
    if(plan && b.connections!==undefined){
      if(!ghost && b.progress>0) parts.push({p:[x,y+h+.02,z],s:[.8*b.progress,.05,.07],c:'light',shadow:false});
      return parts;
    }
    if (b.kind==='fence' && model && (b.complete || ghost)) {
      const edge = (turn:number, offset:number, width:number, corner=false, section=model, depth=model.scale[2]) => {
        const direction = (rotation+turn)%4, angle = -direction*Math.PI/4;
        const [dx,dz] = CARDINALS[direction]!;
        parts.push({mesh:this.structureMeshes.fence(section.mesh,corner),material:section.material,p:[x+dx*offset*scale,y,z+dz*offset*scale],
          s:[width*scale,model.scale[1]*scale,depth*scale],shadow:!ghost,
          rotation:direction ? [0,Math.sin(angle),0,Math.cos(angle)] : undefined});
      };
      // Authored elbow opens toward +X/-Z. Its corner post is the cell centre.
      for(let turn=0;turn<4;turn++) if(fenceConnections===((1<<turn)|(1<<((turn+3)%4)))) {
        const corner = this.models.building('fenceCorner');
        if (corner) {
          edge(turn,0,.5/1.76,true,corner,.5/1.76);
          return parts;
        }
        // Draw the connected straight sections until the authored corner is ready.
        break;
      }
      if(!fenceConnections || fenceConnections===5 || fenceConnections===10) {
        edge(fenceConnections===10 ? 1 : 0,0,model.scale[0]);
      } else {
        for(let turn=0;turn<4;turn++) if(fenceConnections & (1<<turn))
          edge(turn,.25,model.scale[0]/2);
      }
      return parts;
    }
    const openWithoutModel=b.doorOpen && (b.kind==='stoneDoor'||b.kind==='autoDoor'||b.kind==='pastureGate');
    if(model && (b.complete || ghost) && !openWithoutModel){
      const angle=-rotation*Math.PI/4;
      const q:Rotation|undefined=rotation ? [0,Math.sin(angle),0,Math.cos(angle)] : undefined;
      const body={mesh:model.mesh,material:model.material,rotation:q,shadow:!ghost};
      if(b.kind==='wall'){
        const panels=this.windowedWalls.get(b.id) ?? [{min:[b.x,y,b.z],max:[b.x+w,y+WALL_HEIGHT,b.z+d]}];
        for(const {min,max} of panels) parts.push(wallPart(model.mesh,min,max));
      }else{
        const [sx,sy,sz]=model.scale;
        const fit=scale*(b.kind==='shelf' ? shelfFit(w,d) : 1);
        // The authored frame sits at local Z=-.405 (including the open-leaf model).
        const offset=isRoomDoor(b.kind) && b.connections!==undefined ? .405*sz*fit : 0;
        parts.push({...body,p:[x-CARDINALS[rotation]![1]*offset,y+(b.kind==='chandelier' ? 2*fit : 0),z+CARDINALS[rotation]![0]*offset],s:[sx*fit,sy*fit,sz*fit]});
      }
      if(b.complete && !ghost && scale===1) {
        // Place the live power indication on the first authored status segment.
        const status = b.kind==='solar' ? [-.04,.44,.773] : b.kind==='cooler'
          ? [.00,1.77,.116] : b.kind==='battery' ? [-.42,.72,.546] : undefined;
        if(status) {
          const [cx,cz]=CARDINALS[rotation]!, [sx,sy,sz]=model.scale;
          const dx=status[0]!*sx,dz=status[2]!*sz;
          parts.push({p:[x+cx*dx-cz*dz,y+status[1]!*sy,z+cz*dx+cx*dz],
            s:[.075*sx,.10*sy,.02*sz],rotation:q,c:b.powered?'glow:#7cdb76':'bad',shadow:false});
        }
        // A small luminous core casts light at the actual flame or pane.
        const light=b.kind==='torch' ? [0,1.09,.21,12,4]
          : b.kind==='floorLamp' && b.powered ? [.3375,3.125,0,30,6]
          : b.kind==='chandelier' && b.powered ? [0,1.48,0,16,4] : undefined;
        if(light) {
          const [dx,dy,dz,intensity,range]=light as [number,number,number,number,number];
          const [cx,cz]=CARDINALS[rotation]!;
          parts.push({p:[x+cx*dx-cz*dz,y+dy,z+cz*dx+cx*dz],s:[.045,.045,.045],
            c:'glow:#ffcf78',shadow:false,light:{intensity,range}});
        }
      }
      return parts;
    }
    const part=(dx:number,dy:number,dz:number,sx:number,sy:number,sz:number,c:string,shadow=true)=>{
      const rx=rotation===1?-dz:rotation===2?-dx:rotation===3?dz:dx;
      const rz=rotation===1?dx:rotation===2?-dz:rotation===3?-dx:dz;
      parts.push({p:[x+rx*scale,y+dy*scale,z+rz*scale],
        s:rotation%2?[sz*scale,sy*scale,sx*scale]:[sx*scale,sy*scale,sz*scale],c:ghost?'blueprint':c,shadow:ghost?false:shadow});
    };
    if(!b.complete&&!ghost){
      // Blueprint bounds are already in world orientation.
      parts.push({p:[x,y+h/2,z],s:[w-.14,h-.1,d-.14],c:'blueprint',shadow:false});
      parts.push({p:[x,y+.02,z],s:[w-.02,.035,d-.02],c:b.phase==='preparingTerrain'?'selected':'zoneStock',shadow:false});
      parts.push({p:[x,y+h+.02,z],s:[w*.8*Math.max(.02,Math.min(1,b.progress)),.06,.07],c:'light',shadow:false});
    }
    else switch(b.kind){
      case 'extractionStation':
        for(const dx of [-.36,.36]) part(dx,.46,.13,.12,.92,.16,'wood');
        part(0,.93,.13,.90,.12,.20,'plank');
        part(.1,.65,.13,.045,.48,.045,'dark');
        part(.1,.34,.13,.29,.22,.27,'steel');
        for(const dz of [-.30,-.05]) part(-.13,.14,dz,.55,.20,.06,'plank');
        break;
      case 'door':
      case 'stoneDoor': {
        const finish=b.kind==='stoneDoor'?'stone':'wood';
        for(const dx of [-.45,.45])part(dx,h/2,0,.10,h,.18,finish);
        part(0,h-.08,0,.8,.16,.18,finish);
        if(b.doorOpen)part(-.38,(h-.16)/2,.32,.12,h-.16,.68,finish);
        else part(0,(h-.16)/2,0,.8,h-.16,.12,finish);
        break;
      }
      case 'autoDoor':
        for(const dx of [-.44,.44])part(dx,h/2,0,.12,h,.21,'steel');
        part(0,h-.09,0,.8,.18,.21,'steel');
        const leafHeight=h-.18;
        if(b.doorOpen)for(const dx of [-.36,.36])part(dx,leafHeight/2,0,.11,leafHeight,.12,'#486a83');
        else part(0,leafHeight/2,0,.77,leafHeight,.12,'#486a83');
        part(.35,h-.087,.115,.055,.04,.02,b.powered?'glow:#7cdb76':'bad',false);
        break;
      case 'pastureGate': {
        // Match the authored gate's width and height. Keep both posts fixed while the leaf swings.
        for(const dx of [-.43,.43])part(dx,.32,0,.12,.64,.14,'#986037');
        for(const rail of [.21,.45]){
          if(b.doorOpen)part(-.37,rail,.35,.08,.09,.73,'#b67543');
          else part(0,rail,0,.78,.09,.08,'#b67543');
        }
        if(b.doorOpen)part(-.37,.33,.69,.09,.39,.07,'#986037');
        else part(.33,.33,0,.07,.39,.09,'#986037');
        break;
      }
      case 'floor':part(0,.025,0,.98,.05,.98,'wood');break;
      default:{
        // 没有对应模型的设施继续使用建造目录中的颜色。
        const def=BUILDING_DEFS[b.kind as BuildingKind];
        const hex=def?`#${def.color.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('')}`:'#8a8a8a';
        const hh=def?.height??0.9;
        part(0,hh/2,0,w*.82,hh,d*.82,hex);
        part(0,hh+.03,0,w*.88,.06,d*.88,'cream',false);
        break;
      }
    }
    return parts;
  }
  private drawStoredStack(contents:StoredStack[],shelf:RenderBuilding|undefined,active:Set<string>):void {
    const stack=contents[0]!;
    const fit=shelf ? shelfFit(shelf.w??1,shelf.d??1) : 1;
    const yaw=-(shelf?.rotation??0)*Math.PI/2;
    const sin=Math.sin(yaw/2), cos=Math.cos(yaw/2);
    const rotation:Rotation=[0,sin,0,cos];
    const quarter=stack.slot%STORAGE_QUARTERS, size=packageSize(stack.resource);
    const bayWidth=(shelf ? .76 : 1)*fit, bayDepth=(shelf ? .68 : 1)*fit;
    const width=bayWidth*(size===1 ? .5 : 1);
    const depth=bayDepth*(size===4 ? 1 : .5);
    let offsetX=quarter%2===0 ? -bayWidth/2+width/2 : bayWidth/4;
    let offsetZ=quarter<2 ? -bayDepth/2+depth/2 : bayDepth/4;
    let x=stack.x+.5,z=stack.z+.5,y=this.terrain().terrainHeight(stack.x,stack.z);
    let key=`仓储地堆/${stack.x},${stack.z}/${stack.slot}`;
    if (shelf) {
      const bay=Math.floor(stack.slot/STORAGE_QUARTERS);
      offsetX+=(bay%2===0 ? -.42 : .42)*fit;
      x=shelf.x+(shelf.w??1)/2;
      z=shelf.z+(shelf.d??1)/2;
      y=shelf.y+SHELF_BOARD_HEIGHTS[Math.floor(bay/2)]!*fit;
      key=`货架物资/${shelf.id}/${stack.slot}`;
    }
    const at=(dx:number,dy:number,dz:number):V3 => [
      x+(offsetX+dx)*Math.cos(yaw)+(offsetZ+dz)*Math.sin(yaw),
      y+dy,
      z-(offsetX+dx)*Math.sin(yaw)+(offsetZ+dz)*Math.cos(yaw),
    ];
    const parts:Part[]=[];
    const box=(dx:number,dy:number,dz:number,w:number,h:number,d:number,c:string) =>
      parts.push({p:at(dx,dy,dz),s:[w,h,d],c});

    if (stack.resource === 'dirt') {
      const span = Math.min(width * .90, depth * .90, (shelf ? .37 : .55) * fit);
      parts.push(this.itemPart(this.dirt, at(0, span / 2, 0), span, yaw));
    } else if (isWarehouseCard(stack.resource)) {
      const cards=[...contents].sort((a,b) => b.count-a.count);
      const layers=cardLayers(contents.reduce((total,item) => total+item.count,0));
      const cardSize=width*.91;
      for (let layer=0;layer<layers;layer++) {
        const model=this.cropCards.itemModel(cards[layer%cards.length]!.resource);
        const height=-(model?.bottom??-.5)*cardSize;
        const offset=layer-(layers-1)/2;
        const dx=offset*width*.025, dz=offset*depth*.155;
        if (model) parts.push({p:at(dx,height,dz),s:[cardSize,cardSize,cardSize],mesh:model.mesh});
        else box(dx,height,dz,cardSize,cardSize,.012*fit,'cream');
      }
    } else {
      const w=width*.90, d=depth*.90;
      const height=(size===4 ? shelf ? .37 : .55 : size===2 ? .31 : .22)*fit;
      const color=COLORS[stack.resource] ? stack.resource : 'gold';
      box(0,height/2,0,w,height,d,color);
      box(0,height*.73,0,w*1.025,.022*fit,d*1.025,'luggageTrim');
      for (const side of [-1,1]) {
        box(side*w*.29,height+.005*fit,0,w*.10,.018*fit,d*1.03,'luggageStrap');
        box(side*w*.29,height*.50,d*.515,w*.10,height,.02*fit,'luggageStrap');
      }
      box(0,height+.035*fit,0,w*.24,.032*fit,d*.15,'luggageStrap');
    }
    this.put(key,parts,active,`${stack.resource}:${parts.map(part=>part.mesh??part.c).join('|')}`,rotation);
  }

  private plazaEffects(b:RenderBuilding, clock:number, finale:FinaleView|undefined, active:Set<string>){
    const site={x:b.x,y:b.y+.065,z:b.z,w:b.w!,d:b.d!,rotation:(b.rotation??0) as 0|1|2|3};
    const turn=-site.rotation*Math.PI/4, rotation:Rotation=[0,Math.sin(turn),0,Math.cos(turn)];
    const at=(x:number,y:number,z:number)=>plazaPoint(site,x,y,z);
    const parts:Part[]=[];
    const addMesh=(layer:string,x=0,y=0,z=0,sy=1)=>{
      const mesh=this.models.plaza(layer);
      if(mesh!==undefined) parts.push({mesh,p:at(x,y,z),rotation,s:[1,sy,1],shadow:false});
    };
    addMesh('flames',0,0,0,1+.12*Math.sin(clock*6)+.055*Math.sin(clock*13));
    const t=finale?.phase==='show' ? finale.elapsed : -1;
    if (finale?.phase === 'gathering') {
      // Start the short-lived show effects while the guests are still walking in.
      for (const layer of ['sky', 'title', 'meteor']) this.models.plaza(layer);
    }
    if (finale && finale.phase!=='departing' && (finale.phase==='show' || finale.elapsed>=3)) {
      addMesh('sky');
      if (t>=1.4) addMesh('title',0,-3.8*(1-smooth((t-1.4)/3.6)),0);
      if (t>=9.9 && t<11.2) {
        const travel=(t-10.5)/1.3;
        addMesh('meteor',-travel*24,-travel*6,0);
      }
    }
    this.put('晚会布景/'+b.id,parts,active);
    // Fixed-size emitter pools give each spark a repeatable lifetime without
    // allocating new entities on every respawn.
    const sparks:Part[]=[];
    for(let i=0;i<24;i++){
      const life=(clock*.69+i*.618034)%1, a=i*2.39996+life*.7, r=.2+life*(.28+(i%5)*.08);
      const size=.085*(1-life*.66);
      sparks.push({p:at(r*Math.cos(a),.9+2.6*life,r*Math.sin(a)),s:[size,size,size],
        c:i%3?'glow:#ffb649':'glow:#ffe59a',shadow:false});
    }
    this.put('篝火火星/'+b.id,sparks,active);
    if (t>=0 && t<12) {
      const ribbons:Part[]=[];
      const colors=['glow:#df7989','glow:#65c7ce','glow:#f1be72','glow:#ab90d6'];
      for(let i=0;i<96;i++){
        const age=t-(i%36)*.19, life=Math.max(0,age)%4.8/4.8;
        const size=.12;
        const visible=age>=0 && age-life*4.8+(i%36)*.19<7;
        const a=i*2.39996+life*4;
        ribbons.push({p:at(((i*47)%97)/97*23-11.5+Math.sin(a)*.46,8.4*(1-life)+.2,((i*37)%89)/89*18-9+Math.cos(a)*.36),
          s:[visible?size:0,visible?size*1.6:0,visible?size*.64:0],c:colors[i%4]!,shadow:false});
      }
      this.put('晚会彩带/'+b.id,ribbons,active);
    }
    let lights=this.plazaLights.get(b.id);
    if (!lights) {
      lights=[[0,2.6,0],[-7.7,2,0],[7.7,2,0]].map(([x,y,z],i)=>this.world.spawn(
        {component:Name,data:{value:'篝火晚会暖光/'+i}},{component:Transform,data:{pos:at(x,y,z)}},
        {component:PointLight,data:{color:[1,.48,.2],intensity:i?12:85,range:i?6:13}}).unwrap());
      this.plazaLights.set(b.id,lights);
    }
    this.world.set(lights[0]!,PointLight,{intensity:86+12*Math.sin(clock*5.7)}).unwrap();
  }

  /**
   * 广场雕塑：篝火广场完工后，立在舞台对面中轴上的体素纪念碑。
   *
   * 为什么用方块拼：这个场景里除了 plaza/buildings 那几个 glb，其余物件
   * 都是 COLORS 里的纯色方块。雕塑要是塞一个外来模型，风格会立刻跳出来；
   * 用同样的方块和材质键，它才像是这个广场自己长出来的。
   *
   * 位置是量出来的，不是估的。按 campfire-plaza.glb 的顶点分布：
   *  - 舞台在局部 -Z（z≈-9.9..-6.3），宴席与座椅最远到 z≈3.2，篝火圆心在 z≈0；
   *  - 入口门楼在 z≈9.5（x±3.23、高 3.48），门楼上方还有一排灯笼（y≈3.4..3.8）；
   *  - 中轴 z=1.5..9.0 之间除宾客站位外完全空着。
   * 宾客站位来自 gatheringSpot，中轴上会用到 z=4.5 与 z=6.5 两处，所以碑身放
   * z=7.8：离 6.5 的宾客 0.4m、离门楼 0.9m，两头都不打架。总高控制在 3.1，
   * 低于门楼，不会戳进灯笼里。
   *
   * 占地（局部 |x|<0.9、z≈6.9..8.7）同时写进了 `plazaObstacle`，居民会绕行，
   * 也不会有人把建筑盖在碑上。
   */
  private plazaSculpture(b:RenderBuilding, clock:number, active:Set<string>){
    const site={x:b.x,y:b.y+.065,z:b.z,w:b.w!,d:b.d!,rotation:(b.rotation??0) as 0|1|2|3};
    const turn=-site.rotation*Math.PI/4, rotation:Rotation=[0,Math.sin(turn),0,Math.cos(turn)];
    // 局部 +Z 偏移：碑立在广场中轴上、篝火正对面、入口门楼之前。
    const SZ=7.8;
    const at=(x:number,y:number,z:number)=>plazaPoint(site,x,y,z+SZ);
    const parts:Part[]=[];
    const block=(lx:number,ly:number,lz:number,w:number,h:number,d:number,c:string,shadow=true)=>{
      parts.push({p:at(lx,ly,lz),s:[w,h,d],c,rotation,shadow});
    };
    // 三级基座，逐层收窄（最外圈 1.8m，正好落在宾客站位之外）
    block(0,.11,0,1.80,.22,1.80,'stone');
    block(0,.31,0,1.44,.18,1.44,'stone');
    block(0,.46,0,1.10,.12,1.10,'dark');
    // 碑身 + 金色束带
    block(0,1.00,0,.72,.96,.72,'cream');
    block(0,1.53,0,.86,.09,.86,'gold');
    // 收颈 + 立柱
    block(0,1.62,0,.44,.10,.44,'gold');
    block(0,2.03,0,.30,.72,.30,'cream');
    // 顶部徽记：中心亮块会轻微呼吸，四向短臂拼成一个十字星
    const pulse=.9+.1*Math.sin(clock*2.2);
    block(0,2.62,0,.42*pulse,.42*pulse,.42*pulse,'glow:#ffe59a',false);
    block(.34,2.62,0,.26,.22,.22,'gold',false);
    block(-.34,2.62,0,.26,.22,.22,'gold',false);
    block(0,2.62,.34,.22,.22,.26,'gold',false);
    block(0,2.62,-.34,.22,.22,.26,'gold',false);
    block(0,2.95,0,.12,.30,.12,'gold',false);
    // 基座四角的小灯，夜里给入口补一点暖光
    for(const [sx,sz] of [[1,1],[1,-1],[-1,1],[-1,-1]] as [number,number][]){
      block(sx*.60,.52,sz*.60,.16,.26,.16,'glow:#ffb649',false);
    }
    this.put('广场雕塑/'+b.id,parts,active);
  }

  update(state:ColonyRenderState,time:number){
    const active=new Set<string>();
    this.roomFloor.update(this.terrain(), state.roomFloor, state.buildings);
    this.cast = state;
    if (!state.finale && !state.hideClouds) this.renderClouds(time, active);
    for (const [id,lights] of this.plazaLights) if (!state.buildings.some(b=>b.id===id && b.complete)) {
      for (const e of lights) this.world.despawn(e).unwrap();
      this.plazaLights.delete(id);
    }
    const present = new Set(state.colonists.map(resident => resident.id));
    for (const [id, actor] of this.merchants) if (!state.merchants?.some(m=>m.npcId===id)) {
      actor.dispose();
      this.merchants.delete(id);
    }
    for (const {npcId:id} of state.merchants ?? []) active.add('商人/' + id);
    for (const [id, actor] of this.residents) if (!present.has(id)) {
      actor.dispose();
      this.residents.delete(id);
      this.residentItems.delete(id);
    }
    for (const id of present) active.add('居民/' + id);
    const builtFenceCells=new Map<string,RenderBuilding>();
    for(const plan of state.buildings){
      const boundary=plan.previousBoundary ?? plan;
      if((plan.complete || plan.previousBoundary) && (boundary.kind==='fence' || boundary.kind==='pastureGate')){
        builtFenceCells.set(`${plan.x},${plan.z}`,plan.previousBoundary ? {...plan,...boundary,complete:true} : plan);
      }
    }
    for(const plan of state.buildPreview?[...state.buildings,state.buildPreview]:state.buildings){
      const b=plan.previousBoundary ? {...plan,...plan.previousBoundary,complete:true} : plan;
      const w=b.w??1,d=b.d??1,h=b.h??1,x=b.x+w/2,y=b.y,z=b.z+d/2,rotation=b.rotation??0;
      const ghost=b.id==='placement-preview';
      let fenceConnections=0;
      const stepPosts:Part[]=[];
      if (b.kind==='fence' && (b.complete || ghost)) {
        for (let side=0;side<CARDINALS.length;side++) {
          const direction=(side+rotation)%4;
          const [dx,dz]=CARDINALS[direction]!;
          const neighbor=builtFenceCells.get(`${b.x+dx},${b.z+dz}`);
          if(!neighbor)continue;
          const rise=neighbor.y-y;
          const gate=neighbor.kind==='pastureGate';
          if(rise!==0 && gate && direction%2!==(neighbor.rotation??0)%2)continue;
          fenceConnections |= 1 << side;
          // One post per step. The upper fence owns it unless the neighbor is a gate.
          if(rise===0 || (rise>0 && !gate && !ghost))continue;
          const bottom=Math.min(y,neighbor.y),top=Math.max(y,neighbor.y)+.20;
          // Expose the extension on the low side of the terrain face and overlap both rails.
          const offset=rise>0 ? .48 : .52;
          stepPosts.push({p:[x+dx*offset,(bottom+top)/2,z+dz*offset],s:[.13,top-bottom,.13],c:'#b67543',shadow:!ghost});
        }
      }
      const parts=this.buildingGeometry(b,1,fenceConnections);
      parts.push(...stepPosts);
      if (b.pendingDemolition) for (const part of parts) part.pendingDemolition=true;
      if (b.kind==='campfirePlaza' && b.complete && b.id!=='placement-preview') {
        this.plazaEffects(b,time,state.finale?.buildingId===b.id ? state.finale : undefined,active);
        this.plazaSculpture(b,time,active);
      }
      if(state.selectedBuildingId===b.id)parts.push({p:[x,y+.025,z],s:[w+.04,.045,d+.04],c:'selected',shadow:false});
      this.put(`设施/${b.id}`,parts,active);
    }
    this.planningTiles.clear();
    const plannedCells = new Set<number>();
    const terrain = this.terrain();
    for(const zone of state.showPlanningGrid ? state.zones : []){
      const parts:Part[]=[];
      for(const [x,z] of footprintCells(zone)){
        const key=x+z*terrain.width;
        if(plannedCells.has(key))continue;
        plannedCells.add(key);
        const y=terrain.terrainHeight(x,z);
        if(y<0)continue;
        const lift=zone.kind==='farm'?FARM_SOIL_HEIGHT:0;
        const color=planningHeightColor(zone.kind,y-(zone.anchorHeight??zone.y));
        parts.push({p:[x+.5,y+lift+.026,z+.5],s:[.94,.045,.94],c:'height:'+color.hex,shadow:false});
      }
      const key = `区域/${zone.id}`;
      this.put(key,parts,active);
      const group = this.groups.get(key)!;
      group.transforms.forEach((transform, index) => {
        const cell = Math.floor(transform[0]!) + Math.floor(transform[2]!) * terrain.width;
        const tile = { entity: group.entities[index]!, transform };
        this.planningTiles.set(cell, tile);
        const pose = this.planningPoses.get(cell);
        if (pose) this.movePlanningTile(tile, pose);
      });
    }
    this.cropCards.update(state.crops);
    for(const p of state.crops){
      const x=p.x+.5,y=p.y,z=p.z+.5;
      this.put(`作物/${p.id??`${p.x},${p.z}`}`,[{p:[x,y+FARM_SOIL_HEIGHT/2,z],s:[.84,FARM_SOIL_HEIGHT,.84],c:'soil',shadow:false}],active);
    }
    const shelves=new Map(state.buildings.filter(b=>b.kind==='shelf'&&b.complete).map(b=>[b.id,b]));
    for (const contents of warehouseSlotContents(state.warehouseStacks).values()) {
      const stack=contents[0]!;
      const shelf=stack.shelfId ? shelves.get(stack.shelfId) : undefined;
      if (!stack.shelfId || shelf) this.drawStoredStack(contents,shelf,active);
    }
    for(const item of state.items){
      if(item.amount<=0)continue;const scale=.2+Math.min(.38,Math.cbrt(item.amount)*.07);
      // 掉落动画（我的世界那种）：掉出来的一瞬间往上弹一下再落回去。
      // age 就是「存在了多久」，0.45 秒后弹跳结束；正好和「0.5 秒后才能捡」对上，
      // 所以看得见它弹，而不是刚出现就没了。
      const age=item.age??99; const POP=0.45, t=Math.min(age,POP), k=t/POP;
      let hash = 0;
      for (let i = 0; i < item.id.length; i++) hash = (hash * 31 + item.id.charCodeAt(i)) | 0;
      const phase = ((hash >>> 0) * 2.399963229728653) % (2 * Math.PI);
      const spread = item.scatter ? .42 * k : .42 * (1 - k);
      const bounce = Math.sin(k * Math.PI) * .6;
      const bob = (.085 + Math.sin(time * 3.2 + phase) * .045) * k;
      const x = item.x + .5 + Math.cos(phase) * spread;
      const y = item.y + bounce + bob;
      const z = item.z + .5 + Math.sin(phase) * spread;
      const yaw = time * 1.5 + phase;
      const rotation: Rotation = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
      const key = `物资/${item.id}`;
      const buildingKind = buildingItemKind(item.resource);
      if (buildingKind) {
        const dimensions = buildingDimensions(buildingKind);
        const miniature = { id: item.id, kind: buildingKind, x: x - dimensions.w / 2, y: y + .02,
          z: z - dimensions.d / 2, ...dimensions, complete: true, progress: 1 };
        const fit=.56 / Math.max(dimensions.w, dimensions.h, dimensions.d);
        const structural=isRoomStructure(buildingKind);
        const parts = structural ? this.buildingGeometry({...miniature,connections:0}) : this.buildingGeometry(miniature,fit);
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        for (const part of parts) {
          if(structural){
            part.p=[x+(part.p[0]-x)*fit,miniature.y+(part.p[1]-miniature.y)*fit,z+(part.p[2]-z)*fit];
            part.s=[part.s[0]*fit,part.s[1]*fit,part.s[2]*fit];
          }
          const dx = part.p[0] - x, dz = part.p[2] - z;
          part.p[0] = x + dx * cos + dz * sin;
          part.p[2] = z - dx * sin + dz * cos;
        }
        this.put(key, parts, active, '', rotation);
      } else {
        const visual = this.inventoryModel(item.resource);
        if (visual) this.put(key, [this.itemPart(visual, [x, y + scale / 2, z], scale, yaw)], active);
      }
    }
    for(const [key,g]of this.groups)if(!active.has(key)){for(const e of g.entities)this.world.despawn(e).unwrap();this.groups.delete(key);}
  }
  addPlanningTiles(entrance: PlanningGridEntrance, cells?: ReadonlySet<number>) {
    for (const key of cells ?? this.planningTiles.keys()) {
      const tile = this.planningTiles.get(key);
      if (!tile) continue;
      const [x, y, z] = tile.transform;
      this.planningPoses.add(entrance, key, x, y, z, pose => {
        const current = this.planningTiles.get(key);
        if (current) this.movePlanningTile(current, pose);
      });
    }
  }
  private movePlanningTile({ entity, transform }: PlanningTile, pose: PlanningTilePose | null) {
    const [x, y, z, w, h, d] = transform;
    const [dx, dy, dz, scale] = pose ?? [0, 0, 0, 1];
    const visibleScale = Math.max(.0001, scale);
    this.world.set(entity, Transform, { pos: [x + dx, y + dy, z + dz], scale: [w * visibleScale, h * visibleScale, d * visibleScale] }).unwrap();
  }
  dispose(){
    for (const actor of this.merchants.values()) actor.dispose();
    this.merchants.clear();
    for (const lights of this.plazaLights.values()) for (const e of lights) this.world.despawn(e).unwrap();
    this.plazaLights.clear();
    for (const actor of this.residents.values()) actor.dispose();
    this.residents.clear();
    this.residentItems.clear();
    for (const group of this.groups.values()) for (const entity of group.entities) this.world.despawn(entity).unwrap();
    this.groups.clear();
    for (const material of this.materials.values()) this.assets.release(material).unwrap();
    this.materials.clear();
    this.structureMeshes.dispose();
    this.roomFloor.dispose();
    this.assets.release(this.cube).unwrap();
    this.assets.release(this.dirt.mesh).unwrap();
    for(const mesh of this.clouds?.meshes??[]) this.assets.release(mesh).unwrap();
  }

  private actorFor<K extends string>(actors:Map<K,CharacterView>, id:K, outfit:number) {
    const model = this.models.character(outfit);
    const previous = actors.get(id);
    if (previous?.model === model) return previous;
    const actor = new CharacterView(this.world, this.assets, model);
    actors.set(id, actor);
    previous?.dispose();
    return actor;
  }

  animateCharacters(time: number, interval: number, controlledId: string | null) {
    const cast = this.cast;
    if (!cast) return;
    for (const resident of cast.colonists) {
      if (resident.id !== controlledId) this.drawResident(resident, time, !cast.finale && resident.id === cast.selectedColonistId, interval);
    }
    for (const {npcId:id, position} of cast.merchants ?? []) {
      const actor = this.actorFor(this.merchants, id, this.models.merchantOutfit(id));
      actor.updateResident(position, time, interval, Math.PI/4);
      if (id === 'guide') continue;
      const [x,y,z]=actor.position!, a=actor.facing;
      const sin=Math.sin(a), cos=Math.cos(a), rotation:Rotation=[0,Math.sin(a/2),0,Math.cos(a/2)];
      const prop=(dx:number,dy:number,dz:number,s:V3,c:string):Part=>({
        p:[x+dx*cos+dz*sin,y+dy,z-dx*sin+dz*cos],s,c,rotation,
      });
      const pieces:Part[]=[];
      if (id==='chef') pieces.push(prop(0,1.77,0,[.46,.23,.43],'white'),prop(0,1.94,0,[.61,.22,.51],'white'));
      if (id==='tailor') pieces.push(prop(.34,.94,.09,[.28,.47,.28],'#a15e92'),
        prop(.34,1.19,.09,[.36,.06,.36],'cream'),prop(.34,.69,.09,[.36,.06,.36],'cream'));
      if (id==='cheesemaker') pieces.push(prop(0,1.76,0,[.68,.09,.60],'gold'),prop(0,1.86,0,[.40,.16,.37],'cream'),
        prop(.36,.82,.1,[.32,.24,.32],'#f1b745'));
      if (id==='blacksmith') pieces.push(prop(.38,1,.08,[.10,.65,.11],'luggageTrim'),prop(.38,1.34,.08,[.49,.26,.26],'steel'));
      this.put('商人/'+id,pieces);
    }
  }

  drawResident(resident:RenderPawn, time:number, selected:boolean, interval:number, control?:{ moving:boolean; grounded:boolean }) {
    const actor = this.actorFor(this.residents, resident.id, this.models.residentOutfit(resident.id));
    if (control) actor.updatePlayer(resident.position, resident.facing ?? 0, control.moving && control.grounded);
    else actor.updateResident(resident.position, time, interval, resident.facing ?? 0, resident.task==='围坐篝火旁');

    const [x,y,z] = actor.position!, {facing, attachmentScale:scale} = actor;
    const cos = Math.cos(facing), sin = Math.sin(facing);
    const at = (dx:number, dy:number, dz:number):V3 =>
      [x+(dx*cos+dz*sin)*scale, y+dy*scale, z+(-dx*sin+dz*cos)*scale];
    const parts:Part[] = [];
    const resource = control ? resident.bag?.[resident.bagSelected ?? 0]?.resource
      : Object.entries(resident.carrying ?? {}).find(([, amount]) => (amount ?? 0) > 0)?.[0];
    const item = resource && this.inventoryModel(resource);
    if (resource && item) {
      parts.push(this.itemPart(item, control ? at(.48,.8,.12) : at(0,.87,.45), .43 * scale, facing, !control));
      const previous = this.residentItems.get(resident.id);
      if (previous?.resource !== resource || previous.mesh !== item.mesh) {
        this.residentItems.set(resident.id, { resource, mesh: item.mesh, visual: item.visual });
      }
    } else this.residentItems.delete(resident.id);
    if(selected)parts.push({p:at(0,.025,0),s:[.94,.045,.94],c:'selected',shadow:false});
    if(control)parts.push({p:at(0,2.08,0),s:[.19,.19,.19],c:'playerMark',shadow:false});
    if(resident.health<80)parts.push({p:at(0,1.95,0),s:[.65*Math.max(.05,resident.health/100),.07,.07],c:resident.health>35?'health':'bad',shadow:false});
    this.put('居民/'+resident.id,parts,undefined,'',[0,Math.sin(facing/2),0,Math.cos(facing/2)]);
  }
  residentPosition(id:string) { return this.residents.get(id)?.position; }
  merchantPosition(id:MerchantId) { return this.merchants.get(id)?.position; }

  readClouds() {
    const group = this.groups.get('云影');
    return group?.entities.map((entity, index) => ({
      position: group.transforms[index]!.slice(0, 3),
      castsShadow: this.world.get(entity, ShadowParticipation).unwrap().cast,
    })) ?? [];
  }

  readCharacters(controlledId:string|null) {
    const residents = [...this.residents].map(([id, actor]) => ({id, position:actor.position, ...actor.read(), held:this.residentItems.get(id) ?? null}));
    const merchants = [...this.merchants].map(([id, actor])=>({id,position:actor.position,...actor.read()}));
    return { residents, merchants, player: residents.find(resident => resident.id === controlledId) ?? null };
  }
  readPlacementPreview() {
    const transform = this.groups.get('设施/placement-preview')?.transforms[0];
    return transform ? {position:transform.slice(0,3), scale:transform.slice(3,6), rotation:transform.slice(6)} : null;
  }
  readFacilityModels() {
    return [...this.groups].flatMap(([key, group]) => {
      const entity = group.entities[0], prefix = '设施/';
      if (!key.startsWith(prefix) || entity === undefined) return [];
      const mesh = this.world.get(entity, MeshFilter).unwrap().assetHandle;
      const model = this.models.facilityModelKey(mesh);
      return model ? [{ id: key.slice(prefix.length), model }] : [];
    });
  }
}
