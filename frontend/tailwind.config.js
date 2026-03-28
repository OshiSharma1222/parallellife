/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["Space Grotesk", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"]
      },
      colors: {
        neon: {
          bg: "#05070f",
          panel: "#0b1020",
          line: "#24304d",
          alive: "#00f5a0",
          aliveSoft: "#5affca",
          dead: "#0f1a33",
          text: "#d5ecff",
          subtext: "#8aa6c7"
        }
      },
      boxShadow: {
        neon: "0 0 0 1px rgba(0,245,160,0.35), 0 0 20px rgba(0,245,160,0.28)",
        panel: "0 18px 60px rgba(0,0,0,0.45)"
      }
    }
  },
  plugins: []
};
