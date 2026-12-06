import { NavLink } from "react-router-dom";
import { Home, Search, Library, User } from "lucide-react";

const items = [
  { to: "/", icon: Home, label: "Home", end: true },
  { to: "/search", icon: Search, label: "Search" },
  { to: "/library", icon: Library, label: "Library" },
  { to: "/profile", icon: User, label: "Profile" },
];

export function MobileNav() {
  return (
    <nav className="fixed bottom-[100px] left-0 w-full bg-card/90 backdrop-blur-xl border-t border-border z-40 flex justify-around px-2 py-2 md:hidden" data-testid="mobile-nav">
      {items.map(({ to, icon: Icon, label, end }) => (
        <NavLink key={to} to={to} end={end} data-testid={`mobile-nav-${label.toLowerCase()}`}
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 px-3 py-1 rounded-lg text-[10px] font-medium transition-colors ${
              isActive ? "text-primary" : "text-muted-foreground"
            }`}>
          <Icon size={20} /> {label}
        </NavLink>
      ))}
    </nav>
  );
}
