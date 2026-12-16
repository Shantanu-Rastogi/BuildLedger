import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#F2F0EB",
        ink: {
          25: "#FAFAF8",
          50: "#F4F2EE",
          100: "#EAE6DF",
          200: "#DFDAD0",
          300: "#C8C2B6",
          400: "#9B958B",
          500: "#6F6A61",
          600: "#524E47",
          700: "#37342F",
          800: "#22201D",
          900: "#141311",
          950: "#0B0A09",
        },
        brand: {
          50: "#FFF5F0",
          100: "#FFE6D9",
          200: "#FFC9AD",
          300: "#FFA377",
          400: "#F9763C",
          500: "#EE5A1F",
          600: "#D64810",
          700: "#B2380C",
          800: "#8E2E11",
          900: "#722712",
        },
      },
      fontFamily: {
        sans: [
          '"Geist Variable"',
          "Geist",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          '"Segoe UI"',
          "sans-serif",
        ],
        display: ['"Instrument Serif"', "ui-serif", "Georgia", "serif"],
        mono: [
          '"Geist Mono Variable"',
          '"Geist Mono"',
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
      fontSize: {
        "2xs": ["11px", "16px"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(20, 19, 17, 0.04), 0 1px 3px rgba(20, 19, 17, 0.02)",
        lift: "0 16px 36px -14px rgba(20, 19, 17, 0.16), 0 2px 6px rgba(20, 19, 17, 0.04)",
        sheet: "0 1px 0 rgba(20, 19, 17, 0.04), 0 28px 60px -36px rgba(20, 19, 17, 0.24)",
        pop: "0 28px 70px -18px rgba(20, 19, 17, 0.28), 0 0 0 1px rgba(20, 19, 17, 0.05)",
        glow: "0 12px 32px -10px rgba(238, 90, 31, 0.55)",
      },
      transitionTimingFunction: {
        "out-expo": "cubic-bezier(0.16, 1, 0.3, 1)",
        spring: "cubic-bezier(0.34, 1.4, 0.64, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
