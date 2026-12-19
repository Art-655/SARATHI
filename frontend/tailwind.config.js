/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        "primary": "#192A51",
        "plum": "#967AA1",
        "plum-accessible": "#6E547A",
        "periwinkle": "#AAA1C8",
        "lavender": "#D5C6E0",
        "blush": "#F5E6E8",
        "background-light": "#FAF8FA",
        "background-dark": "#0D162B",
        "surface-dark": "#13203E",
        "surface-dark-elevated": "#192A51",
        "secondary-text": "#434E6B",
      },
      fontFamily: {
        "display": ["Plus Jakarta Sans", "Noto Sans Devanagari", "system-ui", "sans-serif"],
        "mono": ["JetBrains Mono", "monospace"],
      },
      borderRadius: {
        "DEFAULT": "0.5rem",
        "lg": "0.5rem",
        "xl": "0.75rem",
        "2xl": "1rem",
        "full": "9999px",
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
    require('@tailwindcss/container-queries')
  ],
}
