import { heroui } from '@heroui/theme';

// Compiled into index.css?inline and adopted exclusively in our shadow roots.
export default {
  content: [
    './src/**/*.{js,ts,jsx,tsx}',
    './node_modules/@heroui/theme/dist/**/*.{js,ts,jsx,tsx}',
  ],
  darkMode: 'class',
  plugins: [heroui()],
};
