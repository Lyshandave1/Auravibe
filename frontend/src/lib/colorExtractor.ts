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
  const nr = Math.round(Math.min(255, Math.max(0, avg + (r - avg) * boost)));
  const ng = Math.round(Math.min(255, Math.max(0, avg + (g - avg) * boost)));
  const nb = Math.round(Math.min(255, Math.max(0, avg + (b - avg) * boost)));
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
            (p) => Math.abs(p.r - c.r) + Math.abs(p.g - c.g) + Math.abs(p.b - c.b) < 95
          );
          if (!tooClose) picked.push(c);
        }
        while (picked.length < 3) {
          const fallbackIdx = Math.min(candidates.length - 1, picked.length * Math.floor(candidates.length / 3));
          picked.push(candidates[fallbackIdx] || candidates[0]);
        }

        resolve([
          formatRgbaBoosted(picked[0].r, picked[0].g, picked[0].b, 0.62),
          formatRgbaBoosted(picked[1].r, picked[1].g, picked[1].b, 0.55),
          formatRgbaBoosted(picked[2].r, picked[2].g, picked[2].b, 0.48),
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

