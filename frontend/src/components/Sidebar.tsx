import { NavLink, useNavigate } from "react-router-dom";
import { Home, Search, Library, Clock, Star, ListMusic, Plus, Music2, Heart, Smartphone, Monitor, Download } from "lucide-react";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/Logo";
import { resolveUrl } from "@/lib/api";

interface SidebarContentProps {
  onNavigate?: () => void;
  testIdPrefix?: string;
  hideAccount?: boolean;
}

export function SidebarContent({
  onNavigate,
  testIdPrefix = "",
  hideAccount = false,
}: SidebarContentProps) {
  const { playlists } = useData();
  const { openCreatePlaylist, promptSignIn } = useUI();
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const isDesktopApp =
    typeof window !== "undefined" &&
    (Boolean(
      (window as unknown as { auravibeDesktop?: { isDesktopApp?: boolean } })
        .auravibeDesktop?.isDesktopApp
    ) ||
      navigator.userAgent.includes("AuravibeDesktop"));

  const navItems = [
    { to: "/", icon: Home, label: t("nav_home", "Home"), end: true, authRequired: false },
    { to: "/search", icon: Search, label: t("nav_search", "Search"), authRequired: false },
    { to: "/library", icon: Library, label: t("nav_library", "Library"), authRequired: true },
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
    <>
      <div className="flex-1 overflow-y-auto scrollbar-hide">
        <div className="px-5 pt-5 pb-4 flex items-center">
          <Logo size="md" />
        </div>

        <nav className="px-3 space-y-1">
          {navItems.map(({ to, icon: Icon, label, end, authRequired }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-testid={`${testIdPrefix}nav-${label.toLowerCase()}`}
              onClick={(e) => {
                if (authRequired && !user) {
                  e.preventDefault();
                  onNavigate?.();
                  promptSignIn();
                  return;
                }
                onNavigate?.();
              }}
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

        <div className="px-5 mt-6 mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
          {t("nav_library", "Library")}
        </div>
        <nav className="px-3 space-y-1">
          {shortcuts.map(({ to, icon: Icon, label }) => (
            <button
              key={label}
              onClick={() => {
                onNavigate?.();
                if (user) navigate(to);
                else promptSignIn();
              }}
              data-testid={`${testIdPrefix}shortcut-${label.toLowerCase().replace(/ /g, "-")}`}
              className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-all whitespace-nowrap overflow-hidden text-left cursor-pointer"
            >
              <Icon size={18} className="shrink-0" /> <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>

        <div className="px-5 mt-6 mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
            {t("library_playlists", "Playlists")}
          </span>
          <button
            onClick={() => {
              onNavigate?.();
              openCreatePlaylist();
            }}
            data-testid={`${testIdPrefix}sidebar-create-playlist`}
            className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-accent/60 transition-colors shrink-0 cursor-pointer"
            aria-label="Create playlist"
          >
            <Plus size={15} />
          </button>
        </div>
        <nav className="px-3 space-y-1 pb-6">
          {playlists.length === 0 && (
            <p className="px-3.5 py-1 text-xs font-medium text-muted-foreground">No playlists yet</p>
          )}
          {playlists
            .filter((pl) => pl && pl.id)
            .map((pl) => {
              const cover = pl.cover_url || pl.coverUrl || pl.songs?.[0]?.coverUrl;
              const count = pl.songs?.length ?? pl.song_count ?? 0;
              return (
                <button
                  key={pl.id}
                  onClick={() => {
                    onNavigate?.();
                    navigate(`/playlist/${pl.id}`);
                  }}
                  data-testid={`${testIdPrefix}sidebar-playlist-${pl.id}`}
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
                    <p className="text-xs text-muted-foreground tabular-nums truncate">
                      {count} {count === 1 ? "song" : "songs"}
                    </p>
                  </div>
                </button>
              );
            })}
        </nav>
      </div>

      {!hideAccount && (
        <div className="p-3">
          {isDesktopApp ? (
            <a
              href="https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-mobile.apk"
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`${testIdPrefix}sidebar-download-apk`}
              className="mb-2 w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-secondary/60 hover:bg-secondary border border-border/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:border-white/[0.08] text-xs font-semibold text-foreground transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Smartphone size={14} className="text-primary shrink-0" />
                <span className="truncate">Get Android App</span>
              </span>
              <Download size={13} className="text-muted-foreground shrink-0" />
            </a>
          ) : (
            <div className="mb-2 grid grid-cols-2 gap-1.5">
              <a
                href="https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-desktop.exe"
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`${testIdPrefix}sidebar-download-exe`}
                title="Download Auravibe for Windows (.exe)"
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-secondary/60 hover:bg-secondary border border-border/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:border-white/[0.08] text-xs font-semibold text-foreground transition-colors"
              >
                <Monitor size={13} className="text-primary shrink-0" />
                <span className="truncate">Desktop</span>
              </a>
              <a
                href="https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-mobile.apk"
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`${testIdPrefix}sidebar-download-apk`}
                title="Download Auravibe for Android (.apk)"
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-secondary/60 hover:bg-secondary border border-border/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:border-white/[0.08] text-xs font-semibold text-foreground transition-colors"
              >
                <Smartphone size={13} className="text-primary shrink-0" />
                <span className="truncate">Mobile</span>
              </a>
            </div>
          )}
          <div className="p-3.5 mb-2 rounded-2xl bg-secondary/60 border border-border/60 dark:bg-white/[0.04] dark:border-white/[0.08]">
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="font-display font-bold text-sm tracking-tight text-primary">
                Support Auravibe
              </span>
            </div>
            <p className="text-xs text-muted-foreground leading-snug mb-3">
              Help keep Auravibe 100% free, fast, and ad-free.
            </p>
            <button
              onClick={() => {
                onNavigate?.();
                navigate("/settings?tab=support");
              }}
              className="group w-full py-2 px-3 rounded-full bg-primary text-primary-foreground text-xs font-semibold shadow-none cursor-pointer flex items-center justify-center gap-1.5 transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]"
            >
              <Heart className="w-3.5 h-3.5 fill-current transition-transform duration-300 group-hover:scale-110" />
              <span>Donate $1</span>
            </button>
          </div>
          {user ? (
            <AccountMenu />
          ) : (
            <button
              onClick={() => {
                onNavigate?.();
                promptSignIn();
              }}
              data-testid={`${testIdPrefix}sidebar-signin`}
              className="w-full flex items-center justify-center bg-primary text-primary-foreground rounded-full h-9 px-3 text-xs font-semibold hover:bg-primary/90 transition-colors shadow-none cursor-pointer"
            >
              {t("sign_in", "Sign In")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function Sidebar() {
  return (
    <aside
      className="w-64 fixed left-4 top-4 bottom-4 rounded-[24px] border border-border/60 bg-card/85 dark:bg-[#121214]/85 backdrop-blur-2xl shadow-xl shadow-black/5 dark:shadow-black/30 z-40 hidden md:flex flex-col justify-between overflow-hidden transition-all"
      data-testid="sidebar"
    >
      <SidebarContent />
    </aside>
  );
}

export default Sidebar;
