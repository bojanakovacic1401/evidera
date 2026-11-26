import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { readLanguage } from "../shared/language.ts";
import type { Language } from "../shared/language.ts";
import { labelsFor } from "./labels.ts";

export function readPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writePreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* The workspace also works without browser storage. */ }
}

type LanguageSettings = ReturnType<typeof labelsFor> & {
  language: Language;
  setLanguage: (language: Language) => void;
};

const LanguageContext = createContext<LanguageSettings | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(() => readLanguage(readPreference("namenski:language")));
  const settings = useMemo(() => ({ language, setLanguage, ...labelsFor(language) }), [language]);

  useEffect(() => {
    document.documentElement.lang = language === "sr" ? "sr-Latn" : "en";
    document.title = settings.t("Evidera · Provera troškova granta", "Evidera · Grant expense review");
    writePreference("namenski:language", language);
  }, [language, settings]);

  return <LanguageContext.Provider value={settings}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("LanguageProvider is required.");
  return context;
}
