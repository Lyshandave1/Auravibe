import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useNavigate, useLocation } from "react-router-dom";
import {
  User,
  Settings,
  RefreshCw,
  LogOut,
  ChevronUp,
  BadgeCheck,
  Crown,
  LucideIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { resolveUrl } from "@/lib/api";

export interface AccountMenuProps {
  compact?: boolean;
  side?: "top" | "bottom";
  align?: "center" | "end" | "start";
  triggerTestId?: string;
}

export function AccountMenu({
  compact = false,
  side = "top",
  align = "center",
  triggerTestId = "account-menu-trigger",
}: AccountMenuProps) {
  const { user, logout, switchAccount } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  if (!user) return null;
  const initials = (user.name || user.email || "U").slice(0, 2).toUpperCase();

  const go = (path: string) => {
    setOpen(false);
    navigate(path, { state: { from: location.pathname } });
  };
  const act = (fn: () => void | Promise<any>) => {
    setOpen(false);
    fn();
  };

  const MenuItem = ({
    icon: Icon,
    label,
    onClick,
    testid,
    danger = false,
  }: {
    icon: LucideIcon;
    label: string;
    onClick: () => void;
    testid?: string;
    danger?: boolean;
  }) => (
    <button
      onClick={onClick}
      data-testid={testid}
      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
        danger ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-accent"
      }`}
    >
      <Icon size={15} className="shrink-0" /> {label}
    </button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild data-testid={triggerTestId}>
        <button
          className={`${compact ? "w-auto" : "w-full"} flex items-center gap-2.5 rounded-full hover:bg-accent/60 transition-colors cursor-pointer ${
            compact ? "p-0.5" : "p-1.5 rounded-xl"
          }`}
          aria-label="Account menu"
        >
          <Avatar className="h-8 w-8 border border-border">
            <AvatarImage src={resolveUrl(user.picture)} alt={user.name} />
            <AvatarFallback className="bg-primary text-primary-foreground text-xs font-bold">
              {initials}
            </AvatarFallback>
          </Avatar>
          {!compact && (
            <div className="min-w-0 flex-1 text-left">
              <p className="text-xs font-semibold truncate leading-tight">{user.name}</p>
              {user.email && (
                <p className="text-[11px] text-muted-foreground truncate leading-tight">
                  {user.email}
                </p>
              )}
            </div>
          )}
          {!compact && <ChevronUp size={14} className="text-muted-foreground shrink-0" />}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        sideOffset={10}
        className={`${compact ? "w-[230px]" : "w-[var(--radix-popover-trigger-width)]"} min-w-[220px] p-1.5 bg-popover/95 backdrop-blur-2xl border-border shadow-xl rounded-2xl z-[80]`}
        data-testid="account-menu-content"
      >
        <div className="flex items-center gap-2.5 p-2 mb-0.5">
          <Avatar className="h-10 w-10 border border-border shrink-0">
            <AvatarImage src={resolveUrl(user.picture)} alt={user.name} />
            <AvatarFallback className="bg-primary text-primary-foreground text-sm font-bold">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="text-xs font-bold truncate flex items-center gap-1">
              {user.name}{" "}
              {user.isPro || user.plan === "premium" ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black tracking-wide bg-primary text-primary-foreground shadow-xs shadow-primary/20">
                  <Crown size={9} className="fill-current text-primary-foreground" /> PRO
                </span>
              ) : (
                <BadgeCheck size={13} className="text-primary shrink-0" />
              )}
            </p>
            <p className="text-[11px] text-muted-foreground truncate">{user.email}</p>
            <button
              onClick={() => go("/profile")}
              data-testid="account-manage"
              className="text-[11px] text-primary hover:underline font-medium mt-0.5 cursor-pointer"
            >
              Manage Account
            </button>
          </div>
        </div>
        <div className="h-px bg-border/50 my-1" />
        <div className="space-y-0.5">
          <MenuItem
            icon={User}
            label="Profile"
            onClick={() => go("/profile")}
            testid="account-profile"
          />
          <MenuItem
            icon={Settings}
            label="Settings"
            onClick={() => go("/settings")}
            testid="account-settings"
          />
        </div>
        <div className="h-px bg-border/50 my-1" />
        <div className="space-y-0.5">
          <MenuItem
            icon={RefreshCw}
            label="Switch Account"
            onClick={() => act(switchAccount)}
            testid="account-switch"
          />
          <MenuItem
            icon={LogOut}
            label="Sign Out"
            onClick={() => act(logout)}
            testid="account-signout"
            danger
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default AccountMenu;
