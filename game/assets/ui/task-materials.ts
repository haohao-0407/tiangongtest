import { RESOURCE_NAMES, type ColonySnapshot, type InventoryItem, type Resource } from '../colony/contracts.ts';
import { taskMaterials } from '../colony/task-materials.ts';

type MaterialIcon = (item: InventoryItem, className: string) => HTMLElement;
type MaterialAction = { label: string; run: () => void };
type SupplyRoute = (item: Resource, hasLoose: boolean, needsSupply: boolean) => MaterialAction[] | undefined;

function materialRows(list: HTMLElement, rows: ReturnType<typeof taskMaterials>, icon: MaterialIcon,
  route?: SupplyRoute) {
  const doc = list.ownerDocument;
  list.replaceChildren(...rows.map(({ item, missing, transit, loose, pending, acquire, source }) => {
    const row = doc.createElement('li');
    row.dataset.material = item;
    const name = doc.createElement('strong'), quantity = doc.createElement('b');
    name.textContent = RESOURCE_NAMES[item];
    name.prepend(icon(item, 'material-mini'));
    quantity.textContent = `缺 ${missing}`;
    row.append(name, quantity);
    const hint = (text: string) => {
      const line = doc.createElement('span');
      line.textContent = text;
      row.append(line);
    };
    if (transit) hint(`${transit} 份正运往仓库`);
    if (loose) hint(`地上 ${loose} 份 · 工作 → 搬运入库`);
    if (pending) hint(`${pending} 份已下单 · 等待入库`);
    if (acquire) hint((acquire < missing ? `另缺 ${acquire} · ` : '') + source);
    const actions = route?.(item, loose > 0, acquire > 0);
    if (actions?.length) {
      const controls = doc.createElement('div');
      controls.className = 'material-actions';
      actions.forEach((action,index)=>{
        const button = doc.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        button.dataset.testid = `material-action-${item}${index ? '-'+index : ''}`;
        button.onclick = action.run;
        controls.append(button);
      });
      row.append(controls);
    }
    return row;
  }));
}

export function renderMaterialDetails(root: HTMLElement, colony: ColonySnapshot, icon: MaterialIcon, route: SupplyRoute) {
  const doc = root.ownerDocument;
  const section = doc.createElement('section');
  section.className = 'detail-section material-details';
  const heading = doc.createElement('h3');
  heading.id = 'material-details-title';
  heading.tabIndex = -1;
  heading.textContent = '任务缺料与补给';
  section.append(heading);
  const rows = taskMaterials(colony);
  if (rows.length) {
    const list = doc.createElement('ul');
    materialRows(list, rows, icon, route);
    section.append(list);
  } else {
    const message = doc.createElement('p');
    message.textContent = '当前工单没有材料缺口。';
    section.append(message);
  }
  root.append(section);
}

export function materialHud(shell: HTMLElement, icon: MaterialIcon, showDetails: () => void) {
  const doc = shell.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = `#task-materials{position:absolute;top:12px;right:16px;width:min(236px,42%);padding:9px 12px;z-index:5}
#task-materials .material-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px}
#task-materials h2{font-size:13px;color:#405840}
#task-materials button{font-size:10px;padding:4px 7px}
#task-materials ul{list-style:none;padding:0;margin:0;max-height:35vh;overflow:auto;scrollbar-width:thin;scrollbar-color:#a3aa91 transparent}
#task-materials li{display:grid;grid-template-columns:1fr auto;gap:2px 6px;border-top:1px solid var(--fx-homestead-line);padding:5px 0 3px}
#task-materials li strong,#task-materials li b{font-size:13px}
#task-materials li b{color:#8c4929;font-variant-numeric:tabular-nums}
#task-materials li>span{grid-column:1/-1;font-size:12px;line-height:1.45;color:#506349}
.shell[data-view-mode="character"] #task-materials{top:108px}
.shell:has(:is(.inspector,.help,.settings,.terrain-toolbar,.build-toolbar):not([hidden])) #task-materials ul{max-height:50px}
.shell:has(:is(.inspector,.help,.settings,.terrain-toolbar,.build-toolbar):not([hidden])) #task-materials li{padding:2px 0}
.shell:has(:is(.inspector,.help,.settings,.terrain-toolbar,.build-toolbar):not([hidden])) #task-materials li>span{display:none}
.shell[data-view-mode="character"]:has(:is(.inspector,.help,.settings):not([hidden])) #task-materials{right:min(312px,47%)}
@media(max-width:720px){#task-materials{top:48px;right:8px}.shell:has(:is(.inspector,.help,.settings,.terrain-toolbar,.build-toolbar):not([hidden])) #task-materials{top:6px}}`;
  const panel = doc.createElement('aside');
  panel.id = 'task-materials';
  panel.className = 'panel';
  panel.hidden = true;
  panel.dataset.interactive = '';
  panel.setAttribute('aria-labelledby','task-materials-heading');
  const heading = doc.createElement('h2');
  heading.id = 'task-materials-heading';
  heading.textContent = '任务缺料';
  const header = doc.createElement('div'), more = doc.createElement('button');
  header.className = 'material-heading';
  more.type = 'button';
  more.dataset.testid = 'task-materials-details';
  more.textContent = '查看补给';
  more.onclick = showDetails;
  header.append(heading, more);
  const list = doc.createElement('ul');
  list.tabIndex = 0;
  list.setAttribute('aria-label','缺料数量与补给办法');
  list.dataset.interactive = '';
  panel.append(header,list);
  shell.append(style,panel);
  list.style.overscrollBehavior='contain';
  let previous = '';
  return (colony: ColonySnapshot) => {
    const rows = taskMaterials(colony);
    const stamp = JSON.stringify(rows);
    if (previous === stamp) return;
    previous = stamp;
    panel.hidden = !rows.length;
    materialRows(list, rows, icon);
  };
}
