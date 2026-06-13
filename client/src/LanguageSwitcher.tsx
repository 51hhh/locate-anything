import { Globe } from "lucide-react";
import { useI18n } from "./i18n";

export function LanguageSwitcher() {
  const { locale, setLocale } = useI18n();

  const handleToggle = () => {
    setLocale(locale === "en" ? "zh" : "en");
  };

  return (
    <button
      className="language-switcher"
      onClick={handleToggle}
      aria-label="Switch language"
      title={locale === "en" ? "切换到中文" : "Switch to English"}
    >
      <Globe size={16} />
      <span className="language-label">{locale === "en" ? "中文" : "EN"}</span>
    </button>
  );
}
