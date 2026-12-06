import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { api } from "@/lib/api";

export interface LanguageItem {
  code: string;
  name: string;
  native?: string;
}

export interface LanguageContextType {
  language: string;
  setLanguage: (newLang: string) => void;
  languages: LanguageItem[];
  t: (key: string, fallback?: string) => string;
  loading: boolean;
}

const LanguageContext = createContext<LanguageContextType>({
  language: "en",
  setLanguage: () => {},
  languages: [],
  t: (key: string) => key,
  loading: false,
});

export const useLanguage = () => useContext(LanguageContext);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<string>(() => {
    try {
      return localStorage.getItem("av_language") || "en";
    } catch {
      return "en";
    }
  });

  const [translations, setTranslations] = useState<Record<string, string>>(() => {
    try {
      const initialLang = localStorage.getItem("av_language") || "en";
      const cached = localStorage.getItem(`av_translations_${initialLang}`);
      return cached ? JSON.parse(cached) : {};
    } catch {
      return {};
    }
  });

  const [languages, setLanguages] = useState<LanguageItem[]>(() => {
    try {
      const cached = localStorage.getItem("av_languages_cache");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    api
      .get<LanguageItem[]>("/languages")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setLanguages(res.data);
          try {
            localStorage.setItem("av_languages_cache", JSON.stringify(res.data));
          } catch {}
        }
      })
      .catch(() => {});
  }, []);

  const fetchTranslations = useCallback(async (langCode: string) => {
    try {
      setLoading(true);
      const res = await api.get<any>("/translations", { params: { lang: langCode } });
      if (res.data) {
        const trans = res.data.translations || res.data;
        setTranslations(trans);
        try {
          localStorage.setItem(`av_translations_${langCode}`, JSON.stringify(trans));
        } catch {}
      }
    } catch (err) {
      console.warn("Could not fetch translations from API", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTranslations(language);
  }, [language, fetchTranslations]);

  const setLanguage = useCallback(
    (newLang: string) => {
      setLanguageState(newLang);
      try {
        localStorage.setItem("av_language", newLang);
      } catch {}
      try {
        const cached = localStorage.getItem(`av_translations_${newLang}`);
        if (cached) setTranslations(JSON.parse(cached));
      } catch {}
      fetchTranslations(newLang);
    },
    [fetchTranslations]
  );

  const t = useCallback(
    (key: string, fallback?: string) => {
      return translations[key] || fallback || key;
    },
    [translations]
  );

  return (
    <LanguageContext.Provider value={{ language, setLanguage, languages, t, loading }}>
      {children}
    </LanguageContext.Provider>
  );
}
