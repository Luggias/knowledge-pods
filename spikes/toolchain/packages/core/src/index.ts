// Library: receives an authenticated fetch, never signs in itself (ADR-0027).
export type Fetch = typeof globalThis.fetch;

export async function writeResource(fetch: Fetch, url: string, body: string): Promise<number> {
  const r = await fetch(url, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body });
  return r.status;
}

export async function readStatus(fetch: Fetch, url: string): Promise<number> {
  return (await fetch(url)).status;
}
