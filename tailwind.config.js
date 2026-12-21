const token = (name) => `rgb(var(--le-${name}) / <alpha-value>)`

export default {
  content: ['./src/editor/**/*.vue'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: token('ink-950'),
          900: token('ink-900'),
          800: token('ink-800'),
          700: token('ink-700'),
          600: token('ink-600'),
          500: token('ink-500'),
        },
        line: token('line'),
        fog: token('fog'),
        mist: token('mist'),
        sun: { DEFAULT: token('sun'), edge: token('sun-edge') },
        pool: { DEFAULT: token('pool'), edge: token('pool-edge') },
        mint: { DEFAULT: token('mint'), edge: token('mint-edge') },
        coral: { DEFAULT: token('coral'), edge: token('coral-edge') },
        grape: { DEFAULT: token('grape'), edge: token('grape-edge') },
      },
      fontFamily: {
        display: ['var(--le-font-display)'],
        sans: ['var(--le-font-sans)'],
        mono: ['var(--le-font-mono)'],
      },
      borderRadius: {
        chunk: 'var(--le-radius-chunk)',
      },
      keyframes: {
        'le-float': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        'le-pop': {
          '0%': { transform: 'scale(.92)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'le-shine': {
          '0%': { transform: 'translateX(-120%) skewX(-20deg)' },
          '100%': { transform: 'translateX(220%) skewX(-20deg)' },
        },
      },
      animation: {
        'le-float': 'le-float 5s ease-in-out infinite',
        'le-pop': 'le-pop .22s cubic-bezier(.2,1.4,.4,1) both',
        'le-shine': 'le-shine 2.8s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
