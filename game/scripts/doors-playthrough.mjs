import assert from 'node:assert/strict';
import {tsImport} from 'tsx/esm/api';
import {enterWorld, reloadWorld, clickGameControl} from './enter-world.mjs';
import {createFacadeTerrainFixture} from './facade-playthrough.mjs';
import {returnToMap} from './return-to-map.mjs';
import {possessResident} from './select-resident.mjs';

const READ='voxel.world', KEY='homestead.colony.v2';
const WOOD='door-check-wood', STONE='door-check-stone', GATE='door-check-gate', AUTOMATIC='door-check-auto';
const SEED='森屿-双向门验收';

export async function doorFixture(){
  const {VoxelWorld}=await tsImport('../assets/voxel/model.ts',import.meta.url);
  const {ColonySimulation}=await tsImport('../assets/colony/simulation.ts',import.meta.url);
  const {buildingDimensions}=await tsImport('../assets/colony/buildings.ts',import.meta.url);
  const {pastureLayout}=await tsImport('../assets/colony/pasture.ts',import.meta.url);
  const terrain=JSON.parse(createFacadeTerrainFixture());
  const world=VoxelWorld.deserialize(JSON.stringify({...terrain,seed:SEED}));
  for(const tree of world.getTrees())world.removeTree(tree.id,{recordHistory:false});
  const sim=new ColonySimulation(world),colony=sim.serialize();
  Object.assign(colony,{speed:0,time:180,weather:'晴朗',buildings:[],items:[],jobs:[],terrainPlans:[],zones:[],crops:[],warehouseStacks:[]});
  const add=(kind,x,z,id=kind+'-'+x+'-'+z)=>colony.buildings.push({id,kind,x,y:5,z,rotation:0,...buildingDimensions(kind),
    ...(kind==='door'?{doorOpen:false}:{}),complete:true,phase:'completed',progress:1,reserved:{},powered:false,comfort:0,roomId:null});
  for(let z=12;z<=16;z++)for(let x=12;x<=17;x++){
    if(z!==12&&z!==16&&x!==12&&x!==17)continue;
    if(x===15&&z===16)add('door',x,z,WOOD);
    else add('woodWall',x,z);
  }
  const pen={id:'door-check-pen',kind:'pasture',x:18,y:5,z:13,w:7,d:7,crop:'cabbage',
    pasture:{gate:[21,19],animals:[{id:'door-check-chicken',kind:'chicken',young:false,female:true,state:'home',x:23,z:15,homeX:23,homeZ:15,readyAt:0}]}};
  for(const [x,z] of pastureLayout(pen).border){
    if(x===21&&z===19)add('pastureGate',x,z,GATE);
    else add('fence',x,z);
  }
  add('stoneDoor',12,18,STONE);
  add('autoDoor',25,21,AUTOMATIC);
  add('solar',27,23);
  colony.zones=[pen,{id:'door-check-stock',kind:'stockpile',x:17,y:5,z:20,w:3,d:2,crop:'cabbage'}];
  colony.items=[['wood-in-room','wood',15,14],['stone-in-pen','stone',21,16]].map(([id,resource,x,z])=>({id,resource,x,y:5,z,amount:1,age:1,reservedBy:null}));
  colony.colonists.forEach((p,i)=>{
    Object.assign(p,{position:[[15.5,5,18.5],[21.5,5,21.5],[13.5,5,20.5]][i],schedule:'day',jobId:null,path:[],
      destination:null,retryAt:0,personal:i?{kind:'wander',elapsed:0,duration:120,reserved:{}}:null,carrying:{},health:100,disease:0,hunger:100,rest:100,recreation:100});
    for(const job of Object.keys(p.priorities))p.priorities[job]=i===0&&job==='haul'?1:0;
  });
  Object.assign(colony.specialistMarket.walks.guide,{position:[8.5,5,10.5],path:[],retryAt:1000});
  sim.load(colony);
  // Keep the legacy gate without an explicit state in the starting file.
  return {version:2,voxel:world.serialize(),colony};
}

