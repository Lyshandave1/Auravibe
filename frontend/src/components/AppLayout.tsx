import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar, SidebarContent } from "@/components/Sidebar";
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
import { SupportModal } from "@/components/modals/SupportModal";
import { HeaderSearch } from "@/components/HeaderSearch";
import { Logo } from "@/components/Logo";
import { AccountMenu } from "@/components/AccountMenu";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { Menu } from "lucide-react";

export function AppLayout() {
  const location = useLocation();
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Automatically reset scroll position to the very top whenever navigating between pages/tabs
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [location.pathname, location.search]);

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

        {/* Mobile Slide-Out Curved Floating Sidebar Card (matches desktop rounded-[24px] card) */}
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetContent
            side="left"
            data-testid="mobile-sidebar-drawer"
            className="inset-y-3 left-3 h-[calc(100dvh-1.5rem)] w-[238px] max-w-[72vw] p-0 flex flex-col justify-between rounded-[24px] bg-card/95 dark:bg-[#121214]/95 backdrop-blur-2xl border border-border/60 shadow-2xl shadow-black/30 overflow-hidden z-[80]"
          >
            <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
            <SheetDescription className="sr-only">Auravibe navigation sidebar</SheetDescription>
            <SidebarContent
              onNavigate={() => setMobileMenuOpen(false)}
              testIdPrefix="mobile-"
              hideAccount
            />
          </SheetContent>
        </Sheet>

        <main
          className="w-full md:pl-[280px] pb-[calc(var(--av-player-h)+var(--av-player-offset)+var(--av-safe-bottom)+2rem)] pt-[max(0.5rem,var(--av-safe-top))] md:pt-6"
          data-testid="main-content"
        >
          <div className="w-full max-w-[1680px] mx-auto px-4 md:px-8 lg:px-10">
            <div className="flex md:hidden items-center justify-between py-2 mb-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  data-testid="mobile-menu-trigger"
                  aria-label="Open menu"
                  className="w-10 h-10 -ml-1.5 flex items-center justify-center bg-transparent border-0 text-foreground/90 hover:text-foreground active:scale-95 transition-transform cursor-pointer touch-manipulation"
                >
                  <Menu size={22} />
                </button>
                <Logo size="sm" showTagline={false} />
              </div>
              {user ? (
                <AccountMenu
                  compact
                  side="bottom"
                  align="end"
                  triggerTestId="mobile-header-profile"
                />
              ) : (
                <button
                  onClick={promptSignIn}
                  data-testid="mobile-header-signin"
                  className="flex items-center justify-center bg-primary text-primary-foreground rounded-full px-4 py-1.5 text-xs font-semibold shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  Sign In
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
          </div>
        </main>
      </div>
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
      <SupportModal />
    </div>
  );
}

export default AppLayout;
