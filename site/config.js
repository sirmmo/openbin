// Public configuration for the static front. Edit these to your deployment.
// (Everything here is public by design — no secrets.)
window.OPENBIN = {
  // The commit broker (Cloudflare Worker) base URL:
  broker: "https://openbin-broker.YOURNAME.workers.dev",

  // Raw base of the PUBLIC store repo that holds the pastes:
  storeRawBase: "https://raw.githubusercontent.com/openbin-store/pastes/main",

  // Turnstile site key (public):
  turnstileSitekey: "1x00000000000000000000AA",
};
