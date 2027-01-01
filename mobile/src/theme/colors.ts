export interface ThemePalette {
  mode: "dark" | "light";
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  fg: string;
  muted: string;
  accent: string;
  accentSoft: string;
  navBg: string;
  danger: string;
  success: string;
}

export const DARK_PALETTE: ThemePalette = {
  mode: "dark",
  bg: "#0b0c10",
  surface: "#14161d",
  surfaceAlt: "#1d202b",
  border: "rgba(255, 255, 255, 0.10)",
  fg: "#f4f5f8",
  muted: "#a6adbe",
  accent: "#f43f5e",
  accentSoft: "rgba(244, 63, 94, 0.16)",
  navBg: "#101218",
  danger: "#fb7185",
  success: "#34d399",
};

// Eye-friendly soft slate Light Mode (matches Auravibe web Light Mode)
export const LIGHT_PALETTE: ThemePalette = {
  mode: "light",
  bg: "#e7eaef",
  surface: "#f6f7fa",
  surfaceAlt: "#dce1ea",
  border: "rgba(15, 23, 42, 0.12)",
  fg: "#161a22",
  muted: "#454e5e",
  accent: "#e11d48",
  accentSoft: "rgba(225, 29, 72, 0.12)",
  navBg: "#f6f7fa",
  danger: "#e11d48",
  success: "#059669",
};
