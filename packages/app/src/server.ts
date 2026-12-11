// The app's server (ADR-0063; specification of the app, "The server"):
// on 127.0.0.1 only, the built page and an interface the page calls with
// the token of this start. It holds the person's sign-in; the page holds
// nothing a flaw could take away.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { extname, join, relative, sep } from "node:path";
import { CommandError } from "@knowledge-pods/owner-tool";

/** What a request of the interface answers: an HTTP status and JSON. */
export interface RouteAnswer {
  status: number;
  body: unknown;
}

/** A request of the interface, by `"<METHOD> <path>"`; gets the JSON sent. */
/**
 * An answer as a stream of events in the format of server-sent events
 * (the chat): `events` sends them until it resolves; `signal` aborts
 * when the page goes away.
 */
export interface StreamAnswer {
  events: (
    send: (event: string, data: unknown) => void,
    signal: AbortSignal,
  ) => Promise<void>;
}

export type Route = (body: unknown) => Promise<RouteAnswer | StreamAnswer>;

export interface AppServerOptions {
  /** 0 picks a free port (for tests). */
  port: number;
  /** The built page's folder. */
  pageDir: string;
  routes: Record<string, Route>;
  /** A larger body than 1 MiB for a route, by `"<METHOD> <path>"`. */
  bodyLimits?: Record<string, number>;
}

export interface AppServer {
  address: string;
  port: number;
  /** The token of this start, kept in memory only. */
  token: string;
  /** The page's address, the token in the fragment. */
  url: string;
  close: () => Promise<void>;
}

const host = "127.0.0.1";
const maxBody = 1024 * 1024;

// On every answer (specification of the app). Styles may be inline:
// the composer's effects write <style> elements with per-instance names,
// so no hash fits them; scripts stay limited to the page's own files.
const baseHeaders = {
  "content-security-policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

// The page's files by the path they are served at, read once at start:
// a request names one of these exactly, or gets index.html. Nothing is
// joined from the request, so no path can leave the folder.
function pageFiles(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  try {
    // Regular files only: a link could point out of the folder.
    for (const entry of readdirSync(dir, {
      recursive: true,
      withFileTypes: true,
    }))
      if (entry.isFile()) {
        const path = join(entry.parentPath, entry.name);
        files.set(`/${relative(dir, path).split(sep).join("/")}`, path);
      }
  } catch {
    // No folder: the page is not built.
  }
  return files;
}

// The token compared in constant time, its length included.
function sameToken(given: string | undefined, token: string): boolean {
  if (given === undefined) return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(given), digest(token));
}

function send(
  response: ServerResponse,
  status: number,
  headers: Record<string, string>,
  body: string | Buffer,
): void {
  response.writeHead(status, { ...baseHeaders, ...headers });
  response.end(body);
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  send(
    response,
    status,
    { "content-type": "application/json", "cache-control": "no-store" },
    JSON.stringify(body),
  );
}

const error = (code: string, message: string) => ({ error: { code, message } });

async function stream(response: ServerResponse, answer: StreamAnswer) {
  response.writeHead(200, {
    ...baseHeaders,
    "content-type": "text/event-stream",
    "cache-control": "no-store",
  });
  const gone = new AbortController();
  response.on("close", () => gone.abort());
  // One line of JSON per event: JSON holds no line break of its own.
  const send = (event: string, data: unknown) => {
    if (!gone.signal.aborted)
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try {
    await answer.events(send, gone.signal);
  } finally {
    response.end();
  }
}

// The body, at most `limit` bytes; null when it is larger.
async function readBody(
  request: IncomingMessage,
  limit: number,
): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Starts the server on 127.0.0.1. A port in use is `port-in-use`.
 */
export async function startAppServer(
  options: AppServerOptions,
): Promise<AppServer> {
  const token = randomBytes(32).toString("base64url");
  const files = pageFiles(options.pageDir);
  let port = options.port;

  async function api(
    request: IncomingMessage,
    response: ServerResponse,
    path: string,
  ) {
    const given = request.headers["x-kp-token"];
    if (!sameToken(typeof given === "string" ? given : undefined, token))
      return sendJson(response, 401, error("token", "No valid token."));
    const name = `${request.method ?? ""} ${path}`;
    const route = options.routes[name];
    if (route === undefined)
      return sendJson(response, 404, error("not-found", "No such request."));
    let body: unknown = null;
    if (request.method !== "GET" && request.method !== "HEAD") {
      const type = (request.headers["content-type"] ?? "").split(";")[0];
      if (type?.trim().toLowerCase() !== "application/json")
        return sendJson(
          response,
          415,
          error("json-only", "The interface takes JSON only."),
        );
      const text = await readBody(
        request,
        options.bodyLimits?.[name] ?? maxBody,
      );
      if (text === null)
        return sendJson(
          response,
          413,
          error("too-large", "The body is too large."),
        );
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        return sendJson(
          response,
          400,
          error("json-invalid", "The body is no JSON."),
        );
      }
    }
    const answer = await route(body);
    if ("events" in answer) return stream(response, answer);
    sendJson(response, answer.status, answer.body);
  }

  function page(
    request: IncomingMessage,
    response: ServerResponse,
    path: string,
  ) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return send(response, 405, { allow: "GET, HEAD" }, "");
    const file = files.get(path) ?? files.get("/index.html");
    if (file === undefined)
      return send(
        response,
        503,
        { "content-type": "text/plain; charset=utf-8" },
        "The page is not built; run pnpm run build at the repository root.",
      );
    send(
      response,
      200,
      { "content-type": types[extname(file)] ?? "application/octet-stream" },
      request.method === "HEAD" ? "" : readFileSync(file),
    );
  }

  const server = createServer((request, response) => {
    // Against DNS rebinding: only the address the server listens on.
    const named = request.headers.host;
    const own = [`${host}:${port.toString()}`, `localhost:${port.toString()}`];
    if (named === undefined || !own.includes(named.toLowerCase()))
      return send(response, 421, {}, "");
    const path = (request.url ?? "/").split("?")[0] ?? "/";
    const done = path.startsWith("/api/")
      ? api(request, response, path)
      : Promise.resolve(page(request, response, path));
    done.catch(() => {
      if (!response.headersSent)
        sendJson(response, 500, error("failed", "The request failed."));
      else response.destroy();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", (e: NodeJS.ErrnoException) =>
      reject(
        e.code === "EADDRINUSE"
          ? new CommandError(
              "port-in-use",
              `Port ${options.port.toString()} is in use; give another with --port.`,
            )
          : e,
      ),
    );
    server.listen(options.port, host, () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("The server has no port.");
  port = address.port;
  return {
    address: address.address,
    port,
    token,
    url: `http://${host}:${port.toString()}/#token=${token}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
