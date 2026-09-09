/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#0b0f17",
        surface: "#0f1523",
        card: "#121a29",
        border: "#1f2937",
        "border-hover": "#273043",
        primary: "#3b82f6",
        success: "#22c55e",
        warning: "#f59e0b",
        danger: "#ef4444",
        ai: "#a855f7",
        "info-soft": "#60a5fa",
        "text-primary": "#e5e7eb",
        "text-secondary": "#9ca3af",
        "text-muted": "#6b7280",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px 0 rgba(0, 0, 0, 0.4)",
        glow: "0 0 12px 0 var(--tw-shadow-color)",
      },
    },
  },
  plugins: [],
};
