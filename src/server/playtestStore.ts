import { googleProject, googleToken } from "./google";

const api = "https://storage.googleapis.com";

export function playtestBucket(): string {
  return process.env.PLAYTEST_BUCKET ?? `${googleProject()}-litednd-playtests`;
}

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await googleToken()}`);
  return fetch(url, { ...init, headers });
}

async function ok(response: Response, doing: string): Promise<Response> {
  if (!response.ok) throw new Error(`Playtest storage: ${doing} failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  return response;
}

/** Creates the private bucket when it is missing. Safe to run again. */
export async function ensureBucket(): Promise<"created" | "exists"> {
  const existing = await call(`${api}/storage/v1/b/${playtestBucket()}`);
  if (existing.ok) return "exists";
  if (existing.status !== 404) await ok(existing, "reading the bucket");
  await ok(await call(`${api}/storage/v1/b?project=${googleProject()}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: playtestBucket(), location: "US-EAST1",
      iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: "enforced" },
    }),
  }), "creating the bucket");
  return "created";
}

export async function putObject(name: string, body: string | ArrayBuffer, contentType = "application/json"): Promise<void> {
  await ok(await call(`${api}/upload/storage/v1/b/${playtestBucket()}/o?uploadType=media&name=${encodeURIComponent(name)}`, {
    method: "POST", headers: { "content-type": contentType }, body,
  }), "writing");
}

export async function getBytes(name: string): Promise<Buffer> {
  return Buffer.from(await (await ok(await call(`${api}/storage/v1/b/${playtestBucket()}/o/${encodeURIComponent(name)}?alt=media`), "reading")).arrayBuffer());
}

export async function getObject(name: string): Promise<string> {
  return (await getBytes(name)).toString();
}

export async function deleteObject(name: string): Promise<void> {
  await ok(await call(`${api}/storage/v1/b/${playtestBucket()}/o/${encodeURIComponent(name)}`, { method: "DELETE" }), "deleting");
}

export async function listObjects(prefix: string): Promise<string[]> {
  const names: string[] = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ prefix, fields: "items(name),nextPageToken", ...(pageToken ? { pageToken } : {}) });
    const page = await (await ok(await call(`${api}/storage/v1/b/${playtestBucket()}/o?${query}`), "listing")).json() as { items?: Array<{ name: string }>; nextPageToken?: string };
    names.push(...(page.items ?? []).map(({ name }) => name));
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return names;
}
