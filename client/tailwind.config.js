/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        pine: { DEFAULT: '#1f4d3f', dark: '#163a30', soft: '#e4eee9' }, // main accent
        saffron: { DEFAULT: '#c98a00', soft: '#fdf1d0' },               // specials
      },
      fontFamily: {
        display: ['Georgia', 'Cambria', 'serif'],
      },
    },
  },
  plugins: [],
};
