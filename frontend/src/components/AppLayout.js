import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "@/components/Sidebar";
import { MobileNav } from "@/components/MobileNav";
import { MusicPlayer } from "@/components/MusicPlayer";
import { QueuePanel } from "@/components/QueuePanel";
import { CreatePlaylistModal } from "@/components/modals/CreatePlaylistModal";
import { AddToPlaylistModal } from "@/components/modals/AddToPlaylistModal";
import { UploadModal } from "@/components/modals/UploadModal";
import { FeedbackModal } from "@/components/modals/FeedbackModal";
import { RenamePlaylistModal } from "@/components/modals/RenamePlaylistModal";
import { SignInDialog } from "@/components/SignInDialog";

import { HeaderSearch } from "@/components/HeaderSearch";

export function AppLayout() {
  const location = useLocation();
  const isHome = location.pathname === "/";
  const isLibrary = location.pathname.startsWith("/library");
  const hideSearch = isHome || isLibrary;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-[1600px] relative">
        <Sidebar />
        <main className="md:ml-60 pb-[180px] md:pb-[120px] pt-4 md:pt-6 px-5 md:px-8 w-full max-w-[1400px] mx-auto" data-testid="main-content">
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
      <RenamePlaylistModal />
      <SignInDialog />
    </div>
  );
}
