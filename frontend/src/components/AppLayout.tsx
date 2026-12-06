import React from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "@/components/Sidebar";
import { MobileNav } from "@/components/MobileNav";
import { MusicPlayer } from "@/components/MusicPlayer";
import { QueuePanel } from "@/components/QueuePanel";
import { CreatePlaylistModal } from "@/components/modals/CreatePlaylistModal";
import { AddToPlaylistModal } from "@/components/modals/AddToPlaylistModal";
import { UploadModal } from "@/components/modals/UploadModal";
import { FeedbackModal } from "@/components/modals/FeedbackModal";
import { HelpModal } from "@/components/modals/HelpModal";
import { AboutModal } from "@/components/modals/AboutModal";
import { RenamePlaylistModal } from "@/components/modals/RenamePlaylistModal";
import { SignInDialog } from "@/components/SignInDialog";
import { PremiumModal } from "@/components/modals/PremiumModal";
import { HeaderSearch } from "@/components/HeaderSearch";
import { Logo } from "@/components/Logo";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { LogIn } from "lucide-react";

export function AppLayout() {
  const location = useLocation();
  const { user } = useAuth();
  const { promptSignIn } = useUI();

  const isHome = location.pathname === "/";
  const isLibrary = location.pathname.startsWith("/library");
  const isProfile = location.pathname.startsWith("/profile");
  const isSettings = location.pathname.startsWith("/settings");
  const isPlaylist = location.pathname.startsWith("/playlist");
  const hideSearch = isHome || isLibrary || isProfile || isSettings || isPlaylist;

  return (
    <div className="min-h-dvh bg-background">
      <div className="relative">
        <Sidebar />
        <main
          className="md:ml-[280px] pb-[calc(var(--av-player-h)+var(--av-nav-h)+var(--av-player-offset)+var(--av-safe-bottom)+1rem)] pt-2 md:pt-6 px-4 md:px-8 pr-4 md:pr-10 max-w-[1600px]"
          data-testid="main-content"
        >
          <div className="flex md:hidden items-center justify-between py-2.5 mb-2">
            <Logo size="sm" showTagline={false} />
            {!user && (
              <button
                onClick={promptSignIn}
                data-testid="mobile-header-signin"
                className="flex items-center gap-1.5 bg-primary text-primary-foreground rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-sm active:scale-95 transition-all cursor-pointer"
              >
                <LogIn size={13} /> Sign In
              </button>
            )}
          </div>

          {!hideSearch && (
            <div className="mb-6 flex items-center justify-center w-full">
              <HeaderSearch />
            </div>
          )}
          <div className="animate-fade-in">
            <Outlet />
          </div>
        </main>
      </div>
      <MobileNav />
      <MusicPlayer />
      <QueuePanel />
      <CreatePlaylistModal />
      <AddToPlaylistModal />
      <UploadModal />
      <FeedbackModal />
      <HelpModal />
      <AboutModal />
      <RenamePlaylistModal />
      <SignInDialog />
      <PremiumModal />
    </div>
  );
}

export default AppLayout;
