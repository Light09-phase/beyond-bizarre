import { Anton, Barlow_Condensed } from 'next/font/google';

// Display face for the cut-out title, menu items and buttons
export const anton = Anton({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-anton',
  display: 'swap',
});

// Condensed UI face for small labels
export const barlow = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-barlow',
  display: 'swap',
});
