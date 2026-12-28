import Link from "next/link";
import { isSingleUser } from "../auth/config.ts";

const PAGES = [
  ["/", "Decks"],
  ["/collection", "Collection"],
  ["/new", "New deck"],
] as const;

export function SiteBar({
  at,
}: {
  at: (typeof PAGES)[number][0] | "/account";
}) {
  return (
    <header className="bar site">
      <b>Arcanum</b>
      <nav aria-label="Main">
        {PAGES.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            aria-current={at === href ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
        {!isSingleUser() && (
          <Link
            href="/account"
            aria-label="Account"
            aria-current={at === "/account" ? "page" : undefined}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
            </svg>
          </Link>
        )}
      </nav>
    </header>
  );
}