export default async function doors(play){
  const {page}=play;
  const {mapProjection}=await tsImport('../assets/voxel/zone-selection.ts',import.meta.url);
  const fixture=await doorFixture();
  const [worker,player]=fixture.colony.colonists.map(p=>p.id);
  const button=id=>page.getByTestId(id);
  const read=()=>play.state(READ);
  const wait=predicate=>play.waitFor(predicate,{read:READ,timeoutMs:15000});
  const advance=(seconds=.12)=>play.advance(seconds,{read:READ,stepSeconds:.05});
  const building=(s,id)=>s.colony.buildings.find(b=>b.id===id);
  const resident=(s,id)=>s.colony.colonists.find(p=>p.id===id);
  const shot=async name=>assert.equal((await play.screenshot(name)).rendered,true);
  async function loadFixture(){
    await page.evaluate(([key,data])=>localStorage.setItem(key,JSON.stringify(data)),[KEY,fixture]);
    await reloadWorld(play);
    await wait(s=>s.seed===SEED&&s.colony.speed===0&&building(s,GATE)?.doorOpen===false);
    if(await page.locator('html').getAttribute('data-forgeax-input'))
      await page.locator('html[data-forgeax-input="open"]').waitFor({state:'attached'});
    await play.mouse.move([.53,.44]);
    for(let i=0;i<11&&(await read()).camera.distance>19;i++){
      await page.mouse.wheel(0, -220);await advance();
    }
  }
  async function speed(n){
    await button(`speed-${n}`).evaluate(control=>control.click());
    await wait(s=>s.colony.speed===n);
    await play.mouse.move([.53,.44]);
  }
  async function reach(predicate,label,limit=35){
    let s;
    for(let t=0;t<limit;t+=.2){
      s=await advance(.2);
      if(predicate(s))return s;
    }
    assert.fail(`${label}: ${JSON.stringify({pos:resident(s,worker)?.position,jobs:s.colony.jobs.map(j=>[j.targetId,j.state])})}`);
  }
  async function doorPoint(id,{select=false}={}){
    const {width,height}=page.viewportSize();
    let s=await read();
    for(let zooms=0;zooms<=5;zooms++){
      const b=building(s,id);
      assert.ok(b,`地图上没有设施 ${id}`);
      const {project}=mapProjection(s.camera.eye,s.camera.target,width/height,Math.tan(Math.PI/8));
      for(const [dx,dy,dz] of [[.5,.8,.5],[.67,.63,.65],[.32,.7,.7],[.5,.4,.55],[.5,.95,.65]]){
        const point=project(b.x+dx,b.y+b.h*dy,b.z+dz);
        const [x,y]=point;
        // Leave room for the resident list and bottom HUD as well as the canvas edges.
        if(x<.17||x>.91||y<.08||y>.82)continue;
        await play.mouse.move(point);
        if((await advance()).hoverBuildingId!==id)continue;
        if(!select)return point;
        await play.mouse.click(point,{button:'right'});
        if((await advance()).selectedBuildingId===id)return point;
        // A resident standing near the leaf can take precedence over the hovered building.
        await returnToMap(play);
      }
      if(zooms===5)break;
      await play.mouse.move([.5,.48]);
      await page.mouse.wheel(0,240);
      s=await advance(.2);
    }
    assert.fail(`无法在地图上点到 ${id}，镜头距离 ${s.camera.distance.toFixed(2)}`);
  }
  async function selectDoor(id){
    await returnToMap(play);
    await doorPoint(id,{select:true});
    await page.locator(`[data-testid="building-inspector"][data-building-id="${id}"]`).waitFor({state:'visible'});
  }
  async function toggle(id,open){
    await selectDoor(id);
    await button('building-toggle-door').click();
    await wait(s=>building(s,id).doorOpen===open);
    assert.match(await button('building-door-state').innerText(),open?/门已打开/:/门已关闭/);
  }
  async function possess(){
    await returnToMap(play);
    await possessResident(play,player);
  }
  async function release(){
    await play.keyboard.press('KeyR');
    await wait(s=>s.camera.mode==='god'&&!s.camera.followId);
  }
  async function walk(x,z,{limit=6,required=true}={}){
    let s=await read(),elapsed=0;
    const distance=()=>Math.hypot(s.player.x-x,s.player.z-z);
    while(distance()>.14&&elapsed<limit){
      const {yaw}=s.camera,dx=x-s.player.x,dz=z-s.player.z;
      const right=dx*Math.cos(yaw)-dz*Math.sin(yaw),forward=-dx*Math.sin(yaw)-dz*Math.cos(yaw);
      const key=Math.abs(right)>Math.abs(forward)?(right>0?'KeyD':'KeyA'):(forward>0?'KeyW':'KeyS');
      const dt=Math.min(.075,distance()/4.5);
      await page.keyboard.down(key);
      try{s=await advance(dt);}finally{await page.keyboard.up(key);}
      assert.equal(s.player.embedded,false);
      elapsed+=dt;
    }
    if(required)assert.ok(distance()<=.18,`无法走到 ${x},${z}：${JSON.stringify(s.player)}`);
    return s;
  }

  await enterWorld(play);
  await loadFixture();
  await play.step('居民从两侧开门并通过',async()=>{
    await shot('01-wood-and-legacy-pasture-doors-closed');
    await speed(1);
    for(const [id,resource,item] of [[WOOD,'wood','wood-in-room'],[GATE,'stone','stone-in-pen']]){
      for(const direction of ['enter','exit']){
        const carrying=direction==='exit';
        const s=await reach(s=>{
          const b=building(s,id),p=resident(s,worker);
          return b.doorOpen&&Math.floor(p.position[0])===b.x&&Math.abs(p.position[2]-b.z-.5)<.72
            &&!!p.carrying[resource]===carrying&&s.colony.jobs.some(j=>j.assignedTo===worker&&j.targetId===item);
        },`${id} ${direction}`);
        assert.equal(building(s,id).doorOpen,true);
        await speed(0);
        assert.equal(building(await read(),id).doorOpen,true);
        await shot(`02-${id}-${direction}`);
        await speed(1);
      }
      const s=await reach(s=>s.colony.warehouseStacks.some(p=>p.resource===resource&&p.count===1)&&!building(s,id).doorOpen,`${id} 归仓并关门`);
      assert.equal(s.colony.zones.find(z=>z.pasture).pasture.animals[0].state,'home');
    }
    await speed(0);
    await shot('03-both-doors-auto-closed-after-hauling');
  });

  await loadFixture();
  await play.step('附身角色操作牧场门并从两侧通过',async()=>{
    await possess();
    const blocked=await walk(21.5,18.5,{limit:1,required:false});
    assert.ok(blocked.player.z>=20.24&&blocked.player.z<21.1);
    await shot('04-possessed-player-blocked-by-closed-gate');
    await release();
    await toggle(GATE,true);
    await shot('05-pasture-gate-open');
    await possess();
    await walk(21.5,19.5);
    await release();
    await clickGameControl(play,'menu-build');
    await button('tool-interact').click();
    await wait(s=>s.tool==='interact');
    if(await page.locator('#panel-close').isVisible())await page.locator('#panel-close').click();
    await play.mouse.click(await doorPoint(GATE));
    const refusal=await wait(s=>/门口有人/.test(s.status));
    assert.equal(building(refusal,GATE).doorOpen,true);
    await shot('06-gate-refuses-to-close-on-occupant');
    await returnToMap(play);
    await possess();
    assert.ok((await walk(21.5,17.8)).player.z<19);
    await shot('07-player-inside-pasture');
    assert.ok((await walk(21.5,21.5)).player.z>20);
    await shot('08-player-outside-pasture');
    await release();
    await toggle(GATE,false);
    await shot('09-pasture-gate-manually-closed');
  });

  await play.step('自动门感应和手动门读档',async()=>{
    await selectDoor(AUTOMATIC);
    assert.match(await button('building-door-state').innerText(),/感应开门/);
    await shot('10-powered-automatic-door-closed');
    await possess();
    await walk(21.5,23.2);
    await walk(25.5,23.2);
    await walk(25.5,21.5);
    await wait(s=>building(s,AUTOMATIC).doorOpen===true);
    await shot('11-powered-automatic-door-open');
    await walk(25.5,19.9);
    await wait(s=>building(s,AUTOMATIC).doorOpen===false);
    await release();
    await toggle(STONE,true);
    await shot('12-stone-leaf-open');
    await toggle(GATE,true);
    await returnToMap(play);
    await play.mouse.move([.5,.44]);
    await page.keyboard.press('Escape');
    await page.locator('#pause-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.waitForFunction(([key,gate,stone])=>{
      const save=JSON.parse(localStorage.getItem(key+'.manual')??'null');
      return [gate,stone].every(id=>save?.colony.buildings.some(b=>b.id===id&&b.doorOpen===true));
    },[KEY,GATE,STONE]);
    await reloadWorld(play);
    await wait(s=>s.seed===SEED&&s.colony.speed===0&&building(s,GATE).doorOpen&&building(s,STONE).doorOpen&&!building(s,WOOD).doorOpen);
    await selectDoor(GATE);
    assert.match(await button('building-door-state').innerText(),/牧场门已打开/);
    await shot('13-manual-door-states-restored');
  });
  return {requirements:['resident-wood-door-round-trip','resident-pasture-gate-round-trip','gate-player-collision-and-control',
    'occupied-gate-refuses-close','powered-auto-door-senses-player','stone-door-and-pasture-gate-persist']};
}
