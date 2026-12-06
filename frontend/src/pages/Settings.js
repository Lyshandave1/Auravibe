import { useSearchParams } from "react-router-dom";
import { useTheme } from "next-themes";
import { useData } from "@/context/DataContext";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Sun, Moon, Monitor, LogOut, HelpCircle, MessageSquare, Info } from "lucide-react";

function Row({ title, desc, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-4 border-b border-border last:border-0">
      <div className="min-w-0"><p className="font-medium text-sm">{title}</p>{desc && <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "appearance";
  const { theme, setTheme } = useTheme();
  const { settings, updateSettings } = useData();
  const { logout } = useAuth();
  const { openFeedback } = useUI();

  const s = settings || {};
  const setTheme2 = (t) => { setTheme(t); updateSettings({ theme: t }); };

  const themes = [
    { id: "light", icon: Sun, label: "Light" },
    { id: "dark", icon: Moon, label: "Dark" },
    { id: "system", icon: Monitor, label: "System" },
  ];

  return (
    <div data-testid="settings-page" className="w-full">
      <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight mb-8">Settings</h1>
      <Tabs value={tab} onValueChange={(t) => setParams({ tab: t })}>
        <TabsList className="bg-transparent border-b border-border w-full justify-start h-auto p-0 gap-6 rounded-none mb-6 overflow-x-auto scrollbar-hide">
          {["appearance", "playback", "account", "privacy", "application"].map((t) => (
            <TabsTrigger key={t} value={t} data-testid={`settings-tab-${t}`}
              className="bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:text-foreground text-muted-foreground border-b-2 border-transparent data-[state=active]:border-primary rounded-none px-0 py-3 capitalize font-medium">
              {t}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="appearance" data-testid="settings-appearance">
          <div className="mb-2 font-medium text-sm">Theme</div>
          <div className="grid grid-cols-3 gap-3 mb-4">
            {themes.map(({ id, icon: Icon, label }) => (
              <button key={id} onClick={() => setTheme2(id)} data-testid={`theme-${id}`}
                className={`flex flex-col items-center gap-2 py-5 rounded-xl border-2 transition-colors ${theme === id ? "border-primary bg-primary/5" : "border-border hover:border-muted-foreground"}`}>
                <Icon size={22} className={theme === id ? "text-primary" : "text-muted-foreground"} />
                <span className="text-sm font-medium">{label}</span>
              </button>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="playback" data-testid="settings-playback">
          <Row title="Autoplay" desc="Automatically play the next song when the current one ends">
            <Switch checked={s.autoplay ?? true} onCheckedChange={(v) => updateSettings({ autoplay: v })} data-testid="setting-autoplay" />
          </Row>
          <Row title="Crossfade" desc="Smoothly blend between songs">
            <Switch checked={s.crossfade ?? false} onCheckedChange={(v) => updateSettings({ crossfade: v })} data-testid="setting-crossfade" />
          </Row>
          <Row title="Audio Quality" desc="Higher quality uses more data">
            <Select value={s.audioQuality || "high"} onValueChange={(v) => updateSettings({ audioQuality: v })}>
              <SelectTrigger className="w-36 rounded-full border-border" data-testid="setting-quality"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="normal">Normal</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        </TabsContent>

        <TabsContent value="account" data-testid="settings-account">
          <Row title="Profile Settings" desc="Edit your name, bio and avatar">
            <Button asChild variant="outline" className="rounded-full border-border"><a href="/profile">Open Profile</a></Button>
          </Row>
          <Row title="Sign Out" desc="Sign out of your account on this device">
            <Button onClick={logout} variant="outline" className="rounded-full border-border gap-2 text-destructive hover:text-destructive" data-testid="settings-signout"><LogOut size={16} /> Sign Out</Button>
          </Row>
        </TabsContent>

        <TabsContent value="privacy" data-testid="settings-privacy">
          <Row title="Save Listening History" desc="Keep a record of songs you play">
            <Switch checked={s.saveHistory ?? true} onCheckedChange={(v) => updateSettings({ saveHistory: v })} data-testid="setting-history" />
          </Row>
          <Row title="Personalized Recommendations" desc="Use your activity to tailor suggestions">
            <Switch checked={s.personalized ?? true} onCheckedChange={(v) => updateSettings({ personalized: v })} data-testid="setting-personalized" />
          </Row>
        </TabsContent>

        <TabsContent value="application" data-testid="settings-application">
          <Row title="Notifications" desc="New releases and recommendations">
            <Switch checked={s.notifications ?? true} onCheckedChange={(v) => updateSettings({ notifications: v })} data-testid="setting-notifications" />
          </Row>
          <Row title="Language">
            <Select value={s.language || "en"} onValueChange={(v) => updateSettings({ language: v })}>
              <SelectTrigger className="w-36 rounded-full border-border" data-testid="setting-language"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="fil">Filipino</SelectItem>
                <SelectItem value="es">Español</SelectItem>
                <SelectItem value="fr">Français</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row title="Help" desc="Get answers to common questions"><HelpCircle size={20} className="text-muted-foreground" /></Row>
          <Row title="Send Feedback" desc="Tell us what you think">
            <Button onClick={openFeedback} variant="outline" className="rounded-full border-border gap-2" data-testid="settings-feedback"><MessageSquare size={16} /> Feedback</Button>
          </Row>
          <Row title="About" desc="AuraVibe v1.0 — Music that moves with you"><Info size={20} className="text-muted-foreground" /></Row>
        </TabsContent>
      </Tabs>
    </div>
  );
}
