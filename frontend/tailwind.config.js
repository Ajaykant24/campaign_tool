/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  // Only apply hover: styles on devices that truly support hover (desktop mouse).
  // On touch screens the browser leaves :hover "stuck" on the last-tapped element
  // until you tap elsewhere, which made a scrolled-past submission row keep an
  // orange hover-border and look "selected". This scopes hover to real pointers.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      colors: {
        brand: {
          orange: '#FF6B00',
          'orange-dim': '#CC5500',
          'orange-glow': '#FF8C3A',
        },
        dark: {
          bg: '#0A0A0A',
          card: '#111111',
          border: '#1E1E1E',
          muted: '#2A2A2A',
          text: '#999999',
        }
      },
      fontFamily: {
        display: ['"Space Mono"', 'monospace'],
        body: ['"DM Sans"', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
