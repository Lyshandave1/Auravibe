import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Music2, Headphones, Heart, Flame, Activity, Star, Radio, ArrowRight } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

const GENRE_STYLE_MAP = {
  Pop: {
    icon: Music2,
    bg: "from-[#f43f5e] to-[#e11d48]",
    shadow: "shadow-[0_4px_14px_rgba(225,29,72,0.3)]",
  },
  "Hip-Hop/Rap": {
    icon: Headphones,
    bg: "from-[#a855f7] to-[#7e22ce]",
    shadow: "shadow-[0_4px_14px_rgba(126,34,206,0.3)]",
  },
  "R&B": {
    icon: Heart,
    bg: "from-[#14b8a6] to-[#0f766e]",
    shadow: "shadow-[0_4px_14px_rgba(15,118,110,0.3)]",
  },
  Rock: {
    icon: Flame,
    bg: "from-[#f97316] to-[#c2410c]",
    shadow: "shadow-[0_4px_14px_rgba(194,65,12,0.3)]",
  },
  Alternative: {
    icon: Activity,
    bg: "from-[#22c55e] to-[#15803d]",
    shadow: "shadow-[0_4px_14px_rgba(21,128,61,0.3)]",
  },
  "K-Pop": {
    icon: Star,
    bg: "from-[#3b82f6] to-[#1d4ed8]",
    shadow: "shadow-[0_4px_14px_rgba(29,78,216,0.3)]",
  },
  Electronic: {
    icon: Radio,
    bg: "from-[#06b6d4] to-[#0891b2]",
    shadow: "shadow-[0_4px_14px_rgba(6,182,212,0.3)]",
  },
  Jazz: {
    icon: Music2,
    bg: "from-[#eab308] to-[#ca8a04]",
    shadow: "shadow-[0_4px_14px_rgba(234,179,8,0.3)]",
  },
};

export function GenresWidget({ feed }) {
  const { t } = useLanguage();
  const navigate = useNavigate();

  // Extract available genres from live mixes in feed
  const activeGenres = useMemo(() => {
    const defaultList = ["Pop", "Hip-Hop/Rap", "R&B", "Rock", "Alternative", "K-Pop"];
    if (!feed?.mixes || feed.mixes.length === 0) {
      return defaultList.map((name) => ({
        name,
        ...(GENRE_STYLE_MAP[name] || GENRE_STYLE_MAP.Pop),
      }));
    }

    // Parse genre titles from real backend mixes
    const feedGenres = feed.mixes
      .map((m) => m.title?.replace(" Mix", "").trim())
      .filter(Boolean);

    const merged = Array.from(new Set([...feedGenres, ...defaultList])).slice(0, 6);

    return merged.map((name) => ({
      name,
      ...(GENRE_STYLE_MAP[name] || {
        icon: Music2,
        bg: "from-[#f43f5e] to-[#e11d48]",
        shadow: "shadow-[0_4px_14px_rgba(225,29,72,0.3)]",
      }),
    }));
  }, [feed]);

  const handleGenreClick = (genreName) => {
    navigate(`/search?q=${encodeURIComponent(genreName)}`);
  };

  return (
    <div className="bg-card/40 dark:bg-card/60 backdrop-blur-xl border border-border/70 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display text-base font-bold tracking-tight text-foreground">
          {t("genres", "Genres")}
        </h3>
        <button
          onClick={() => navigate("/search")}
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
        >
          {t("see_all", "See all")} <ChevronRight size={13} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {activeGenres.map((genre) => {
          const Icon = genre.icon;
          return (
            <button
              key={genre.name}
              onClick={() => handleGenreClick(genre.name)}
              className={`group relative h-20 rounded-xl p-3 flex flex-col justify-between text-left text-white bg-gradient-to-br ${genre.bg} ${genre.shadow} hover:scale-[1.03] active:scale-[0.98] transition-all overflow-hidden cursor-pointer`}
            >
              <div className="flex items-center justify-between w-full">
                <Icon size={16} className="text-white/90 group-hover:scale-110 transition-transform" />
              </div>
              <div className="flex items-center justify-between w-full">
                <span className="font-display text-xs font-bold tracking-tight text-white drop-shadow-xs truncate">
                  {genre.name}
                </span>
                <ArrowRight size={11} className="text-white/80 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
