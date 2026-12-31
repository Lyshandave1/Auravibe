/**
 * Lightweight browser color extractor to sample 3 distinct vibrant and ambient hues
 * from an album artwork image using an offscreen canvas.
 * Falls back to default warm/accent tones if CORS restricts image data access.
 */
const DEFAULT_PALETTE: [string, string, string] = [
  "rgba(225, 29, 72, 0.55)",
  "rgba(147, 51, 234, 0.48)",
  "rgba(56, 189, 248, 0.42)",
];

interface SampleColor {
  r: number;
  g: number;
  b: number;
  score: number;
}

function formatRgbaBoosted(r: number, g: number, b: number, alpha: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // Lift overly dark or muddy tones so radial mesh orbs glow crisply against dark glass
  if (max < 55) {
    return `rgba(${Math.min(255, r + 65)}, ${Math.min(255, g + 55)}, ${Math.min(255, b + 75)}, ${alpha})`;
  }
  const boost = max === min ? 1 : 1.15;
  const avg = (r + g + b) / 3;
  let nr = Math.round(Math.min(255, Math.max(0, avg + (r - avg) * boost)));
  let ng = Math.round(Math.min(255, Math.max(0, avg + (g - avg) * boost)));
  let nb = Math.round(Math.min(255, Math.max(0, avg + (b - avg) * boost)));

  // Cap overly bright/yellow/white luminance so white lyrics & controls always stay high-contrast
  const lum = (nr * 0.299 + ng * 0.587 + nb * 0.114) / 255;
  if (lum > 0.62) {
    const scale = 0.62 / lum;
    nr = Math.round(nr * scale);
    ng = Math.round(ng * scale);
    nb = Math.round(nb * scale);
  }

  return `rgba(${nr}, ${ng}, ${nb}, ${alpha})`;
}

export function extractPaletteFromImage(url: string): Promise<[string, string, string]> {
  return new Promise((resolve) => {
    if (!url) return resolve(DEFAULT_PALETTE);

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(DEFAULT_PALETTE);

        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        const candidates: SampleColor[] = [];

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 128) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
          // Prefer rich mid-tone saturated colors over pure black or clipped white
          const lumWeight = lum > 0.12 && lum < 0.9 ? 1.0 : 0.35;
          const score = (sat * 2.2 + lum * 0.4) * lumWeight;
          candidates.push({ r, g, b, score });
        }

        if (candidates.length === 0) return resolve(DEFAULT_PALETTE);
        candidates.sort((a, b) => b.score - a.score);

        const picked: SampleColor[] = [candidates[0]];
        for (const c of candidates) {
          if (picked.length >= 3) break;
          const tooClose = picked.some(
            (p) => Math.abs(p.r - c.r) + Math.abs(p.g - c.g) + Math.abs(p.b - c.b) < 85
          );
          if (!tooClose) picked.push(c);
        }
        while (picked.length < 3) {
          const fallbackIdx = Math.min(
            candidates.length - 1,
            picked.length * Math.floor(candidates.length / 3)
          );
          picked.push(candidates[fallbackIdx] || candidates[0]);
        }

        // Check if artwork is monochrome/grayscale (e.g. B&W photo covers)
        const avgSat =
          picked.reduce((acc, c) => {
            const mx = Math.max(c.r, c.g, c.b);
            const mn = Math.min(c.r, c.g, c.b);
            return acc + (mx === 0 ? 0 : (mx - mn) / mx);
          }, 0) / picked.length;

        if (avgSat < 0.14) {
          // Cinematic monochrome light-and-shadow orbs so B&W covers have clearly visible liquid motion
          resolve([
            "rgba(188, 194, 208, 0.56)",
            "rgba(24, 28, 38, 0.82)",
            "rgba(128, 136, 152, 0.54)",
          ]);
          return;
        }

        // Ensure visible tonal separation between the 3 orbs even on single-color covers
        const p0 = picked[0];
        const p1 = picked[1];
        const p2 = picked[2];
        const spread01 = Math.abs(p0.r - p1.r) + Math.abs(p0.g - p1.g) + Math.abs(p0.b - p1.b);
        const spread02 = Math.abs(p0.r - p2.r) + Math.abs(p0.g - p2.g) + Math.abs(p0.b - p2.b);

        const orb2 =
          spread01 < 75
            ? {
                r: Math.max(12, Math.round(p0.r * 0.42)),
                g: Math.max(12, Math.round(p0.g * 0.42)),
                b: Math.max(18, Math.round(p0.b * 0.52)),
              }
            : p1;

        const orb3 =
          spread02 < 75
            ? {
                r: Math.min(220, Math.round(p0.r * 0.85 + 32)),
                g: Math.min(220, Math.round(p0.g * 0.78 + 20)),
                b: Math.min(235, Math.round(p0.b * 1.05 + 38)),
              }
            : p2;

        resolve([
          formatRgbaBoosted(p0.r, p0.g, p0.b, 0.68),
          formatRgbaBoosted(orb2.r, orb2.g, orb2.b, 0.66),
          formatRgbaBoosted(orb3.r, orb3.g, orb3.b, 0.58),
        ]);
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };

    img.onerror = () => {
      resolve(DEFAULT_PALETTE);
    };
  });
}

