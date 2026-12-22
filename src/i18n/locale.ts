export const locales = ["en", "fr", "es"] as const;
export type Locale = (typeof locales)[number];
export const languageNames = { en: "English", fr: "Français", es: "Español" };
export function isLocale(value: unknown): value is Locale {
  return locales.some((l) => l === value);
}
export function browserLocale(header: string | null): Locale {
  const choices = (header ?? "").split(",").map((entry) => {
    const [tag, quality] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/);
    return { locale: tag.split("-")[0], priority: Number(quality ?? 1) };
  });
  const result = choices
    .filter((c) => isLocale(c.locale) && c.priority > 0 && c.priority <= 1)
    .sort((a, b) => b.priority - a.priority)[0]?.locale;
  return isLocale(result) ? result : "en";
}
export function initialLocale(header: string | null, consent?: string, stored?: string) {
  return consent === "allow" && isLocale(stored) ? stored : browserLocale(header);
}
