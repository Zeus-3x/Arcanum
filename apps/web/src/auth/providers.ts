import * as client from "openid-client";
import {
  type ProviderId,
  type ProviderSettings,
  providerSettings,
  siteUrl,
} from "./config.ts";

/** What to check when the browser comes back from a provider. */
export interface Checks {
  state: string;
  nonce: string;
  verifier: string;
}

/** The least each provider lets us ask for. Neither shares an email address. */
const SCOPES: Record<ProviderId, string> = {
  google: "openid",
  discord: "identify",
};

const configurations = new Map<string, Promise<client.Configuration>>();
/** Looks up the provider's addresses once. A failed try is not remembered. */
function configurationOf(settings: ProviderSettings) {
  const { issuer, clientId, clientSecret } = settings;
  const key = `${issuer.href} ${clientId}`;
  const known = configurations.get(key);
  if (known) return known;
  const isTest = issuer.protocol === "http:" && issuer.hostname === "localhost";
  const found = client
    .discovery(issuer, clientId, clientSecret, undefined, {
      ...(isTest && { execute: [client.allowInsecureRequests] }),
      timeout: 10,
    })
    .catch((error) => {
      configurations.delete(key);
      throw error;
    });
  configurations.set(key, found);
  return found;
}

function settingsOf(id: ProviderId): ProviderSettings {
  const settings = providerSettings(id);
  if (!settings) throw new Error(`Sign-in with ${id} is not set up`);
  return settings;
}

/** Where to send the browser to sign in, and what to check when it returns. */
export async function startSignIn(
  id: ProviderId,
): Promise<{ url: URL; checks: Checks }> {
  const config = await configurationOf(settingsOf(id));
  const checks: Checks = {
    state: client.randomState(),
    nonce: client.randomNonce(),
    verifier: client.randomPKCECodeVerifier(),
  };
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: new URL(`/api/auth/callback/${id}`, siteUrl()).href,
    scope: SCOPES[id],
    state: checks.state,
    code_challenge: await client.calculatePKCECodeChallenge(checks.verifier),
    code_challenge_method: "S256",
    // So that people with several accounts, or on a shared computer, choose one.
    ...(id === "google" && { nonce: checks.nonce, prompt: "select_account" }),
  });
  return { url, checks };
}

/** Finishes signing in, and returns the provider's ID for the account. `query` is what the browser came back with. */
export async function finishSignIn(
  id: ProviderId,
  query: string,
  { state, nonce, verifier }: Checks,
): Promise<string> {
  const settings = settingsOf(id);
  const config = await configurationOf(settings);
  const returned = new URL(`/api/auth/callback/${id}`, siteUrl());
  returned.search = query;
  const tokens = await client.authorizationCodeGrant(config, returned, {
    expectedState: state,
    pkceCodeVerifier: verifier,
    ...(id === "google" && { expectedNonce: nonce, idTokenExpected: true }),
  });
  if (id === "google") {
    const subject = tokens.claims()?.sub;
    if (!subject) throw new Error("Google sent no account ID");
    return subject;
  }
  // Discord documents no ID token. The answer also has a name and picture, which we do not keep.
  const response = await client.fetchProtectedResource(
    config,
    tokens.access_token,
    new URL("/api/users/@me", settings.issuer),
    "GET",
  );
  const account: unknown = response.ok ? await response.json() : undefined;
  if (
    typeof account !== "object" ||
    account === null ||
    !("id" in account) ||
    typeof account.id !== "string" ||
    !/^\d{1,25}$/.test(account.id)
  )
    throw new Error("Discord sent no account ID");
  return account.id;
}
