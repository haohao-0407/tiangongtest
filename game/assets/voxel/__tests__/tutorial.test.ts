import {describe,expect,it} from 'vitest';
import {ColonySimulation} from '../../colony/simulation.ts';
import type {ColonySnapshot,ColonyCommand} from '../../colony/contracts.ts';
import {VoxelWorld} from '../model.ts';
import {newTutorial,restoreTutorial,tutorialAction,tutorialOrder,tutorialWorld,mark} from '../tutorial.ts';

describe('guided settlement',()=>{
  it('keeps old worlds opt-in, supports restart, ignores stale clicks and restores partial progress',()=>{
    expect(restoreTutorial()).toBeNull();
    const t=tutorialAction(null,'restart',0)!;
    tutorialAction(t,'next',1);
    tutorialAction(t,'next',1);
    mark(t,'zoom');
    const saved=restoreTutorial(JSON.parse(JSON.stringify(t)))!;
    expect(saved.step).toBe(2);
    mark(saved,'pan');
    expect(saved.step).toBe(3);
    expect(tutorialAction(saved,'exit',3)).toBeNull();
  });

  it('counts distinct marked trees in the real colony, including orders before the lesson',()=>{
    const world=new VoxelWorld('tutorial-wood'),sim=new ColonySimulation(world);
    const t=newTutorial();
    tutorialWorld(t,sim.snapshot());
    expect(t.done).toEqual([]);
    const ids=world.getTrees().slice(0,3).map(tree=>tree.id);
    for(const id of [ids[0],...ids]){
      const order={action:'designate',kind:'chop',id};
      expect(sim.command(order).ok).toBe(true);
      tutorialOrder(t,order,sim.snapshot());
    }
    expect(t.trees).toEqual(ids);
    tutorialAction(t,'next',1);
    tutorialAction(t,'next',2);
    tutorialAction(t,'next',3);
    expect(t.step).toBe(5);
  });

  it('progresses through all lessons and leaves free play on farewell',()=>{
    const t=newTutorial();
    const c={jobs:[],rooms:[],zones:[]} as unknown as ColonySnapshot;
    const order=(cmd:ColonyCommand)=>tutorialOrder(t,cmd,c);
    tutorialAction(t,'next',1);
    mark(t,'pan');mark(t,'zoom');
    order({action:'speed',value:1});
    order({action:'speed',value:6});
    expect(t.step).toBe(3);
    order({action:'speed',value:1});
    expect(t.step).toBe(4);
    mark(t,'trees');
    order({action:'designate',kind:'stockpile'});
    order({action:'designate',kind:'farm',crop:'tomato'});
    expect(t.step).toBe(6);
    order({action:'designate',kind:'farm',crop:'cabbage'});
    order({action:'build',kind:'bed'});
    expect(t.step).toBe(7);
    c.rooms=[{enclosed:true} as ColonySnapshot['rooms'][number]];
    tutorialWorld(t,c);
    expect(t.step).toBe(9);
    order({action:'craft',recipe:'plank'});
    expect(t.step).toBe(10);
    c.zones=[{pasture:{animals:[{state:'home'}]}} as ColonySnapshot['zones'][number]];
    tutorialWorld(t,c);
    order({action:'mining-order',amount:0});
    expect(t.step).toBe(11);
    order({action:'mining-order',amount:5});
    expect(t.step).toBe(12);
    expect(tutorialAction(t,'next',12)).toBeNull();
  });
});
