export interface LanguageOption {
  code: string
  name: string
  native: string
}

export const TARGET_LANGUAGES: LanguageOption[] = [
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'en', name: 'English', native: 'English' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'zh', name: 'Chinese', native: '中文' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'pt', name: 'Portuguese', native: 'Português' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'ar', name: 'Arabic', native: 'العربية' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'ms', name: 'Malay', native: 'Bahasa Melayu' },
  { code: 'sv', name: 'Swedish', native: 'Svenska' },
  { code: 'da', name: 'Danish', native: 'Dansk' },
  { code: 'no', name: 'Norwegian', native: 'Norsk' },
  { code: 'fi', name: 'Finnish', native: 'Suomi' },
  { code: 'cs', name: 'Czech', native: 'Čeština' },
  { code: 'ro', name: 'Romanian', native: 'Română' },
  { code: 'hu', name: 'Hungarian', native: 'Magyar' },
  { code: 'el', name: 'Greek', native: 'Ελληνικά' },
  { code: 'he', name: 'Hebrew', native: 'עברית' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'fa', name: 'Persian', native: 'فارسی' },
  { code: 'ur', name: 'Urdu', native: 'اردو' },
]

const TARGET_CODES = new Set(TARGET_LANGUAGES.map((language) => language.code))

const ISO639_3_TO_1: Record<string, string> = {
  afr: 'af',
  alb: 'sq',
  sqi: 'sq',
  ara: 'ar',
  arm: 'hy',
  hye: 'hy',
  aze: 'az',
  azj: 'az',
  bel: 'be',
  ben: 'bn',
  bul: 'bg',
  cat: 'ca',
  ces: 'cs',
  cze: 'cs',
  cmn: 'zh',
  zho: 'zh',
  dan: 'da',
  deu: 'de',
  ger: 'de',
  ell: 'el',
  gre: 'el',
  eng: 'en',
  est: 'et',
  fas: 'fa',
  pes: 'fa',
  per: 'fa',
  fin: 'fi',
  fra: 'fr',
  fre: 'fr',
  glg: 'gl',
  guj: 'gu',
  heb: 'he',
  hin: 'hi',
  hrv: 'hr',
  hun: 'hu',
  ind: 'id',
  isl: 'is',
  ice: 'is',
  ita: 'it',
  jpn: 'ja',
  kat: 'ka',
  geo: 'ka',
  kaz: 'kk',
  kan: 'kn',
  khm: 'km',
  kor: 'ko',
  lao: 'lo',
  lav: 'lv',
  lit: 'lt',
  mal: 'ml',
  mar: 'mr',
  mkd: 'mk',
  mac: 'mk',
  msa: 'ms',
  may: 'ms',
  mlt: 'mt',
  mya: 'my',
  bur: 'my',
  nld: 'nl',
  dut: 'nl',
  nor: 'no',
  pan: 'pa',
  pol: 'pl',
  por: 'pt',
  ron: 'ro',
  rum: 'ro',
  rus: 'ru',
  slk: 'sk',
  slo: 'sk',
  slv: 'sl',
  spa: 'es',
  srp: 'sr',
  swa: 'sw',
  swh: 'sw',
  swe: 'sv',
  tam: 'ta',
  tel: 'te',
  tgl: 'tl',
  fil: 'tl',
  tha: 'th',
  tur: 'tr',
  ukr: 'uk',
  urd: 'ur',
  vie: 'vi',
  cym: 'cy',
  wel: 'cy',
}

export function normalizeLanguageTag(input: string | null | undefined): string {
  if (!input) return ''
  const base = input.trim().toLowerCase().replace(/_/g, '-').split('-')[0] ?? ''
  if (!base || base === 'und') return ''
  return ISO639_3_TO_1[base] ?? base
}

export function isSupportedTargetLanguage(code: string): boolean {
  return TARGET_CODES.has(code)
}

export function languageName(code: string | null | undefined): string {
  const normalized = normalizeLanguageTag(code)
  if (!normalized) return 'Unknown'
  return (
    TARGET_LANGUAGES.find((language) => language.code === normalized)?.name ??
    normalized.toUpperCase()
  )
}
