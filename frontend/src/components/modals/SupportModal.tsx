import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { Heart, Check } from "lucide-react";

const KOFI_URL = "https://ko-fi.com/lyshandave";

export function SupportModal() {
  const { premiumOpen, setPremiumOpen } = useUI();

  const handleDonate = () => {
    setPremiumOpen(false);
    window.open(KOFI_URL, "_blank", "noopener,noreferrer");
  };

  return (
    <Dialog open={premiumOpen} onOpenChange={setPremiumOpen}>
      <DialogContent
        className="bg-card border border-border/80 sm:max-w-[400px] p-6 rounded-3xl shadow-2xl overflow-hidden [&>button:last-child]:top-3.5 [&>button:last-child]:right-3.5"
        data-testid="support-modal"
      >
        <DialogTitle className="sr-only">Support Auravibe — $1 Donation</DialogTitle>

        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Heart className="w-5 h-5 fill-primary text-primary" />
          </div>
          <div>
            <h2 className="text-lg font-display font-bold text-foreground tracking-tight">
              Support Auravibe
            </h2>
            <p className="text-xs text-muted-foreground">One-time $1 · No recurring charges</p>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-muted-foreground mb-5 leading-relaxed">
          Auravibe is 100% free and ad-free. A $1 one-time donation helps keep our streaming servers fast and online.
        </p>

        <Button
          onClick={handleDonate}
          className="w-full py-5 text-sm font-semibold rounded-full text-primary-foreground bg-primary shadow-none cursor-pointer mb-5 gap-2"
          data-testid="donate-checkout-btn"
        >
          <Heart className="w-4 h-4 fill-current" />
          <span>Donate $1</span>
        </Button>

        <div className="space-y-2 text-xs text-foreground/90 pt-4 border-t border-border/60">
          <div className="flex items-center gap-2">
            <Check size={14} className="text-primary shrink-0" /> Keeps Auravibe 100% free & ad-free
          </div>
          <div className="flex items-center gap-2">
            <Check size={14} className="text-primary shrink-0" /> Covers 320kbps audio streaming servers
          </div>
          <div className="flex items-center gap-2">
            <Check size={14} className="text-primary shrink-0" /> Powered by Ko-fi (PayPal, Card, Maya, GCash Card)
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
