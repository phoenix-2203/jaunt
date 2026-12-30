import type { Metadata, Viewport } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/martian-mono";
import "../styles/tokens.css";
import "./globals.css";
import { ThemeToggle } from "@/components/ThemeToggle";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://jauntpay.vercel.app";
const REPO = "https://github.com/phoenix-2203/JAUNT";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Jaunt · Pay BNB Chain invoices from shielded ZEC", template: "%s · Jaunt" },
  description: "Pay any BNB Chain invoice from shielded ZEC. Noir sends it, NEAR Intents swaps it, a one-time address pays it. The merchant is paid on chain; your wallet isn't.",
  openGraph: { type: "website", siteName: "Jaunt", images: [{ url: "/og.png", width: 1200, height: 630, alt: "Jaunt: shielded ZEC departs, BNB Chain invoice arrives paid" }] },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#080d10" },
  ],
};

// Sets the theme before first paint so the page doesn't flash.
const themeScript = `document.documentElement.classList.add("js");try{var t=localStorage.getItem("jaunt:theme");if(!t)t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <header className="top">
        <div className="top-inner">
          <a href="/" className="brand" aria-label="Jaunt home">
            <svg width="22" height="26" viewBox="7 5 33 38" aria-hidden>
              <path d="M7 5 H23 L40 23 H24 Z" fill="currentColor" />
              <path d="M24 25 H40 L23 43 H7 Z" fill="var(--paid)" />
            </svg>
            jaunt
          </a>
          <nav>
            <a href="/#how">How it works</a>
            <a href="/#agents">AI agents</a>
            <a href="/proof">Proof</a>
            <a href="/build">Build</a>
            <a className="keep btn primary" href="/app">
              Create invoice
            </a>
            <ThemeToggle />
          </nav>
        </div>
        </header>
        {children}
        <footer className="foot">
          <div className="wrap foot-inner">
            <div>
              <a href="/" className="brand brand-foot" aria-label="Jaunt home">
                <svg width="18" height="21" viewBox="7 5 33 38" aria-hidden>
                  <path d="M7 5 H23 L40 23 H24 Z" fill="currentColor" />
                  <path d="M24 25 H40 L23 43 H7 Z" fill="var(--paid)" />
                </svg>
                jaunt
              </a>
              <p>
                Pay BNB Chain invoices from shielded ZEC. Open source (MIT) and independent; not affiliated with NEAR, Noir, Zcash or BNB Chain. Built for the BNB Privacy
                Hackathon, ZEC to BNB track. Not audited: use small amounts.
              </p>
            </div>
            <div>
              <h4>Product</h4>
              <a href="/app">Create invoice</a>
              <a href="/#how">How it works</a>
              <a href="/#agents">AI agents</a>
              <a href="/proof">Proof</a>
              <a href="/build">Build with the SDK</a>
            </div>
            <div>
              <h4>Code</h4>
              <a href={REPO}>GitHub</a>
              <a href={`${REPO}/blob/main/CLAIMS.md`}>Claims</a>
              <a href={`${REPO}/blob/main/PRIVACY.md`}>Privacy</a>
            </div>
            <div>
              <h4>Data</h4>
              <a href="https://docs.near-intents.org/" target="_blank" rel="noreferrer">
                Quotes: NEAR Intents 1Click
              </a>
              <a href="https://bscscan.com/address/0xd5b568f29b84069B6A7AAEAD12b95db4D2340A65" target="_blank" rel="noreferrer">
                Invoices: BNB Chain
              </a>
              <a href="https://messari.io/report/zcash-token-holder-report-q3-2026" target="_blank" rel="noreferrer">
                Shielded pool: Messari
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
