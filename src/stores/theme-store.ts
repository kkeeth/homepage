import observable, { type ObservableInstance } from '@riotjs/observable';

const STORAGE_KEY = 'preferred-theme';

/** newspaper: 既定の新聞デザイン / ff7: materia-ui による FF7 メニュー風デザイン */
type Theme = 'newspaper' | 'ff7';

const THEMES: readonly Theme[] = ['newspaper', 'ff7'];

/** FF7 テーマの日本語表示用ドットフォント (OFL)。テーマを使うときだけ読み込む */
const FF7_WEBFONT_URL =
  'https://fonts.googleapis.com/css2?family=DotGothic16&display=swap';

interface ThemeStore extends ObservableInstance<unknown> {
  currentTheme: Theme;
  isFf7(): boolean;
  setTheme(theme: string): void;
  toggle(): void;
}

function getSavedTheme(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY);
  return THEMES.includes(saved as Theme) ? (saved as Theme) : 'newspaper';
}

let ff7AssetsRequested = false;

/**
 * FF7 テーマの CSS とフォントは、初めて有効にしたときにだけ読み込む。
 * 新聞デザインのまま閲覧する人には materia-ui の CSS もフォントも配信しない。
 */
function loadFf7Assets(): void {
  if (ff7AssetsRequested) return;
  ff7AssetsRequested = true;

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FF7_WEBFONT_URL;
  document.head.appendChild(link);

  import('@/assets/themes/ff7.css').catch((error: unknown) => {
    // 読み込みに失敗したら、次に切り替えたときに再試行できるようにする
    ff7AssetsRequested = false;
    link.remove();
    console.error('Failed to load the FF7 theme stylesheet', error);
  });
}

/** <html data-site-theme> に反映し、CSS でテーマを切り替える */
function applyDocumentTheme(theme: Theme): void {
  if (theme === 'ff7') {
    loadFf7Assets();
    document.documentElement.dataset.siteTheme = 'ff7';
  } else {
    delete document.documentElement.dataset.siteTheme;
  }
}

const themeStore = observable({
  currentTheme: getSavedTheme(),

  isFf7(this: ThemeStore): boolean {
    return this.currentTheme === 'ff7';
  },

  setTheme(this: ThemeStore, theme: string): void {
    if (!THEMES.includes(theme as Theme)) return;
    this.currentTheme = theme as Theme;
    localStorage.setItem(STORAGE_KEY, theme);
    applyDocumentTheme(this.currentTheme);
    this.trigger('theme-changed');
  },

  toggle(this: ThemeStore): void {
    this.setTheme(this.isFf7() ? 'newspaper' : 'ff7');
  },
}) as unknown as ThemeStore;

applyDocumentTheme(themeStore.currentTheme);

export default themeStore;
