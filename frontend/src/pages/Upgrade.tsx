import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { getStripe } from "@/lib/stripe";
import { api } from "@/lib/api";
import { LogoIcon } from "@/components/Logo";
import {
  ArrowLeft,
  Loader2,
  Sparkles,
  UploadCloud,
  Crown,
  Music2,
  ShieldCheck,
  Radio,
  Check,
  Lock,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useTheme } from "next-themes";

/**
 * Builds the Stripe Elements appearance for the active theme.
 * The dark variant is the original Auravibe "night" styling.
 */
function buildStripeAppearance(isLight: boolean): any {
  const c = isLight
    ? {
        theme: "stripe",
        background: "#ffffff",
        text: "#17171c",
        textSecondary: "#5b5b66",
        inputBg: "#ffffff",
        inputBorder: "1px solid #d4d4d8",
        inputText: "#17171c",
        label: "#5b5b66",
        tabBg: "#f4f4f5",
        tabHover: "#17171c",
        tabSelectedBg: "#ffffff",
        tabSelectedText: "#17171c",
      }
    : {
        theme: "night",
        background: "#121216",
        text: "#f4f4f5",
        textSecondary: "#9ca3af",
        inputBg: "#18181c",
        inputBorder: "1px solid rgba(255, 255, 255, 0.12)",
        inputText: "#ffffff",
        label: "#a1a1aa",
        tabBg: "#18181c",
        tabHover: "#ffffff",
        tabSelectedBg: "#202026",
        tabSelectedText: "#ffffff",
      };

  return {
    theme: c.theme,
    variables: {
      colorPrimary: "#ef4444",
      colorBackground: c.background,
      colorText: c.text,
      colorTextSecondary: c.textSecondary,
      colorDanger: "#ef4444",
      fontFamily: "Inter, system-ui, -apple-system, sans-serif",
      borderRadius: "12px",
      spacingUnit: "4.5px",
    },
    rules: {
      ".Input": {
        backgroundColor: c.inputBg,
        border: c.inputBorder,
        color: c.inputText,
        boxShadow: "none",
        fontSize: "14px",
        padding: "12px 14px",
      },
      ".Input:focus": {
        border: "1px solid #ef4444",
        boxShadow: "0 0 0 1px #ef4444",
      },
      ".Input--invalid": {
        border: "1px solid #ef4444",
      },
      ".Label": {
        color: c.label,
        fontSize: "12px",
        fontWeight: "500",
        marginBottom: "6px",
      },
      ".Tab": {
        backgroundColor: c.tabBg,
        border: c.inputBorder,
        color: c.label,
      },
      ".Tab:hover": {
        color: c.tabHover,
      },
      ".Tab--selected": {
        borderColor: "#ef4444",
        backgroundColor: c.tabSelectedBg,
        color: c.tabSelectedText,
      },
      ".Block": {
        backgroundColor: "transparent",
      },
    },
  };
}

