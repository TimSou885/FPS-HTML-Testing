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

/**
 * S-007 補給與重裝 Boss HUD 內建備援文案（對應 ADR-006 鎖定的 11 個純標籤 key）。
 * Content 尚未把這些 key 合入 data/locales/ 前，或個別 key 缺漏時使用，避免畫面出現原始 key。
 */
export const S007_FALLBACK_MESSAGES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'zh-TW': {
    'pickup.medkit': '醫療包',
    'pickup.ammo_pack': '彈藥補給',
    'hud.pickup_medkit': '已拾取醫療包',
    'hud.pickup_ammo_pack': '已拾取彈藥補給',
    'enemy.boss_juggernaut': '重裝毀滅者',
    'boss.phase_normal': '常態階段',
    'boss.phase_enraged': '狂暴階段',
    'hud.boss_appeared': '重裝 Boss 登場！',
    'hud.boss_enraged': 'Boss 進入狂暴階段！',
    'hud.boss_defeated': 'Boss 已擊敗！',
    'wave.title_5': '第 5 波：重裝決戰'
  },
  en: {
    'pickup.medkit': 'Medkit',
    'pickup.ammo_pack': 'Ammo Pack',
    'hud.pickup_medkit': 'Medkit Collected',
    'hud.pickup_ammo_pack': 'Ammo Pack Collected',
    'enemy.boss_juggernaut': 'Armored Juggernaut',
    'boss.phase_normal': 'Normal Phase',
    'boss.phase_enraged': 'Enraged Phase',
    'hud.boss_appeared': 'Heavy Boss Approaching!',
    'hud.boss_enraged': 'Boss Enraged!',
    'hud.boss_defeated': 'Boss Defeated!',
    'wave.title_5': 'Wave 5: Heavy Boss Showdown'
  }
};

/** 依瀏覽器語系決定預設語系；英文語系回傳 en，其餘預設 zh-TW。 */
export function detectLocale(language?: string): Locale {
  const raw =
    language ?? (typeof navigator !== 'undefined' ? navigator.language : '');
  return raw.toLowerCase().startsWith('en') ? 'en' : 'zh-TW';
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** 依語系讀取文案 key。zh-TW 缺字時回退原 key；en 缺字時不回退中文，直接回傳原 key。 */
export function t(locale: Locale, key: string): string {
  const own = nonEmpty(MESSAGES[locale]?.[key]);
  if (own !== undefined) return own;
  if (locale !== 'en') {
    const zh = nonEmpty(MESSAGES['zh-TW'][key]);
    if (zh !== undefined) return zh;
  }
  return key;
}

function lookup(locale: Locale, key: string): string | undefined {
  const own = nonEmpty(MESSAGES[locale]?.[key]);
  if (own !== undefined) return own;
  // en 不得回退到 zh-TW，避免英文介面出現中文。
  if (locale === 'en') return undefined;
  return nonEmpty(MESSAGES['zh-TW'][key]);
}

/**
 * 讀取文案並在 locale 檔缺少 key 時使用內建備援。
 * zh-TW：locale 檔 → 目前語系備援 → zh-TW 備援 → 空字串（避免露出原始 key）。
 * en：locale 檔的 en 文案 → en 備援 → 原 key（絕不回退中文）。
 * 若 locale 檔已有該 key，一律以 locale 檔為準。
 */
export function tWithFallback(
  locale: Locale,
  key: string,
  fallbacks: Readonly<Record<Locale, Readonly<Record<string, string>>>> = WAVE_FALLBACK_MESSAGES
): string {
  const fromLocale = lookup(locale, key);
  if (fromLocale !== undefined) return fromLocale;
  const ownFallback = nonEmpty(fallbacks[locale]?.[key]);
  if (ownFallback !== undefined) return ownFallback;
  if (locale === 'en') return key;
  const zhFallback = nonEmpty(fallbacks['zh-TW'][key]);
  if (zhFallback !== undefined) return zhFallback;
  return '';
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
