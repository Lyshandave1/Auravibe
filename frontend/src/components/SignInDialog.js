import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useUI } from "@/context/UIContext";
import { AudioLines } from "lucide-react";

export function SignInDialog() {
  const { signInOpen, setSignInOpen } = useUI();

  const handleLogin = () => {
    // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
    const redirectUrl = window.location.origin + "/";
    window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
  };

  return (
    <Dialog open={signInOpen} onOpenChange={setSignInOpen}>
      <DialogContent className="bg-card border-border sm:max-w-sm text-center" data-testid="signin-dialog">
        <div className="flex flex-col items-center pt-4 pb-2">
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center shadow-[0_2px_16px_rgba(255,51,102,0.5)] mb-5">
            <AudioLines size={28} className="text-white" />
          </div>
          <h2 className="font-display text-2xl font-bold">Sign in to listen</h2>
          <p className="text-muted-foreground mt-2 text-sm max-w-xs">Create playlists, like songs and play music by signing in with Google.</p>
          <button
            onClick={handleLogin}
            data-testid="signin-dialog-google"
            className="mt-6 w-full flex items-center justify-center gap-3 bg-foreground text-background rounded-full py-3 font-semibold hover:opacity-90 transition-opacity"
          >
            <svg width="20" height="20" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
            Continue with Google
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
