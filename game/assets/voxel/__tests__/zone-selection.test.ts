import { expect, it } from 'vitest';
import { BLOCK, VoxelWorld } from '../model.ts';
import { isMarqueeTool, selectZone, type ScreenPoint } from '../zone-selection.ts';
import { planningHeightColor } from '../../colony/planning-height.ts';

it('selects the same grid rectangle on all elevations in every drag direction', () => {
  const world=new VoxelWorld('俯视框选',{width:32,height:24,depth:32});
  world.set(16,18,16,BLOCK.Stone);
  const target:[number,number,number]=[16,5,16];
  const select=(start:ScreenPoint,end:ScreenPoint,dragged=true)=> selectZone(world,target,8,2,
    {start,end,dragged},(x,z)=>x===16 && z===16?'occupied':null);
  const expected=Array.from({length:4},(_,row)=>Array.from({length:8},(_,col)=>[12+col,14+row])).flat();
  for(const [a,b] of [[.375,.625],[.625,.375]]) for(const [u,v] of [[.375,.625],[.625,.375]]){
    const result=select([a!,u!],[b!,v!]);
    expect(result.cells).toEqual(expected);
    expect(result.invalid).toEqual([[16,16]]);
    expect(result.faces.filter(f=>f.blocked)).toHaveLength(1);
    expect(result.faces.map(f=>f.height)).toEqual(result.cells.map(([x,z])=>world.terrainHeight(x,z)));
  }
  expect(select([0,0],[.5,.5],false).cells).toEqual([[16,16]]);
  expect(select([0,0],[1,1],false).cells).toEqual([]);
  expect(select([-.5,-1],[.07,.05]).cells.every(([x,z])=>world.inBounds(x,0,z))).toBe(true);
  expect(['zone:pasture','zone:stockpile','zone:farm','chop','mine','clear'].map(isMarqueeTool)).toEqual([true,true,true,true,false,false]);
});

it('uses the first clicked ground as the baseline and keeps it through later previews', () => {
  const world=new VoxelWorld('heatmap anchor',{width:32,height:24,depth:32});
  world.set(16,10,16,BLOCK.Stone);
  world.set(17,12,16,BLOCK.Stone);
  const target:[number,number,number]=[16,5,16];
  const left:ScreenPoint=[.516,.532],right:ScreenPoint=[.547,.532];
  const select=(start:ScreenPoint,end:ScreenPoint,anchor?:number)=>selectZone(world,target,8,2,
    {start,end,dragged:true},()=>null,false,anchor);
  const forward=select(left,right),reverse=select(right,left);
  expect(forward.cells).toEqual(reverse.cells);
  expect(forward.anchorHeight).toBe(11);
  expect(reverse.anchorHeight).toBe(13);
  world.set(16,15,16,BLOCK.Stone);
  expect(select(left,right,forward.anchorHeight).anchorHeight).toBe(11);
});

it.each([
  ['farm','#90bd65'],['pasture','#d8ad69'],['stockpile','#75baca'],['chop','#e5b269'],['level','#b8f3aa'],
] as const)('keeps the original %s color and gives a one-layer drop or rise visible contrast', (kind, base) => {
  const luminance = (delta:number) => {
    const [r, g, b] = planningHeightColor(kind,delta).linear;
    return .2126 * r + .7152 * g + .0722 * b;
  };
  expect(planningHeightColor(kind,0).hex).toBe(base);
  expect(luminance(0)-luminance(-1)).toBeGreaterThan(.06);
  expect(luminance(1)-luminance(0)).toBeGreaterThan(.06);
  expect(luminance(-3)).toBeLessThan(luminance(-1));
  expect(luminance(3)).toBeGreaterThan(luminance(1));
});
