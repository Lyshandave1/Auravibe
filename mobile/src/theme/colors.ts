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
  bg: "#080808",
  surface: "#111111",
  surfaceAlt: "#1a1a1a",
  border: "rgba(255, 255, 255, 0.08)",
  fg: "#ffffff",
  muted: "#a1a1aa",
  accent: "#8467F2",
  accentSoft: "rgba(132, 103, 242, 0.16)",
  navBg: "#0e0e0e",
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
  accent: "#6547D8",
  accentSoft: "rgba(101, 71, 216, 0.11)",
  navBg: "#f6f7fa",
  danger: "#e11d48",
  success: "#059669",
};
