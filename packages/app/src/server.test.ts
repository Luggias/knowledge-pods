import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startAppServer, type AppServer } from "./server.js";

// A built page in a folder of its own, and a secret beside the folder
// that must never be served.
function page(): string {
  const root = mkdtempSync(join(tmpdir(), "kp-app-"));
  writeFileSync(join(root, "secret.txt"), "not for the page");
  const dir = join(root, "page");
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>kp</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1);");
  return dir;
}

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

// A raw request, so that the Host header and the path go as written.
function ask(
  server: AppServer,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port: server.port,
        path,
        method: options.method ?? "GET",
        headers: {
          host: `127.0.0.1:${server.port.toString()}`,
          ...options.headers,
        },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body }),
        );
      },
    );
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

let running: AppServer | null = null;
afterEach(async () => {
  await running?.close();
  running = null;
});

async function server(pageDir = page()): Promise<AppServer> {
  running = await startAppServer({
    port: 0,
    pageDir,
    routes: {
      "GET /api/hello": () => Promise.resolve({ status: 200, body: { hi: 1 } }),
      "POST /api/echo": (body) => Promise.resolve({ status: 200, body }),
    },
  });
  return running;
}

const withToken = (s: AppServer, more: Record<string, string> = {}) => ({
  "x-kp-token": s.token,
  ...more,
});

describe("the app's server", () => {
  it("listens on 127.0.0.1 only, and gives the page's address with the token in the fragment", async () => {
    const s = await server();
    expect(s.address).toBe("127.0.0.1");
    expect(s.url).toBe(
      `http://127.0.0.1:${s.port.toString()}/#token=${s.token}`,
    );
    // 32 random bytes in base64url.
    expect(s.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("refuses a request of the interface without the token, or with another", async () => {
    const s = await server();
    expect((await ask(s, "/api/hello")).status).toBe(401);
    expect(
      (await ask(s, "/api/hello", { headers: { "x-kp-token": "x" } })).status,
    ).toBe(401);
    const wrong = `${s.token.slice(0, -1)}${s.token.endsWith("A") ? "B" : "A"}`;
    expect(
      (await ask(s, "/api/hello", { headers: { "x-kp-token": wrong } })).status,
    ).toBe(401);
    const right = await ask(s, "/api/hello", { headers: withToken(s) });
    expect(right.status).toBe(200);
    expect(JSON.parse(right.body)).toEqual({ hi: 1 });
    expect(right.headers["cache-control"]).toBe("no-store");
    expect(right.headers["content-type"]).toBe("application/json");
  });

  it("answers 421 to a foreign Host, before anything else", async () => {
    const s = await server();
    const port = s.port.toString();
    for (const host of [
      "evil.example",
      `evil.example:${port}`,
      "127.0.0.1",
      `127.0.0.1:${String(s.port + 1)}`,
    ]) {
      const answer = await ask(s, "/api/hello", {
        headers: withToken(s, { host }),
      });
      expect(answer.status, host).toBe(421);
      expect(answer.body).not.toContain("hi");
    }
    expect(
      (await ask(s, "/", { headers: { host: `localhost:${port}` } })).status,
    ).toBe(200);
  });

  it("serves only files of the page's folder by exact name, and index.html for any other path", async () => {
    const s = await server();
    const script = await ask(s, "/assets/app.js");
    expect(script.status).toBe(200);
    expect(script.body).toBe("console.log(1);");
    expect(script.headers["content-type"]).toBe(
      "text/javascript; charset=utf-8",
    );
    for (const path of [
      "/",
      "/pod",
      "/../secret.txt",
      "/assets/../../secret.txt",
      "/%2e%2e/secret.txt",
      "/assets/%2e%2e%2f..%2fsecret.txt",
      "/assets/",
      "/assets",
      "/index.html?x=1",
    ]) {
      const answer = await ask(s, path);
      expect(answer.status, path).toBe(200);
      expect(answer.body, path).toBe("<!doctype html><title>kp</title>");
    }
  });

  it("puts the policy and its headers on every answer, and no CORS header", async () => {
    const s = await server();
    const answers = [
      await ask(s, "/"),
      await ask(s, "/assets/app.js"),
      await ask(s, "/api/hello"),
      await ask(s, "/api/hello", { headers: withToken(s) }),
      await ask(s, "/", { headers: { host: "evil.example" } }),
      await ask(s, "/api/nothing", { headers: withToken(s) }),
    ];
    for (const answer of answers) {
      expect(answer.headers["content-security-policy"]).toBe(
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      expect(answer.headers["x-content-type-options"]).toBe("nosniff");
      expect(answer.headers["referrer-policy"]).toBe("no-referrer");
      expect(
        Object.keys(answer.headers).filter((h) =>
          h.startsWith("access-control"),
        ),
      ).toEqual([]);
    }
  });

  it("takes JSON only, and answers 404 to a request it does not know", async () => {
    const s = await server();
    const json = await ask(s, "/api/echo", {
      method: "POST",
      headers: withToken(s, { "content-type": "application/json" }),
      body: '{"a":[1]}',
    });
    expect(JSON.parse(json.body)).toEqual({ a: [1] });
    const form = await ask(s, "/api/echo", {
      method: "POST",
      headers: withToken(s, { "content-type": "text/plain" }),
      body: '{"a":1}',
    });
    expect(form.status).toBe(415);
    const broken = await ask(s, "/api/echo", {
      method: "POST",
      headers: withToken(s, { "content-type": "application/json" }),
      body: "{",
    });
    expect(broken.status).toBe(400);
    expect(
      (await ask(s, "/api/nothing", { headers: withToken(s) })).status,
    ).toBe(404);
    expect(
      (await ask(s, "/api/hello", { method: "POST", headers: withToken(s) }))
        .status,
    ).toBe(404);
  });

  it("refuses a body larger than the interface takes", async () => {
    const s = await server();
    const answer = await ask(s, "/api/echo", {
      method: "POST",
      headers: withToken(s, { "content-type": "application/json" }),
      body: JSON.stringify("x".repeat(2 * 1024 * 1024)),
    });
    expect(answer.status).toBe(413);
  });

  it("says that the page is not built when its folder holds none", async () => {
    const s = await server(mkdtempSync(join(tmpdir(), "kp-app-empty-")));
    const answer = await ask(s, "/");
    expect(answer.status).toBe(503);
    expect(answer.body).toContain("not built");
  });

  it("stops with port-in-use when the port is taken", async () => {
    const s = await server();
    await expect(
      startAppServer({ port: s.port, pageDir: page(), routes: {} }),
    ).rejects.toMatchObject({ code: "port-in-use" });
  });
});
