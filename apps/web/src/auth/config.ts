/** Kinds of account people can sign in with. */
export const PROVIDERS = {
  google: { name: "Google", issuer: "https://accounts.google.com" },
  discord: { name: "Discord", issuer: "https://discord.com" },
} as const;
export type ProviderId = keyof typeof PROVIDERS;
export const PROVIDER_IDS = Object.keys(PROVIDERS) as [
  ProviderId,
  ...ProviderId[],
];

export interface ProviderSettings {
  issuer: URL;
  clientId: string;
  clientSecret: string;
}

/** Undefined if this copy of Arcanum is not registered with the provider. */
export function providerSettings(id: ProviderId): ProviderSettings | undefined {
  const prefix = `AUTH_${id.toUpperCase()}`;
  const clientId = process.env[`${prefix}_ID`];
  const clientSecret = process.env[`${prefix}_SECRET`];
  if (!clientId || !clientSecret) return undefined;
  // Only the browser tests change the issuer.
  const issuer = new URL(
    process.env[`${prefix}_ISSUER`] || PROVIDERS[id].issuer,
  );
  return { issuer, clientId, clientSecret };
}

export const availableProviders = () =>
  PROVIDER_IDS.filter((id) => providerSettings(id) !== undefined);

/**
 * Whether everyone is the same user, without signing in. That is how it works on your own computer until sign-in
 * is set up. Elsewhere it has to be asked for, so that a public server never does it by accident.
 */
export const isSingleUser = () =>
  process.env.ARCANUM_SINGLE_USER === "true" ||
  (process.env.NODE_ENV === "development" && availableProviders().length === 0);

/** Where people reach the site. It is never read from a request, which could name any site. */
export function siteUrl(): URL {
  const url = process.env.SITE_URL;
  if (url) return new URL(url);
  if (process.env.NODE_ENV === "development")
    return new URL("http://localhost:3000");
  throw new Error("Set SITE_URL to the address of this site to use sign-in.");
}

/** A page of this site to go to after signing in. Anything else becomes the home page. */
export function safePath(path: string | null | undefined): string {
  const home = "http://site.invalid";
  if (!path?.startsWith("/") || !URL.canParse(path, home)) return "/";
  const url = new URL(path, home);
  return url.origin === home ? `${url.pathname}${url.search}` : "/";
}
