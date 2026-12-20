import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: { default: "Jaunt: pay BNB Chain from shielded ZEC", template: "%s · Jaunt" },
  description: "Pay any BNB Chain invoice from shielded Zcash. The merchant is paid on chain; your wallet isn't linked to it.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Sets the theme before first paint so the page doesn't flash.
const themeScript = `try{var t=localStorage.getItem("jaunt:theme");if(!t)t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <header className="top">
          <a href="/" className="brand" aria-label="Jaunt home">
            <svg width="24" height="28" viewBox="7 5 33 38" aria-hidden>
              <path d="M7 5 H23 L40 23 H24 Z" fill="currentColor" />
              <path d="M24 25 H40 L23 43 H7 Z" fill="var(--paid)" />
            </svg>
            jaunt
          </a>
          <nav>
            <a href="/app">Create invoice</a>
            <a href="/proof">Proof</a>
            <ThemeToggle />
          </nav>
        </header>
        {children}
        <footer className="foot">
          <span>Jaunt is open source and independent. Swaps by NEAR Intents 1Click. Not affiliated with any wallet named here.</span>
          <a href="https://github.com/phoenix-2203/JAUNT">Code</a>
        </footer>
      </body>
    </html>
  );
}

