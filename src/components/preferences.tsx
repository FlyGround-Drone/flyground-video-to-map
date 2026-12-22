"use client";
import { createContext, useContext, useState } from "react";
import { NextIntlClientProvider, useLocale, useTranslations } from "next-intl";
import { Check, Globe2 } from "lucide-react";
import { loadMessages, type Catalog } from "@/i18n/messages";
import { languageNames, locales, type Locale } from "@/i18n/locale";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog";

type State = { select: (code: Locale) => void; busy: boolean; error: boolean };
const Preferences = createContext<State | null>(null);
export function usePreferences() { return useContext(Preferences)!; }
export function PreferencesProvider({ children, initial }: {
  children: React.ReactNode; initial: { locale: Locale; messages: Catalog };
}) {
  const [{locale, messages}, change] = useState(initial);
  const [busy, setBusy] = useState(false), [error, fail] = useState(false);
  async function select(code: Locale) {
    if (busy) return;
    setBusy(true);
    fail(false);
    try {
      const messages = await loadMessages(code);
      document.cookie = "fg-locale=" + code + "; Path=/; SameSite=Lax; Max-Age=31536000";
      document.documentElement.lang = code;
      change({locale:code, messages});
    } catch { fail(true); } finally { setBusy(false); }
  }
  return <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
    <Preferences.Provider value={{ select, busy, error }}>
      {children}
      <LanguageMenu />
    </Preferences.Provider>
  </NextIntlClientProvider>;
}
export function LanguageOptions() {
  const tr = useTranslations();
  const { select, busy, error } = usePreferences();
  const locale = useLocale();
  return (
    <div className="language-options">
      {locales.map((code) => (
        <button
          type="button"
          key={code}
          lang={code}
          aria-pressed={code === locale}
          disabled={busy}
          onClick={() => select(code)}
        >
          {languageNames[code]}
          {code === locale && <Check size={16} aria-hidden />}
        </button>
      ))}
      {error && <p role="alert">{tr("couldNotSaveYourLanguageTryAgain")}</p>}
    </div>
  );
}
export function LanguageMenu({ inline = false }: { inline?: boolean }) {
  const tr = useTranslations();
  const [open, setOpen] = useState(false);
  const locale = useLocale();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className={inline ? "language-inline" : "language-toggle"}
          aria-label={tr("changeLanguage")}
          aria-haspopup="dialog"
        >
          <Globe2 size={17} aria-hidden />
          {locale.toUpperCase()}
        </button>
      </DialogTrigger>
      <DialogContent className="language-menu">
        <DialogTitle>{tr("language")}</DialogTitle>
        <DialogDescription>{tr("chooseTheLanguageForFlyground")}</DialogDescription>
        <LanguageOptions />
      </DialogContent>
    </Dialog>
  );
}
