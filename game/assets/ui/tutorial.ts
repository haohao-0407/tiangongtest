import { play } from '../audio/sound.ts';
import type { ColonySnapshot, Position } from '../colony/contracts.ts';
import type { Tutorial } from '../voxel/tutorial.ts';
import { mapProjection } from '../voxel/zone-selection.ts';
import type { HousingCamera } from './resident-housing.ts';

const lessons = [
  ['初来乍到','你终于到了！这里有肥沃的土地、茂密的森林，还有几位等待安顿的居民。从今天开始，这片土地就交给你了。','欢迎来到森屿！'],
  ['观察家园','用 WASD 移动镜头，滚动鼠标滚轮拉近或拉远。','视野开阔了！'],
  ['掌控时间','按 2 或 3 加速，再按 1 恢复。也可以点击日历旁的倍速。','节奏刚刚好！'],
  ['第一批木材','建造 → 规划 → 伐木，拖框标记三棵树，居民会去砍伐。','木材有着落了！'],
  ['整理物资','建造 → 规划 → 仓储，在空地拖出一片区域，居民会搬运物资。','物资有地方放了！'],
  ['自给自足','建造 → 规划 → 农田，选白菜后拖框。先留好田地，等向导入住开店后，可卖生铁换银币买种子。','田地划好了！'],
  ['第一座房屋','建造 → 结构，用木墙围出至少 6 格室内空间，留一格装木门。完工后关上门。','有屋檐了！'],
  ['安居乐业','建造 → 家居，选木床放进屋里。先放蓝图。用牧场的剪毛台收集羊毛，再用织布机做布料。','床位安排好了！'],
  ['加工生产','建造 → 生产，放置木工台。缺石材可在石料点建采集站，右键下单。完工后到制作清单下单木板。','木板开工了！'],
  ['圈养动物','建造 → 规划 → 牧场，拖框划地。围栏建好后退出规划，左键抓起羊放进去。','新邻居来了！'],
  ['矿点采集','建造 → 生产，把采集站放在矿点上。右键打开，拖动滑条后下达采集指令。','矿石也有了！'],
  ['独立经营','看来你已经掌握了经营村庄的诀窍。给我安排一间有床和餐桌的空房，我就能开店了。你也可以在研究桌解锁新技术。等到篝火晚会广场建成，大家就能围坐在一起，庆祝属于我们的新生活了。',''],
] as const;

const style = `
.shell .colony-sidebar:has(.lesson:not([hidden])){width:clamp(178px,18vw,226px);max-height:calc(100% - 190px)}
.shell .lesson{position:relative;pointer-events:auto;margin:0 0 9px;padding:11px;line-height:1.55;font-size:12px;background:#fffbed;color:#393728;border:1px solid #d8c9a6;border-radius:12px;box-shadow:0 3px 9px #24190920}
.lesson header{display:flex;align-items:center;gap:8px}
.lesson strong{font-size:15px;display:block}
.lesson small{color:#67794a;font-size:11px;font-weight:bold}
.lesson img{width:52px;height:58px;object-fit:cover;object-position:50% 7%;border-radius:9px;background:#eee6cb}
.lesson p{margin:7px 0}
.lesson footer{display:flex;gap:4px;flex-wrap:wrap}
.shell .lesson button{font-size:11px;flex:auto;padding:5px 4px;min-height:26px}
.shell .lesson .start{width:100%;background:#49633d;color:white}
.lesson output{display:block;font-weight:bold;color:#4a6638;margin-bottom:6px}
.lesson .cheer{animation:lesson-done 2.4s both;position:absolute;right:6px;top:6px;background:#435c37;color:#fff9d9;padding:6px 10px;border-radius:7px;pointer-events:none}
@keyframes lesson-done{0%{opacity:0;transform:translateY(8px)}15%,78%{opacity:1}100%{opacity:0;transform:translateY(-6px)}}
.shell .lesson-focus{outline:2px solid #eab045;outline-offset:-2px;animation:lesson-glow 1.6s infinite alternate}
@keyframes lesson-glow{to{box-shadow:inset 0 0 12px #ffc34599}}
.shell .lesson-focus:not(input){position:relative}
.lesson-focus:not(input)::after,.lesson-pin{content:'▼';position:absolute;right:2px;top:0;color:#ffca46;text-shadow:0 1px 3px #593909;font-size:14px;pointer-events:none;animation:lesson-point .8s infinite alternate}
.lesson-pin{right:auto;font-size:22px;transform:translate(-50%,-100%);z-index:2}
@keyframes lesson-point{to{translate:0 4px}}
.shell:has(.lesson.assist) .lesson-focus{outline-width:3px;animation-duration:.7s}
.lesson.assist{border-color:#ffbd43;box-shadow:0 0 0 2px #ffcb6299}
.lesson-drag{height:32px;position:relative;background:#d9e4c5;border-radius:5px;margin-bottom:6px}
.lesson-drag:before{content:'';position:absolute;top:4px;left:16%;border:1px dashed #436736;background:#92b76866;animation:lesson-draw 2s infinite}
.lesson-drag:after{content:'➤';position:absolute;rotate:-132deg;animation:lesson-hand 2s infinite}
@keyframes lesson-draw{0%,10%{width:0;height:0}75%,100%{width:65%;height:21px}}
@keyframes lesson-hand{0%,10%{left:16%;top:0}75%,100%{left:81%;top:16px}}
@media(prefers-reduced-motion:reduce){.shell .lesson-focus,.lesson-focus::after,.lesson-pin,.lesson-drag:before,.lesson-drag:after{animation:none}}
`;

