import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy" };
export const dynamic = "force-dynamic";

/** Keep this true: change it together with what we store, where, and for how long. */
export default function PrivacyPage() {
  const email = process.env.CONTACT_EMAIL;
  return (
    <>
      <header className="bar site">
        <b>Arcanum</b>
        <nav aria-label="Main">
          <Link href="/">Home</Link>
        </nav>
      </header>
      <main className="page prose">
        <h1>Privacy policy</h1>
        <p className="note">Last changed on December 27, 2026.</p>
        <p>
          Arcanum is a free deck builder. We keep what it needs to work, and
          nothing to learn who you are. There are no ads and no tracking, and we
          do not sell or share your data.
        </p>
        <h2>What we keep</h2>
        <ul>
          <li>
            <b>How you sign in:</b> the ID number of your Google or Discord
            account. They may show that they share your name and picture with
            us. We do not keep those, and we do not ask for your email address.
          </li>
          <li>
            <b>Your decks:</b> their cards, names, settings and history.
          </li>
          <li>
            <b>Your collection:</b> the cards you import, with what the file
            says about them, such as condition, binder and price paid. Also the
            names of the files.
          </li>
          <li>
            <b>Where you are signed in:</b> when you signed in on each browser,
            and when that ends.
          </li>
        </ul>
        <p>
          If something breaks, our server may note the error. We do not keep a
          record of the pages you visit or of your IP address.
        </p>
        <h2>Cookies</h2>
        <p>
          One cookie keeps you signed in. Another one lasts up to ten minutes
          while you sign in. We use no others.
        </p>
        <h2>Who else is involved</h2>
        <ul>
          <li>
            <b>Hetzner</b> runs our server, which is in Germany. Your data is
            stored there.
          </li>
          <li>
            <b>Google or Discord</b> knows that you signed in to Arcanum, if you
            use it to sign in.
          </li>
          <li>
            <b>Scryfall</b> hosts the card pictures. Your browser loads them
            from there, so Scryfall sees your IP address and which pictures you
            load.
          </li>
        </ul>
        <h2>Your choices</h2>
        <p>
          On your <Link href="/account">account page</Link> you can download
          everything we keep about you, or delete it. Deleting works at once.
          Copies in our backups are gone within 30 days.
        </p>
        <h2>Questions</h2>
        <p>
          {email ? (
            <>
              Write to <a href={`mailto:${email}`}>{email}</a>.
            </>
          ) : (
            <>
              Ask on{" "}
              <a href="https://github.com/Zeus-3x/Arcanum/issues">GitHub</a>.
              Everyone can read what you write there.
            </>
          )}{" "}
          If we change this policy, we change the date at the top.
        </p>
      </main>
    </>
  );
}
