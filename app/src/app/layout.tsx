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
            <svg width="30" height="20" viewBox="0 0 44 28" aria-hidden>
              <path d="M6 22 Q22 -6 38 22" fill="none" stroke="currentColor" strokeWidth="4" />
              <circle cx="6" cy="22" r="4.5" fill="var(--bg)" stroke="currentColor" strokeWidth="3" />
              <circle cx="38" cy="22" r="5.5" fill="var(--accent)" />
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

