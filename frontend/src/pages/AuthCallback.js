import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { AudioLines } from "lucide-react";

export default function AuthCallback() {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const hasProcessed = useRef(false);

  useEffect(() => {
    if (hasProcessed.current) return;
    hasProcessed.current = true;

    const hash = window.location.hash || "";
    const params = new URLSearchParams(window.location.search);
    const hashMatch = hash.match(/session_id=([^&]+)/);
    const callbackState = params.get("state") || (hash.match(/state=([^&]+)/) ? decodeURIComponent(hash.match(/state=([^&]+)/)[1]) : null);
    const storedState = sessionStorage.getItem("emergent_oauth_state");

    if (callbackState && storedState && callbackState !== storedState) {
      sessionStorage.removeItem("emergent_oauth_state");
      navigate("/", { replace: true });
      return;
    }

    sessionStorage.removeItem("emergent_oauth_state");

    const sessionId = params.get("session_id") || (hashMatch ? decodeURIComponent(hashMatch[1]) : null);

    const run = async () => {
      if (!sessionId) { navigate("/", { replace: true }); return; }
      try {
        const res = await api.post("/auth/session", {}, { headers: { "X-Session-ID": sessionId } });
        if (res.data.session_token) localStorage.setItem("av_token", res.data.session_token);
        setUser(res.data);
        const cleanUrl = window.location.origin + "/";
        window.history.replaceState(null, "", cleanUrl);
        navigate("/", { replace: true, state: { user: res.data } });
      } catch {
        navigate("/", { replace: true });
      }
    };
    run();
  }, [navigate, setUser]);

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4" data-testid="auth-callback">
      <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center animate-pulse">
        <AudioLines size={26} className="text-white" />
      </div>
      <p className="text-muted-foreground">Signing you in...</p>
    </div>
  );
}
