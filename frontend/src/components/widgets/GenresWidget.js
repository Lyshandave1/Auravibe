import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";

const GENRE_COLORS = {
  "Pop": "from-pink-500 via-rose-500 to-purple-600",
  "Hip-Hop/Rap": "from-orange-600 via-red-700 to-rose-900",
  "R&B": "from-purple-600 via-indigo-700 to-blue-800",
  "Rock": "from-red-700 via-stone-800 to-zinc-900",
  "Alternative": "from-emerald-600 via-teal-600 to-cyan-700",
  "K-Pop": "from-pink-600 via-fuchsia-600 to-purple-700",
  "Jazz & Blues": "from-amber-800 via-orange-900 to-zinc-900",
  "EDM & Dance": "from-cyan-500 via-blue-600 to-purple-700",
  "Original Pilipino Music": "from-amber-500 via-orange-600 to-red-600",
  "Country": "from-amber-700 via-yellow-800 to-orange-900",
  "Latin": "from-red-500 via-orange-500 to-yellow-500",
  "Classical": "from-slate-600 via-gray-700 to-zinc-800",
};

const DEFAULT_COLOR = "from-[#f43f5e] to-[#e11d48]";

const FALLBACK_CATEGORIES = [
  { name: "Apple Music Radio", color: "from-rose-600 via-red-600 to-amber-600", coverUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80", topArtist: "Live Beats" },
  { name: "Pop", color: "from-pink-500 via-rose-500 to-purple-600", coverUrl: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=400&q=80", topArtist: "Chart Toppers" },
  { name: "Original Pilipino Music", color: "from-amber-500 via-orange-600 to-red-600", coverUrl: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=400&q=80", topArtist: "Pinoy Hits" },
  { name: "Alternative", color: "from-emerald-600 via-teal-600 to-cyan-700", coverUrl: "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=400&q=80", topArtist: "Indie Vibes" },
];

export function GenresWidget({ feed }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [categoryData, setCategoryData] = useState([]);

  // Fetch category covers from backend
  useEffect(() => {
    api.get("/music/categories")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setCategoryData(res.data);
        }
      })
      .catch(() => {});
  }, []);

  // Pick 4 categories that have cover images, with guaranteed fallbacks
  const displayCategories = useMemo(() => {
    if (categoryData && categoryData.length > 0) {
      const withCovers = categoryData.filter((c) => c.coverUrl);
      if (withCovers.length >= 4) {
        return withCovers.slice(0, 4).map((cat) => ({
          name: cat.name,
          coverUrl: cat.coverUrl,
          topArtist: cat.topArtist || null,
          color: GENRE_COLORS[cat.name] || DEFAULT_COLOR,
        }));
      }
    }
    return FALLBACK_CATEGORIES;
  }, [categoryData]);

  return (
    <div className="bg-card/40 dark:bg-card/60 backdrop-blur-xl border border-border/70 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display text-base font-bold tracking-tight text-foreground">
          {t("categories", "Categories")}
        </h3>
        <button
          onClick={() => navigate("/search")}
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
        >
          {t("see_all", "See all")} <ChevronRight size={13} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {displayCategories.map((genre) => (
          <button
            key={genre.name}
            onClick={() => navigate(`/search?q=${encodeURIComponent(genre.name)}`)}
            className={`group relative h-[108px] rounded-xl overflow-hidden text-left text-white bg-gradient-to-br ${genre.color} hover:scale-[1.03] active:scale-[0.98] transition-all cursor-pointer`}
          >
            {/* Cover image */}
            {genre.coverUrl && (
              <img
                src={genre.coverUrl}
                alt={genre.name}
                onError={(e) => { e.currentTarget.style.display = "none"; }}
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            )}
            {/* Dark overlay */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/10" />
            {/* Text */}
            <div className="absolute inset-x-0 bottom-0 p-2.5 z-10">
              <span className="font-display text-xs font-bold tracking-tight text-white drop-shadow-md block truncate">
                {genre.name}
              </span>
              {genre.topArtist && (
                <span className="text-[10px] text-white/70 truncate block mt-0.5">
                  {genre.topArtist}
                </span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
