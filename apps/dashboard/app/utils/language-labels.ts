export const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  'es-la': 'Español (LATAM)',
  pt: 'Português',
  'pt-br': 'Português (BR)',
  ja: '日本語',
  ko: '한국어',
  zh: '中文',
  de: 'Deutsch',
  it: 'Italiano',
  ru: 'Русский'
}

export function languageLabel(code: string): string {
  return LANGUAGE_LABELS[code] ?? code.toUpperCase()
}
