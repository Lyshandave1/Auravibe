/**
 * Lightweight browser color extractor to sample dominant vibrant and ambient hues
 * from an album artwork image using an offscreen canvas.
 * Falls back to default warm/accent tones if CORS restricts image data access.
 */
const DEFAULT_PALETTE: [string, string] = [
  "rgba(225, 29, 72, 0.45)", // Vibrant primary accent
  "rgba(147, 51, 234, 0.35)", // Ambient secondary accent
];

export function extractPaletteFromImage(url: string): Promise<[string, string]> {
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

        // Sample corner and center pixels
        const r1 = data[0];
        const g1 = data[1];
        const b1 = data[2];

        const lastIdx = data.length - 4;
        const r2 = data[lastIdx];
        const g2 = data[lastIdx + 1];
        const b2 = data[lastIdx + 2];

        // Slightly boost brightness/saturation if color is too dark
        const boost = (r: number, g: number, b: number, alpha: number) => {
          const max = Math.max(r, g, b);
          if (max < 40) {
            return `rgba(${r + 50}, ${g + 50}, ${b + 60}, ${alpha})`;
          }
          return `rgba(${r}, ${g}, ${b}, ${alpha})`;
        };

        const c1 = boost(r1, g1, b1, 0.55);
        const c2 = boost(r2, g2, b2, 0.45);

        resolve([c1, c2]);
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };

    img.onerror = () => {
      resolve(DEFAULT_PALETTE);
    };
  });
}

