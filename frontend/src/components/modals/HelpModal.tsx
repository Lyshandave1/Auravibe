import React from "react";
import { useUI } from "@/context/UIContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";

export function HelpModal() {
  const { helpOpen, setHelpOpen, openFeedback } = useUI();
  const { t } = useLanguage();

  const close = () => setHelpOpen(false);

  const shortcuts = [
    { key: "Space", desc: "Play / Pause playback" },
    { key: "Shift + N", desc: "Next song" },
    { key: "Shift + P", desc: "Previous song" },
    { key: "M", desc: "Mute / Unmute" },
    { key: "L", desc: "Open / Close Lyrics" },
    { key: "Q", desc: "Toggle Playback Queue" },
  ];

  return (
    <Dialog open={helpOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="bg-card border-border sm:max-w-xl max-h-[85vh] overflow-y-auto"
        data-testid="help-modal"
      >
        <DialogHeader className="text-left pb-2">
          <DialogTitle className="font-display text-xl">
            {t("help_title", "Help & Support")}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Everything you need to get the most out of Auravibe
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pt-2">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Keyboard Shortcuts
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-muted/40 p-3 rounded-xl border border-border/60">
              {shortcuts.map((sc, i) => (
                <div key={i} className="flex items-center justify-between text-xs py-1 px-1.5">
                  <span className="text-muted-foreground">{sc.desc}</span>
                  <kbd className="px-2 py-0.5 rounded bg-background border border-border font-mono font-bold text-[10px] text-foreground shadow-xs">
                    {sc.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Frequently Asked Questions
            </h3>
            <Accordion type="single" collapsible className="w-full">
              <AccordionItem value="item-1" className="border-border">
                <AccordionTrigger className="text-xs font-medium hover:no-underline py-3 cursor-pointer">
                  How does Crossfade work?
                </AccordionTrigger>
                <AccordionContent className="text-xs text-muted-foreground leading-relaxed">
                  Crossfade smoothly ramps the volume down at the end of a track while fading in the
                  next track, creating a continuous transition without silence between songs.
                </AccordionContent>
              </AccordionItem>

              <AccordionItem value="item-2" className="border-border">
                <AccordionTrigger className="text-xs font-medium hover:no-underline py-3 cursor-pointer">
                  What Audio Quality options are available?
                </AccordionTrigger>
                <AccordionContent className="text-xs text-muted-foreground leading-relaxed">
                  You can choose between Low (128 kbps) for data-saving, Normal (256 kbps) for
                  balanced performance, and High (320 kbps Lossless) for crystal clear sound
                  quality.
                </AccordionContent>
              </AccordionItem>

              <AccordionItem value="item-3" className="border-border">
                <AccordionTrigger className="text-xs font-medium hover:no-underline py-3 cursor-pointer">
                  Can I upload my own music files?
                </AccordionTrigger>
                <AccordionContent className="text-xs text-muted-foreground leading-relaxed">
                  Yes! Head to your Library or click the Upload button to upload your local MP3,
                  WAV, FLAC, or M4A audio files directly to your private cloud collection.
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-xl bg-primary/5 border border-primary/20">
            <div className="text-xs">
              <p className="font-semibold text-foreground">Still need help or found an issue?</p>
              <p className="text-muted-foreground">We are always looking to improve.</p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                close();
                setTimeout(() => openFeedback(), 150);
              }}
              className="rounded-full gap-1.5 shrink-0 cursor-pointer"
            >
              Send Feedback
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default HelpModal;
