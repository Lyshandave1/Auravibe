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
  Crown,
  Sparkles,
  ExternalLink,
  Loader2,
  Check,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

import { UserSettings } from "@/types";

interface RowProps {
  title: string;
  desc?: string;
  children: React.ReactNode;
}

function Row({ title, desc, children }: RowProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-4 border-b border-border last:border-0">
      <div className="min-w-0">
        <p className="font-medium text-sm">{title}</p>
        {desc && <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>}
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
  const { user, logout, checkAuth } = useAuth();
  const { openFeedback, openHelp, openAbout, openPremium, promptSignIn } = useUI();
  const { language, setLanguage, languages, t } = useLanguage();
  const [syncingSub, setSyncingSub] = React.useState(false);
  const handledPaymentRef = React.useRef<string | null>(null);

  const formatPeriodEndDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return "Nov 23";
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    } catch {
      return "Nov 23";
    }
  };

  const formatPeriodEndFull = (dateStr: string | null | undefined) => {
    if (!dateStr) return "November 23, 2026";
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    } catch {
      return "November 23, 2026";
    }
  };

  const [portalUrl, setPortalUrl] = React.useState<string | null>(null);
  const settingsUserId = user?.userId || user?.user_id || user?.id || "";
  const subCacheKey = settingsUserId ? `av_u_${settingsUserId}_sub` : null;

  const [subDetails, setSubDetails] = React.useState<{
    plan: string;
    isPro: boolean;
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null>(() => {
    if (!subCacheKey) return null;
    try {
      const cached = localStorage.getItem(subCacheKey) || localStorage.getItem("av_sub_cache");
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });

  React.useEffect(() => {
    if (!subCacheKey) {
      setSubDetails(null);
    } else {
      try {
        const cached = localStorage.getItem(subCacheKey);
        if (cached) setSubDetails(JSON.parse(cached));
      } catch {}
    }
  }, [subCacheKey]);

  const fetchSubDetails = React.useCallback(async () => {
    try {
      const res = await api.get("/subscription/status");
      setSubDetails(res.data);
      if (subCacheKey) {
        try {
          localStorage.setItem(subCacheKey, JSON.stringify(res.data));
        } catch {}
      }
    } catch (err) {
      console.error("Error fetching sub details:", err);
    }
  }, [subCacheKey]);

  const handleSyncSubscription = async (showErrorToast = true) => {
    setSyncingSub(true);
    try {
      await api.post("/subscription/sync");
      await checkAuth();
      await fetchSubDetails();
    } catch (err: any) {
      console.error("Subscription sync error:", err);
      if (showErrorToast) toast.error("Failed to sync subscription");
    } finally {
      setSyncingSub(false);
    }
  };

  React.useEffect(() => {
    const payment = params.get("payment");
    const sessionId = params.get("stripe_session_id") || params.get("session_id");

    if (payment === "success") {
      const paymentKey = `success_${sessionId || "general"}`;
      if (handledPaymentRef.current === paymentKey) return;
      handledPaymentRef.current = paymentKey;

      setSyncingSub(true);
      const runSync = async () => {
        try {
          await api.post("/subscription/sync", {
            sessionId: sessionId || undefined,
            stripe_session_id: sessionId || undefined,
          });
          await checkAuth();
          await fetchSubDetails();
        } catch (err) {
          console.error("Payment sync error:", err);
          await checkAuth();
        } finally {
          setSyncingSub(false);
          navigate("/settings?tab=subscription", { replace: true });
        }
      };
      runSync();
    } else if (payment === "cancelled") {
      navigate("/settings?tab=subscription", { replace: true });
    }
  }, [params, checkAuth, navigate, fetchSubDetails]);

  // Pre-fetch Stripe portal session & live subscription details so status reflects cancellations
  React.useEffect(() => {
    if (user?.isPro || user?.plan === "premium") {
      fetchSubDetails();
      api
        .post<{ url: string }>("/subscription/portal")
        .then((res) => {
          if (res.data?.url) setPortalUrl(res.data.url);
        })
        .catch(() => {});
    }
  }, [user, fetchSubDetails]);

  const handleOpenPortal = async () => {
    if (portalUrl) {
      window.location.href = portalUrl;
      return;
    }
    try {
      const res = await api.post<{ url: string }>("/subscription/portal");
      if (res.data?.url) {
        window.location.href = res.data.url;
      }
    } catch (err: any) {
      console.error("Portal error:", err);
      toast.error(err.response?.data?.detail || "Billing portal unavailable");
    }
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
            { id: "subscription", label: "Subscription" },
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

        <TabsContent value="subscription" data-testid="settings-subscription" className="space-y-6">
          {!user ? (
            <div className="p-8 text-center rounded-2xl border border-border/60 bg-card/60">
              <Crown className="w-10 h-10 text-primary mx-auto mb-3" />
              <h3 className="font-display text-lg font-bold">Sign in to view subscription</h3>
              <p className="text-xs text-muted-foreground mt-1 mb-4">
                Sign in with Google to upgrade to AuraVibe PRO and manage billing.
              </p>
              <Button onClick={promptSignIn} className="rounded-full px-6">
                Sign In
              </Button>
            </div>
          ) : user.isPro || user.plan === "premium" ? (
            <div className="max-w-2xl">
              <div className="p-6 sm:p-7 rounded-3xl bg-card border border-border/80 relative overflow-hidden shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                      <Crown className="w-6 h-6 fill-primary/20 text-primary" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h3 className="font-display text-xl font-bold text-foreground">
                          Auravibe PRO
                        </h3>
                        {subDetails?.cancelAtPeriodEnd ? (
                          <span className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary px-2.5 py-0.5 rounded-full border border-primary/25">
                            Cancels {formatPeriodEndDate(subDetails.currentPeriodEnd)}
                          </span>
                        ) : subDetails ? (
                          <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                            Active
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-baseline gap-1 mt-1 mb-1.5">
                        <span className="text-2xl font-extrabold text-foreground">₱65</span>
                        <span className="text-xs text-muted-foreground">/ month</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {subDetails?.cancelAtPeriodEnd
                          ? `Scheduled to cancel on ${formatPeriodEndFull(subDetails.currentPeriodEnd)} • Full PRO access until then`
                          : "Billed monthly via Stripe • Full access to all premium features"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0 self-start sm:self-auto">
                    {portalUrl ? (
                      <a
                        href={portalUrl}
                        className="rounded-full gap-2 border border-border hover:bg-accent cursor-pointer text-xs font-semibold px-4 py-2 inline-flex items-center text-foreground transition-colors"
                      >
                        <ExternalLink size={13} /> Manage Subscription
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={handleOpenPortal}
                        className="rounded-full gap-2 border border-border hover:bg-accent cursor-pointer text-xs font-semibold px-4 py-2 inline-flex items-center text-foreground transition-colors"
                      >
                        <ExternalLink size={13} /> Manage Subscription
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-6 pt-5 border-t border-border/60">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                    Your Unlocked Benefits
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="flex items-center gap-2 text-foreground/90 font-medium">
                      <Check size={14} className="text-primary shrink-0" /> Ultra HD & Lossless 320kbps Audio
                    </div>
                    <div className="flex items-center gap-2 text-foreground/90 font-medium">
                      <Check size={14} className="text-primary shrink-0" /> Unlimited Custom Song Uploads
                    </div>
                    <div className="flex items-center gap-2 text-foreground/90 font-medium">
                      <Check size={14} className="text-primary shrink-0" /> 100% Ad-Free uninterrupted playback
                    </div>
                    <div className="flex items-center gap-2 text-foreground/90 font-medium">
                      <Check size={14} className="text-primary shrink-0" /> Exclusive VIP PRO Badge on profile
                    </div>
                    <div className="flex items-center gap-2 text-foreground/90 font-medium">
                      <Check size={14} className="text-primary shrink-0" /> Synchronized Karaoke Lyrics
                    </div>
                    <div className="flex items-center gap-2 text-foreground/90 font-medium">
                      <Check size={14} className="text-primary shrink-0" /> Cross-device instant cloud sync
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Free Plan Card */}
                <div className="p-7 rounded-3xl bg-card border border-border/70 flex flex-col justify-between space-y-6">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-display font-bold text-lg text-foreground">Free</span>
                      <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2.5 py-0.5 rounded-full">
                        CURRENT PLAN
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-foreground mb-1">Standard Listening</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed mb-4">
                      Basic audio streaming with cloud upload capacity limits.
                    </p>
                    <div className="flex items-baseline gap-1 mb-5">
                      <span className="text-3xl font-extrabold text-foreground">₱0</span>
                      <span className="text-xs text-muted-foreground">/ month</span>
                    </div>
                    <div className="space-y-2.5 text-xs text-foreground/80 pt-3 border-t border-border/50">
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Standard audio quality
                      </div>
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Max 3 custom audio uploads
                      </div>
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Standard player controls
                      </div>
                    </div>
                  </div>
                </div>

                {/* PRO Plan Card (ChatGPT Plus Style) */}
                <div className="p-7 rounded-3xl bg-card border border-border/70 flex flex-col justify-between space-y-6 relative">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-display font-bold text-lg text-foreground">PRO</span>
                      <span className="text-[10px] font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                        RECOMMENDED
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-foreground mb-1">Your Sound, Upgraded</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed mb-4">
                      Studio-grade lossless audio, unlimited uploads, and no ads.
                    </p>
                    <div className="flex items-baseline gap-1 mb-5">
                      <span className="text-3xl font-extrabold text-foreground">₱65</span>
                      <span className="text-xs text-muted-foreground">/ month</span>
                    </div>
                    <Button
                      onClick={openPremium}
                      className="group w-full py-5 rounded-full bg-primary text-primary-foreground font-semibold text-xs shadow-none cursor-pointer mb-5 transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]"
                    >
                      <Sparkles size={14} className="fill-current mr-1.5 transition-transform duration-300 group-hover:rotate-12" /> Upgrade to PRO
                    </Button>
                    <div className="space-y-2.5 text-xs text-foreground/90 pt-3 border-t border-border/50">
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Ultra HD & Lossless 320kbps Audio
                      </div>
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Unlimited Custom Song Uploads
                      </div>
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> 100% Ad-Free uninterrupted playback
                      </div>
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Exclusive VIP PRO Badge on profile
                      </div>
                      <div className="flex items-center gap-2">
                        <Check size={14} className="text-muted-foreground shrink-0" /> Synchronized Karaoke Lyrics
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-center pt-2">
                <button
                  type="button"
                  onClick={() => handleSyncSubscription(true)}
                  disabled={syncingSub}
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={12} className={syncingSub ? "animate-spin text-primary" : ""} />
                  {syncingSub ? "Checking subscription status..." : "Already upgraded? Sync subscription"}
                </button>
              </div>
            </>
          )}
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
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-semibold hover:bg-accent text-foreground transition-colors"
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
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-semibold hover:bg-accent text-foreground transition-colors"
              data-testid="settings-terms"
            >
              <span>View Terms</span>
              <ExternalLink size={13} className="text-muted-foreground" />
            </a>
          </Row>
          <Row
            title="Privacy Policy"
            desc="Data collection, non-sale guarantee, and account deletion rights"
          >
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-border text-xs font-semibold hover:bg-accent text-foreground transition-colors"
              data-testid="settings-privacy-link"
            >
              <span>View Policy</span>
              <ExternalLink size={13} className="text-muted-foreground" />
            </a>
          </Row>
        </TabsContent>
      </Tabs>
    </div>
  );
}
