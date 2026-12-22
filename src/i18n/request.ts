import { cache } from "react";
import { cookies, headers } from "next/headers";
import { browserLocale, isLocale } from "./locale";
import { loadMessages } from "./messages";

export const preferences = cache(async () => {
  const language = (await cookies()).get("fg-locale")?.value;
  const locale = isLocale(language) ? language : browserLocale((await headers()).get("accept-language"));
  return { locale, messages: await loadMessages(locale) };
});
