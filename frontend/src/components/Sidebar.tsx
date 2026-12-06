import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { Home, Search, Library, Clock, Star, ListMusic, Plus, LogIn, Music2, Sparkles } from "lucide-react";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/Logo";
import { api, resolveUrl } from "@/lib/api";
import { preloadCheckout } from "@/lib/stripe";

export function Sidebar() {
  const { playlists } = useData();
  const { openCreatePlaylist, promptSignIn } = useUI();
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const navItems = [
    { to: "/", icon: Home, label: t("nav_home", "Home"), end: true },
    { to: "/search", icon: Search, label: t("nav_search", "Search") },
    { to: "/library", icon: Library, label: t("nav_library", "Library") },
  ];

  const shortcuts = [
    {
      to: "/library?tab=recent",
      icon: Clock,
      label: t("library_recently_played", "Recently Played"),
    },
    { to: "/library?tab=favorites", icon: Star, label: t("library_favorites", "Favorites") },
    { to: "/library?tab=playlists", icon: ListMusic, label: t("library_playlists", "Playlists") },
  ];

  return (
    <aside
      className="w-64 fixed left-4 top-4 bottom-4 rounded-[24px] border border-border/60 bg-card/85 dark:bg-[#121214]/85 backdrop-blur-2xl shadow-xl shadow-black/5 dark:shadow-black/30 z-40 flex flex-col justify-between hidden md:flex overflow-hidden transition-all"
      data-testid="sidebar"
    >
      <div className="flex-1 overflow-y-auto scrollbar-hide">
        <div className="px-5 pt-5 pb-4 flex items-center">
          <Logo size="md" />
        </div>

        <nav className="px-3 space-y-1">
          {navItems.map(({ to, icon: Icon, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-testid={`nav-${label.toLowerCase()}`}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all whitespace-nowrap overflow-hidden ${
                  isActive
                    ? "bg-primary/10 text-primary dark:bg-white/[0.09] dark:text-white font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
                }`
              }
            >
              <Icon size={18} className="shrink-0" /> <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="px-5 mt-6 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70 truncate">
          {t("nav_library", "Library")}
        </div>
        <nav className="px-3 space-y-1">
          {shortcuts.map(({ to, icon: Icon, label }) => (
            <button
              key={label}
              onClick={() => (user ? navigate(to) : promptSignIn())}
              data-testid={`shortcut-${label.toLowerCase().replace(/ /g, "-")}`}
              className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-all whitespace-nowrap overflow-hidden text-left cursor-pointer"
            >
              <Icon size={18} className="shrink-0" /> <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>

        <div className="px-5 mt-6 mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70 truncate">
            {t("library_playlists", "Playlists")}
          </span>
          <button
            onClick={openCreatePlaylist}
            data-testid="sidebar-create-playlist"
            className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-accent/60 transition-colors shrink-0 cursor-pointer"
            aria-label="Create playlist"
          >
            <Plus size={15} />
          </button>
        </div>
        <nav className="px-3 space-y-1 pb-6">
          {playlists.length === 0 && (
            <p className="px-3.5 py-1 text-xs text-muted-foreground/70">No playlists yet</p>
          )}
          {playlists
            .filter((pl) => pl && pl.id)
            .map((pl) => {
              const cover = pl.cover_url || pl.coverUrl || pl.songs?.[0]?.coverUrl;
              const count = pl.songs?.length ?? pl.song_count ?? 0;
              return (
                <button
                  key={pl.id}
                  onClick={() => navigate(`/playlist/${pl.id}`)}
                  data-testid={`sidebar-playlist-${pl.id}`}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-all cursor-pointer group"
                >
                  <div className="w-10 h-10 rounded-xl overflow-hidden bg-elevated border border-border/50 shrink-0 flex items-center justify-center shadow-xs">
                    {cover ? (
                      <img
                        src={resolveUrl(cover)}
                        alt=""
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <Music2 size={18} className="text-muted-foreground/60" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground/90 truncate group-hover:text-primary transition-colors">
                      {pl.name || "Untitled Playlist"}
                    </p>
                    <p className="text-[11px] text-muted-foreground/60 truncate">
                      {count} {count === 1 ? "song" : "songs"}
                    </p>
                  </div>
                </button>
              );
            })}
        </nav>
      </div>

      <div className="p-3">
        {user ? (
          <>
            {!user.isPro && user.plan !== "premium" && (
              <div className="p-3.5 mb-2 rounded-2xl bg-primary/5 border border-primary/15 dark:bg-white/[0.04] dark:border-white/[0.08]">
                <div className="mb-1.5 flex items-center gap-1.5">
                  <span className="font-display font-bold text-sm tracking-tight text-primary">
                    Auravibe PRO
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug mb-3">
                  Unlock Ultra HD lossless audio and unlimited uploads.
                </p>
                <button
                  onClick={() => navigate(user ? "/upgrade" : "/login?from=/upgrade")}
                  className="group w-full py-2 px-3 rounded-full bg-primary text-primary-foreground text-xs font-semibold shadow-none cursor-pointer flex items-center justify-center gap-1.5 transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]"
                >
                  <Sparkles className="w-3.5 h-3.5 fill-current transition-transform duration-300 group-hover:rotate-12" />
                  <span>Upgrade to PRO</span>
                </button>
              </div>
            )}
            <AccountMenu />
          </>
        ) : (
          <button
            onClick={promptSignIn}
            data-testid="sidebar-signin"
            className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground rounded-full h-9 px-3 text-xs font-semibold hover:bg-primary/90 transition-colors shadow-none cursor-pointer"
          >
            <LogIn size={14} /> {t("sign_in", "Sign In")}
          </button>
        )}
      </div>
    </aside>
  );
}

export default Sidebar;
