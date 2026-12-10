import observable, { type ObservableInstance } from '@riotjs/observable';
import themeStore from '@/stores/theme-store';
import { startBgm, stopBgm, playSfx, type Sfx } from '@/utils/ff7-audio';

const STORAGE_KEY = 'ff7-sound';

/** サウンド切り替えボタン自身のクリックで「自動再生の解禁」が走らないよう目印にする */
export const SOUND_TOGGLE_ATTRIBUTE = 'data-sound-toggle';

interface SoundStore extends ObservableInstance<unknown> {
  enabled: boolean;
  setEnabled(enabled: boolean): void;
  toggle(): void;
  sfx(name: Sfx): void;
}

/** 既定は ON (FF7 テーマに切り替えたら BGM が流れる) */
function getSavedEnabled(): boolean {
  return localStorage.getItem(STORAGE_KEY) !== 'off';
}

const UNLOCK_EVENTS = ['pointerdown', 'keydown'] as const;

/**
 * ブラウザの自動再生制限のため、ページを開いた直後は音を出せない。
 * FF7 テーマのまま再読み込みした場合は、最初の操作で BGM を始める。
 */
function armAutoStart(): void {
  const start = (event: Event) => {
    const target = event.target as Element | null;
    if (target?.closest?.(`[${SOUND_TOGGLE_ATTRIBUTE}]`)) return;
    UNLOCK_EVENTS.forEach((type) => window.removeEventListener(type, start, true));
    syncPlayback();
  };
  UNLOCK_EVENTS.forEach((type) => window.addEventListener(type, start, true));
}

const soundStore = observable({
  enabled: getSavedEnabled(),

  setEnabled(this: SoundStore, enabled: boolean): void {
    this.enabled = enabled;
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
    syncPlayback();
    this.trigger('sound-changed');
  },

  toggle(this: SoundStore): void {
    this.setEnabled(!this.enabled);
  },

  /** FF7 テーマかつサウンド ON のときだけ効果音を鳴らす */
  sfx(this: SoundStore, name: Sfx): void {
    if (this.enabled && themeStore.isFf7()) playSfx(name);
  },
}) as unknown as SoundStore;

/** テーマとサウンド設定に合わせて BGM を再生 / 停止する */
function syncPlayback(): void {
  if (soundStore.enabled && themeStore.isFf7()) {
    startBgm();
  } else {
    stopBgm();
  }
}

// 「FF7風」ボタンのクリック (ユーザー操作) の中で呼ばれるので、そのまま再生できる
themeStore.on('theme-changed', syncPlayback);

if (soundStore.enabled && themeStore.isFf7()) armAutoStart();

export default soundStore;
