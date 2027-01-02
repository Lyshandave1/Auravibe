import React from "react";
import { useSearchParams, Link, useNavigate, useLocation } from "react-router-dom";
import { useTheme } from "next-themes";
import { useData } from "@/context/DataContext";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { useLanguage } from "@/context/LanguageContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  Sun,
  Moon,
  Monitor,
  LogOut,
  HelpCircle,
  MessageSquare,
  Info,
  ArrowLeft,
  Heart,
  ExternalLink,
  Check,
} from "lucide-react";

import { UserSettings } from "@/types";

interface RowProps {
  title: string;
  desc?: string;
  children: React.ReactNode;
}

function Row({ title, desc, children }: RowProps) {
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 sm:gap-4 py-4 border-b border-border last:border-0">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-sm text-foreground">{title}</p>
        {desc && <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{desc}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function Settings() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "appearance";

  const handleBack = () => {
    if (location.state && (location.state as any).from) {
      navigate((location.state as any).from);
      return;
    }
    if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate("/profile");
    }
  };
  const { theme, setTheme } = useTheme();
  const { settings, updateSettings } = useData();
  const { user, logout } = useAuth();
  const { openFeedback, openHelp, openAbout } = useUI();
  const { language, setLanguage, languages, t } = useLanguage();

  const handleDonate = () => {
    window.open("https://ko-fi.com/lyshandave", "_blank", "noopener,noreferrer");
  };

  const s: UserSettings = (settings as UserSettings) || {};
  const setTheme2 = (tTheme: string) => {
    setTheme(tTheme);
    updateSettings({ theme: tTheme });
  };

  const handleUpdate = (key: string, val: any) => {
    updateSettings({ [key]: val });
  };

  const handleLanguageChange = (langCode: string) => {
    setLanguage(langCode as any);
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
          onClick={handleBack}
          data-testid="settings-back"
          className="p-2 -ml-1 rounded-full hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
          title="Go back"
          aria-label="Back"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight">
          {t("settings_title", "Settings")}
        </h1>
      </div>
      <Tabs
        value={tab}
        onValueChange={(tTab) => setParams({ tab: tTab }, { replace: true })}
      >
        <TabsList className="bg-transparent border-b border-border w-full justify-start h-auto p-0 gap-6 rounded-none mb-6 overflow-x-auto scrollbar-hide">
          {[
            { id: "appearance", label: t("settings_appearance", "Appearance") },
            { id: "playback", label: t("settings_playback", "Playback") },
            { id: "support", label: "Support" },
            { id: "account", label: t("settings_account", "Account") },
            { id: "privacy", label: t("settings_privacy", "Privacy") },
            { id: "application", label: t("settings_application", "Application") },
          ].map(({ id, label }) => (
            <TabsTrigger
              key={id}
              value={id}
              data-testid={`settings-tab-${id}`}
              className="bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:text-foreground text-muted-foreground border-b-2 border-transparent data-[state=active]:border-primary rounded-none px-0 py-3 capitalize font-medium shrink-0 cursor-pointer"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="appearance" data-testid="settings-appearance">
          <div className="mb-2 font-medium text-sm">{t("theme_label", "Theme")}</div>
          <div className="grid grid-cols-3 gap-3 mb-4">
            {themes.map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                onClick={() => setTheme2(id)}
                data-testid={`theme-${id}`}
                className={`flex flex-col items-center gap-2 py-5 rounded-xl border-2 transition-colors cursor-pointer ${theme === id
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-muted-foreground"
                  }`}
              >
                <Icon
                  size={22}
                  className={theme === id ? "text-primary" : "text-muted-foreground"}
                />
                <span className="text-sm font-medium">{label}</span>
              </button>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="playback" data-testid="settings-playback">
          <Row
            title={t("autoplay_title", "Autoplay")}
            desc={t("autoplay_desc", "Automatically play the next song when the current one ends")}
          >
            <Switch
              checked={s.autoplay ?? true}
              onCheckedChange={(v) => handleUpdate("autoplay", v)}
              data-testid="setting-autoplay"
            />
          </Row>
          <Row
            title={t("crossfade_title", "Crossfade")}
            desc={t("crossfade_desc", "Smoothly blend between songs")}
          >
            <Switch
              checked={s.crossfade ?? false}
              onCheckedChange={(v) => handleUpdate("crossfade", v)}
              data-testid="setting-crossfade"
            />
          </Row>
          <Row
            title={t("quality_title", "Audio Quality")}
            desc={t("quality_desc", "Higher quality uses more data")}
          >
            <Select
              value={s.audioQuality || "high"}
              onValueChange={(v) => handleUpdate("audioQuality", v)}
            >
              <SelectTrigger
                className="w-40 rounded-full border-border"
                data-testid="setting-quality"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low (128 kbps)</SelectItem>
                <SelectItem value="normal">Normal (256 kbps)</SelectItem>
                <SelectItem value="high">High (Lossless 320 kbps)</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        </TabsContent>

        <TabsContent value="account" data-testid="settings-account">
          <Row
            title={t("profile_settings", "Profile Settings")}
            desc={t("profile_settings_desc", "Edit your name, bio and avatar")}
          >
            <Button asChild variant="outline" className="rounded-full border-border">
              <Link to="/profile">{t("profile_settings", "Open Profile")}</Link>
            </Button>
          </Row>
          <Row
            title={t("sign_out", "Sign Out")}
            desc={t("sign_out_desc", "Sign out of your account on this device")}
          >
            <Button
              onClick={logout}
              variant="outline"
              className="rounded-full border-border gap-2 text-destructive hover:text-destructive cursor-pointer"
              data-testid="settings-signout"
            >
              <LogOut size={16} /> {t("sign_out", "Sign Out")}
            </Button>
          </Row>
        </TabsContent>

        <TabsContent value="support" data-testid="settings-support" className="space-y-6">
          <div className="max-w-lg">
            <div className="p-5 sm:p-6 rounded-3xl bg-card border border-primary/40 shadow-sm space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                  <Heart className="w-5 h-5 fill-primary text-primary" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-foreground">
                    Support Auravibe
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    One-time $1 donation · No subscription · Never auto-renews
                  </p>
                </div>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-foreground tabular-nums">$1</span>
                <span className="text-xs font-semibold text-muted-foreground">USD · one-time</span>
              </div>

              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Auravibe is completely free to use. If you enjoy the app, a $1 contribution goes directly toward keeping our streaming servers fast, free, and ad-free.
              </p>

              <div className="space-y-2 text-xs text-foreground/90 pt-3.5 border-t border-border/60">
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-primary shrink-0" /> Keeps Auravibe 100% free & ad-free for everyone
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-primary shrink-0" /> Covers high-speed 320kbps audio streaming servers
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-primary shrink-0" /> Funds continuous mobile & desktop updates
                </div>
                <div className="flex items-center gap-2">
                  <Check size={14} className="text-primary shrink-0" /> One-time $1 contribution — zero recurring charges
                </div>
              </div>

              <Button
                onClick={handleDonate}
                className="w-full py-5 rounded-full bg-primary text-primary-foreground font-semibold text-sm shadow-none cursor-pointer gap-2 transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]"
              >
                <Heart size={16} className="fill-current" />
                <span>Donate $1</span>
              </Button>

              <p className="text-[11px] text-center text-muted-foreground">
                Powered by Ko-fi · PayPal, Visa, Mastercard, Maya & GCash Card supported
              </p>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="privacy" data-testid="settings-privacy">
          <Row
            title={t("history_title", "Save Listening History")}
            desc={t("history_desc", "Keep a record of songs you play")}
          >
            <Switch
              checked={s.saveHistory ?? true}
              onCheckedChange={(v) => handleUpdate("saveHistory", v)}
              data-testid="setting-history"
            />
          </Row>
          <Row
            title={t("recommendations_title", "Personalized Recommendations")}
            desc={t("recommendations_desc", "Use your activity to tailor suggestions")}
          >
            <Switch
              checked={s.personalized ?? true}
              onCheckedChange={(v) => handleUpdate("personalized", v)}
              data-testid="setting-personalized"
            />
          </Row>
          <Row
            title="Privacy Policy"
            desc="Read how Auravibe protects your account data, identity, and personal uploads"
          >
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-semibold hover:bg-accent text-foreground transition-colors cursor-pointer"
              data-testid="settings-privacy-policy"
            >
              <span>View Policy</span>
              <ExternalLink size={13} className="text-muted-foreground" />
            </a>
          </Row>
        </TabsContent>

        <TabsContent value="application" data-testid="settings-application">
          <Row
            title={t("notifications_title", "Notifications")}
            desc={t("notifications_desc", "New releases and recommendations")}
          >
            <Switch
              checked={s.notifications ?? true}
              onCheckedChange={(v) => handleUpdate("notifications", v)}
              data-testid="setting-notifications"
            />
          </Row>
          <Row
            title={t("language_title", "Language")}
            desc={t("language_desc", "Choose your preferred display language")}
          >
            <Select value={language || "en"} onValueChange={handleLanguageChange}>
              <SelectTrigger
                className="w-36 rounded-full border-border"
                data-testid="setting-language"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {languages.map((lang) => (
                  <SelectItem key={lang.code} value={lang.code}>
                    {lang.native || lang.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row
            title={t("help_title", "Help")}
            desc={t("help_desc", "Get answers to common questions")}
          >
            <Button
              onClick={openHelp}
              variant="outline"
              className="rounded-full border-border gap-2 cursor-pointer"
              data-testid="settings-help"
            >
              <HelpCircle size={16} /> {t("help_button", "Open Guide")}
            </Button>
          </Row>
          <Row
            title={t("feedback_title", "Send Feedback")}
            desc={t("feedback_desc", "Tell us what you think")}
          >
            <Button
              onClick={openFeedback}
              variant="outline"
              className="rounded-full border-border gap-2 cursor-pointer"
              data-testid="settings-feedback"
            >
              <MessageSquare size={16} /> {t("feedback_title", "Feedback")}
            </Button>
          </Row>
          <Row
            title={t("about_title", "About")}
            desc={t("about_desc", "Auravibe — Stream, discover and feel the rhythm")}
          >
            <Button
              onClick={openAbout}
              variant="outline"
              className="rounded-full border-border gap-2 cursor-pointer"
              data-testid="settings-about"
            >
              <Info size={16} /> {t("about_button", "View Details")}
            </Button>
          </Row>
          <Row
            title="Terms of Service"
            desc="Service terms, YouTube API compliance & DMCA safe harbor guidelines"
          >
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-semibold hover:bg-accent text-foreground transition-colors cursor-pointer"
              data-testid="settings-terms"
            >
              <span>View Terms</span>
              <ExternalLink size={13} className="text-muted-foreground" />
            </a>
          </Row>
        </TabsContent>
      </Tabs>
    </div>
  );
}
