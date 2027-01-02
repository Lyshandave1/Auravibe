import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import {
  getActiveRegionCode,
  getCachedCategoriesSync,
  fetchStableCategories,
} from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";

const GENRE_COLORS: Record<string, string> = {
  Pop: "from-pink-500 via-rose-500 to-purple-600",
  "Hip-Hop/Rap": "from-orange-600 via-red-700 to-rose-900",
  "R&B": "from-purple-600 via-indigo-700 to-blue-800",
  Rock: "from-red-700 via-stone-800 to-zinc-900",
  Alternative: "from-emerald-600 via-teal-600 to-cyan-700",
  "K-Pop": "from-pink-600 via-fuchsia-600 to-purple-700",
  "Jazz & Blues": "from-amber-800 via-orange-900 to-zinc-900",
  "EDM & Dance": "from-cyan-500 via-blue-600 to-purple-700",
  "Original Pilipino Music": "from-amber-500 via-orange-600 to-red-600",
  Country: "from-amber-700 via-yellow-800 to-orange-900",
  Latin: "from-red-500 via-orange-500 to-yellow-500",
  Classical: "from-slate-600 via-gray-700 to-zinc-800",
  "Film, TV & Stage": "from-blue-600 via-indigo-800 to-violet-950",
  Charts: "from-cyan-600 via-blue-700 to-indigo-800",
  "Spatial Audio": "from-slate-700 via-zinc-800 to-stone-900",
};

const DEFAULT_COLOR = "from-[#8467F2] to-[#5B3FD0]";

export interface GenresWidgetProps {
  feed?: any;
}

export function GenresWidget(_props: GenresWidgetProps) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const regionCode = getActiveRegionCode();
  const [categoryData, setCategoryData] = useState<any[]>(() => getCachedCategoriesSync());

  useEffect(() => {
    let mounted = true;
    fetchStableCategories().then((cats) => {
      if (mounted && cats.length > 0) {
        setCategoryData(cats);
      }
    });
    return () => {
      mounted = false;
    };
  }, [regionCode]);

  const displayCategories = useMemo(() => {
    if (categoryData && categoryData.length > 0) {
      const withCovers = categoryData.filter(
        (c) => c.coverUrl && !c.coverUrl.includes("unsplash.com")
      );
      const list = withCovers.length > 0 ? withCovers : categoryData;
      return list.slice(0, 8).map((cat) => ({
        name: cat.name,
        coverUrl: cat.coverUrl && !cat.coverUrl.includes("unsplash.com") ? cat.coverUrl : "",
        topArtist: cat.topArtist || null,
        color: cat.color || GENRE_COLORS[cat.name] || DEFAULT_COLOR,
      }));
    }
    return [];
  }, [categoryData]);

  return (
    <div className="bg-card/40 dark:bg-card/60 backdrop-blur-xl border border-border/70 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display text-base font-bold tracking-tight text-foreground">
          {t("categories", "Categories")}
        </h3>
        <button
          onClick={() => navigate("/search")}
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors cursor-pointer"
        >
          {t("see_all", "See all")} <ChevronRight size={13} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {displayCategories.length === 0
          ? Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-[124px] rounded-xl bg-muted/40 border border-border/30 animate-pulse"
              />
            ))
          : displayCategories.map((genre) => (
              <button
                key={genre.name}
                onClick={() => navigate(`/search?q=${encodeURIComponent(genre.name)}`)}
                className={`group relative h-[124px] rounded-xl overflow-hidden text-left text-white bg-gradient-to-br ${genre.color} hover:scale-[1.03] active:scale-[0.98] transition-all cursor-pointer`}
              >
                {genre.coverUrl && (
                  <img
                    src={genre.coverUrl}
                    alt={genre.name}
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = "none";
                    }}
                    className="absolute inset-0 w-full h-full object-cover object-[center_22%] transition-transform duration-500 group-hover:scale-105"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
                <div className="absolute inset-x-0 bottom-0 p-3 z-10">
                  <span className="font-display text-xs sm:text-[13px] font-bold tracking-tight text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.85)] block truncate">
                    {genre.name}
                  </span>
                </div>
              </button>
            ))}
      </div>
    </div>
  );
}

export default GenresWidget;
