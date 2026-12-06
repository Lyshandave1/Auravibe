import React, { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";

interface LegalProps {
  initialSection?: "terms" | "privacy";
}

export default function Legal({ initialSection }: LegalProps) {
  const [activeTab, setActiveTab] = useState<"terms" | "privacy">(
    initialSection || (window.location.pathname.includes("privacy") ? "privacy" : "terms")
  );

  useEffect(() => {
    const isPrivacy =
      initialSection === "privacy" ||
      window.location.pathname.includes("privacy") ||
      window.location.hash === "#privacy";
    if (isPrivacy) {
      setActiveTab("privacy");
    } else {
      setActiveTab("terms");
    }
  }, [initialSection]);

  const handleTabChange = (tab: "terms" | "privacy") => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="light min-h-screen bg-white text-neutral-900 font-sans antialiased selection:bg-rose-100 selection:text-rose-900">
      {/* Top Header Navigation */}
      <header className="border-b border-neutral-200 bg-white/95 backdrop-blur-xs sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-6 sm:px-10 h-16 flex items-center justify-between">
          <a href="/" className="flex items-center gap-2 hover:opacity-90 transition-opacity">
            <Logo size="md" showTagline={false} />
          </a>

          {/* Clean Tab Switcher */}
          <nav className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => handleTabChange("terms")}
              className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all cursor-pointer ${
                activeTab === "terms"
                  ? "bg-neutral-900 text-white"
                  : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100"
              }`}
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => handleTabChange("privacy")}
              className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-all cursor-pointer ${
                activeTab === "privacy"
                  ? "bg-neutral-900 text-white"
                  : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100"
              }`}
            >
              Privacy Policy
            </button>
          </nav>
        </div>
      </header>

      {/* Main Document Body */}
      <main className="max-w-5xl mx-auto px-6 sm:px-10 py-12 sm:py-16">
        {activeTab === "terms" ? (
          /* ======================================================== */
          /* TERMS OF SERVICE                                         */
          /* ======================================================== */
          <article className="space-y-10">
            <header className="border-b border-neutral-200 pb-8 space-y-2">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-neutral-900">
                Terms of Service
              </h1>
              <p className="text-sm text-neutral-500">
                Last Updated: November 2026 • Applies to all users and visitors of Auravibe
              </p>
            </header>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                1. Acceptance of Terms
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Welcome to Auravibe. By accessing, browsing, or using our website, application, and
                music player interface, you agree to comply with and be bound by these Terms of
                Service. If you do not agree with any part of these terms, you should discontinue
                use of Auravibe immediately.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                2. Nature of Service & Aggregator Architecture
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Auravibe operates solely as a <strong>music player interface and catalog aggregator</strong>.
                Auravibe <strong>does not host, download, convert, rip, store, or distribute copyrighted audio files</strong> on our servers.
              </p>
              <ul className="list-disc pl-6 space-y-2 text-neutral-700 text-base leading-relaxed">
                <li>
                  <strong>Full-Length Playback:</strong> Streamed directly via the official{" "}
                  <strong>YouTube Embedded Player API</strong>. All streaming metrics, view counts,
                  ad impressions, and copyright royalties belong directly to YouTube LLC, original
                  artists, and rights holders.
                </li>
                <li>
                  <strong>Audio Previews & Cover Art:</strong> Promotional 30-second clips and album
                  artwork are retrieved via publicly accessible legal APIs provided by Apple Inc.
                  (iTunes Search API) and Deezer.
                </li>
                <li>
                  <strong>Lyrics:</strong> Displayed for personal, educational, and sing-along
                  reference, retrieved from public community databases including LRCLIB.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                3. DMCA & Copyright Takedown Procedure
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Auravibe complies with the <strong>Digital Millennium Copyright Act (17 U.S.C. § 512)</strong> and applicable international copyright laws. If you are a copyright holder or authorized agent and believe content indexed on Auravibe infringes your rights, please submit a formal notification to our designated copyright agent:
              </p>
              <div className="p-4 rounded-lg bg-neutral-50 border border-neutral-200 text-sm space-y-1 text-neutral-800">
                <p>
                  <strong>Designated Agent Email:</strong>{" "}
                  <a
                    href="mailto:support@auravibe.app"
                    className="text-[#FF3366] hover:underline font-mono"
                  >
                    support@auravibe.app
                  </a>
                </p>
                <p>
                  <strong>Subject:</strong> DMCA Copyright Takedown Request
                </p>
                <p>
                  <strong>Required Information:</strong> Track title, artist, YouTube URL or video ID,
                  and proof of copyright ownership or agency authorization.
                </p>
              </div>
              <p className="text-neutral-700 leading-relaxed text-base">
                Upon receiving a valid and complete takedown request, Auravibe will remove or
                blacklist the referenced content from our search indexes within 24 to 48 hours.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                4. Personal Audio Uploads (User Content)
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Auravibe includes an optional audio upload feature allowing users to store and listen
                to custom audio tracks. When uploading files, you represent and warrant that you are
                the lawful owner of the audio file or possess all necessary rights and licenses for
                personal, non-commercial listening.
              </p>
              <p className="text-neutral-700 leading-relaxed text-base">
                All uploaded tracks remain strictly private to your authenticated user account.
                Auravibe does not publish, share, or syndicate user-uploaded tracks to the public or
                other users.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                5. Pro Subscriptions & Billing
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Auravibe offers optional paid Pro subscription tiers for enhanced player features
                (unlimited custom uploads, synchronized karaoke lyrics, and lossless audio bitrate).
                All subscription billing is securely handled through Stripe, Inc.
              </p>
              <p className="text-neutral-700 leading-relaxed text-base">
                You may cancel your subscription at any time through the billing portal in your
                Account Settings. Cancellations take effect at the conclusion of your current billing
                cycle.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                6. Disclaimer of Warranties & Limitation of Liability
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Auravibe is provided on an "as is" and "as available" basis without warranties of
                any kind, either express or implied. Auravibe does not warrant that third-party
                streaming streams will always be uninterrupted or available.
              </p>
              <p className="text-neutral-700 leading-relaxed text-base">
                To the fullest extent permitted by applicable law, Auravibe and its operators shall
                not be liable for any indirect, incidental, or consequential damages arising from the
                use of this platform.
              </p>
            </section>
          </article>
        ) : (
          /* ======================================================== */
          /* PRIVACY POLICY                                           */
          /* ======================================================== */
          <article className="space-y-10">
            <header className="border-b border-neutral-200 pb-8 space-y-2">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-neutral-900">
                Privacy Policy
              </h1>
              <p className="text-sm text-neutral-500">
                Last Updated: November 2026 • Compliant with Data Privacy Act of 2012, GDPR & CCPA
              </p>
            </header>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                1. Information We Collect
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                We collect only the essential information necessary to provide your music player
                experience:
              </p>
              <ul className="list-disc pl-6 space-y-2 text-neutral-700 text-base leading-relaxed">
                <li>
                  <strong>Account Profile:</strong> When signing in with Google OAuth, we receive
                  your name, email address, and avatar image. We do not receive or store your Google
                  password.
                </li>
                <li>
                  <strong>Listening Preferences & Data:</strong> Your saved playlists, liked tracks,
                  play history, and custom uploads stored securely in our database.
                </li>
                <li>
                  <strong>Device Settings:</strong> Audio volume, autoplay preferences, crossfade, and
                  display theme stored in your browser's local storage.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                2. Zero Data Selling Guarantee
              </h2>
              <div className="p-5 rounded-lg bg-neutral-50 border border-neutral-200 text-neutral-800 text-base leading-relaxed">
                <strong>We do not sell, rent, or trade your personal data.</strong> Auravibe does not
                monetize personal data or sell user listening habits to third-party advertising
                networks or data brokers.
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                3. Third-Party Integrations
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                Auravibe interfaces with select industry-standard service providers:
              </p>
              <ul className="list-disc pl-6 space-y-2 text-neutral-700 text-base leading-relaxed">
                <li>
                  <strong>Google Firebase & Google OAuth:</strong> Authentication and identity
                  verification.
                </li>
                <li>
                  <strong>YouTube Embedded Player:</strong> Client-side audio playback. Player
                  interactions adhere to YouTube's Privacy Policy.
                </li>
                <li>
                  <strong>Stripe:</strong> Payment processing for Pro subscribers. Payment details
                  are encrypted directly by Stripe; Auravibe never stores credit card details.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                4. Your Rights & Data Deletion
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                In compliance with the Data Privacy Act of 2012 (RA 10173), GDPR, and CCPA, you have
                full ownership of your data. You may clear your listening history or delete playlists
                at any time.
              </p>
              <p className="text-neutral-700 leading-relaxed text-base">
                To request complete deletion of your account and personal records, please email{" "}
                <a
                  href="mailto:support@auravibe.app"
                  className="text-[#FF3366] hover:underline font-mono"
                >
                  support@auravibe.app
                </a>
                . Account deletion requests are fulfilled within 14 business days.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold text-neutral-900">
                5. Contact Us
              </h2>
              <p className="text-neutral-700 leading-relaxed text-base">
                If you have questions about these policies or our data protection practices, please
                reach out to our support team at{" "}
                <a
                  href="mailto:support@auravibe.app"
                  className="text-[#FF3366] hover:underline font-mono"
                >
                  support@auravibe.app
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {/* Clean Footer */}
        <footer className="mt-16 pt-8 border-t border-neutral-200 flex flex-col sm:flex-row items-center justify-between text-xs text-neutral-500 gap-4">
          <span>© 2026 Auravibe. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => handleTabChange("terms")}
              className="hover:text-neutral-900 transition-colors cursor-pointer"
            >
              Terms of Service
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => handleTabChange("privacy")}
              className="hover:text-neutral-900 transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <span>•</span>
            <a
              href="mailto:support@auravibe.app"
              className="hover:text-neutral-900 transition-colors"
            >
              support@auravibe.app
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
