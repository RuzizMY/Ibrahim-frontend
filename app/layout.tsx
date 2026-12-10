import type {Metadata, Viewport} from 'next';
import './globals.css';
import { Inter, JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import { AppLayout } from '@/components/layout/AppLayout';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { Toaster } from '@/components/api/toast';
import { siteUrl } from '@/lib/site-url';

// Inter for all interface and content text (STYLING.md §2). JetBrains Mono only
// for real code (editors, log lines, <pre>). The theme maps them onto
// font-sans / font-mono in globals.css.
const sans = Inter({subsets:['latin'],variable:'--font-ui-sans'});
const mono = JetBrains_Mono({subsets:['latin'],variable:'--font-jetbrains'});

// Static on purpose: anything request-scoped here (headers, cookies) would make
// every route dynamic and every client navigation a server round trip.
export const metadata: Metadata = {
    metadataBase: new URL(siteUrl()),
    title: {
      default: 'Ibrahim - Observability Platform',
      template: '%s · Ibrahim',
    },
    description: 'Deep data exploration and dashboard visualization',
    applicationName: 'Ibrahim',
    manifest: '/site.webmanifest',
    icons: {
      icon: [
        { url: '/favicon.ico?v=2', sizes: 'any' },
        { url: '/icon.svg?v=2', type: 'image/svg+xml' },
        { url: '/favicon-16x16.png?v=2', type: 'image/png', sizes: '16x16' },
        { url: '/favicon-32x32.png?v=2', type: 'image/png', sizes: '32x32' },
        { url: '/android-chrome-192x192.png?v=2', type: 'image/png', sizes: '192x192' },
        { url: '/android-chrome-512x512.png?v=2', type: 'image/png', sizes: '512x512' },
      ],
      shortcut: '/favicon.ico?v=2',
      apple: [{ url: '/apple-touch-icon.png?v=2', sizes: '180x180', type: 'image/png' }],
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
      images: [{ url: '/brand/ibrahim-og.png', width: 1200, height: 630, alt: 'Ibrahim' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: 'Ibrahim - Observability Platform',
      description: 'Deep data exploration and dashboard visualization',
      images: ['/brand/ibrahim-og.png'],
    },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#03061b' },
  ],
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en" className={cn("font-sans", sans.variable, mono.variable)} suppressHydrationWarning>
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



