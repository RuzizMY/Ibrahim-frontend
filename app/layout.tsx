import type {Metadata, Viewport} from 'next';
import './globals.css';
import { Figtree, JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import { AppLayout } from '@/components/layout/AppLayout';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { Toaster } from '@/components/api/toast';
import { resolveSiteUrl } from '@/lib/site-url';

// Figtree for all interface and content text — rounded, open and easy to read
// at 12–13px, so a dense console still reads like a product rather than a
// readout. JetBrains Mono only for real code (editors, log lines, <pre>).
// The theme maps them onto font-sans / font-mono in globals.css.
const sans = Figtree({subsets:['latin'],variable:'--font-ui-sans'});
const mono = JetBrains_Mono({subsets:['latin'],variable:'--font-jetbrains'});

// Resolved per request, so one build serves every domain this frontend is hosted on.
// NEXT_PUBLIC_SITE_URL, when set, pins it instead.
export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = await resolveSiteUrl();
  return {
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
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbfbfd' },
    { media: '(prefers-color-scheme: dark)', color: '#07080A' },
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
