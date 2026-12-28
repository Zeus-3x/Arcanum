import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Arcanum", template: "%s · Arcanum" },
  description: "Commander deck builder",
};

export const viewport: Viewport = {
  themeColor: "#14201a",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <footer>
          Arcanum is unofficial Fan Content permitted under the Fan Content
          Policy. Not approved/endorsed by Wizards. Portions of the materials
          used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
          Card data and images come from Scryfall, which does not endorse
          Arcanum. Combos come from{" "}
          <a href="https://commanderspellbook.com">Commander Spellbook</a>.{" "}
          <a href="/privacy">Privacy policy</a>
        </footer>
      </body>
    </html>
  );
}
