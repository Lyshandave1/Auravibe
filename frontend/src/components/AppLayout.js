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

import { HeaderSearch } from "@/components/HeaderSearch";

export function AppLayout() {
  const location = useLocation();
  const isHome = location.pathname === "/";
  const isLibrary = location.pathname.startsWith("/library");
  const isProfile = location.pathname.startsWith("/profile");
  const isHistory = location.pathname.startsWith("/history");
  const isSettings = location.pathname.startsWith("/settings");
  const hideSearch = isHome || isLibrary || isProfile || isHistory || isSettings;

  return (
    <div className="min-h-screen bg-background">
      <div className="relative">
        <Sidebar />
        <main className="md:ml-[280px] pb-[180px] md:pb-[120px] pt-4 md:pt-6 px-5 md:px-8 pr-6 md:pr-10 max-w-[1600px]" data-testid="main-content">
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
    </div>
  );
}
