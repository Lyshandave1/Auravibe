import { NavLink, useNavigate } from "react-router-dom";
import { Home, Search, Library, Clock, Heart, ListMusic, Plus, AudioLines, LogIn } from "lucide-react";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { useAuth } from "@/context/AuthContext";
import { AccountMenu } from "@/components/AccountMenu";

const navItems = [
  { to: "/", icon: Home, label: "Home", end: true },
  { to: "/search", icon: Search, label: "Search" },
  { to: "/library", icon: Library, label: "Library" },
];

const shortcuts = [
  { to: "/library?tab=recent", icon: Clock, label: "Recently Played" },
  { to: "/library?tab=favorites", icon: Heart, label: "Favorites" },
  { to: "/library?tab=playlists", icon: ListMusic, label: "Playlists" },
];

export function Sidebar() {
  const { playlists } = useData();
  const { openCreatePlaylist, promptSignIn } = useUI();
  const { user } = useAuth();
  const navigate = useNavigate();

  return (
    <aside className="w-56 fixed left-0 top-0 h-full border-r border-border bg-card/60 backdrop-blur-xl z-40 flex-col justify-between hidden md:flex" data-testid="sidebar">
      <div className="flex-1 overflow-y-auto scrollbar-hide">
        <div className="px-6 pt-7 pb-6 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-[0_2px_12px_rgba(255,51,102,0.4)]">
            <AudioLines size={20} className="text-primary-foreground" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight">AuraVibe</span>
        </div>

        <nav className="px-3 space-y-1">
          {navItems.map(({ to, icon: Icon, label, end }) => (
            <NavLink key={to} to={to} end={end} data-testid={`nav-${label.toLowerCase()}`}
              className={({ isActive }) =>
                `flex items-center gap-3.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent/50"
                }`}>
              <Icon size={19} /> {label}
            </NavLink>
          ))}
        </nav>

        <div className="px-6 mt-7 mb-2 text-xs font-mono uppercase tracking-widest text-muted-foreground">Library</div>
        <nav className="px-3 space-y-1">
          {shortcuts.map(({ to, icon: Icon, label }) => (
            <button key={label} onClick={() => (user ? navigate(to) : promptSignIn())} data-testid={`shortcut-${label.toLowerCase().replace(/ /g, "-")}`}
              className="w-full flex items-center gap-3.5 px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors">
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>

        <div className="px-6 mt-7 mb-2 flex items-center justify-between">
          <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Playlists</span>
          <button onClick={openCreatePlaylist} data-testid="sidebar-create-playlist" className="text-muted-foreground hover:text-primary transition-colors" aria-label="Create playlist">
            <Plus size={16} />
          </button>
        </div>
        <nav className="px-3 space-y-0.5 pb-6">
          {playlists.length === 0 && <p className="px-3 text-xs text-muted-foreground">No playlists yet</p>}
          {playlists.map((pl) => (
            <button key={pl.id} onClick={() => navigate(`/playlist/${pl.id}`)} data-testid={`sidebar-playlist-${pl.id}`}
              className="w-full text-left px-3 py-1.5 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors truncate">
              {pl.name}
            </button>
          ))}
        </nav>
      </div>

      <div className="p-3 border-t border-border">
        {user ? (
          <AccountMenu />
        ) : (
          <button onClick={promptSignIn} data-testid="sidebar-signin"
            className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground rounded-full py-2.5 font-semibold hover:bg-primary/90 transition-colors">
            <LogIn size={18} /> Sign In
          </button>
        )}
      </div>
    </aside>
  );
}
