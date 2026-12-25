import enLocale from '../../data/locales/en.json';
import zhTwLocale from '../../data/locales/zh-TW.json';

export type Locale = 'zh-TW' | 'en';

const MESSAGES: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'zh-TW': zhTwLocale,
  en: enLocale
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