type Hud = {tutorial?:Tutorial|null;tutorialMarker?:Position;camera?:HousingCamera;colony?:ColonySnapshot;tool?:string};
export function mountTutorial(shell:HTMLElement,portrait:string,send:(action:string,data:Record<string,unknown>)=>void){
  const doc=shell.ownerDocument;
  const goals=shell.querySelector<HTMLElement>('#objectives')!;
  const card=doc.createElement('section'), pin=doc.createElement('span'), css=doc.createElement('style');
  css.textContent=style;
  card.className='lesson'; card.dataset.interactive=''; card.dataset.testid='tutorial';
  pin.className='lesson-pin'; pin.textContent='▼';
  card.hidden=pin.hidden=true;
  goals.parentElement!.prepend(card);
  shell.append(css,pin);
  let step=0,stamp='',since=0,focus:Element|null=null,skipping=false;
  function update(h:Hud,panel:string){
    const t=h.tutorial, c=h.colony, camera=h.camera;
    const n=t?.step??0, old=step;
    const now=Date.now();
    const key=JSON.stringify(t);
    if(stamp!==key){
      stamp=key; since=now; step=n;
      card.replaceChildren();
      if(t){
        const [title,body]=lessons[n-1]!;
        const talk=n===1||n===12;
        const header=doc.createElement('header');
        if(talk){
          const img=doc.createElement('img'); img.src=portrait; img.alt='向导'; header.append(img);
        }
        const info=doc.createElement('div'), count=doc.createElement('small'), heading=doc.createElement('strong');
        count.textContent=(talk?'向导':'新手引导')+' · '+String(n).padStart(2,'0')+'/12';
        heading.textContent=title;
        info.append(count,heading); header.append(info);
        const text=doc.createElement('p'), progress=doc.createElement('output'), footer=doc.createElement('footer');
        text.textContent=body;
        card.append(header,text,progress);
        if([4,5,6,10].includes(n)){
          const drag=doc.createElement('div'); drag.className='lesson-drag'; card.append(drag);
        }
        card.append(footer);
        const action=(id:string,label:string,value:string)=>{
          const b=doc.createElement('button'); b.type='button'; b.dataset.testid='tutorial-'+id; b.textContent=label;
          b.onclick=()=>{skipping=!talk;send('tutorial',{value,step:n});};
          footer.append(b); return b;
        };
        if(talk) action('next',n===1?'开始学习':'开始自由建设','next').className='start';
        else action('skip','跳过本步','next');
        if(n!==12) action('exit',talk?'我已经熟悉了':'结束引导','exit');
        if(old && n>old && !skipping && !shell.hidden && !shell.inert){
          const cheer=doc.createElement('span'); cheer.className='cheer'; cheer.textContent='✓ '+lessons[old-1]![2];
          cheer.onanimationend=()=>cheer.remove(); card.append(cheer);
          play('sfx_craft_complete',{volume:.22});
        }
      }
      skipping=false;
    }
    goals.hidden=!!t; card.hidden=!t || camera?.mode==='character'; pin.hidden=true;
    if(!t || !c || !camera || card.hidden){focus?.classList.remove('lesson-focus');focus=null;return;}
    if(shell.inert||shell.hidden) since=now;
    const help=now-since>=15000;
    card.classList.toggle('assist',help);
    const has=(kind:string)=>c.buildings.some(b=>b.kind===kind);
    const pen=c.zones.find(z=>z.pasture)?.pasture;
    const progress=card.querySelector('output')!;
    const done=(key:'pan'|'zoom'|'fast')=>t.done.includes(key)?'✓ ':'○ ';
    const msg=n===2?done('pan')+'移动　'+done('zoom')+'缩放':n===3?done('fast')+'加速　○ 恢复':n===4?'已标记 '+t.trees.length+' / 3 棵':
      n===9&&has('carpenterBench')?'下一步 · 制作清单 → 木板':n===10&&pen?(pen.ready?'抓起动物放入围栏':'等待围栏完工，可先做其他事'):
      help&&n>3&&n<12?'按 Esc 退出当前工具，可先做其他事。':'';
    if(progress.textContent!==msg) progress.textContent=msg;
    const drag=card.querySelector<HTMLElement>('.lesson-drag');
    if(drag) drag.hidden=n===10&&!!pen;
    const tool=h.tool??'inspect';
    const build=(kind:string,category:string)=>{
      if(tool==='build:'+kind&&!panel) return [];
      if(panel!=='build') return ['tab-build','menu-build'];
      const categoryId='build-category-'+category;
      const categoryButton=shell.querySelector('[data-testid="'+categoryId+'"]');
      return categoryButton?.getAttribute('aria-pressed')==='true'?['build-'+kind]:[categoryId,'build-'+kind];
    };
    const plan=(kind:string)=>tool===kind?[]:['tool-'+kind.replace(':','-'),'tab-plan','menu-build'];
    const ids=n===3?[t.done.includes('fast')?'speed-1':'speed-3']:
      n===4?plan('chop'):n===5?plan('zone:stockpile'):n===6?['farm-crop-cabbage',...plan('zone:farm')]:
      n===7?build(has('wall')||has('woodWall')||has('brickWall')?'door':'woodWall','structure'):
      n===8?build('bed','furniture'):n===9?has('carpenterBench')?['craft-order-plank','tab-production','menu-build']:build('carpenterBench','production'):
      n===10&&!pen?plan('zone:pasture'):n===11?has('extractionStation')?['extraction-apply','extraction-amount']:build('extractionStation','production'):[];
    let next:HTMLElement|null=null;
    for(const id of ids){
      const el=shell.querySelector<HTMLElement>('[data-testid="'+id+'"]');
      if(el && !el.matches(':disabled') && el.getClientRects().length){next=el;break;}
    }
    if(next!==focus){focus?.classList.remove('lesson-focus');focus=next;focus?.classList.add('lesson-focus');}
    const pos=h.tutorialMarker;
    if(pos&&!panel&&(n!==10||pen?.ready)){
      const {width:w,height:hgt}=shell.getBoundingClientRect();
      const tan=Math.tan(Math.PI/8), scale=hgt/(2*camera.distance*tan);
      const uv=camera.overhead?[.5+(pos[0]-camera.target[0])*scale/w,.5+(pos[2]-camera.target[2])*scale/hgt]:
        mapProjection(camera.eye,camera.target,w/hgt,tan).project(...pos);
      if(uv && uv[0]!>0 && uv[0]!<1 && uv[1]!>0 && uv[1]!<1){
        pin.style.left=uv[0]!*100+'%';pin.style.top=uv[1]!*100+'%';pin.hidden=false;
      }
    }
  }
  return {update};
}
