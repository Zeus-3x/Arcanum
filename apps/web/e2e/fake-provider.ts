import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

interface Grant {
  subject: string;
  client: string;
  redirect: string;
  challenge: string;
  nonce: string | null;
}

/**
 * Stands in for Google and Discord in tests. It is as strict as they are: a code works once, for the app and
 * address it was made for, and only with the right secret and PKCE verifier.
 */
export async function startFakeProvider(port: number) {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "RS256" };
  const issuer = `http://localhost:${port}`;
  const grants = new Map<string, Grant>();
  const tokens = new Map<string, string>();

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", issuer);
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (url.pathname === "/.well-known/openid-configuration")
      return json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname === "/keys") return json({ keys: [jwk] });
    if (url.pathname === "/authorize") {
      const get = (name: string) => url.searchParams.get(name);
      const redirect = new URL(get("redirect_uri") ?? "");
      redirect.searchParams.set("state", get("state") ?? "");
      const subject = get("account");
      if (subject === "nobody")
        redirect.searchParams.set("error", "access_denied");
      else if (subject) {
        const code = randomUUID();
        grants.set(code, {
          subject,
          client: get("client_id") ?? "",
          redirect: get("redirect_uri") ?? "",
          challenge: get("code_challenge") ?? "",
          nonce: get("nonce"),
        });
        redirect.searchParams.set("code", code);
      } else {
        // A person types which account to use.
        const hidden = [...url.searchParams]
          .map(
            ([name, value]) =>
              `<input type=hidden name=${name} value="${value}">`,
          )
          .join("");
        response.writeHead(200, { "content-type": "text/html" });
        return response.end(
          `<form>${hidden}<label>Account <input name=account></label><button>Allow</button></form>`,
        );
      }
      response.writeHead(302, { location: redirect.href });
      return response.end();
    }
    if (url.pathname === "/token") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const form = new URLSearchParams(body);
      const code = form.get("code") ?? "";
      const grant = grants.get(code);
      grants.delete(code);
      const challenge = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      if (
        !grant ||
        form.get("client_id") !== grant.client ||
        form.get("client_secret") !== "secret" ||
        form.get("redirect_uri") !== grant.redirect ||
        challenge !== grant.challenge
      )
        return json({ error: "invalid_grant" }, 400);
      const token = randomUUID();
      tokens.set(token, grant.subject);
      return json({
        access_token: token,
        token_type: "Bearer",
        expires_in: 60,
        // Discord sends none.
        ...(grant.client === "google" && {
          id_token: await new SignJWT(grant.nonce ? { nonce: grant.nonce } : {})
            .setProtectedHeader({ alg: "RS256", kid: "test" })
            .setIssuer(issuer)
            .setAudience(grant.client)
            .setSubject(grant.subject)
            .setIssuedAt()
            .setExpirationTime("1m")
            .sign(privateKey),
        }),
      });
    }
    if (url.pathname === "/api/users/@me") {
      const subject = tokens.get(
        request.headers.authorization?.replace("Bearer ", "") ?? "",
      );
      return subject
        ? json({ id: subject, username: "secret-name" })
        : json({ message: "401: Unauthorized" }, 401);
    }
    json({ error: "not_found" }, 404);
  });
  await new Promise<void>((ready) => server.listen(port, "localhost", ready));
  return { issuer, close: () => server.close() };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await startFakeProvider(Number(process.argv[2]));
