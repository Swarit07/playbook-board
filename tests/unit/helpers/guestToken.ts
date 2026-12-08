/**
 * Unsigned, JWT-shaped tokens for tests. Not credentials: the payload says it is a test fixture,
 * and the "signature" is plain text that nothing verifies.
 */

/** base64url of the text's UTF-8 bytes, without padding, as in a JWT. */
export function base64url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** A token whose payload carries `claims`, such as `{ sub }`. */
export function tokenWith(claims: unknown): string {
  return [
    base64url(JSON.stringify({ alg: "none", typ: "JWT" })),
    base64url(JSON.stringify(claims)),
    "not-signed",
  ].join(".");
}

/** A guest's access token, valid for an hour. */
export function guestToken(userId: string): string {
  const now = Math.floor(Date.now() / 1000);
  return tokenWith({
    fixture: "playbook test guest token, not a credential",
    sub: userId,
    role: "authenticated",
    is_anonymous: true,
    iat: now,
    exp: now + 3600,
  });
}

/** A session as supabase-js keeps it in storage, for `userId`, valid for an hour. */
export function storedSession(userId: string) {
  return {
    access_token: guestToken(userId),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: ["test", "fake", "refresh", userId].join("-"),
    user: {
      id: userId,
      aud: "authenticated",
      role: "authenticated",
      is_anonymous: true,
      app_metadata: {},
      user_metadata: {},
      created_at: "2026-12-07T00:00:00.000Z",
    },
  };
}
