/**
 * AuraVibe Logo — SVG soundwave icon + wordmark + tagline
 *
 * Matches the brand logo: coral-pink equalizer bars with outer dots,
 * neon glow, bold "AuraVibe" wordmark, and "Your Sound. Your Space." tagline.
 */

/**
 * Standalone soundwave icon (SVG).
 *
 * @param {number}  size      - Width/height in px (default 32)
 * @param {string}  className - Extra classes forwarded to <svg>
 * @param {boolean} glow      - Enable neon blur glow (default true)
 */
export function LogoIcon({ size = 32, className = "", glow = true }) {
  // Unique IDs so multiple instances don't collide
  const uid = `av-${size}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-grad`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FF3366" />
          <stop offset="100%" stopColor="#FF6584" />
        </linearGradient>
        {glow && (
          <filter id={`${uid}-glow`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        )}
      </defs>

      {/*
        Layout (left → right):
        dot · bar1 · bar2 · bar3 · bar4 · bar5 · dot

        Heights chosen to match the reference image waveform.
      */}
      <g
        filter={glow ? `url(#${uid}-glow)` : undefined}
        fill={`url(#${uid}-grad)`}
      >
        {/* Left dot */}
        <circle cx="12" cy="50" r="4" />

        {/* Bar 1 — medium-short */}
        <rect x="24" y="33" width="7" height="34" rx="3.5" />

        {/* Bar 2 — tallest */}
        <rect x="37" y="18" width="7" height="64" rx="3.5" />

        {/* Bar 3 — medium */}
        <rect x="50" y="28" width="7" height="44" rx="3.5" />

        {/* Bar 4 — tall */}
        <rect x="63" y="22" width="7" height="56" rx="3.5" />

        {/* Bar 5 — short */}
        <rect x="76" y="36" width="7" height="28" rx="3.5" />

        {/* Right dot */}
        <circle cx="90" cy="50" r="4" />
      </g>
    </svg>
  );
}

/**
 * Full brand logo: icon + "AuraVibe" wordmark + optional tagline.
 *
 * @param {"sm"|"md"|"lg"} size        - Preset size (default "md")
 * @param {boolean}        showTagline - Show "Your Sound. Your Space." (default true)
 * @param {boolean}        iconOnly    - Render just the icon, no text (default false)
 * @param {string}         className   - Extra classes on outer wrapper
 */
export function Logo({
  size = "md",
  showTagline = true,
  iconOnly = false,
  className = "",
}) {
  const config = {
    sm: { icon: 36, text: "text-xl", tagline: "text-[10px]" },
    md: { icon: 44, text: "text-2xl", tagline: "text-[11px]" },
    lg: { icon: 52, text: "text-3xl", tagline: "text-xs" },
  };

  const c = config[size] || config.md;

  if (iconOnly) {
    return <LogoIcon size={c.icon} className={className} />;
  }

  return (
    <div className={`flex items-center gap-2.5 select-none antialiased ${className}`}>
      <LogoIcon size={c.icon} />
      <div className="flex flex-col min-w-0">
        <span
          className={`font-display font-bold leading-tight tracking-tight ${c.text}`}
        >
          <span className="text-[#FF3366]">Music</span>
        </span>
        {showTagline && (
          <span
            className={`text-zinc-400 font-medium tracking-tight whitespace-nowrap ${c.tagline}`}
          >
            Your Sound. Your Space.
          </span>
        )}
      </div>
    </div>
  );
}

export default Logo;
