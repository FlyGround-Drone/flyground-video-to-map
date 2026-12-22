import { useTranslations } from "next-intl";
type Name<T> = T extends `studio_${infer N}` ? N : never;
export type Word = Name<keyof typeof import("@/i18n/en.json")>;
export function useWords() {
  const t = useTranslations();
  return (k: Word) => t(`studio_${k}`);
}
