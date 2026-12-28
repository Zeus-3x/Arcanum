# ADR 0002: Signing in

- Status: Proposed
- Date: 2026-12-27

## Context

Decks and collections must be private once Arcanum runs on a public server. The product is free, so running accounts should cost little work and hold little personal data.

## Decision

**People sign in with Google or Discord.** There are no passwords to store, reset or leak, and no email to send. Discord is where many Magic groups already talk. A person can connect both to one account.

**We keep one ID number per connected account, and nothing else about the person.** We ask Google only for `openid`, and Discord only for `identify`, its smallest scope that says who someone is. Discord also sends a name and picture, which we ignore. Neither sends an email address. Accounts are never matched by email, so nobody can take one over with a recycled address.

**`openid-client` speaks to the providers; sessions are ours.** It is a certified OpenID Connect client with two small dependencies, and does the parts that are easy to get wrong: PKCE, `state`, `nonce`, issuer and signature checks. A full framework such as Better Auth or Auth.js would add its own tables, routes and many features we do not need. What remains is short:

- A session is a random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie, with the `__Host-` prefix over HTTPS. The database has only its SHA-256 hash.
- Sessions end after 30 days away, on sign-out, on "Sign out on all devices", or with the account.
- Signing in starts from a server action, which Next.js refuses for requests from other sites. The answer must match a short-lived cookie in the same browser, and works once.
- After signing in, people only go to pages of this site.
- The site's own address comes from `SITE_URL`, never from a request.

**Without sign-in settings, a copy on your own computer has one user.** When sign-in is set up there, the first person to sign in keeps the decks made before. That only happens in development mode, as on a public server the first person could be a stranger. A production server without settings shares nothing unless `ARCANUM_SINGLE_USER=true`.

**People can download everything we store about them, and delete it.** Deleting is immediate and includes every deck, its history and the collection. Backups will need a time limit, to be set when hosting is chosen.

## Consequences

- Someone who loses their Google or Discord account loses their decks, unless they connected both. We have no email address to help them with.
- We cannot write to users.
- `apps/web/src/private.integration.test.ts` calls every private route and action as a signed-out visitor and as another user. A new one fails that test until it is covered.
- Google needs a public home page, a privacy policy and a domain we own before everyone can sign in. Those come with hosting.
