import { defineTheme } from "cinecode/theme";

export default defineTheme({
  base: {
    color: {
      background: "#000000",
      foreground: "#ffffff",
      primary: "#ffffff",
      primaryForeground: "#000000",
      secondary: "#1f1f1f",
      secondaryForeground: "#f5f5f5",
      muted: "#262626",
      mutedForeground: "#a3a3a3",
      accent: "#e5e5e5",
      accentForeground: "#171717",
      border: "#3f3f46",
    },
    typography: {
      family: "sans-serif",
      size: 0.04,
      lineHeight: 1.25,
    },
    mix: {
      loudnessTarget: -14,
      truePeakCeiling: -1,
    },
  },
  looks: {},
});
