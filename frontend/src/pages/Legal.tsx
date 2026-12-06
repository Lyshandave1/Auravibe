import React, { useEffect } from "react";
import { useLocation, Link } from "react-router-dom";
import { Logo } from "@/components/Logo";

interface LegalProps {
  initialSection?: "terms" | "privacy";
}

export default function Legal({ initialSection }: LegalProps) {
  const location = useLocation();

  useEffect(() => {
    const isPrivacy =
      initialSection === "privacy" ||
      location.pathname.includes("privacy") ||
      location.hash === "#privacy";

    if (isPrivacy) {
      const el = document.getElementById("privacy");
      if (el) {
        setTimeout(() => el.scrollIntoView({ behavior: "smooth" }), 80);
      }
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [initialSection, location.pathname, location.hash]);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleReturnToApp = (e: React.MouseEvent) => {
    e.preventDefault();

    // 1. If this tab was opened from the app, focus the app tab and close this legal tab
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.focus();
        window.close();
        return;
      }
    } catch {
      // Ignore
    }

    // 2. Attempt to close this tab directly if opened via target="_blank"
    try {
      window.close();
    } catch {
      // Ignore
    }

    // 3. Fallback: If the tab cannot be closed by browser script, navigate directly to main App
    setTimeout(() => {
      window.location.href = "/";
    }, 60);
  };

  return (
    <div className="min-h-screen bg-background text-foreground font-sans antialiased transition-colors flex flex-col justify-between">
      {/* Top Header: Logo on the far left, Quick Jump Anchors on right */}
      <header className="border-b border-border/70 bg-card/60 backdrop-blur-md sticky top-0 z-40">
        <div className="w-full max-w-[1600px] mx-auto px-6 sm:px-10 h-16 flex items-center justify-between">
          <a
            href="/"
            onClick={handleReturnToApp}
            className="flex items-center gap-2 hover:opacity-85 transition-opacity cursor-pointer"
            title="Return to Auravibe App"
          >
            <Logo size="md" showTagline={false} />
          </a>

          <nav className="flex items-center gap-3 sm:gap-6 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => scrollToSection("terms")}
              className="hover:text-foreground transition-colors cursor-pointer font-medium"
            >
              Terms of Service
            </button>
            <span className="text-border">/</span>
            <button
              type="button"
              onClick={() => scrollToSection("privacy")}
              className="hover:text-foreground transition-colors cursor-pointer font-medium"
            >
              Privacy Policy
            </button>
          </nav>
        </div>
      </header>

      {/* Main Document Body: Magkadugtong na Terms of Service & Privacy Policy */}
      <main className="max-w-4xl w-full mx-auto px-6 sm:px-10 py-12 sm:py-16 flex-1 space-y-20">
        {/* ======================================================== */}
        {/* PART 1: TERMS OF SERVICE                                 */}
        {/* ======================================================== */}
        <article id="terms" className="space-y-10 scroll-mt-24">
          <header className="border-b border-border/60 pb-6 space-y-2">
            <h1 className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight text-foreground">
              Terms of Service
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Last Updated: November 2026 • Applies to all users and visitors of Auravibe
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              1. Acceptance of Terms & Auravibe Ownership
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Welcome to Auravibe. By accessing, browsing, or using our website, web application,
              and streaming music interface, you agree to comply with and be bound by these Terms
              of Service. The Auravibe platform, user interface design, dynamic playlist recommendation
              algorithms, audio normalization features, and brand assets are the exclusive intellectual
              property of Auravibe. If you do not agree with any part of these terms, you should
              discontinue use of Auravibe immediately.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              2. Nature of Service & Aggregator Architecture
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Auravibe operates solely as a <strong>music player interface and catalog aggregator</strong>.
              Auravibe <strong>does not host, download, convert, rip, store, or distribute copyrighted audio files</strong> on our servers.
            </p>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground text-sm sm:text-base leading-relaxed">
              <li>
                <strong className="text-foreground">Full-Length Playback:</strong> Streamed directly via the official{" "}
                <strong className="text-foreground">YouTube Embedded Player API</strong>. All streaming metrics, view counts,
                and copyright royalties belong directly to YouTube LLC, original artists, and verified rights holders.
              </li>
              <li>
                <strong className="text-foreground">Audio Previews & Cover Art:</strong> Promotional 30-second clips and album
                artwork are retrieved via publicly accessible legal APIs provided by Apple Inc. (iTunes Search API) and Deezer.
              </li>
              <li>
                <strong className="text-foreground">Lyrics:</strong> Displayed for personal, educational, and sing-along
                reference, retrieved from public community databases including LRCLIB.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              3. DMCA & Copyright Takedown Procedure
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Auravibe strictly complies with the <strong>Digital Millennium Copyright Act (17 U.S.C. § 512)</strong>, the 
              Intellectual Property Code of the Philippines (RA 8293), and applicable international copyright treaties. If you
              are a copyright holder or authorized agent and believe content indexed on Auravibe infringes your rights, please
              submit a formal notification to our designated copyright agent:
            </p>
            <div className="p-4 rounded-xl bg-card border border-border/80 text-sm space-y-1.5 text-foreground">
              <p>
                <strong className="text-foreground">Designated Agent Email:</strong>{" "}
                <a
                  href="mailto:support.auravibe@gmail.com"
                  className="text-foreground underline underline-offset-4 hover:text-muted-foreground font-mono font-medium transition-colors"
                >
                  support.auravibe@gmail.com
                </a>
              </p>
              <p>
                <strong className="text-foreground">Subject Line:</strong> DMCA Copyright Takedown Request
              </p>
              <p className="text-xs text-muted-foreground">
                <strong>Required Information:</strong> Track title, artist name, YouTube URL or video ID,
                and verifiable proof of copyright ownership or legal agency authorization.
              </p>
            </div>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Upon receiving a valid and complete takedown request, Auravibe will remove or blacklist the referenced
              content from our search indexes within 24 to 48 hours.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              4. Personal Audio Uploads (User Content)
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Auravibe includes an optional audio upload feature allowing users to store and listen
              to custom audio tracks. When uploading files, you represent and warrant that you are
              the lawful owner of the audio file or possess all necessary rights and licenses for
              personal, non-commercial listening.
            </p>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              All uploaded tracks remain strictly private to your authenticated user account.
              Auravibe does not publish, share, or syndicate user-uploaded tracks to the public or
              other users.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              5. Pro Subscriptions & Billing
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Auravibe offers optional paid Pro subscription tiers for enhanced player features
              (unlimited custom uploads, synchronized karaoke lyrics, and lossless audio bitrate).
              All subscription billing is securely handled through Stripe, Inc.
            </p>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              You may cancel your subscription at any time through the billing portal in your
              Account Settings. Cancellations take effect at the conclusion of your current billing
              cycle without penalty.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              6. Disclaimer of Warranties & Limitation of Liability
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Auravibe is provided on an "as is" and "as available" basis without warranties of
              any kind, either express or implied. Auravibe does not warrant that third-party
              streaming streams will always be uninterrupted or available.
            </p>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              To the fullest extent permitted by applicable law, Auravibe and its operators shall
              not be liable for any indirect, incidental, or consequential damages arising from the
              use of this platform.
            </p>
          </section>
        </article>

        {/* Subtle Seamless Divider */}
        <hr className="border-t border-border/40 my-12" />

        {/* ======================================================== */}
        {/* PART 2: PRIVACY POLICY                                   */}
        {/* ======================================================== */}
        <article id="privacy" className="space-y-10 scroll-mt-24">
          <header className="border-b border-border/60 pb-6 space-y-2">
            <h1 className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight text-foreground">
              Privacy Policy
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Last Updated: November 2026 • Compliant with Philippine Data Privacy Act of 2012 (RA 10173), GDPR & CCPA
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              1. Information We Collect
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              We collect only the essential information necessary to provide your personalized music player experience:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground text-sm sm:text-base leading-relaxed">
              <li>
                <strong className="text-foreground">Account Profile:</strong> When signing in with Google OAuth, we receive
                your name, email address, and avatar image. We do not receive, store, or have access to your Google password.
              </li>
              <li>
                <strong className="text-foreground">Listening Preferences & Data:</strong> Your saved playlists, liked tracks,
                play history, and custom audio uploads stored securely in our database.
              </li>
              <li>
                <strong className="text-foreground">Device Settings & Local Storage:</strong> Audio volume, autoplay preferences,
                crossfade duration, and display theme (dark/light) stored directly in your browser's local storage.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              2. Zero Data Selling Guarantee
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              <strong className="text-foreground">We do not sell, rent, or trade your personal data.</strong> Auravibe
              does not monetize personal data or sell user listening habits to third-party advertising networks, data brokers, or marketing firms.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              3. Third-Party Integrations & Why They Are Listed
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              To provide seamless streaming and secure identity management, Auravibe interfaces with select industry-standard service providers:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground text-sm sm:text-base leading-relaxed">
              <li>
                <strong className="text-foreground">Google Firebase & Google OAuth:</strong> Secure authentication and identity
                verification without creating unencrypted passwords.
              </li>
              <li>
                <strong className="text-foreground">YouTube Embedded Player API:</strong> Legal client-side audio playback. Player
                interactions adhere to YouTube's Privacy Policy and Google's Terms of Service.
              </li>
              <li>
                <strong className="text-foreground">Stripe, Inc.:</strong> Encrypted payment processing for Pro subscribers. Payment
                credentials are sent directly to Stripe; Auravibe never sees or stores full credit card numbers.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              4. Compliance with Philippine Data Privacy Act of 2012 (RA 10173) & GDPR
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              In full compliance with RA 10173 and international privacy standards, you maintain absolute ownership over your personal data:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground text-sm sm:text-base leading-relaxed">
              <li>
                <strong className="text-foreground">Right to Access:</strong> You can view all saved tracks, playlists, and account details directly in your Profile and Library.
              </li>
              <li>
                <strong className="text-foreground">Right to Erasure & Blocking:</strong> You may clear your listening history or delete custom playlists anytime.
              </li>
              <li>
                <strong className="text-foreground">Account Deletion:</strong> To request permanent deletion of your account and all associated cloud uploads, email us at{" "}
                <a
                  href="mailto:support.auravibe@gmail.com"
                  className="text-foreground underline underline-offset-4 hover:text-muted-foreground font-mono font-medium transition-colors"
                >
                  support.auravibe@gmail.com
                </a>
                . Account deletion requests are fulfilled within 14 business days.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              5. Children's Privacy (COPPA)
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              Auravibe is not directed to individuals under the age of 13. We do not knowingly collect personal information
              from children. If a parent or guardian becomes aware that their child has provided us with personal information without consent,
              please contact us and we will delete such data immediately.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg sm:text-xl font-display font-bold text-foreground">
              6. Contact Us & Legal Inquiries
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
              If you have questions regarding this Privacy Policy, your rights under RA 10173, or general technical support, please contact:{" "}
              <a
                href="mailto:support.auravibe@gmail.com"
                className="text-foreground underline underline-offset-4 hover:text-muted-foreground font-mono text-sm font-medium transition-colors"
              >
                support.auravibe@gmail.com
              </a>
              .
            </p>
          </section>
        </article>
      </main>

      {/* Claude-Style Multi-Column Footer */}
      <footer className="mt-24 border-t border-border/70 bg-card/30 pt-16 pb-12 px-6 sm:px-10">
        <div className="w-full max-w-[1600px] mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-10 pb-16 border-b border-border/60">
            {/* Left Brand Column */}
            <div className="col-span-2 md:col-span-1 space-y-3">
              <a
                href="/"
                onClick={handleReturnToApp}
                className="inline-block hover:opacity-85 transition-opacity cursor-pointer"
                title="Return to Auravibe App"
              >
                <Logo size="md" showTagline={false} />
              </a>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Your Sound. Your Space. Stream, discover and feel the rhythm with studio-grade lossless sound.
              </p>
            </div>

            {/* Column 1: Sound & Player */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-foreground tracking-wider uppercase font-mono">
                Sound & Player
              </h4>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="hover:text-foreground transition-colors cursor-default">Full-Length Playback</li>
                <li className="hover:text-foreground transition-colors cursor-default">Lossless 320kbps Audio</li>
                <li className="hover:text-foreground transition-colors cursor-default">Synchronized Lyrics</li>
                <li className="hover:text-foreground transition-colors cursor-default">Custom Song Uploads</li>
                <li>
                  <Link to="/upgrade" className="hover:text-foreground transition-colors">
                    Auravibe PRO
                  </Link>
                </li>
              </ul>
            </div>

            {/* Column 2: Discover */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-foreground tracking-wider uppercase font-mono">
                Discover
              </h4>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li><Link to="/" className="hover:text-foreground transition-colors">Featured Feed</Link></li>
                <li><Link to="/section/top-artists" className="hover:text-foreground transition-colors">Top Artists</Link></li>
                <li><Link to="/search" className="hover:text-foreground transition-colors">Genres & Categories</Link></li>
                <li><Link to="/section/popular" className="hover:text-foreground transition-colors">Trending Hits</Link></li>
                <li><Link to="/library" className="hover:text-foreground transition-colors">Personal Library</Link></li>
              </ul>
            </div>

            {/* Column 3: Terms & Policies */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-foreground tracking-wider uppercase font-mono">
                Terms & Policies
              </h4>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection("terms")}
                    className="hover:text-foreground transition-colors text-left cursor-pointer"
                  >
                    Terms of Service
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection("privacy")}
                    className="hover:text-foreground transition-colors text-left cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                </li>
                <li className="hover:text-foreground transition-colors cursor-default">Zero Data Selling Guarantee</li>
                <li className="hover:text-foreground transition-colors cursor-default">DMCA Copyright Policy</li>
                <li className="hover:text-foreground transition-colors cursor-default">Philippine DPA (RA 10173)</li>
              </ul>
            </div>

            {/* Column 4: Support & Inquiries */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-foreground tracking-wider uppercase font-mono">
                Support & Contact
              </h4>
              <ul className="space-y-2 text-xs text-muted-foreground">
                <li>
                  <a
                    href="mailto:support.auravibe@gmail.com"
                    className="hover:text-foreground font-mono transition-colors"
                  >
                    support.auravibe@gmail.com
                  </a>
                </li>
                <li className="hover:text-foreground transition-colors cursor-default">DMCA Agent Contact</li>
                <li className="hover:text-foreground transition-colors cursor-default">Account Deletion Inquiries</li>
                <li><Link to="/settings" className="hover:text-foreground transition-colors">App Preferences</Link></li>
              </ul>
            </div>
          </div>

          {/* Bottom Copyright Bar */}
          <div className="pt-8 text-xs text-muted-foreground text-center">
            <p>© 2026 Auravibe. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
