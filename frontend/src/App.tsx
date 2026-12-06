import React, { useEffect, ReactNode } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, useLocation, Navigate } from "react-router-dom";
import { ThemeProvider, useTheme } from "next-themes";
import { Toaster, toast } from "sonner";

import { AuthProvider, useAuth } from "@/context/AuthContext";
import { DataProvider, useData } from "@/context/DataContext";
import { PlayerProvider, usePlayer } from "@/context/PlayerContext";
import { UIProvider } from "@/context/UIContext";
import { LanguageProvider } from "@/context/LanguageContext";

import { AppLayout } from "@/components/AppLayout";
import Login from "@/pages/Login";
import AuthCallback from "@/pages/AuthCallback";
import Home from "@/pages/Home";
import Search from "@/pages/Search";
import Library from "@/pages/Library";
import PlaylistView from "@/pages/PlaylistView";
import Profile from "@/pages/Profile";
import Settings from "@/pages/Settings";
import ArtistProfile from "@/pages/ArtistProfile";
import SectionView from "@/pages/SectionView";
import Legal from "@/pages/Legal";
import Upgrade from "@/pages/Upgrade";
import { LogoIcon } from "@/components/Logo";

class AppErrorBoundary extends React.Component<
  { children: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Auravibe UI Error caught by boundary:", error, errorInfo);
  }

  handleReload = () => {
    try {
      localStorage.removeItem("av_favorites_cache");
      localStorage.removeItem("av_history_cache");
      localStorage.removeItem("av_playlists_cache");
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-background text-foreground flex flex-col items-center justify-center p-6 text-center">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mb-4 text-primary">
            <LogoIcon size={32} />
          </div>
          <h2 className="font-display text-2xl font-bold mb-2">Something went wrong</h2>
          <p className="text-sm text-muted-foreground max-w-sm mb-6 leading-relaxed">
            Auravibe encountered an unexpected display issue. Click below to refresh your session safely.
          </p>
          <button
            onClick={this.handleReload}
            className="px-6 py-2.5 rounded-full bg-primary text-white text-xs font-semibold hover:opacity-90 active:scale-95 transition-all shadow-md cursor-pointer"
          >
            Reload Auravibe
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function SettingsSync() {
  const { settings } = useData();
  const player = usePlayer() as any;
  useEffect(() => {
    if (settings && player) {
      if (player.setAutoplay) player.setAutoplay(settings.autoplay ?? true);
      if (player.setCrossfade) player.setCrossfade(settings.crossfade ?? false);
      if (player.setAudioQuality) player.setAudioQuality(settings.audioQuality || "high");
    }
  }, [settings, player]);
  return null;
}

function LoadingScreen() {
  return (
    <div className="min-h-dvh bg-background flex flex-col items-center justify-center gap-4">
      <div className="animate-pulse">
        <LogoIcon size={48} />
      </div>
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Shell() {
  const { loading } = useAuth();
  if (loading) return <LoadingScreen />;
  return (
    <AppErrorBoundary>
      <LanguageProvider>
        <UIProvider>
          <DataProvider>
            <PlayerProvider>
              <SettingsSync />
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<Home />} />
                  <Route path="/search" element={<Search />} />
                  <Route path="/artist/:name" element={<ArtistProfile />} />
                  <Route path="/section/:type" element={<SectionView />} />
                  <Route
                    path="/library"
                    element={
                      <RequireAuth>
                        <Library />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/playlist/:id"
                    element={
                      <RequireAuth>
                        <PlaylistView />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <RequireAuth>
                        <Profile />
                      </RequireAuth>
                    }
                  />
                  <Route
                    path="/history"
                    element={<Navigate to="/library?tab=recent" replace />}
                  />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </PlayerProvider>
          </DataProvider>
        </UIProvider>
      </LanguageProvider>
    </AppErrorBoundary>
  );
}

function AppRouter() {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const isStripePayment = searchParams.has("payment") || searchParams.has("stripe_session_id");
  const hasAuthSession =
    !isStripePayment &&
    (location.pathname === "/auth/callback" ||
      location.hash?.includes("session_id=") ||
      (searchParams.has("session_id") && !location.pathname.startsWith("/settings")));

  if (hasAuthSession) return <AuthCallback />;

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/terms" element={<Legal initialSection="terms" />} />
      <Route path="/privacy" element={<Legal initialSection="privacy" />} />
      <Route path="/legal" element={<Legal />} />
      <Route path="/upgrade" element={<Upgrade />} />
      <Route path="/auth/callback" element={<AuthCallback />} />
      <Route path="/*" element={<Shell />} />
    </Routes>
  );
}

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      theme={resolvedTheme === "light" ? "light" : "dark"}
      position="bottom-center"
      offset="calc(var(--av-player-h) + var(--av-nav-h) + var(--av-player-offset) + var(--av-safe-bottom) + 12px)"
      toastOptions={{
        style: {
          background: "hsl(var(--card))",
          border: "1px solid hsl(var(--border))",
          color: "hsl(var(--foreground))",
        },
      }}
    />
  );
}

function App() {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      storageKey="av_theme"
      disableTransitionOnChange
    >
      <div className="App">
        <BrowserRouter>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </BrowserRouter>
        <ThemedToaster />
      </div>
    </ThemeProvider>
  );
}

export default App;
