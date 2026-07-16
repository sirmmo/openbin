import { verifyTurnstile } from "./turnstile";
import { checkRateLimit } from "./ratelimit";
import { newId } from "./ids";
import { commitFile } from "./github";

// The commit broker: the ONLY dynamic piece. It verifies a Turnstile token,
// rate-limits, and commits the paste to the public store repo. It serves no
// HTML and has no read path — the front (GitHub Pages) reads from raw CDN.
export interface Env {
  RL: KVNamespace; // rate-limit counters only
  TURNSTILE_SECRET: string;
  GH_APP_ID: string;
  GH_INSTALLATION_ID: string;
  GH_PRIVATE_KEY: string;
  GH_STORE_REPO: string; // "owner/repo" — the PUBLIC store repo
  RL_SALT: string;
  ALLOWED_ORIGIN: string; // the Pages front origin, for CORS
  MAX_BYTES?: string;
}

interface PasteRecord {
  v: 1;
  content: string;
  lang: string;
  created: number; // unix seconds
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "OPTIONS" && url.pathname === "/api/paste") {
      return new Response(null, { status: 204, headers: cors(env) });
    }
    if (req.method === "POST" && url.pathname === "/api/paste") {
      return createPaste(req, env);
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return new Response("ok");
    }
    return new Response("Not found", { status: 404 });
  },
};

function cors(env: Env): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function json(env: Env, obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...cors(env) },
  });
}

async function createPaste(req: Request, env: Env): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(env, { error: "invalid JSON body" }, 400);
  }

  const content = typeof body.content === "string" ? body.content : "";
  const lang = typeof body.lang === "string" ? body.lang.slice(0, 32) : "text";
  const token = typeof body.turnstile === "string" ? body.turnstile : "";

  if (!content.trim()) return json(env, { error: "empty paste" }, 400);

  const maxBytes = parseInt(env.MAX_BYTES || "262144", 10);
  if (new TextEncoder().encode(content).length > maxBytes) {
    return json(env, { error: `paste too large (max ${maxBytes} bytes)` }, 413);
  }

  // Bot check. The IP is passed to Turnstile then discarded — never stored.
  const ip = req.headers.get("CF-Connecting-IP") || "";
  if (!(await verifyTurnstile(env.TURNSTILE_SECRET, token, ip))) {
    return json(env, { error: "failed bot check" }, 403);
  }

  // Rate limit on a rotating salted hash of the IP. Raw IP is never persisted.
  if (!(await checkRateLimit(env, ip))) {
    return json(env, { error: "rate limited, slow down" }, 429);
  }

  const id = newId();
  const record: PasteRecord = {
    v: 1,
    content,
    lang,
    created: Math.floor(Date.now() / 1000),
  };

  // The commit carries the GitHub App's bot identity only — no author.
  await commitFile(
    {
      appId: env.GH_APP_ID,
      installationId: env.GH_INSTALLATION_ID,
      privateKeyPem: env.GH_PRIVATE_KEY,
      repo: env.GH_STORE_REPO,
    },
    `pastes/${id.slice(0, 2)}/${id}.json`,
    JSON.stringify(record),
    `paste ${id}`,
  );

  return json(env, { id }, 201);
}
