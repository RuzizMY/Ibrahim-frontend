import type {Metadata, Viewport} from 'next';
import './globals.css';
import { Geist, Inter } from "next/font/google";
import { cn } from "@/lib/utils";
import { AppLayout } from '@/components/layout/AppLayout';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { Toaster } from '@/components/api/toast';

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

// The chrome (sidebar, topbar, tabs) wears Inter rather than the content face:
// it is the interface-type standard every operations product a user already has
// open is set in, its 13px rendering is what the rail is built on, and its
// tighter caps make a dense nav read as one system instead of large prose.
const inter = Inter({subsets:['latin'],variable:'--font-ui'});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3003';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Ibrahim - Observability Platform',
    template: '%s · Ibrahim',
  },
  description: 'Deep data exploration and dashboard visualization',
  applicationName: 'Ibrahim',
  manifest: '/site.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-16x16.png', type: 'image/png', sizes: '16x16' },
      { url: '/favicon-32x32.png', type: 'image/png', sizes: '32x32' },
      { url: '/android-chrome-192x192.png', type: 'image/png', sizes: '192x192' },
      { url: '/android-chrome-512x512.png', type: 'image/png', sizes: '512x512' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'Ibrahim',
    statusBarStyle: 'black-translucent',
  },
  openGraph: {
    type: 'website',
    siteName: 'Ibrahim',
    title: 'Ibrahim - Observability Platform',
    description: 'Deep data exploration and dashboard visualization',
    url: '/',
    images: [{ url: '/android-chrome-512x512.png', width: 512, height: 512, alt: 'Ibrahim' }],
  },
  twitter: {
    card: 'summary',
    title: 'Ibrahim - Observability Platform',
    description: 'Deep data exploration and dashboard visualization',
    images: ['/android-chrome-512x512.png'],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbfbfd' },
    { media: '(prefers-color-scheme: dark)', color: '#111318' },
  ],
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable, inter.variable)} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <ThemeProvider>
          <QueryProvider>
            <AuthProvider>
              <AppLayout>{children}</AppLayout>
              <Toaster />
            </AuthProvider>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
