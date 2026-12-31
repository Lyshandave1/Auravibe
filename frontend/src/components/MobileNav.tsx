import React from "react";
import { NavLink } from "react-router-dom";
import { Home, Search, Library, User, LucideIcon } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";

interface NavItem {
  to: string;
  icon: LucideIcon;
  label: string;
  end?: boolean;
  authRequired: boolean;
}

const items: NavItem[] = [
  { to: "/", icon: Home, label: "Home", end: true, authRequired: false },
  { to: "/search", icon: Search, label: "Search", authRequired: false },
  { to: "/library", icon: Library, label: "Library", authRequired: true },
  { to: "/profile", icon: User, label: "Profile", authRequired: true },
];

export function MobileNav() {
  const { user } = useAuth();
  const { promptSignIn } = useUI();

  const handleNavClick = (e: React.MouseEvent, item: NavItem) => {
    if (item.authRequired && !user) {
      e.preventDefault();
      promptSignIn();
    }
  };

  return (
    <nav
      className="fixed bottom-0 left-0 w-full bg-card/90 backdrop-blur-xl border-t border-border z-40 flex justify-around px-2 pt-2 md:hidden"
      style={{ paddingBottom: "max(0.5rem, var(--av-safe-bottom))" }}
      data-testid="mobile-nav"
    >
      {items.map((item) => {
        const { to, icon: Icon, label, end } = item;
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            data-testid={`mobile-nav-${label.toLowerCase()}`}
            onClick={(e) => handleNavClick(e, item)}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`
            }
          >
            <Icon size={20} /> {label}
          </NavLink>
        );
      })}
    </nav>
  );
}

export default MobileNav;
