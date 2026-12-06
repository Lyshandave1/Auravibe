import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { toast } from "sonner";
import {
  Sparkles,
  Headphones,
  UploadCloud,
  Crown,
  Music2,
  Layers,
  Radio,
  Check,
  Loader2,
  ExternalLink,
} from "lucide-react";

export function PremiumModal() {
  const { premiumOpen, setPremiumOpen, promptSignIn } = useUI();
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);

  const isPro = user?.isPro || user?.plan === "premium";

  const handleCheckout = async () => {
    if (!user) {
      setPremiumOpen(false);
      promptSignIn();
      return;
    }

    setLoading(true);
    try {
      const res = await api.post<{ url: string }>("/subscription/checkout");
      if (res.data?.url) {
        window.location.href = res.data.url;
      } else {
        toast.error("Failed to generate checkout session. Please try again.");
      }
    } catch (err: any) {
      console.error("Checkout error:", err);
      toast.error(err.response?.data?.detail || "Checkout unavailable right now");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenPortal = async () => {
    setLoading(true);
    try {
      const res = await api.post<{ url: string }>("/subscription/portal");
      if (res.data?.url) {
        window.location.href = res.data.url;
      }
    } catch (err: any) {
      console.error("Portal error:", err);
      toast.error(err.response?.data?.detail || "Billing portal unavailable");
    } finally {
      setLoading(false);
    }
  };

  const features = [
    {
      icon: <Headphones className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "Advanced high-fidelity 320kbps audio",
    },
    {
      icon: <UploadCloud className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "Unlimited custom song uploads",
    },
    {
      icon: <Crown className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "Exclusive VIP PRO Badge on profile and player",
    },
    {
      icon: <Music2 className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "Synchronized karaoke lyrics & Smart Flow AI",
    },
    {
      icon: <Layers className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "Expanded personal music library & cloud vault",
    },
    {
      icon: <Radio className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "Cross-device instant cloud sync",
    },
    {
      icon: <Check className="w-4 h-4 text-muted-foreground shrink-0" />,
      text: "No ads",
    },
  ];

  return (
    <Dialog open={premiumOpen} onOpenChange={setPremiumOpen}>
      <DialogContent
        className="bg-card border border-border/80 sm:max-w-[420px] p-7 sm:p-8 rounded-3xl shadow-2xl overflow-hidden [&>button:last-child]:top-3.5 [&>button:last-child]:right-3.5"
        data-testid="premium-modal"
      >
        <DialogTitle className="sr-only">Auravibe PRO Subscription</DialogTitle>

        {/* Top Header: PRO & RECOMMENDED Badge */}
        <div className="flex items-center justify-between mb-4 mr-6">
          <span className="font-display font-bold text-xl text-foreground tracking-tight">
            PRO
          </span>
          <span className="text-[10px] font-semibold tracking-wider text-primary bg-primary/10 dark:bg-primary/15 px-2.5 py-1 rounded-full uppercase">
            RECOMMENDED
          </span>
        </div>

        {/* Headline & Subtitle */}
        <div className="mb-5">
          <h2 className="text-2xl font-display font-bold text-foreground tracking-tight">
            Your Sound, Upgraded
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1.5 leading-relaxed">
            Unlock studio-grade lossless audio, unlimited cloud music storage, and zero ad interruptions.
          </p>
        </div>

        {/* Primary Action Button (Above the Fold like ChatGPT Plus) */}
        {isPro ? (
          <div className="space-y-2 mb-6">
            <Button
              onClick={handleOpenPortal}
              disabled={loading}
              className="group w-full py-6 text-sm font-semibold rounded-full text-primary-foreground bg-primary shadow-none cursor-pointer gap-2 transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  <ExternalLink size={16} />
                  <span>Manage Subscription</span>
                </>
              )}
            </Button>
            <p className="text-[11px] text-center text-emerald-400 font-medium">
              ✓ Active Subscriber
            </p>
          </div>
        ) : (
          <Button
            onClick={handleCheckout}
            disabled={loading}
            className="group w-full py-6 text-sm font-semibold rounded-full text-primary-foreground bg-primary shadow-none cursor-pointer mb-6 transition-transform duration-200 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.99]"
            data-testid="upgrade-checkout-btn"
          >
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <div className="flex items-center justify-center gap-2">
                <Sparkles className="w-4 h-4 fill-current transition-transform duration-300 group-hover:rotate-12" />
                <span>Buy now</span>
              </div>
            )}
          </Button>
        )}

        {/* Price Line (Exact ChatGPT Typography) */}
        <div className="flex items-baseline gap-1.5 mb-5 pb-5 border-b border-border/60">
          <span className="text-3xl font-extrabold text-foreground tracking-tight">
            ₱ 65
          </span>
          <span className="text-sm font-normal text-muted-foreground">
            / month
          </span>
        </div>

        {/* Clean Checklist (Exact ChatGPT Style) */}
        <div className="space-y-3.5 text-xs sm:text-sm text-foreground/90">
          {features.map((f, i) => (
            <div key={i} className="flex items-center gap-3">
              {f.icon}
              <span className="font-normal leading-snug">{f.text}</span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PremiumModal;
