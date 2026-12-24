import type {Metadata} from 'next';
import './globals.css';
import { Toaster } from "@/components/ui/toaster"
import { AuthProvider } from "@/hooks/use-auth"
import { ThemeProvider } from "@/hooks/use-theme"
import { FirebaseErrorListener } from "@/components/FirebaseErrorListener"
import { GlobalEffects } from "@/components/effects/GlobalEffects"
import { InspectGuard } from "@/components/effects/InspectGuard"

export const metadata: Metadata = {
  title: 'Gramin TV Admin | IPTV Management',
  description: 'Professional IPTV Administration Panel for Gramin TV',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                const storedTheme = localStorage.getItem('gramin_tv_theme');
                if (storedTheme === 'dark') {
                  document.documentElement.classList.remove('light');
                  document.documentElement.classList.add('dark');
                  document.documentElement.setAttribute('data-theme', 'dark');
                } else {
                  document.documentElement.classList.remove('dark');
                  document.documentElement.classList.add('light');
                  document.documentElement.setAttribute('data-theme', 'light');
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="font-body selection:bg-primary/20 selection:text-foreground">
        <ThemeProvider>
          <AuthProvider>
            <InspectGuard />
            <GlobalEffects />
            {children}
            <Toaster />
            <FirebaseErrorListener />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
