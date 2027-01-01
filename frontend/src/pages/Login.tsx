import { useState } from "react";
import { Play, Loader2 } from "lucide-react";
import { Logo } from "@/components/Logo";
import { useAuth } from "@/context/AuthContext";
import { useNavigate } from "react-router-dom";

export default function Login() {
  const { loginWithPopup } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    try {
      setLoading(true);
      const success = await loginWithPopup();
      if (success) {
        const params = new URLSearchParams(window.location.search);
        const mobileRedirect = (params.get("mobile_redirect") || "").trim();
        const token = localStorage.getItem("av_token") || "";
        // Strictly allow only Expo / Auravibe custom schemes for mobile OAuth callback
        if (mobileRedirect && token && /^(auravibe|exp|exps):\/\//i.test(mobileRedirect)) {
          const sep = mobileRedirect.includes("?") ? "&" : "?";
          window.location.href = `${mobileRedirect}${sep}token=${encodeURIComponent(token)}`;
          return;
        }
        navigate("/");
      }
    } catch {
      // Handled
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background flex flex-col md:flex-row" data-testid="login-page">
      {/* Left: brand / art */}
      <div className="relative hidden md:flex md:w-1/2 items-center justify-center overflow-hidden bg-gradient-to-br from-[#2a0a18] via-[#120d1d] to-[#08080c]">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-primary/25 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-16 w-96 h-96 rounded-full bg-purple-600/20 blur-3xl pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/35 to-transparent" />
        <div className="relative z-10 px-16">
          <Logo size="lg" showTagline={false} className="mb-6" />
          <h1 className="font-display text-5xl font-bold text-white leading-tight">
            Music that
            <br />
            moves with you.
          </h1>
          <p className="text-white/70 mt-4 text-lg max-w-md">
            Millions of songs, personalized mixes, and your own uploads — all in one beautifully
            simple player.
          </p>
        </div>
      </div>

      {/* Right: sign in */}
      <div className="flex-1 flex items-center justify-center px-8 py-16">
        <div className="w-full max-w-sm">
          <div className="flex md:hidden justify-center mb-10">
            <Logo size="lg" showTagline={false} />
          </div>
          <h2 className="font-display text-3xl font-bold">Welcome back</h2>
          <p className="text-muted-foreground mt-2">Sign in to start listening.</p>

          <button
            onClick={handleLogin}
            disabled={loading}
            data-testid="google-login-btn"
            className="mt-8 w-full flex items-center justify-center gap-3 bg-foreground text-background rounded-full py-3.5 font-semibold hover:opacity-90 active:scale-95 transition-all shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 size={18} className="animate-spin text-primary" />
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            Continue with Google
          </button>

          <p className="text-xs sm:text-[13px] text-muted-foreground mt-6 text-center leading-relaxed">
            By continuing you agree to our{" "}
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground hover:text-primary underline underline-offset-4 transition-colors font-medium inline-block"
            >
              Terms of Service
            </a>{" "}
            &{" "}
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground hover:text-primary underline underline-offset-4 transition-colors font-medium inline-block"
            >
              Privacy Policy
            </a>
            .
          </p>

          <div className="flex items-center gap-2 mt-10 text-sm text-muted-foreground justify-center">
            <Play size={14} className="fill-current text-primary" /> Real music. Real playlists.
            Zero clutter.
          </div>
        </div>
      </div>
    </div>
  );
}
