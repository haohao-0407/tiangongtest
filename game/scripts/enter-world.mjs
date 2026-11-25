// Use the same entry as a player, including after a reload that restores a save.
export async function enterWorld(play) {
  await play.page.getByTestId('intro-go').click();
  await play.page.locator('#game-intro').waitFor({ state: 'hidden' });
}

export async function reloadWorld(play) {
  await play.reload();
  await enterWorld(play);
}
