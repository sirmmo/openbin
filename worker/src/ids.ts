const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

// Random, unguessable, lowercase-alnum id. Not tied to anything about the
// author — just entropy.
export function newId(len = 8): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return s;
}
