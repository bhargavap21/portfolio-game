import type { NextConfig } from "next";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** A short fingerprint of every model, texture and font, so the browser can keep each one until it changes (lib/assets.ts). */
function fingerprints() {
  const out: Record<string, string> = {};
  const root = path.join(process.cwd(), "public");
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const at = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(at);
      else out[at] = crypto.createHash("sha1").update(fs.readFileSync(path.join(root, at))).digest("hex").slice(0, 8);
    }
  };
  for (const d of ["/models", "/textures", "/fonts"]) walk(d);
  return out;
}

const config: NextConfig = {
  env: { ASSET_VERSIONS: JSON.stringify(process.env.NODE_ENV === "production" ? fingerprints() : {}) },
  headers: async () =>
    ["models", "textures", "fonts"].map((dir) => ({
      source: `/${dir}/:file*`,
      has: [{ type: "query" as const, key: "v" }],
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    })),
};
export default config;
