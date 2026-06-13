import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import en from "./locales/en.json";
import zh from "./locales/zh.json";

type Locale = "en" | "zh";

type TranslationKey = string;

type Translations = typeof en;

const translations: Record<Locale, Translations> = {
  en,
  zh,
};

type I18nContextType = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey) => string;
};

const I18nContext = createContext<I18nContextType | undefined>(undefined);

const LOCALE_STORAGE_KEY = "locate-anything-locale";

function getInitialLocale(): Locale {
  // 1. 检查 localStorage
  const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
  if (stored === "en" || stored === "zh") {
    return stored;
  }

  // 2. 检查浏览器语言
  const browserLang = navigator.language.toLowerCase();
  if (browserLang.startsWith("zh")) {
    return "zh";
  }

  // 3. 默认英文
  return "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(getInitialLocale);

  const setLocale = (newLocale: Locale) => {
    setLocaleState(newLocale);
    localStorage.setItem(LOCALE_STORAGE_KEY, newLocale);
  };

  const t = (key: TranslationKey): string => {
    const keys = key.split(".");
    let value: any = translations[locale];

    for (const k of keys) {
      if (value && typeof value === "object" && k in value) {
        value = value[k];
      } else {
        // Fallback to English
        let fallback: any = translations.en;
        for (const fk of keys) {
          if (fallback && typeof fallback === "object" && fk in fallback) {
            fallback = fallback[fk];
          } else {
            return key; // Return key if not found
          }
        }
        return typeof fallback === "string" ? fallback : key;
      }
    }

    return typeof value === "string" ? value : key;
  };

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return context;
}

// 状态消息映射 - 将硬编码的状态文本映射到翻译键
export const STATUS_MESSAGES: Record<string, string> = {
  "Idle": "status.idle",
  "Checking service": "status.checking",
  "Connected": "status.connected",
  "Connection failed": "status.connectionFailed",
  "Running inference": "status.runningInference",
  "Inference complete": "status.inferenceComplete",
  "Inference failed": "status.inferenceFailed",
  "No batch loaded": "status.noBatchLoaded",
  "Batch running": "status.batchRunning",
  "Batch stopped": "status.batchStopped",
  "Batch complete": "status.batchComplete",
  "Stopping": "status.stopping",
  "Queue cleared": "status.queueCleared",
  "Exporting": "status.exporting",
  "Export complete": "status.exportComplete",
  "Export failed": "status.exportFailed",
  "Bind images to continue": "status.bindImagesToContinue",
  "No pending image": "status.noPendingImage",
  "Not connected": "status.notConnected",
};
