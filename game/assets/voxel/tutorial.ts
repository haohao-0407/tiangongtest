import type { ColonyCommand, ColonySnapshot } from '../colony/contracts.ts';

const tasks = [
  ['welcome'], ['pan','zoom'], ['fast','normal'], ['trees'], ['stockpile'], ['farm'],
  ['room'], ['bed'], ['plank'], ['animal'], ['mining'], ['farewell'],
] as const;
type Task = typeof tasks[number][number];
export type Tutorial = { step:number; done:Task[]; trees:string[] };
export const newTutorial = ():Tutorial => ({step:1,done:[],trees:[]});

// Missing progress belongs to a world created before the tutorial.
export function restoreTutorial(value?:Tutorial):Tutorial | null {
  if (!value || !Number.isInteger(value.step) || value.step<1 || value.step>tasks.length ||
      !Array.isArray(value.done) || !Array.isArray(value.trees)) return null;
  return {step:value.step,done:tasks.flat().filter(key=>value.done.includes(key)),
    trees:[...new Set(value.trees.filter(id=>typeof id==='string'))].slice(0,3)};
}

export function mark(t:Tutorial|null,key:Task) {
  if (!t || t.done.includes(key)) return;
  t.done.push(key);
  while (t.step<tasks.length && tasks[t.step-1]!.every(k=>t.done.includes(k))) t.step++;
}

export function tutorialAction(t:Tutorial|null,action:string,step:number) {
  if (action==='restart') return newTutorial();
  if (!t || step!==t.step) return t;
  if (action==='exit' || (step===12 && action==='next')) return null;
  if (action==='next') {
    t.step++;
    while (t.step<tasks.length && tasks[t.step-1]!.every(k=>t.done.includes(k))) t.step++;
  }
  return t;
}

// Only accepted orders count. Starter furniture and automatically cleared trees are excluded.
export function tutorialOrder(t:Tutorial,cmd:ColonyCommand,c:ColonySnapshot) {
  if (cmd.action==='speed') {
    if (cmd.value===3 || cmd.value===6) mark(t,'fast');
    if (cmd.value===1 && t.done.includes('fast')) mark(t,'normal');
  }
  if (cmd.action==='designate') {
    if (cmd.kind==='stockpile') mark(t,'stockpile');
    if (cmd.kind==='farm' && (cmd.crop??'cabbage')==='cabbage') mark(t,'farm');
    if (cmd.kind==='chop') {
      for (const job of c.jobs) {
        if (t.trees.length===3) break;
        if (job.type==='chop' && job.label==='砍伐树木' && !t.trees.includes(job.targetId)) t.trees.push(job.targetId);
      }
      if (t.trees.length===3) mark(t,'trees');
    }
  }
  if (cmd.action==='build' && cmd.kind==='bed') mark(t,'bed');
  if (cmd.action==='craft' && cmd.recipe==='plank') mark(t,'plank');
  if (cmd.action==='mining-order' && Number(cmd.amount)>0) mark(t,'mining');
}

export function tutorialWorld(t:Tutorial,c:ColonySnapshot) {
  if (!t.done.includes('room') && c.rooms.some(r=>r.enclosed)) mark(t,'room');
  if (!t.done.includes('animal') && c.zones.some(z=>z.pasture?.animals.some(a=>a.state==='home'))) mark(t,'animal');
}
