import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";

// The same current numbering metadata validates the browser and server. This
// checks a dialable format, not ownership or whether someone will answer it.
export type { CountryCode } from "libphonenumber-js/max";
export const phoneCountries: CountryCode[] = getCountries();
const countrySet = new Set<string>(phoneCountries);
const countryNames = new Intl.DisplayNames(["ar"], { type: "region" });

export function isPhoneCountry(value: string): value is CountryCode {
  return countrySet.has(value);
}

export function phoneCountryLabel(country: string): string {
  if (!isPhoneCountry(country)) return country;
  return country === "SY" ? "سورية" : countryNames.of(country) ?? country;
}

export function phoneCallingCode(country: string): string {
  return isPhoneCountry(country) ? getCountryCallingCode(country) : "";
}

export function phoneCountryFlag(country: string): string {
  return isPhoneCountry(country)
    ? String.fromCodePoint(...[...country].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65))
    : "";
}

export function normalizePhoneDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹０-９]/g, digit => {
    const code = digit.charCodeAt(0);
    return String(code - (code >= 0xff10 ? 0xff10 : code >= 0x6f0 ? 0x6f0 : 0x660));
  });
}

function cleanInput(value: string): string | null {
  if (value.length > 80) return null;
  const normalized = normalizePhoneDigits(value).replace(/[\u061c\u200e\u200f]/g, "").trim();
  // Don't extract a number from arbitrary text, accept extensions, or join
  // several numbers. Standard phone punctuation is harmless formatting.
  if (!normalized || !/^[+\d\s().-]+$/.test(normalized)) return null;
  const compact = normalized.replace(/[\s().-]/g, "");
  const international = compact.startsWith("00") ? "+" + compact.slice(2) : compact;
  return /^\+?\d+$/.test(international) ? international : null;
}

export function normalizePhone(value: string, selectedCountry: string): { phone: string; country: CountryCode } | null {
  const country = selectedCountry.trim().toUpperCase();
  const input = cleanInput(value);
  if (!isPhoneCountry(country) || !input) return null;
  const parsed = parsePhoneNumberFromString(input, { defaultCountry: country, extract: false });
  if (!parsed || !parsed.isValid() || parsed.ext || parsed.countryCallingCode !== getCountryCallingCode(country)) return null;
  // A pasted international number must agree with the displayed flag. The UI
  // changes country on paste; the server never silently changes its meaning.
  if (parsed.country && parsed.country !== country) return null;
  return { phone: parsed.number, country: parsed.country ?? country };
}

export function inferPhoneCountry(value: string): CountryCode | null {
  const input = cleanInput(value);
  if (!input?.startsWith("+")) return null;
  return parsePhoneNumberFromString(input, { extract: false })?.country ?? null;
}

export function phoneInputFromStored(value: string, country: string): string {
  const normalized = normalizePhone(value, country);
  if (!normalized) return value;
  return parsePhoneNumberFromString(normalized.phone)?.nationalNumber ?? value;
}

export type PhoneCountryHint = { country: CountryCode; source: "network" | "default" };
export function phoneCountryHint(value: unknown): PhoneCountryHint {
  const country = typeof value === "string" ? value.toUpperCase() : "";
  return isPhoneCountry(country) ? { country, source: "network" } : { country: "SY", source: "default" };
}
