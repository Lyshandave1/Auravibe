import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useNavigate } from "react-router-dom";
import { User, Upload, Clock, Settings, HelpCircle, MessageSquare, RefreshCw, LogOut, ChevronUp, BadgeCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { resolveUrl } from "@/lib/api";
import { useState } from "react";

export function AccountMenu({ compact = false }) {
  const { user, logout, switchAccount } = useAuth();
  const { openUpload, openFeedback } = useUI();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  if (!user) return null;
  const initials = (user.name || user.email || "U").slice(0, 2).toUpperCase();

  const go = (path) => { setOpen(false); navigate(path); };
  const act = (fn) => { setOpen(false); fn(); };

  const MenuItem = ({ icon: Icon, label, onClick, testid, danger = false }) => (
    <button onClick={onClick} data-testid={testid}
      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${danger ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-accent"}`}>
      <Icon size={17} className="shrink-0" /> {label}
    </button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild data-testid="account-menu-trigger">
        <button className={`w-full flex items-center gap-3 rounded-xl hover:bg-accent transition-colors ${compact ? "p-1" : "p-2"}`}>
          <Avatar className="h-9 w-9 border border-border">
            <AvatarImage src={resolveUrl(user.picture)} alt={user.name} />
            <AvatarFallback className="bg-primary text-primary-foreground text-xs">{initials}</AvatarFallback>
          </Avatar>
          {!compact && (
            <div className="min-w-0 flex-1 text-left">
              <p className="text-sm font-semibold truncate">{user.name}</p>
              <p className="text-xs text-muted-foreground truncate">Free account</p>
            </div>
          )}
          {!compact && <ChevronUp size={16} className="text-muted-foreground shrink-0" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" sideOffset={12} className="w-72 p-2 bg-popover/95 backdrop-blur-2xl border-border shadow-2xl rounded-2xl" data-testid="account-menu-content">
        <div className="flex items-center gap-3 p-3 mb-1">
          <Avatar className="h-12 w-12 border border-border">
            <AvatarImage src={resolveUrl(user.picture)} alt={user.name} />
            <AvatarFallback className="bg-primary text-primary-foreground">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="text-sm font-bold truncate flex items-center gap-1">{user.name} <BadgeCheck size={14} className="text-primary" /></p>
            <p className="text-xs text-muted-foreground truncate">{user.email}</p>
            <button onClick={() => go("/profile")} data-testid="account-manage" className="text-xs text-primary hover:underline mt-0.5">Manage Account</button>
          </div>
        </div>
        <div className="h-px bg-border my-1" />
        <div className="space-y-0.5">
          <MenuItem icon={User} label="Profile" onClick={() => go("/profile")} testid="account-profile" />
          <MenuItem icon={Upload} label="Upload Music" onClick={() => act(openUpload)} testid="account-upload" />
          <MenuItem icon={Clock} label="Listening History" onClick={() => go("/history")} testid="account-history" />
          <MenuItem icon={Settings} label="Settings" onClick={() => go("/settings")} testid="account-settings" />
        </div>
        <div className="h-px bg-border my-1" />
        <div className="space-y-0.5">
          <MenuItem icon={HelpCircle} label="Help" onClick={() => go("/settings?tab=application")} testid="account-help" />
          <MenuItem icon={MessageSquare} label="Send Feedback" onClick={() => act(openFeedback)} testid="account-feedback" />
        </div>
        <div className="h-px bg-border my-1" />
        <div className="space-y-0.5">
          <MenuItem icon={RefreshCw} label="Switch Account" onClick={() => act(switchAccount)} testid="account-switch" />
          <MenuItem icon={LogOut} label="Sign Out" onClick={() => act(logout)} testid="account-signout" danger />
        </div>
      </PopoverContent>
    </Popover>
  );
}
