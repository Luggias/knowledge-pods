// The call of the model against a local server (task 5.2; specification
// 1.4, "The call of a model"): no redirect followed, the time limit and
// the size bound, which depend on how the global fetch, the one the
// memory server gives the classifier, reads the answer.
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { modelClassifier, type ClassifierInput } from "@knowledge-pods/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const input: ClassifierInput = {
  content: "The release is planned for 3 March.",
  topics: [{ identifier: "work", label: "Work" }],
};
const output = { facts: [{ content: input.content, topic: "work" }] };
const completion = (content: string) =>
  JSON.stringify({ choices: [{ message: { role: "assistant", content } }] });
// Assembled at run time, so that no scanner takes it for a secret.
const key = ["test", "key", "of", "the", "classifier"].join("-");

describe("modelClassifier against a local server", () => {
  let server: Server;
  let base: string;
  const hits: string[] = [];
  let handle: (path: string, response: ServerResponse) => void = () => {};

  beforeAll(async () => {
    server = createServer((request, response) => {
      hits.push(request.url ?? "");
      request.resume();
      handle(request.url ?? "", response);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const classifier = (timeoutMs?: number) =>
    modelClassifier({
      endpoint: `${base}/v1`,
      model: "m",
      key,
      fetch,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });

  it("follows no redirect, so neither content nor key goes elsewhere", async () => {
    hits.length = 0;
    handle = (path, response) => {
      if (path === "/v1/chat/completions") {
        response.writeHead(307, {
          location: `${base}/elsewhere/chat/completions`,
        });
        response.end();
      } else response.end(completion(JSON.stringify(output)));
    };
    expect(await classifier()(input)).toBeUndefined();
    expect(hits).toEqual(["/v1/chat/completions"]);
  });

  it("aborts a call that runs out of time, also while the body is read", async () => {
    // The status and a part of the body, then nothing more.
    handle = (_, response) => {
      response.writeHead(200);
      response.write('{"choices": [');
    };
    const started = Date.now();
    expect(await classifier(300)(input)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("aborts an answer longer than 1,048,576 bytes, which counts as no answer", async () => {
    handle = (_, response) => {
      response.writeHead(200);
      const chunk = "x".repeat(64 * 1024);
      for (let written = 0; written <= 1_048_576; written += chunk.length)
        response.write(chunk);
      response.end();
    };
    expect(await classifier()(input)).toBeUndefined();
  });

  it("reads an answer just below the bound", async () => {
    const answer = completion(JSON.stringify(output));
    const padding = " ".repeat(
      1_048_576 - new TextEncoder().encode(answer).length,
    );
    handle = (_, response) => {
      response.writeHead(200);
      response.end(`${answer}${padding}`);
    };
    expect(await classifier()(input)).toEqual(output);
  });
});
