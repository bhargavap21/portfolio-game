/** Every file's fingerprint, from next.config.ts (empty in development). */
const versions = JSON.parse(process.env.ASSET_VERSIONS ?? "{}") as Record<string, string>;

/** A file's address with its fingerprint: such an answer may be kept for good, because a changed file has another address. */
export const asset = (url: string) => (versions[url] ? `${url}?v=${versions[url]}` : url);
