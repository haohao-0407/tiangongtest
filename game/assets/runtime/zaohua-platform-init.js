import { initialize, game, user } from 'zaohua-platform-sdk';

// Standalone previews retain their existing browser save. Never share it with platform users.
export async function connectPlayer() {
  if (!window.PlatformClient?.__runtime) return { scope: '', live: false };
  let timer;
  const connect = async () => {
    if (!window.__zaohuaInitializeCalled)
      await initialize({ capabilities: ['game.loading', 'game.lifecycle', 'user.current'] });
    game.loading();
    const player = await user.getCurrent();
    if (!player?.id?.trim() || player.id === 'anonymous') throw new Error('Missing player');
    return '.zh.' + encodeURIComponent(player.id);
  };
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(reject, 8000); });
    return { scope: await Promise.race([connect(), timeout]), live: true };
  } catch {
    return { scope: null, live: true };
  } finally {
    clearTimeout(timer);
  }
}
