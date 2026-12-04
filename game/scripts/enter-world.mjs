import { returnToMap } from './return-to-map.mjs';

// Use the same entry as a player, including after a reload that restores a save.
export async function enterWorld(play) {
  await play.page.getByTestId('intro-go').click();
  await play.page.locator('#game-intro').waitFor({ state: 'hidden' });
}

export async function reloadWorld(play) {
  await play.reload();
  await enterWorld(play);
}

const PARENT_MENU = { plan: 'build', production: 'build', research: 'build', sandbox: 'build', work: 'follower', residents: 'follower' };

export async function openGameMenu(play, menu) {
  const { page } = play;
  const parent = PARENT_MENU[menu];
  if (!parent) { await page.getByTestId('menu-' + menu).click(); return; }
  const tab = page.getByTestId('tab-' + menu);
  if (!(await tab.isVisible())) await page.getByTestId('menu-' + parent).click();
  await tab.click();
}

export async function setGameSpeed(play, speed) {
  const read = 'voxel.world';
  if (speed === 0) {
    if ((await play.state(read)).colony.speed === 0) return;
    await openGameMenu(play, 'sandbox');
    await play.waitFor(state => state.colony.speed === 0, { read });
    await returnToMap(play);
  } else {
    const speedKey = { 1: 'Digit1', 3: 'Digit2', 6: 'Digit3' }[speed];
    await play.mouse.move([.5, .46]);
    await play.keyboard.press(speedKey);
    await play.waitFor(state => state.colony.speed === speed, { read });
  }
}

export async function clickGameControl(play, id) {
  if (id.startsWith('menu-')) { await openGameMenu(play, id.slice(5)); return; }
  const { page } = play;
  const control = page.getByTestId(id);
  if (id.startsWith('priority-')) {
    const current = Number(await control.textContent()) || 0;
    await control.click();
    await page.getByTestId('ui-confirm-action-' + current).click();
    return;
  }
  await control.click();
  if (id.startsWith('build-') && await control.evaluate(el => el.classList.contains('build-card'))) {
    await page.getByTestId('enter-building-placement').click();
  }
}
