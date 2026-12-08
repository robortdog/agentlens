// Shared by scripts/build-search-files.mjs (build) and scripts/indexnow-submit.mjs (after a deploy).
// The IndexNow key is public by design: the protocol proves ownership by serving the key as a file on the site.
export const DEFAULT_SITE_URL = "https://robortdog.github.io/agentlens";
export const INDEXNOW_KEY = "f7b8040a56be01ad908df748f11842ea";
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
export const siteUrl = () => (process.env.AGENTLENS_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
