import enLocale from '../../data/locales/en.json';
import zhTwLocale from '../../data/locales/zh-TW.json';

export type Locale = 'zh-TW' | 'en';

const MESSAGES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'zh-TW': zhTwLocale,
  en: enLocale
};

/**
 * S-006 波次 HUD 內建備援文案（與 Content PR #44 的 4 個純標籤 key 一致）。Content 尚未把這些 key 加入 data/locales/ 前，
 * 以及 key 缺漏時使用，避免畫面出現原始 key。
 */
export const WAVE_FALLBACK_MESSAGES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'zh-TW': {
    'hud.wave': '波次',
    'hud.wave_remaining': '本波剩餘敵人',
    'hud.intermission': '整備中',
    'hud.wave_cleared': '本波肅清'
  },
  en: {
    'hud.wave': 'Wave',
    'hud.wave_remaining': 'Enemies left in wave',
    'hud.intermission': 'Intermission',
    'hud.wave_cleared': 'Wave cleared'
  }
};

/** 依瀏覽器語系決定預設語系；英文語系回傳 en，其餘預設 zh-TW。 */
export function detectLocale(language?: string): Locale {
  const raw =
    language ?? (typeof navigator !== 'undefined' ? navigator.language : '');
  return raw.toLowerCase().startsWith('en') ? 'en' : 'zh-TW';
}

/** 依語系讀取文案 key；缺字時依序回退 zh-TW 與原 key。 */
export function t(locale: Locale, key: string): string {
  return MESSAGES[locale]?.[key] ?? MESSAGES['zh-TW'][key] ?? key;
}

function lookup(locale: Locale, key: string): string | undefined {
  const value = MESSAGES[locale]?.[key] ?? MESSAGES['zh-TW'][key];
  // 空字串視為缺字。
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * 讀取文案並在 locale 檔缺少 key 時使用內建備援（先目前語系，再 zh-TW），
 * 最後才回傳 key 本身。若 locale 檔已有該 key，一律以 locale 檔為準。
 */
export function tWithFallback(
  locale: Locale,
  key: string,
  fallbacks: Readonly<Record<Locale, Readonly<Record<string, string>>>> = WAVE_FALLBACK_MESSAGES
): string {
  const fromLocale = lookup(locale, key);
  if (fromLocale !== undefined) return fromLocale;
  const fallback = fallbacks[locale]?.[key] ?? fallbacks['zh-TW'][key];
  if (fallback !== undefined) return fallback;
  // 最後手段：不顯示原始 key，改用 zh-TW 備援或空字串。
  return fallbacks['zh-TW'][key] ?? '';
}

/** 以 `{name}` 佔位符代入數值；未知佔位符保留原樣。 */
export function formatMessage(
  template: string,
  params: Readonly<Record<string, string | number>>
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match
  );
}
