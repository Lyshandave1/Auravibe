import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Logo } from "@/components/Logo";

type LegalDocId = "privacy" | "terms" | "cookies" | "dmca";

interface LegalProps {
  initialSection?: LegalDocId;
}

interface LegalSection {
  id: string;
  title: string;
  paragraphs?: string[];
  bullets?: { label?: string; text: string }[];
}

interface LegalDocument {
  id: LegalDocId;
  path: string;
  navLabel: string;
  title: string;
  updated: string;
  subtitle: string;
  sections: LegalSection[];
}

const LEGAL_DOCS: LegalDocument[] = [
  {
    id: "privacy",
    path: "/privacy",
    navLabel: "Privacy Policy",
    title: "Privacy Policy",
    updated: "January 2, 2027",
    subtitle:
      "How Auravibe collects, uses, stores, and protects your data across our Web App and Android Mobile App.",
    sections: [
      {
        id: "introduction",
        title: "1. Introduction & Scope",
        paragraphs: [
          "Welcome to Auravibe. Your privacy matters to us, and we designed Auravibe to minimize data collection while delivering seamless music streaming, synced lyrics, and cross-device library sync across both our web application and Android mobile app.",
          "This Privacy Policy explains what information is processed when you listen without an account, what is stored when you optionally sign in with Google, how Android mobile permissions and local caches work, how third-party music and donation services interact with your requests, and what privacy rights you hold.",
          "By accessing or using Auravibe on any desktop browser, mobile browser, or the Auravibe Android app, you acknowledge the practices described in this Privacy Policy.",
        ],
      },
      {
        id: "not-collected",
        title: "2. Information We Do Not Collect",
        paragraphs: [
          "You can browse, search, and stream music on Auravibe without creating an account. Whether signed in or not, Auravibe deliberately avoids intrusive data collection:",
        ],
        bullets: [
          {
            text: "No passwords — authentication is handled strictly via Google OAuth 2.0 / Firebase Authentication.",
          },
          {
            text: "No credit card, bank account, GCash, Maya, or PayPal credentials stored on Auravibe servers (voluntary donations are processed externally by Ko-fi and PayPal).",
          },
          {
            text: "No advertising IDs, cross-site behavioral tracking pixels, or third-party ad-network profiles.",
          },
          {
            text: "No access to your device contacts, camera, microphone, SMS, call logs, or precise GPS location.",
          },
        ],
      },
      {
        id: "data-collected",
        title: "3. Information We Collect & Store",
        paragraphs: [
          "We only collect and store the minimum data required to power features you explicitly use:",
        ],
        bullets: [
          {
            label: "Optional Google Account Profile:",
            text: "When you choose to sign in with Google (on web or Android), we store your display name, email address, profile photo (including any custom avatar you choose to upload), and unique user ID in our PostgreSQL database to sync your library across devices.",
          },
          {
            label: "Your Music Library & Preferences:",
            text: "Playlists you create, favorited songs, followed artists, listening history (when enabled in Settings), audio quality, language, and Dark/Light theme preferences.",
          },
          {
            label: "Personal Audio Uploads:",
            text: "Audio files you voluntarily upload remain private to your account and are never indexed, shared publicly, or distributed to other users.",
          },
          {
            label: "Approximate Country / Region & Technical Logs:",
            text: "We may display an approximate country or region on your Profile derived solely from your network IP address or device timezone (never precise GPS coordinates). Standard server request metadata (such as IP address for rate-limiting and abuse prevention) is processed ephemerally and is never sold or linked to ad profiles.",
          },
        ],
      },
      {
        id: "mobile-permissions",
        title: "4. Android Mobile App Permissions",
        paragraphs: [
          "The Auravibe Android Mobile App requests only the minimal system permissions required for reliable music playback:",
        ],
        bullets: [
          {
            label: "Internet & Network State:",
            text: "Required to stream audio, fetch synced lyrics, and sync your playlists and favorites.",
          },
          {
            label: "Foreground Media Playback & Wake Lock:",
            text: "Keeps your music playing smoothly when your phone screen is locked or when switching to other apps.",
          },
          {
            label: "Notifications (Android 13+):",
            text: "Used to display Lock Screen and Control Center media controls (Play/Pause, Next, Previous, and Seek bar). Optional and controllable anytime in Android App Settings.",
          },
        ],
      },
      {
        id: "third-party",
        title: "5. Third-Party Platforms & Public Metadata Services",
        paragraphs: [
          "Auravibe operates as a music player interface and catalog aggregator. When you search for tracks, view artist profiles, stream audio, or load synced lyrics, your requests interact with public third-party metadata and media providers (such as iTunes Search API, Deezer Public API, YouTube, LRCLIB, and similar catalog services).",
          "Voluntary $1 donations are hosted and processed independently by Ko-fi (ko-fi.com) and PayPal under their respective privacy policies. Auravibe never sees or stores your financial payment details.",
        ],
      },
      {
        id: "storage-cache",
        title: "6. Local Storage, App Cache & Sessions",
        paragraphs: [
          "To keep playback and navigation instant on both web and mobile, Auravibe stores lightweight preferences and cache data locally on your device:",
        ],
        bullets: [
          {
            label: "Web Browser:",
            text: "Uses localStorage and sessionStorage for authentication tokens, theme/language settings, and temporary catalog/search caching.",
          },
          {
            label: "Android Mobile App:",
            text: "Uses encrypted SecureStore for session tokens, AsyncStorage for instant offline-first UI hydration, and a bounded local ExoPlayer audio cache (up to 128 MB) for smooth lock-screen and seek performance.",
          },
        ],
      },
      {
        id: "security",
        title: "7. Data Security & Retention",
        paragraphs: [
          "We protect your data using HTTPS/TLS encryption in transit, parameterized Drizzle ORM queries against PostgreSQL, strict server-side rate limiting, sanitized error handling, and cryptographically verified Google/Firebase authentication tokens.",
          "Account data is retained only while your account remains active. Signing out immediately clears local device session tokens and caches, and verified account deletion requests are permanently fulfilled within 30 days.",
        ],
      },
      {
        id: "children",
        title: "8. Children's Privacy",
        paragraphs: [
          "Auravibe is not directed to children under the age of 13 (or the applicable age of digital consent in your jurisdiction). We do not knowingly collect personal data from children. If you believe a child has signed in without parental consent, contact us so we can promptly delete the account.",
        ],
      },
      {
        id: "rights",
        title: "9. Your Privacy Rights (Philippine DPA, GDPR, CCPA)",
        paragraphs: [
          "Regardless of where you live, you retain full control over your data:",
        ],
        bullets: [
          {
            label: "Access & Portability:",
            text: "View your playlists, favorites, history, and account details directly inside Auravibe Web or Mobile at any time.",
          },
          {
            label: "Control & Opt-Out:",
            text: "Disable listening history or personalized recommendations anytime in Settings → Privacy.",
          },
          {
            label: "Deletion:",
            text: "Sign out to clear local device caches, delete individual playlists or history items, or email support.auravibe@gmail.com to request complete permanent deletion of your account and all associated records.",
          },
        ],
      },
      {
        id: "contact",
        title: "10. Contact & Policy Updates",
        paragraphs: [
          "We may update this Privacy Policy periodically as Auravibe evolves. Material changes will be reflected by the 'Last updated' date at the top of this page.",
          "For privacy questions, data deletion requests, or security reports, contact us at support.auravibe@gmail.com.",
        ],
      },
    ],
  },
  {
    id: "terms",
    path: "/terms",
    navLabel: "Terms of Service",
    title: "Terms of Service",
    updated: "January 2, 2027",
    subtitle:
      "The rules, service scope, voluntary donation terms, and acceptable use policies for Auravibe Web and Android Mobile.",
    sections: [
      {
        id: "acceptance",
        title: "1. Acceptance of Terms",
        paragraphs: [
          "Welcome to Auravibe. By accessing, browsing, or using the Auravibe Web App or the Auravibe Android Mobile App, you agree to be bound by these Terms of Service and our Privacy Policy.",
          "All Auravibe software code, interface design, branding, logos, and original features remain the intellectual property of Auravibe. If you do not agree with these terms, please discontinue use of the service.",
        ],
      },
      {
        id: "service-nature",
        title: "2. Nature of Service & Aggregator Architecture",
        paragraphs: [
          "Auravibe operates strictly as a music player interface and public metadata aggregator. Auravibe does not host, rip, sell, or redistribute copyrighted third-party music catalogs on its own servers.",
        ],
        bullets: [
          {
            label: "Streaming Playback:",
            text: "Audio streams and previews are resolved dynamically from supported third-party platforms and public catalog sources. All rights, credits, and royalties remain with the original artists, labels, and rights holders.",
          },
          {
            label: "Catalog Metadata & Lyrics:",
            text: "Track titles, artist biographies, album artwork, and synchronized lyrics are retrieved from public metadata and lyric APIs for informational and personal listening display.",
          },
        ],
      },
      {
        id: "accounts",
        title: "3. User Accounts & Personal Uploads",
        paragraphs: [
          "Signing in with Google is optional and used solely to sync your favorites, playlists, followed artists, settings, and private uploads across web and mobile devices.",
          "If you upload personal audio files, you represent that you own the rights or have legal authorization to store and play those files for personal, non-commercial use. You are responsible for maintaining the security of your Google account.",
        ],
      },
      {
        id: "donations",
        title: "4. Free Access & Voluntary Donations",
        paragraphs: [
          "Auravibe is 100% free to use with no mandatory subscriptions, paywalls, or recurring membership charges.",
          "Users who wish to support server and development costs may make a voluntary one-time donation (starting at $1 USD) via Ko-fi (ko-fi.com/lyshandave). Donations are strictly optional, do not auto-renew, and do not constitute a commercial subscription or purchase of copyrighted media.",
        ],
      },
      {
        id: "acceptable-use",
        title: "5. Acceptable Use & Prohibited Conduct",
        paragraphs: [
          "You agree to use Auravibe only for lawful, personal, non-commercial listening. You must not:",
        ],
        bullets: [
          {
            text: "Attempt to scrape, overload, reverse-engineer, or bypass rate limits and security controls on Auravibe servers.",
          },
          {
            text: "Use Auravibe to redistribute, resell, or publicly broadcast copyrighted audio without authorization from rights holders.",
          },
          {
            text: "Upload unlawful, malicious, or infringing files to the personal uploads feature.",
          },
        ],
      },
      {
        id: "disclaimer",
        title: "6. Service Availability & Limitation of Liability",
        paragraphs: [
          "Auravibe is provided on an 'as is' and 'as available' basis. Because playback and metadata rely in part on external third-party services, we cannot guarantee uninterrupted availability of every track or lyric source.",
          "To the fullest extent permitted by law, Auravibe shall not be liable for any indirect, incidental, or consequential damages arising from your use of, or inability to use, the web or mobile application.",
        ],
      },
      {
        id: "changes",
        title: "7. Modifications & Contact",
        paragraphs: [
          "We may revise these Terms of Service at any time by updating this page. Continued use of Auravibe after changes are posted constitutes acceptance of the updated terms. Questions may be directed to support.auravibe@gmail.com.",
        ],
      },
    ],
  },
  {
    id: "cookies",
    path: "/cookies",
    navLabel: "Cookie & Storage Policy",
    title: "Cookie & Storage Policy",
    updated: "January 2, 2027",
    subtitle:
      "How Auravibe uses strictly necessary browser storage, mobile app caches, and session tokens — with zero ad trackers.",
    sections: [
      {
        id: "what-we-use",
        title: "1. What Technologies We Use",
        paragraphs: [
          "Auravibe avoids third-party advertising cookies and cross-site tracking scripts. Instead, we rely on strictly necessary local storage and session tokens across web and Android mobile to keep you signed in and ensure instant playback performance.",
        ],
      },
      {
        id: "essential-storage",
        title: "2. Essential Storage Categories",
        bullets: [
          {
            label: "Authentication Session:",
            text: "Stores your signed-in session token (localStorage on web; encrypted SecureStore on Android) so you stay logged in securely.",
          },
          {
            label: "Preferences:",
            text: "Remembers your Dark/Light theme, preferred language, audio quality, autoplay, and playback settings.",
          },
          {
            label: "Performance & Audio Cache:",
            text: "Temporarily caches feed metadata, search results, and audio buffers locally (up to 128 MB on Android) so pages and songs load instantaneously without unnecessary network usage.",
          },
        ],
      },
      {
        id: "managing-storage",
        title: "3. Managing or Clearing Storage",
        paragraphs: [
          "You can clear web storage at any time through your browser settings, or clear mobile app cache via Android App Info → Storage & Cache. Signing out inside Auravibe immediately wipes your stored authentication token and cached user data.",
        ],
      },
    ],
  },
  {
    id: "dmca",
    path: "/dmca",
    navLabel: "DMCA & Copyright",
    title: "DMCA & Copyright Policy",
    updated: "January 2, 2027",
    subtitle:
      "Our respect for intellectual property rights and how rights holders can submit a prompt takedown notice.",
    sections: [
      {
        id: "respect-ip",
        title: "1. Respect for Intellectual Property",
        paragraphs: [
          "Auravibe respects the intellectual property rights of artists, record labels, publishers, and content creators worldwide. Auravibe does not host copyrighted third-party music files on its own servers and only displays metadata and playable streams from external public platforms.",
        ],
      },
      {
        id: "takedown-notice",
        title: "2. Submitting a Copyright / DMCA Notice",
        paragraphs: [
          "If you are a copyright owner or an authorized representative and believe that any link, metadata entry, or user-uploaded content accessible through Auravibe Web or Mobile infringes your copyright, please send a written notice to support.auravibe@gmail.com containing:",
        ],
        bullets: [
          {
            text: "Identification of the copyrighted work claimed to have been infringed.",
          },
          {
            text: "The exact track title, artist name, URL, or identifier on Auravibe so we can locate it promptly.",
          },
          {
            text: "Your full name, organization (if applicable), and contact email address.",
          },
          {
            text: "A good-faith statement that the disputed use is not authorized by the copyright owner, its agent, or the law, and that the information in the notice is accurate.",
          },
        ],
      },
      {
        id: "response",
        title: "3. Prompt Removal & Repeat Infringers",
        paragraphs: [
          "Upon receiving a valid notice, Auravibe will promptly investigate and remove or block access to the reported content or reference. Accounts found to repeatedly upload infringing material via personal uploads may be terminated.",
        ],
      },
    ],
  },
];

