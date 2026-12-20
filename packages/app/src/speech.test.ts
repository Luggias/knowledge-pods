import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startAppServer, type AppServer } from "./server.js";
import { speechRoutes } from "./speech.js";

let running: AppServer | null = null;
afterEach(async () => {
  await running?.close();
  running = null;
});

// A WAV file's header and a little silence: what the page records.
function wav(samples = 1600): Buffer {
  const data = samples * 2;
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + data, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(data, 40);
  return b;
}

async function app(endpoint: string | undefined, recognizer: typeof fetch) {
  const server = await startAppServer({
    port: 0,
    pageDir: mkdtempSync(join(tmpdir(), "kp-speech-")),
    routes: speechRoutes({
      ...(endpoint === undefined ? {} : { endpoint }),
      fetch: recognizer,
    }),
    bodyLimits: { "POST /api/speech": 8 * 1024 * 1024 },
  });
  running = server;
  return (body: unknown) =>
    fetch(`${server.url.split("#")[0] ?? ""}api/speech`, {
      method: "POST",
      headers: {
        "x-kp-token": server.token,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
}

describe("the app's speech input", () => {
  it("sends the recording to the local recognizer and gives its text", async () => {
    const seen: { url: string; form: FormData; redirect?: RequestRedirect }[] =
      [];
    const speak = await app("http://127.0.0.1:8178/", (input, init) => {
      seen.push({
        url: input instanceof Request ? input.url : input.toString(),
        form: init?.body as FormData,
        ...(init?.redirect === undefined ? {} : { redirect: init.redirect }),
      });
      return Promise.resolve(
        Response.json({ text: "  Remember: the release is on 3 March.\n" }),
      );
    });
    const answer = await speak({ audio: wav().toString("base64") });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      text: "Remember: the release is on 3 March.",
    });
    expect(seen[0]?.url).toBe("http://127.0.0.1:8178/inference");
    expect(seen[0]?.redirect).toBe("manual");
    expect(seen[0]?.form.get("response_format")).toBe("json");
    const file = seen[0]?.form.get("file") as File;
    expect(file.type).toBe("audio/wav");
    expect(
      Buffer.from(await file.arrayBuffer())
        .subarray(0, 4)
        .toString(),
    ).toBe("RIFF");
  });

  it("says which start value is missing when no recognizer is set", async () => {
    const speak = await app(undefined, () => {
      throw new Error("never called");
    });
    const answer = await speak({ audio: wav().toString("base64") });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({
      error: { code: "speech-not-configured" },
    });
  });

  it("takes only a WAV recording", async () => {
    const speak = await app("http://127.0.0.1:8178/", () =>
      Promise.resolve(Response.json({ text: "x" })),
    );
    for (const body of [
      {},
      { audio: 1 },
      { audio: Buffer.from("not audio").toString("base64") },
      { audio: "%%%" },
    ]) {
      const answer = await speak(body);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({
        error: { code: "usage" },
      });
    }
  });

  it("names the recognizer's host, never the speech, when it fails", async () => {
    const speak = await app("http://127.0.0.1:8178/", () =>
      Promise.resolve(new Response("secret words", { status: 500 })),
    );
    const answer = await speak({ audio: wav().toString("base64") });
    expect(answer.status).toBe(502);
    const body = JSON.stringify(await answer.json());
    expect(body).toContain("speech-failed");
    expect(body).toContain("127.0.0.1:8178");
    expect(body).not.toContain("secret");
  });

  it("takes a recording of minutes, not more", async () => {
    const speak = await app("http://127.0.0.1:8178/", () =>
      Promise.resolve(Response.json({ text: "long" })),
    );
    // About two minutes at 16 kHz.
    const long = await speak({ audio: wav(16000 * 120).toString("base64") });
    expect(long.status).toBe(200);
    const tooLong = await speak({
      audio: wav(16000 * 60 * 5).toString("base64"),
    });
    expect(tooLong.status).toBe(413);
  });
});
