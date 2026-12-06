import { useUI } from "@/context/UIContext";
import { useLanguage } from "@/context/LanguageContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LogoIcon } from "@/components/Logo";

export function AboutModal() {
  const { aboutOpen, setAboutOpen, openFeedback } = useUI();
  const { t } = useLanguage();

  const close = () => setAboutOpen(false);

  return (
    <Dialog open={aboutOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent className="bg-card border-border sm:max-w-md max-h-[85vh] overflow-y-auto" data-testid="about-modal">
        <DialogHeader className="items-center text-center pb-2 pt-3">
          {/* Logo strictly without any background container/card */}
          <LogoIcon size={68} className="mb-4" />
          <DialogTitle className="font-display text-2xl font-bold tracking-tight">
            Music
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Version 1.0.0 • High-Fidelity Streaming
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-2 text-xs">
          <p className="text-muted-foreground text-center leading-relaxed">
            A minimalist web music player engineered for seamless audio playback, real-time synced lyrics, and personalized listening.
          </p>

          {/* Clean Flat Info List without gray card boxes */}
          <div className="border-t border-b border-border/50 py-3 space-y-2.5">
            <div className="flex justify-between items-center text-muted-foreground">
              <span>Audio Engine</span>
              <span className="font-medium text-foreground">Dual Hybrid (YouTube + HTML5)</span>
            </div>
            <div className="flex justify-between items-center text-muted-foreground">
              <span>Audio Quality</span>
              <span className="font-medium text-foreground">Up to 320 kbps Lossless</span>
            </div>
            <div className="flex justify-between items-center text-muted-foreground">
              <span>Transitions</span>
              <span className="font-medium text-foreground">Continuous Crossfade</span>
            </div>
            <div className="flex justify-between items-center text-muted-foreground">
              <span>Lyrics</span>
              <span className="font-medium text-foreground">Live Synced LRC Support</span>
            </div>
          </div>

          {/* Clean Footer */}
          <div className="flex items-center justify-between pt-1">
            <span className="text-muted-foreground text-[11px]">
              Personal Web Edition
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                close();
                setTimeout(() => openFeedback(), 150);
              }}
              className="rounded-full text-xs h-8 px-4"
            >
              Send Feedback
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
