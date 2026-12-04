import { invoke } from '@tauri-apps/api/core';
import { register } from '@tauri-apps/plugin-global-shortcut';

// 主快捷键走系统的 ⌘Space（需要先在系统设置里把 Spotlight 让出来），
// 备用 ⌘⇧Space 一直保留：万一主键被别的软件抢走，也不至于唤不出来。
export const QUICK_LAUNCH_SHORTCUT = 'Command+Space';
export const QUICK_LAUNCH_FALLBACK = 'Command+Shift+Space';

export async function initializeGlobalShortcuts(): Promise<void> {
  const onPress = (event: { state: string }) => {
    if (event.state === 'Released') {
      void invoke('toggle_main_window');
    }
  };
  try {
    await register(QUICK_LAUNCH_SHORTCUT, onPress);
  } catch (error) {
    console.error('Failed to register Command+Space', error);
  }
  try {
    await register(QUICK_LAUNCH_FALLBACK, onPress);
  } catch (error) {
    console.error('Failed to register Command+Shift+Space', error);
  }
}