export default function Upgrade() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading, checkAuth } = useAuth();
  const { resolvedTheme } = useTheme();
  const resolvedThemeRef = useRef(resolvedTheme);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stripeInstanceRef = useRef<any>(null);
  const elementsInstanceRef = useRef<any>(null);
  const paymentElementRef = useRef<any>(null);
  const initializedRef = useRef(false);

  const userId = user?.userId || user?.user_id || (user as any)?.id;

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isElementsReady, setIsElementsReady] = useState(false);
  const [alreadyActive, setAlreadyActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Keep the Stripe payment form in sync when the user switches theme
  useEffect(() => {
    resolvedThemeRef.current = resolvedTheme;
    if (elementsInstanceRef.current) {
      try {
        elementsInstanceRef.current.update({
          appearance: buildStripeAppearance(resolvedTheme === "light"),
        });
      } catch {}
    }
  }, [resolvedTheme]);

  const handleBack = () => {
    if (location.state && (location.state as any).from) {
      navigate((location.state as any).from);
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/settings?tab=subscription");
    }
  };

  useEffect(() => {
    let isMounted = true;

    async function initPaymentElement() {
      if (authLoading) return;
      if (!userId) {
        setLoading(false);
        return;
      }
      if (initializedRef.current && paymentElementRef.current) return;
      initializedRef.current = true;

      setLoading(true);
      setError(null);
      setPaymentError(null);

      try {
        const [stripe, res] = await Promise.all([
          getStripe(),
          api.post<{
            clientSecret?: string;
            subscriptionId?: string;
            alreadyActive?: boolean;
            detail?: string;
          }>("/subscription/intent"),
        ]);

        if (!isMounted) return;

        if (res.data?.alreadyActive) {
          setAlreadyActive(true);
          setLoading(false);
          return;
        }

        if (!stripe || !res.data?.clientSecret) {
          throw new Error(
            res.data?.detail || "Missing client secret for subscription setup."
          );
        }
        stripeInstanceRef.current = stripe;

        // Initialize Stripe Elements with an appearance matching the active Auravibe theme
        const elements = stripe.elements({
          clientSecret: res.data.clientSecret,
          appearance: buildStripeAppearance(resolvedThemeRef.current === "light"),
        });

        if (!isMounted) return;
        elementsInstanceRef.current = elements;

        // Create Payment Element
        const paymentElement = elements.create("payment", {
          layout: "tabs",
        });

        paymentElement.on("ready", () => {
          if (isMounted) {
            setIsElementsReady(true);
            setLoading(false);
          }
        });

        paymentElement.on("loaderror", (event: any) => {
          if (isMounted) {
            console.error("Payment element load error:", event);
            setError(
              event?.error?.message ||
                "Failed to load payment options. Please try again."
            );
            setLoading(false);
          }
        });

        // Safety fallback timeout so the form is never blocked indefinitely
        setTimeout(() => {
          if (isMounted && loading) {
            setIsElementsReady(true);
            setLoading(false);
          }
        }, 3500);

        paymentElement.on("change", (event: any) => {
          if (isMounted) {
            if (event.error) {
              setPaymentError(event.error.message);
            } else {
              setPaymentError(null);
            }
          }
        });

        if (containerRef.current) {
          containerRef.current.innerHTML = "";
          paymentElement.mount(containerRef.current);
          paymentElementRef.current = paymentElement;
        }
      } catch (err: any) {
        console.error("Payment element initialization error:", err);
        if (isMounted) {
          setError(
            err?.response?.data?.detail ||
              err?.message ||
              "Failed to initialize payment form. Please try again."
          );
          setLoading(false);
        }
      }
    }

    initPaymentElement();

    return () => {
      isMounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, authLoading]);

  const handleSubscribe = async () => {
    if (!stripeInstanceRef.current || !elementsInstanceRef.current) return;

    setSubmitting(true);
    setPaymentError(null);

    try {
      const { error, paymentIntent } =
        await stripeInstanceRef.current.confirmPayment({
          elements: elementsInstanceRef.current,
          confirmParams: {
            return_url: `${window.location.origin}/settings?payment=success`,
          },
          redirect: "if_required",
        });

      if (error) {
        setPaymentError(
          error.message || "Payment failed. Please check your card details."
        );
        setSubmitting(false);
        return;
      }

      if (
        paymentIntent &&
        (paymentIntent.status === "succeeded" ||
          paymentIntent.status === "processing")
      ) {
        // Payment succeeded without requiring external redirect
        try {
          await api.post("/subscription/sync");
        } catch {}
        await checkAuth();
        toast.success("Welcome to Auravibe PRO! Your subscription is now active.");
        navigate("/settings?tab=subscription&upgraded=true", { replace: true });
      }
    } catch (err: any) {
      console.error("Payment confirmation error:", err);
      setPaymentError(
        err.message || "An unexpected error occurred while confirming payment."
      );
      setSubmitting(false);
    }
  };

  const features = [
    {
      icon: <Sparkles className="w-4 h-4 text-primary shrink-0" />,
      text: "Advanced high-fidelity 320kbps lossless audio",
    },
    {
      icon: <UploadCloud className="w-4 h-4 text-primary shrink-0" />,
      text: "Unlimited personal cloud audio uploads",
    },
    {
      icon: <Check className="w-4 h-4 text-primary shrink-0" />,
      text: "100% Ad-Free uninterrupted playback",
    },
    {
      icon: <Crown className="w-4 h-4 text-primary shrink-0" />,
      text: "Exclusive VIP PRO Badge on profile and player",
    },
    {
      icon: <Music2 className="w-4 h-4 text-primary shrink-0" />,
      text: "Synchronized karaoke lyrics with Smart Flow",
    },
    {
      icon: <Radio className="w-4 h-4 text-primary shrink-0" />,
      text: "Cross-device instant cloud sync",
    },
  ];

  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col relative">
      {/* Top-Left: Standalone App Logo */}
      <div className="w-full max-w-[1600px] mx-auto px-6 sm:px-10 pt-6 sm:pt-8">
        <button
          onClick={() => navigate("/")}
          className="inline-flex text-primary hover:opacity-80 transition-opacity cursor-pointer shrink-0"
          aria-label="Auravibe Home"
        >
          <LogoIcon size={32} />
        </button>
      </div>

      {/* Main Content: 2-Column ChatGPT-Style Grid */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-16">
        {/* Back to previous screen / Configure your plan */}
        <div className="mb-8">
          <button
            onClick={handleBack}
            className="inline-flex items-center gap-2 text-lg sm:text-xl font-semibold text-foreground hover:text-muted-foreground transition-colors cursor-pointer group"
            data-testid="upgrade-back-btn"
          >
            <ArrowLeft
              size={20}
              className="transition-transform group-hover:-translate-x-0.5"
            />
            <span>Configure your plan</span>
          </button>
        </div>
        {!user && !authLoading ? (
          <div className="max-w-md mx-auto text-center py-16 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
              <Crown className="w-6 h-6" />
            </div>
            <h2 className="font-display text-2xl font-bold">Sign in to subscribe</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Sign in with your Google account to configure your plan and activate Auravibe PRO.
            </p>
            <Button
              onClick={() => navigate("/login?from=/upgrade")}
              className="rounded-full px-8 py-5 font-semibold text-xs"
            >
              Sign In to Continue
            </Button>
          </div>
        ) : alreadyActive ? (
          <div className="max-w-md mx-auto text-center py-16 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h2 className="font-display text-2xl font-bold">You are already a PRO Member!</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Your Auravibe PRO subscription is already active. You can manage your billing or update preferences anytime in settings.
            </p>
            <Button
              onClick={() => navigate("/settings?tab=subscription")}
              className="rounded-full px-8 py-5 font-semibold text-xs"
            >
              Go to Subscription Settings
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* Left Column: Embedded Payment Form Card */}
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-3xl bg-card/60 border border-border/70 p-5 sm:p-7 shadow-sm space-y-5 relative overflow-hidden">
                {/* Header inside card */}
                <div className="pb-3 border-b border-border/40">
                  <h1 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-foreground">
                    Pay with
                  </h1>
                  <p className="text-xs text-muted-foreground mt-1">
                    Enter your payment details to start your Auravibe PRO subscription.
                  </p>
                </div>

                {error && (
                  <div className="py-16 text-center space-y-4">
                    <p className="text-sm text-destructive font-medium max-w-sm mx-auto">
                      {error}
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => window.location.reload()}
                      className="rounded-full text-xs"
                    >
                      Try Again
                    </Button>
                  </div>
                )}

                <div className="relative min-h-[280px]">
                  {/* Sleek Skeleton Loader (Replaces blank box with clean pulsing placeholders) */}
                  {!isElementsReady && !error && (
                    <div className="absolute inset-0 select-none pointer-events-none space-y-4 z-0 animate-pulse">
                      {/* Top Link shimmer */}
                      <div className="flex items-center justify-between pb-1">
                        <div className="h-4 w-44 rounded-md bg-foreground/[0.07]" />
                        <div className="h-3 w-4 rounded-sm bg-foreground/[0.05]" />
                      </div>

                      {/* Card number row skeleton */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="h-3 w-20 rounded bg-foreground/[0.06]" />
                          <div className="flex gap-1.5">
                            <div className="h-3 w-7 rounded bg-foreground/[0.05]" />
                            <div className="h-3 w-7 rounded bg-foreground/[0.05]" />
                            <div className="h-3 w-7 rounded bg-foreground/[0.05]" />
                          </div>
                        </div>
                        <div className="h-11 w-full rounded-xl bg-foreground/[0.04] border border-foreground/[0.08]" />
                      </div>

                      {/* Expiration date & Security code grid */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-2">
                          <div className="h-3 w-24 rounded bg-foreground/[0.06]" />
                          <div className="h-11 w-full rounded-xl bg-foreground/[0.04] border border-foreground/[0.08]" />
                        </div>
                        <div className="space-y-2">
                          <div className="h-3 w-20 rounded bg-foreground/[0.06]" />
                          <div className="h-11 w-full rounded-xl bg-foreground/[0.04] border border-foreground/[0.08]" />
                        </div>
                      </div>

                      {/* Country dropdown skeleton */}
                      <div className="space-y-2">
                        <div className="h-3 w-16 rounded bg-foreground/[0.06]" />
                        <div className="h-11 w-full rounded-xl bg-foreground/[0.04] border border-foreground/[0.08]" />
                      </div>

                      {/* Terms lines skeleton */}
                      <div className="space-y-1.5 pt-1">
                        <div className="h-2.5 w-4/5 rounded bg-foreground/[0.04]" />
                        <div className="h-2.5 w-2/3 rounded bg-foreground/[0.03]" />
                      </div>
                    </div>
                  )}

                  {/* Live Interactive Stripe Container */}
                  <div
                    id="payment-element"
                    ref={containerRef}
                    className={`w-full min-h-[280px] transition-opacity duration-300 relative z-10 ${
                      isElementsReady ? "opacity-100" : "opacity-0"
                    }`}
                  />
                </div>

                {paymentError && (
                  <p className="text-xs text-destructive mt-3 font-medium">
                    {paymentError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground pt-1">
                <ShieldCheck size={14} className="text-emerald-400" />
                <span>Encrypted 256-bit SSL transaction powered by Stripe</span>
              </div>
            </div>

            {/* Right Column: Auravibe PRO Summary Card */}
            <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
              <div className="p-5 sm:p-7 rounded-3xl bg-card/60 border border-border/70 shadow-sm space-y-5 relative overflow-hidden">
                {/* Header inside card */}
                <div className="pb-3 border-b border-border/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xl sm:text-2xl font-bold font-display tracking-tight text-foreground whitespace-nowrap">
                      Auravibe PRO
                    </h2>
                    <span className="text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary px-2.5 py-0.5 rounded-full border border-primary/20 whitespace-nowrap shrink-0">
                      RECOMMENDED
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    Studio-grade audio streaming, unlimited uploads, and no ads.
                  </p>
                </div>

                {/* Top Features */}
                <div>
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-3">
                    Top features
                  </p>
                  <ul className="space-y-3">
                    {features.map((feat, idx) => (
                      <li
                        key={idx}
                        className="flex items-center gap-3 text-xs text-foreground/90 font-medium"
                      >
                        {feat.icon}
                        <span>{feat.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Price Breakdown */}
                <div className="pt-4 border-t border-border/60 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Monthly subscription</span>
                    <span className="tabular-nums">₱65.00</span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-bold text-foreground pt-2 border-t border-border/40">
                    <span>Due today</span>
                    <span className="text-base text-primary tabular-nums">₱65.00</span>
                  </div>
                </div>

                {/* Subscribe Button */}
                <Button
                  onClick={handleSubscribe}
                  disabled={loading || submitting || !isElementsReady}
                  className="w-full rounded-2xl py-6 font-semibold text-sm cursor-pointer shadow-lg hover:shadow-primary/20 transition-all flex items-center justify-center gap-2"
                  data-testid="upgrade-subscribe-btn"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing payment...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Subscribe</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
