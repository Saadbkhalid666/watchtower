const c = (v) => `rgb(var(--${v}) / <alpha-value>)`;
module.exports = {
  content: ['./src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: { bg: c('bg'), bg2: c('bg2'), card: c('card'), elev: c('elev'), accent: c('accent'), accent2: c('accent2'),
        ink: c('text'), ink2: c('text2'), mute: c('muted'), ok: c('ok'), warn: c('warn'), err: c('err'), line: 'rgba(255,255,255,0.08)' },
      borderRadius: { xl: '14px', '2xl': '18px' },
      keyframes: { up: { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'none' } } },
      animation: { up: 'up .35s ease-out both' },
    },
  },
  plugins: [],
};
