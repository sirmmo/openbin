// Minimal GitHub App client for committing files to a repo from a Worker.
// Uses Web Crypto to sign the App JWT (RS256) — no external dependencies.

export interface GitHubConfig {
  appId: string;
  installationId: string;
  privateKeyPem: string; // PKCS8 PEM ("-----BEGIN PRIVATE KEY-----")
  repo: string; // "owner/repo"
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/\\n/g, "\n") // tolerate escaped newlines from single-line env vars
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

// URL-safe base64 (for JWT segments).
function b64url(input: ArrayBuffer | Uint8Array): string {
  const arr = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  let s = "";
  for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Standard base64 of a UTF-8 string (for the GitHub contents API `content` field).
function b64utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

async function appJwt(cfg: GitHubConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = { iat: now - 60, exp: now + 9 * 60, iss: cfg.appId };
  const enc = (o: unknown) =>
    b64url(new TextEncoder().encode(JSON.stringify(o)));
  const signingInput = `${enc(header)}.${enc(payload)}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(cfg.privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${b64url(sig)}`;
}

async function installationToken(cfg: GitHubConfig): Promise<string> {
  const jwt = await appJwt(cfg);
  const res = await fetch(
    `https://api.github.com/app/installations/${cfg.installationId}/access_tokens`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "openb.in",
      },
    },
  );
  if (!res.ok) {
    throw new Error(`github token ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as { token: string };
  return data.token;
}

export async function commitFile(
  cfg: GitHubConfig,
  path: string,
  content: string,
  message: string,
): Promise<void> {
  const token = await installationToken(cfg);
  const res = await fetch(
    `https://api.github.com/repos/${cfg.repo}/contents/${path}`,
    {
      method: "PUT",
      headers: {
        Authorization: `token ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "openb.in",
        "Content-Type": "application/json",
      },
      // No `author`/`committer` — commits carry the App's bot identity only.
      body: JSON.stringify({ message, content: b64utf8(content) }),
    },
  );
  if (!res.ok) {
    throw new Error(`github commit ${res.status}: ${await res.text()}`);
  }
}
