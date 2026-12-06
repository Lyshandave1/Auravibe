import React, { useId } from "react";

export interface LogoIconProps {
  size?: number;
  className?: string;
  glow?: boolean;
}

export function LogoIcon({ size = 32, className = "", glow = true }: LogoIconProps) {
  const reactId = useId().replace(/:/g, "-");
  const uid = `av-logo-${size}-${reactId}`;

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
      </defs>

      <g fill={`url(#${uid}-grad)`} stroke="#FF3366" strokeWidth="0.5">
        <circle cx="12" cy="50" r="4" />
        <rect x="24" y="33" width="7" height="34" rx="3.5" />
        <rect x="37" y="18" width="7" height="64" rx="3.5" />
        <rect x="50" y="28" width="7" height="44" rx="3.5" />
        <rect x="63" y="22" width="7" height="56" rx="3.5" />
        <rect x="76" y="36" width="7" height="28" rx="3.5" />
        <circle cx="90" cy="50" r="4" />
      </g>
    </svg>
  );
}

export interface LogoProps {
  size?: "sm" | "md" | "lg";
  showTagline?: boolean;
  iconOnly?: boolean;
  className?: string;
}

export function Logo({
  size = "md",
  showTagline = true,
  iconOnly = false,
  className = "",
}: LogoProps) {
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
        <span className={`font-display font-bold leading-tight tracking-tight ${c.text}`}>
          <span className="text-[#FF3366]">Aura</span>
          <span className="text-foreground">vibe</span>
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
