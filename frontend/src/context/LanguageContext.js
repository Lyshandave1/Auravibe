import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

const LanguageContext = createContext({
  language: "en",
  setLanguage: () => {},
  languages: [],
  t: (key) => key,
  loading: false,
});

export const useLanguage = () => useContext(LanguageContext);

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    try {
      return localStorage.getItem("av_language") || "en";
    } catch {
      return "en";
    }
  });
  const [translations, setTranslations] = useState({});
  const [languages, setLanguages] = useState([
    { code: "en", name: "English", native: "English" },
    { code: "fil", name: "Filipino", native: "Filipino" },
    { code: "es", name: "Spanish", native: "Español" },
    { code: "fr", name: "French", native: "Français" },
  ]);
  const [loading, setLoading] = useState(false);

  // Fetch available languages from API
  useEffect(() => {
    api.get("/languages")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setLanguages(res.data);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch translations from API for the current language
  const fetchTranslations = useCallback(async (langCode) => {
    try {
      setLoading(true);
      const res = await api.get("/translations", { params: { lang: langCode } });
      if (res.data && res.data.translations) {
        setTranslations(res.data.translations);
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

  const setLanguage = useCallback((newLang) => {
    setLanguageState(newLang);
    try {
      localStorage.setItem("av_language", newLang);
    } catch {}
    fetchTranslations(newLang);
  }, [fetchTranslations]);

  // Translation helper function
  const t = useCallback((key, fallback) => {
    return translations[key] || fallback || key;
  }, [translations]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, languages, t, loading }}>
      {children}
    </LanguageContext.Provider>
  );
}
