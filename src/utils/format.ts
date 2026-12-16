// Number and time formatting for the 3.0 design. `lang` is i18n.language ('uk' | 'en').
// Digits are set in the mono font by the caller; NBSP ( ) keeps "≈" with its number and a
// number with its unit, so they never wrap apart.

import { toDisplay, type FuelUnit } from './units';

export const NBSP = ' ';

const locale = (lang: string) => (lang === 'uk' ? 'uk-UA' : 'en-US');
const isUk = (lang: string) => lang === 'uk';

// Intl formatters are built once per locale + options and reused (S-36): on Android Hermes every
// `new Intl.*` goes through JNI to java.text, and lists formatting each row froze slower phones.
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

function numberFormat(lang: string, digits: number) {
  const key = `${locale(lang)}|${digits}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormats.set(key, format);
  }
  return format;
}

function dateFormat(lang: string, kind: 'time' | 'shortDate') {
  const key = `${locale(lang)}|${kind}`;
  let format = dateFormats.get(key);
  if (!format) {
    const options: Intl.DateTimeFormatOptions =
      kind === 'time' ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' };
    format = new Intl.DateTimeFormat(locale(lang), options);
    dateFormats.set(key, format);
  }
  return format;
}

export const fmtNumber = (value: number, lang: string, digits = 1) => numberFormat(lang, digits).format(value);

/** Litres without the unit, e.g. "2,4" / "2.4". */
export const fmtLitresValue = (value: number, lang: string) => fmtNumber(value, lang, 1);

export const litreUnit = (lang: string) => (isUk(lang) ? 'л' : 'L');
export const hourUnit = (lang: string) => (isUk(lang) ? 'год' : 'h');

/** "≈ 2,4 л" / "≈ 2.4 L". */
export const fmtLitres = (value: number, lang: string, approx = true) =>
  `${approx ? `≈${NBSP}` : ''}${fmtLitresValue(value, lang)}${NBSP}${litreUnit(lang)}`;

/** Fuel unit label: "л" / "L", "гал" / "gal". */
export const fuelUnitLabel = (lang: string, unit: FuelUnit) => (unit === 'gal' ? (isUk(lang) ? 'гал' : 'gal') : litreUnit(lang));

/** Consumption unit label: "л/год" / "L/h", "гал/год" / "gal/h". */
export const rateUnitLabel = (lang: string, unit: FuelUnit) => `${fuelUnitLabel(lang, unit)}/${hourUnit(lang)}`;

/** Stored litres in the user's unit, without the unit: "2,4" / "0.6". */
export const fmtFuelValue = (litres: number, lang: string, unit: FuelUnit, digits = 1) =>
  fmtNumber(toDisplay(litres, unit), lang, digits);

/** "≈ 2,4 л" / "≈ 0.6 gal". */
export const fmtFuel = (litres: number, lang: string, unit: FuelUnit, approx = true) =>
  `${approx ? `≈${NBSP}` : ''}${fmtFuelValue(litres, lang, unit)}${NBSP}${fuelUnitLabel(lang, unit)}`;

/** Litres per hour in the user's unit, two decimals: "0,51" / "0.13". */
export const fmtRateValue = (lph: number, lang: string, unit: FuelUnit) => fmtNumber(toDisplay(lph, unit), lang, 2);

/** "4,6 год" / "4.6 h". */
export const fmtHours = (value: number, lang: string, digits = 1) => `${fmtNumber(value, lang, digits)}${NBSP}${hourUnit(lang)}`;

/** Home timer, words, no seconds: "2 год 22 хв" / "2 h 22 min". Re-render once a minute. */
export function fmtDurationWords(ms: number, lang: string) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return isUk(lang) ? `${h}${NBSP}год ${m}${NBSP}хв` : `${h}${NBSP}h ${m}${NBSP}min`;
}

/** Detail timer, clock with seconds: "2:22:17". Re-render every second (detail screen only). */
export function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/** Time of day: "22:59" (uk) / "10:59 PM" (en). */
export const fmtTime = (date: Date, lang: string) => dateFormat(lang, 'time').format(date);

/** A stored 'HH:mm' as a localised time of day. */
export const fmtClockTime = (hhmm: string, lang: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return fmtTime(d, lang);
};

/** Short date: "4 жовт." / "Oct 4". Accepts a Date or a local 'YYYY-MM-DD'. */
export const fmtShortDate = (date: Date | string, lang: string) => {
  const d = typeof date === 'string' ? new Date(`${date}T12:00`) : date;
  return dateFormat(lang, 'shortDate').format(d);
};

/**
 * Ukrainian plural category of a whole number. Hand-written because Hermes (the app's JS engine)
 * has no Intl.PluralRules: 1, 21 → one; 2–4, 22–24 → few; 0, 5–20, 25–30 → many.
 */
export function ukPlural(n: number): 'one' | 'few' | 'many' {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'one';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
  return 'many';
}

/** "3 генератори · 2 працюють" / "3 generators · 2 running". */
export function fmtSummary(total: number, running: number, lang: string) {
  if (!isUk(lang)) {
    return `${total} generator${total === 1 ? '' : 's'} · ${running === 0 ? 'all off' : `${running} running`}`;
  }
  const noun = { one: 'генератор', few: 'генератори', many: 'генераторів' }[ukPlural(total)];
  const verb = ukPlural(running) === 'one' ? 'працює' : 'працюють';
  return `${total} ${noun} · ${running === 0 ? 'усі вимкнені' : `${running} ${verb}`}`;
}

const SLOT = '\u0000';
/**
 * Split a translated string around one interpolated value, so the value can be set in mono:
 * splitAround(t, 'home.since', 'time') → ['з ', ''] for "з {{time}}".
 */
export function splitAround(t: (key: string, options?: Record<string, unknown>) => string, key: string, name: string, extra: Record<string, unknown> = {}): [string, string] {
  const [before, after = ''] = t(key, { ...extra, [name]: SLOT }).split(SLOT);
  return [before, after];
}
