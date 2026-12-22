import type { Locale } from "./locale";
import type English from "./en.json";

export type Catalog = typeof English;
declare module "next-intl" {
  interface AppConfig {
    Messages: Catalog;
    Locale: Locale;
  }
}
const catalogs = {
  en: () => import("./en.json"),
  fr: () => import("./fr.json"),
  es: () => import("./es.json"),
};
export async function loadMessages(locale: Locale): Promise<Catalog> {
  return (await catalogs[locale]()).default;
}
