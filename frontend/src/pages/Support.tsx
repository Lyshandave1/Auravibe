import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Heart } from "lucide-react";
import { Button } from "@/components/ui/button";

const KOFI_URL = "https://ko-fi.com/lyshandave";

export default function Support() {
  const navigate = useNavigate();

  const handleDonate = () => {
    window.open(KOFI_URL, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="w-full max-w-lg mx-auto py-6">
      <button
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground mb-6 cursor-pointer"
      >
        <ArrowLeft size={16} /> Back
      </button>

      <div className="p-5 sm:p-6 rounded-3xl bg-card border border-primary/40 shadow-sm space-y-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <Heart className="w-5 h-5 fill-primary text-primary" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-foreground">Support Auravibe</h1>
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
          Auravibe is completely free to use. Your $1 contribution goes directly toward keeping our audio streaming servers fast, free, and ad-free.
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
          className="w-full py-5 rounded-full bg-primary text-primary-foreground font-semibold text-sm shadow-none cursor-pointer gap-2"
        >
          <Heart size={16} className="fill-current" />
          <span>Donate $1</span>
        </Button>

        <p className="text-[11px] text-center text-muted-foreground">
          Powered by Ko-fi · PayPal, Visa, Mastercard, Maya & GCash Card supported
        </p>
      </div>
    </div>
  );
}
