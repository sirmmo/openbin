import type { Env } from "./index";

// Best-effort fixed-window rate limit.
//
// The client IP is never stored. It is combined with a secret salt and the
// current time window, hashed with SHA-256, and only that opaque hash is used
// as a KV key. The salt + rotating window mean the stored key cannot be walked
// back to an IP, and it disappears when the window's TTL expires.
export async function checkRateLimit(
  env: Env,
  ip: string,
  limit = 20,
  windowSec = 60,
): Promise<boolean> {
  const bucket = Math.floor(Date.now() / 1000 / windowSec);
  const data = new TextEncoder().encode(`${ip}:${env.RL_SALT}:${bucket}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hash = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const key = `rl:${hash}`;
  const current = parseInt((await env.RL.get(key)) || "0", 10);
  if (current >= limit) return false;

  // KV is eventually consistent, so this is a soft limit — good enough to blunt
  // abuse. Swap in a Durable Object if you need a hard guarantee.
  await env.RL.put(key, String(current + 1), { expirationTtl: windowSec });
  return true;
}
