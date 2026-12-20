import type { Metadata } from "next";
import { Builder } from "./Builder";

export const metadata: Metadata = { title: "Build with the SDK", description: "Add pay-from-shielded-ZEC to your own app with the Jaunt TypeScript SDK." };

export default function BuildPage() {
  return (
    <main className="page">
      <p className="eyebrow">@jaunt/sdk · TypeScript · viem</p>
      <h1 className="statement">
        Pay from shielded ZEC, in your own app. <span>One function finds the address, one builds the swap.</span>
      </h1>
      <Builder />
    </main>
  );
}