function resolveDocId(initialSection?: LegalDocId, pathname?: string, hash?: string): LegalDocId {
  const path = (pathname || "").toLowerCase();
  const h = (hash || "").toLowerCase();
  if (initialSection === "cookies" || path.includes("cookie") || h === "#cookies") return "cookies";
  if (initialSection === "dmca" || path.includes("dmca") || path.includes("copyright") || h === "#dmca") return "dmca";
  if (initialSection === "privacy" || path.includes("privacy") || h === "#privacy") return "privacy";
  if (initialSection === "terms" || path.includes("terms") || h === "#terms") return "terms";
  return "privacy";
}

export default function Legal({ initialSection }: LegalProps) {
  const location = useLocation();
  const [activeDocId, setActiveDocId] = useState<LegalDocId>(() =>
    resolveDocId(initialSection, location.pathname, location.hash)
  );
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveDocId(resolveDocId(initialSection, location.pathname, location.hash));
  }, [initialSection, location.pathname, location.hash]);

  const activeDoc = LEGAL_DOCS.find((d) => d.id === activeDocId) || LEGAL_DOCS[0];

  useEffect(() => {
    document.title = `${activeDoc.title} | Auravibe`;
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTo({ top: 0 });
    }
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [activeDoc.id, activeDoc.title]);

  const handleSelectDoc = (doc: LegalDocument) => {
    setActiveDocId(doc.id);
    try {
      if (window.location.pathname !== doc.path) {
        window.history.replaceState(null, "", doc.path);
      }
    } catch {
      // Ignore history API restrictions
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-background text-foreground font-sans antialiased transition-colors flex flex-col">
      {/* Top Header: Static non-clickable brand logo nudged slightly left */}
      <header className="border-b border-border/70 bg-background/95 backdrop-blur-md sticky top-0 z-40 shrink-0">
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-14 sm:h-16 flex items-center">
          <div className="flex items-center gap-2 select-none">
            <Logo size="md" showTagline={false} />
          </div>
        </div>
      </header>

      {/* Main 2-Column Docs Layout (Independent stationary sidebar on desktop, smooth scroll on right) */}
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 flex-1 min-h-0 flex flex-col lg:flex-row lg:gap-10 xl:gap-14">
        {/* Mobile Controls: Scrollable Legal Doc Tabs */}
        <div className="lg:hidden pt-5 mb-5 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2.5 border-b border-border/60 no-scrollbar">
            {LEGAL_DOCS.map((doc) => {
              const active = doc.id === activeDoc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleSelectDoc(doc)}
                  className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? "bg-card text-foreground font-semibold border border-border"
                      : "text-muted-foreground hover:text-foreground font-medium border border-transparent"
                  }`}
                >
                  {doc.navLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Left Stationary Sidebar (Never scrolls with right content) */}
        <aside className="hidden lg:block w-60 xl:w-64 shrink-0 py-10 overflow-y-auto no-scrollbar space-y-6">
          <div>
            <p className="text-[11px] font-semibold tracking-wider uppercase text-muted-foreground px-3 mb-2.5">
              Legal
            </p>
            <nav className="space-y-1">
              {LEGAL_DOCS.map((doc) => {
                const active = doc.id === activeDoc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => handleSelectDoc(doc)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      active
                        ? "bg-card text-foreground font-semibold border border-border"
                        : "text-muted-foreground hover:text-foreground font-medium border border-transparent"
                    }`}
                  >
                    {doc.navLabel}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-border/60 pt-5">
            <p className="text-[11px] font-semibold tracking-wider uppercase text-muted-foreground px-3 mb-2.5">
              On This Page
            </p>
            <nav className="space-y-1.5">
              {activeDoc.sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className="w-full text-left px-3 py-1 text-xs leading-snug text-muted-foreground hover:text-foreground transition-colors cursor-pointer block"
                >
                  {sec.title}
                </button>
              ))}
            </nav>
          </div>
        </aside>

        {/* Right Scrollable Document Column + Minimal Footer */}
        <div
          ref={contentScrollRef}
          className="flex-1 min-w-0 lg:overflow-y-auto lg:pt-10 lg:pb-4 lg:pr-2 no-scrollbar"
        >
          <main className="max-w-4xl space-y-7 sm:space-y-8">
            <div className="border-b border-border/60 pb-5 sm:pb-6 space-y-2">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-display font-extrabold tracking-tight text-foreground">
                {activeDoc.title}
              </h1>
              <p className="text-xs text-muted-foreground">
                Last updated: {activeDoc.updated}
              </p>
              <p className="text-sm sm:text-[15px] text-muted-foreground leading-relaxed pt-1">
                {activeDoc.subtitle}
              </p>
            </div>

            <article className="space-y-7 sm:space-y-8">
              {activeDoc.sections.map((sec) => (
                <section key={sec.id} id={sec.id} className="space-y-3 scroll-mt-6">
                  <h2 className="text-base sm:text-lg font-display font-bold text-foreground">
                    {sec.title}
                  </h2>

                  {sec.paragraphs?.map((para, idx) => (
                    <p
                      key={idx}
                      className="text-sm sm:text-[15px] text-muted-foreground leading-7"
                    >
                      {para}
                    </p>
                  ))}

                  {sec.bullets && (
                    <ul className="list-disc pl-5 space-y-2 text-sm sm:text-[15px] text-muted-foreground leading-7">
                      {sec.bullets.map((b, idx) => (
                        <li key={idx}>
                          {b.label && (
                            <strong className="text-foreground font-semibold">
                              {b.label}{" "}
                            </strong>
                          )}
                          {b.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </article>

            {/* Minimal Copyright Footer Only */}
            <footer className="mt-10 border-t border-border/60 py-5">
              <p className="text-xs text-muted-foreground text-center">
                © 2026 Auravibe. All rights reserved.
              </p>
            </footer>
          </main>
        </div>
      </div>
    </div>
  );
}
