import Link from "next/link";

const PAGES = [
  ["/", "Decks"],
  ["/collection", "Collection"],
  ["/new", "New deck"],
] as const;

export function SiteBar({ at }: { at: (typeof PAGES)[number][0] }) {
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
      </nav>
    </header>
  );
}
