import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tsImport } from 'tsx/esm/api';
import { crowdFixture } from './crowd-fixture.mjs';
import { enterWorld } from './enter-world.mjs';
import { checkDecoded } from './startup-assets-playthrough.mjs';

const READ = 'voxel.world';
const PHASES = [['day',12],['dusk',17.7],['blue-hour',18.6],['nightfall',19.15],['night',23]];
const baseline = process.env.FORGEAX_LIGHTING_BASELINE === '1';

export default async function lightingLook(play) {
  const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
  const { DAY_SECONDS } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { sim, save } = await crowdFixture('open');
  const { page } = play;
  const add = (kind,x,z) => save.colony.buildings.push({ id:`${kind}-${x}-${z}`,kind,x,y:5,z,
    ...buildingDimensions(kind),rotation:0,complete:true,phase:'completed',progress:1,
    ...(kind==='door' ? { doorOpen:false } : {}),reserved:{},powered:false,comfort:0,roomId:null });
  for (let x=13; x<=19; x++) for (let z=17; z<=22; z++) {
    if (x===13 || x===19 || z===17 || z===22) add(x===16 && z===22 ? 'door' : 'wall',x,z);
  }
  add('bed',15,18);
  add('torch',17,20);
  add('torch',20,22);
  add('workbench',19,24);
  save.colony.colonists.forEach((c,i) => { c.position = [[17.5,5,23.5],[21.5,5,23.5],[16.5,5,20.5]][i]; });
  sim.load(save.colony);
  const terrain = JSON.parse(save.voxel);
  terrain.trees = [[10,19],[12,14],[22,18],[25,23],[10,24],[22,14]].map(([x,z],i) => ({
    id:`lighting-tree-${i}`,x,y:5,z,trunkHeight:4+i%3,crownRadius:2,variant:i%3,rotation:0,
  }));
  save.voxel = JSON.stringify(terrain);
  const wait = predicate => play.waitFor(predicate,{read:READ,timeoutMs:15000});
  const advance = seconds => play.advance(seconds,{read:READ,stepSeconds:.05});
  const models = await Promise.all([['buildings','wall'],['homestead','torch']].map(async ([file,name]) => {
    const { subAssets } = JSON.parse(await readFile(new URL(`../assets/models/${file}.glb.meta.json`,import.meta.url),'utf8'));
    return subAssets.find(asset => asset.kind==='mesh' && asset.name===name).guid;
  }));
  const presented = async () => {
    const submitted = await page.evaluate(() => document.querySelector('canvas')?.forgeaxFrameProgress?.submitted?.frameId ?? 0);
    await page.waitForFunction(before => {
      const frame = document.querySelector('canvas')?.forgeaxFrameProgress?.completed;
      return frame?.presentation==='ready' && frame.frameId>=before+3;
    },submitted,{timeout:30000});
  };
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady=value; },name);
    const shot = await play.screenshot(name);
    assert.ok(shot.rendered, name);
    return page.evaluate(async source => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(source),c => c.charCodeAt(0))],{type:'image/png'}));
      const canvas = new OffscreenCanvas(320,180), context = canvas.getContext('2d');
      context.drawImage(image,0,0,320,180);
      image.close();
      const luminance = (x,y,width,height) => {
        const { data } = context.getImageData(x,y,width,height);
        let sum = 0;
        for (let i=0; i<data.length; i+=4) sum += .2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
        return sum/(data.length/4);
      };
      return {land:luminance(112,40,118,80),sky:luminance(294,9,18,10)};
    },(await readFile(shot.path)).toString('base64'));
  };
  await enterWorld(play);
  const samples = [];
  const luminance = [];
  for (const [name,hour] of PHASES) await play.step(`${name} lighting on the same settlement`,async () => {
    save.colony.time=hour*DAY_SECONDS/24;
    await page.evaluate(data => window.__wbSend('load',{data}),JSON.stringify(save));
    await wait(s => Math.abs(s.colony.hour-hour)<.001 && s.colony.speed===0 && s.trees.length===terrain.trees.length);
    await play.mouse.move([.56,.46]);
    for (let i=0; i<4; i++) { await page.mouse.wheel(0,-240); await advance(.16); }
    const state = await advance(.9);
    assert.equal(state.camera.shadowDistance,100);
    if (!baseline) {
      assert.ok(state.lighting);
      samples.push(state.lighting);
    }
    await page.waitForFunction(checkDecoded,{guids:models,expected:true},{polling:300,timeout:30000});
    await presented();
    luminance.push(await capture(`lighting-${name}`));
  });
  assert.ok(luminance[0].land>luminance.at(-1).land*1.25,`day and night must render at visibly different levels: ${JSON.stringify(luminance)}`);
  if (!baseline) {
    const [day,dusk,blueHour,nightfall,night] = samples;
    assert.ok(day.sunIntensity>dusk.sunIntensity && dusk.sunIntensity>night.sunIntensity);
    assert.ok(dusk.sunColor[0]>dusk.sunColor[2]*1.5);
    assert.ok(night.sunColor[2]>night.sunColor[0]);
    assert.ok(night.skyIntensity>=.7);
    assert.notDeepEqual(day.sunDirection,dusk.sunDirection);
    assert.equal(day.skyNightBlend,0);
    assert.equal(night.skyNightBlend,1);
    assert.ok(dusk.skyNightBlend>0 && dusk.skyNightBlend<blueHour.skyNightBlend &&
      blueHour.skyNightBlend<nightfall.skyNightBlend && nightfall.skyNightBlend<1);
    for (let i=1; i<luminance.length; i++) {
      assert.ok(Math.abs(luminance[i].sky - luminance[i-1].sky)>1,
        `each twilight capture must show a distinct sky level: ${JSON.stringify(luminance)}`);
    }
  }
  return {samples,luminance};
}
