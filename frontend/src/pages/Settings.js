import { useSearchParams, Link, useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import { useData } from "@/context/DataContext";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { useLanguage } from "@/context/LanguageContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Sun, Moon, Monitor, LogOut, HelpCircle, MessageSquare, Info, ArrowLeft } from "lucide-react";

function Row({ title, desc, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-4 border-b border-border last:border-0">
      <div className="min-w-0"><p className="font-medium text-sm">{title}</p>{desc && <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function Settings() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "appearance";
  const { theme, setTheme } = useTheme();
  const { settings, updateSettings } = useData();
  const { logout } = useAuth();
  const { openFeedback, openHelp, openAbout } = useUI();
  const { language, setLanguage, languages, t } = useLanguage();

  const s = settings || {};
  const setTheme2 = (tTheme) => {
    setTheme(tTheme);
    updateSettings({ theme: tTheme });
  };

  const handleUpdate = (key, val) => {
    updateSettings({ [key]: val });
  };

  const handleLanguageChange = (langCode) => {
    setLanguage(langCode);
    updateSettings({ language: langCode });
  };

  const themes = [
    { id: "light", icon: Sun, label: t("theme_light", "Light") },
    { id: "dark", icon: Moon, label: t("theme_dark", "Dark") },
    { id: "system", icon: Monitor, label: t("theme_system", "System") },
  ];

  return (
    <div data-testid="settings-page" className="w-full">
      <div className="flex items-center gap-3 mb-8">
        <button
          onClick={() => navigate(-1)}
          data-testid="settings-back"
          className="p-2 -ml-1 rounded-full hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          title="Go back"
          aria-label="Back"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight">{t("settings_title", "Settings")}</h1>
      </div>
      <Tabs value={tab} onValueChange={(tTab) => setParams({ tab: tTab })}>
        <TabsList className="bg-transparent border-b border-border w-full justify-start h-auto p-0 gap-6 rounded-none mb-6 overflow-x-auto scrollbar-hide">
          {[
            { id: "appearance", label: t("settings_appearance", "Appearance") },
            { id: "playback", label: t("settings_playback", "Playback") },
            { id: "account", label: t("settings_account", "Account") },
            { id: "privacy", label: t("settings_privacy", "Privacy") },
            { id: "application", label: t("settings_application", "Application") },
          ].map(({ id, label }) => (
            <TabsTrigger key={id} value={id} data-testid={`settings-tab-${id}`}
              className="bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:text-foreground text-muted-foreground border-b-2 border-transparent data-[state=active]:border-primary rounded-none px-0 py-3 capitalize font-medium shrink-0">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="appearance" data-testid="settings-appearance">
          <div className="mb-2 font-medium text-sm">{t("theme_label", "Theme")}</div>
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
          <Row title={t("autoplay_title", "Autoplay")} desc={t("autoplay_desc", "Automatically play the next song when the current one ends")}>
            <Switch checked={s.autoplay ?? true} onCheckedChange={(v) => handleUpdate("autoplay", v)} data-testid="setting-autoplay" />
          </Row>
          <Row title={t("crossfade_title", "Crossfade")} desc={t("crossfade_desc", "Smoothly blend between songs")}>
            <Switch checked={s.crossfade ?? false} onCheckedChange={(v) => handleUpdate("crossfade", v)} data-testid="setting-crossfade" />
          </Row>
          <Row title={t("quality_title", "Audio Quality")} desc={t("quality_desc", "Higher quality uses more data")}>
            <Select value={s.audioQuality || "high"} onValueChange={(v) => handleUpdate("audioQuality", v)}>
              <SelectTrigger className="w-40 rounded-full border-border" data-testid="setting-quality"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low (128 kbps)</SelectItem>
                <SelectItem value="normal">Normal (256 kbps)</SelectItem>
                <SelectItem value="high">High (Lossless 320 kbps)</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        </TabsContent>

        <TabsContent value="account" data-testid="settings-account">
          <Row title={t("profile_settings", "Profile Settings")} desc={t("profile_settings_desc", "Edit your name, bio and avatar")}>
            <Button asChild variant="outline" className="rounded-full border-border">
              <Link to="/profile">{t("profile_settings", "Open Profile")}</Link>
            </Button>
          </Row>
          <Row title={t("sign_out", "Sign Out")} desc={t("sign_out_desc", "Sign out of your account on this device")}>
            <Button onClick={logout} variant="outline" className="rounded-full border-border gap-2 text-destructive hover:text-destructive" data-testid="settings-signout"><LogOut size={16} /> {t("sign_out", "Sign Out")}</Button>
          </Row>
        </TabsContent>

        <TabsContent value="privacy" data-testid="settings-privacy">
          <Row title={t("history_title", "Save Listening History")} desc={t("history_desc", "Keep a record of songs you play")}>
            <Switch checked={s.saveHistory ?? true} onCheckedChange={(v) => handleUpdate("saveHistory", v)} data-testid="setting-history" />
          </Row>
          <Row title={t("recommendations_title", "Personalized Recommendations")} desc={t("recommendations_desc", "Use your activity to tailor suggestions")}>
            <Switch checked={s.personalized ?? true} onCheckedChange={(v) => handleUpdate("personalized", v)} data-testid="setting-personalized" />
          </Row>
        </TabsContent>

        <TabsContent value="application" data-testid="settings-application">
          <Row title={t("notifications_title", "Notifications")} desc={t("notifications_desc", "New releases and recommendations")}>
            <Switch checked={s.notifications ?? true} onCheckedChange={(v) => handleUpdate("notifications", v)} data-testid="setting-notifications" />
          </Row>
          <Row title={t("language_title", "Language")} desc={t("language_desc", "Choose your preferred display language")}>
            <Select value={language || "en"} onValueChange={handleLanguageChange}>
              <SelectTrigger className="w-36 rounded-full border-border" data-testid="setting-language"><SelectValue /></SelectTrigger>
              <SelectContent>
                {languages.map((lang) => (
                  <SelectItem key={lang.code} value={lang.code}>
                    {lang.native || lang.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row title={t("help_title", "Help")} desc={t("help_desc", "Get answers to common questions")}>
            <Button onClick={openHelp} variant="outline" className="rounded-full border-border gap-2" data-testid="settings-help">
              <HelpCircle size={16} /> {t("help_button", "Open Guide")}
            </Button>
          </Row>
          <Row title={t("feedback_title", "Send Feedback")} desc={t("feedback_desc", "Tell us what you think")}>
            <Button onClick={openFeedback} variant="outline" className="rounded-full border-border gap-2" data-testid="settings-feedback"><MessageSquare size={16} /> {t("feedback_title", "Feedback")}</Button>
          </Row>
          <Row title={t("about_title", "About")} desc={t("about_desc", "Music — Stream, discover and feel the rhythm")}>
            <Button onClick={openAbout} variant="outline" className="rounded-full border-border gap-2" data-testid="settings-about">
              <Info size={16} /> {t("about_button", "View Details")}
            </Button>
          </Row>
        </TabsContent>
      </Tabs>
    </div>
  );
}
