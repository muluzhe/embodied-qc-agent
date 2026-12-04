/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#090D16',
        surface: '#111827',
        cyanGlow: '#06B6D4',
        emeraldGlow: '#10B981',
        roseAlert: '#F43F5E',
        slateMuted: '#94A3B8',
      },
      fontFamily: {
        sans: [
          'Inter',
          '"SF Pro Display"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
        mono: ['"SF Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        glowCyan: '0 0 40px -8px rgba(6,182,212,0.45)',
        glowEmerald: '0 0 40px -10px rgba(16,185,129,0.4)',
        card: '0 20px 50px -30px rgba(0,0,0,0.9)',
      },
      animation: {
        'scan-y': 'scanY 2.8s ease-in-out infinite',
        'flow-dash': 'flowDash 2.2s linear infinite',
        'pulse-soft': 'pulseSoft 2.4s ease-in-out infinite',
        float: 'float 6s ease-in-out infinite',
      },
      keyframes: {
        scanY: {
          '0%, 100%': { transform: 'translateY(0%)', opacity: '0.35' },
          '50%': { transform: 'translateY(100%)', opacity: '1' },
        },
        flowDash: {
          to: { strokeDashoffset: '-24' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '0.35' },
          '50%': { opacity: '1' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-8px)' },
        },
      },
    },
  },
  plugins: [],
};
