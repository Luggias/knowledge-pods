// The start values of the memory server (specification 1.5, "Start
// values"; ADR-0039, ADR-0023).
import { describe, expect, it } from "vitest";
import {
  accountHome,
  checkAddress,
  credentialsPath,
  describeStartValues,
  readStartValues,
  StartValuesError,
  writeMachine,
  writeStartValue,
} from "./config.js";

const home = "/home/julia";
const file = (content: object | string) => (path: string) => {
  expect(path).toBe("/home/julia/.config/knowledge-pods/config.json");
  return typeof content === "string" ? content : JSON.stringify(content);
};

describe("readStartValues", () => {
  it("reads the file and names the agent's credentials file", () => {
    const values = readStartValues({
      env: {},
      platform: "darwin",
      home,
      readFile: file({
        webid: "https://pod.example/julia/profile/card#me",
        pod: "https://pod.example/julia/",
        "classification.endpoint": "https://classifier.example/v1",
        "classification.model": "example-model-1",
        "chat.endpoint": "HTTP://localhost:11434/v1",
        "chat.model": "qwen3:14b",
        "speech.endpoint": "HTTP://127.0.0.1:8178",
        machine: "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
      }),
    });

    expect(values).toEqual({
      webid: "https://pod.example/julia/profile/card#me",
      pod: "https://pod.example/julia/",
      machine: "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
      agent: "default",
      credentials: "/home/julia/.config/knowledge-pods/agents/default.json",
      classification: {
        endpoint: "https://classifier.example/v1",
        model: "example-model-1",
      },
      // The chat's endpoint as the URL parser writes it.
      chat: { endpoint: "http://localhost:11434/v1", model: "qwen3:14b" },
      speech: { endpoint: "http://127.0.0.1:8178/" },
    });
  });

  it("gives the classification endpoint as the URL parser writes it", () => {
    const values = readStartValues({
      env: {},
      platform: "linux",
      home,
      readFile: file({ "classification.endpoint": "HTTPS://C.Example:443" }),
    });
    expect(values.classification.endpoint).toBe("https://c.example/");
  });

  it("gives the WebID and the Pod as the URL parser writes them", () => {
    // Both readers, the command line and the memory server, then compare
    // and store the same form (specification 1.5).
    const values = readStartValues({
      env: { KP_POD: "HTTPS://Pod.Example:443/julia/" },
      platform: "linux",
      home,
      readFile: file({ webid: "https://POD.example/julia/profile/card#me" }),
    });

    expect(values.webid).toBe("https://pod.example/julia/profile/card#me");
    expect(values.pod).toBe("https://pod.example/julia/");
  });

  it("lets every variable override its key", () => {
    const values = readStartValues({
      env: {
        KP_WEBID: "https://pod.example/jonas/profile/card#me",
        KP_POD: "https://pod.example/jonas/",
        KP_AGENT: "work",
        KP_CLASSIFICATION_ENDPOINT: "https://other.example/v1",
        KP_CLASSIFICATION_MODEL: "other-model",
      },
      platform: "linux",
      home,
      readFile: file({ webid: "https://pod.example/julia/profile/card#me" }),
    });

    expect(values).toMatchObject({
      webid: "https://pod.example/jonas/profile/card#me",
      pod: "https://pod.example/jonas/",
      agent: "work",
      credentials: "/home/julia/.config/knowledge-pods/agents/work.json",
      classification: {
        endpoint: "https://other.example/v1",
        model: "other-model",
      },
    });
  });

  it("treats a variable set to nothing as not set", () => {
    const values = readStartValues({
      env: { KP_AGENT: "", KP_WEBID: "" },
      platform: "linux",
      home,
      readFile: file({ pod: "https://pod.example/julia/" }),
    });

    expect(values).toMatchObject({
      agent: "default",
      pod: "https://pod.example/julia/",
    });
    expect(values.webid).toBeUndefined();
  });

  it.each([
    ["an empty home", "linux", "", {}],
    ["a relative home", "linux", "home/julia", {}],
    ["a relative APPDATA", "win32", "C:\\Users\\julia", { APPDATA: "AppData" }],
  ])(
    "refuses %s, so nothing is read from the working folder",
    (_, platform, dir, env) => {
      expect(() =>
        readStartValues({ env, platform, home: dir, readFile: () => null }),
      ).toThrow(StartValuesError);
    },
  );

  it("works without a file, from the variables alone", () => {
    const values = readStartValues({
      env: { KP_WEBID: "https://pod.example/julia/profile/card#me" },
      platform: "linux",
      home,
      readFile: () => null,
    });

    expect(values).toMatchObject({ agent: "default", classification: {} });
  });

  it("uses the folder in APPDATA on Windows", () => {
    const values = readStartValues({
      env: { APPDATA: "C:\\Users\\julia\\AppData\\Roaming" },
      platform: "win32",
      home: "C:\\Users\\julia",
      readFile: () => null,
    });

    expect(values.credentials).toBe(
      "C:\\Users\\julia\\AppData\\Roaming\\knowledge-pods\\agents\\default.json",
    );
  });

  it.each([
    ["a file that is no JSON", file("{ not json")],
    ["a file that is no object", file("[1, 2]")],
    ["a value that is no text", file({ pod: 42 })],
  ])("refuses %s", (_, readFile) => {
    expect(() =>
      readStartValues({ env: {}, platform: "linux", home, readFile }),
    ).toThrow(StartValuesError);
  });

  it.each([["../../.ssh/id"], ["Work"], ["con"], ["nul"], ["com1"], ["lpt9"]])(
    "refuses an agent name that is no local name: %s",
    (agent) => {
      expect(() =>
        readStartValues({
          env: { KP_AGENT: agent },
          platform: "linux",
          home,
          readFile: () => null,
        }),
      ).toThrow(StartValuesError);
    },
  );

  it("refuses a machine that is no UUID, which names credentials on the server", () => {
    expect(() =>
      readStartValues({
        env: {},
        platform: "linux",
        home,
        readFile: file({ machine: "../other" }),
      }),
    ).toThrow(StartValuesError);
  });

  it("takes the machine from the file only, never from a variable", () => {
    const values = readStartValues({
      env: { KP_MACHINE: "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35" },
      platform: "linux",
      home,
      readFile: () => null,
    });

    expect(values.machine).toBeUndefined();
  });
});

describe("writeMachine", () => {
  const machine = "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35";

  it("adds the machine to the file and keeps every other key", () => {
    const written: Record<string, string> = {};
    writeMachine(
      {
        env: {},
        platform: "linux",
        home,
        readFile: file({ webid: "https://pod.example/julia/profile/card#me" }),
        writeFile: (path, content) => {
          written[path] = content;
        },
      },
      machine,
    );

    expect(
      JSON.parse(
        written["/home/julia/.config/knowledge-pods/config.json"] ?? "",
      ),
    ).toEqual({ webid: "https://pod.example/julia/profile/card#me", machine });
  });

  it("creates the file when there is none", () => {
    let content = "";
    writeMachine(
      {
        env: {},
        platform: "linux",
        home,
        readFile: () => null,
        writeFile: (_, text) => {
          content = text;
        },
      },
      machine,
    );

    expect(JSON.parse(content)).toEqual({ machine });
  });

  it("refuses a machine that is no UUID", () => {
    expect(() =>
      writeMachine(
        {
          env: {},
          platform: "linux",
          home,
          readFile: () => null,
          writeFile: () => {},
        },
        "../other",
      ),
    ).toThrow(StartValuesError);
  });
});

describe("credentialsPath", () => {
  it("names the file of a local name in the configuration folder, whatever KP_AGENT says", () => {
    expect(
      credentialsPath(
        {
          env: { KP_AGENT: "work" },
          platform: "linux",
          home,
          readFile: () => null,
        },
        "default",
      ),
    ).toBe("/home/julia/.config/knowledge-pods/agents/default.json");
  });

  it.each([["../x"], ["Work"], ["con"]])(
    "refuses the local name %s",
    (name) => {
      expect(() =>
        credentialsPath(
          { env: {}, platform: "linux", home, readFile: () => null },
          name,
        ),
      ).toThrow(StartValuesError);
    },
  );
});

describe("accountHome", () => {
  it("takes the home folder of the user account, not HOME", () => {
    expect(accountHome(() => ({ homedir: "/home/julia" }))).toBe("/home/julia");
  });

  it("names the cause when the user account has no home folder", () => {
    expect(() =>
      accountHome(() => {
        throw new Error("ENOENT: no such user");
      }),
    ).toThrow(StartValuesError);
  });
});

describe("describeStartValues", () => {
  it("names the source of every value: the file, a variable, a default or missing", () => {
    const report = describeStartValues({
      env: {
        KP_POD: "https://pod.example/julia/",
        KP_CLASSIFICATION_MODEL: "",
        KP_CLASSIFICATION_KEY: "secret-key-value",
      },
      platform: "linux",
      home,
      readFile: file({
        webid: "https://pod.example/julia/profile/card#me",
        pod: "https://elsewhere.example/julia/",
        "classification.model": "example-model-1",
      }),
    });

    expect(report.file).toBe("/home/julia/.config/knowledge-pods/config.json");
    expect(report.values).toEqual([
      {
        key: "webid",
        variable: "KP_WEBID",
        from: "file",
        value: "https://pod.example/julia/profile/card#me",
      },
      {
        key: "pod",
        variable: "KP_POD",
        from: "variable",
        value: "https://pod.example/julia/",
      },
      { key: "agent", variable: "KP_AGENT", from: "default", value: "default" },
      {
        key: "classification.endpoint",
        variable: "KP_CLASSIFICATION_ENDPOINT",
        from: "missing",
        value: null,
      },
      // A variable set to nothing counts as not set, as when reading.
      {
        key: "classification.model",
        variable: "KP_CLASSIFICATION_MODEL",
        from: "file",
        value: "example-model-1",
      },
      {
        key: "chat.endpoint",
        variable: "KP_CHAT_ENDPOINT",
        from: "missing",
        value: null,
      },
      {
        key: "chat.model",
        variable: "KP_CHAT_MODEL",
        from: "missing",
        value: null,
      },
      {
        key: "speech.endpoint",
        variable: "KP_SPEECH_ENDPOINT",
        from: "missing",
        value: null,
      },
      { key: "machine", variable: null, from: "missing", value: null },
      // The key of the classification is a secret: whether it is set,
      // never its value (ADR-0013).
      {
        key: null,
        variable: "KP_CLASSIFICATION_KEY",
        from: "variable",
        value: null,
      },
      { key: null, variable: "KP_CHAT_KEY", from: "missing", value: null },
    ]);
    expect(JSON.stringify(report)).not.toContain("secret-key-value");
  });

  it("shows the WebID and the Pod as they are used, written by the URL parser", () => {
    const report = describeStartValues({
      env: {},
      platform: "linux",
      home,
      readFile: file({
        webid: "HTTPS://Pod.Example:443/julia/profile/card#me",
      }),
    });
    expect(report.values[0]?.value).toBe(
      "https://pod.example/julia/profile/card#me",
    );
  });
});

describe("describeStartValues with a value that cannot be used", () => {
  it("names the value invalid and never shows it, which may hold a password", () => {
    const report = describeStartValues({
      env: { KP_CLASSIFICATION_ENDPOINT: "https://c.example/v1?key=sk-9" },
      platform: "linux",
      home,
      readFile: file({ webid: "https://julia:hunter2@pod.example/#me" }),
    });
    // The source stays named; the value does not.
    expect(report.values[0]).toEqual({
      key: "webid",
      variable: "KP_WEBID",
      from: "file",
      invalid: true,
      value: null,
    });
    expect(report.values[3]).toMatchObject({
      from: "variable",
      invalid: true,
      value: null,
    });
    const printed = JSON.stringify(report);
    expect(printed).not.toContain("hunter2");
    expect(printed).not.toContain("sk-9");
  });
});

describe("describeStartValues with a model that cannot be used", () => {
  it("marks an empty model invalid, as kp config set refuses it", () => {
    const report = describeStartValues({
      env: {},
      platform: "linux",
      home,
      readFile: file({ "classification.model": "" }),
    });
    expect(report.values[4]).toEqual({
      key: "classification.model",
      variable: "KP_CLASSIFICATION_MODEL",
      from: "file",
      invalid: true,
      value: null,
    });
  });
});

describe("writeStartValue", () => {
  const target = (content: object | null) => {
    const written: { path: string; content: string }[] = [];
    return {
      written,
      env: {},
      platform: "linux",
      home,
      readFile: () => (content === null ? null : JSON.stringify(content)),
      writeFile: (path: string, text: string) => {
        written.push({ path, content: text });
      },
    };
  };

  it("writes one key into the file and keeps every other key", () => {
    const t = target({
      webid: "https://pod.example/julia/profile/card#me",
      machine: "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
      somethingElse: true,
    });
    expect(writeStartValue(t, "pod", "https://pod.example/julia/")).toBe(
      "https://pod.example/julia/",
    );
    expect(t.written).toHaveLength(1);
    expect(t.written[0]?.path).toBe(
      "/home/julia/.config/knowledge-pods/config.json",
    );
    expect(JSON.parse(t.written[0]?.content ?? "")).toEqual({
      webid: "https://pod.example/julia/profile/card#me",
      machine: "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
      somethingElse: true,
      pod: "https://pod.example/julia/",
    });
  });

  it("creates the file when there is none", () => {
    const t = target(null);
    writeStartValue(t, "agent", "work");
    expect(JSON.parse(t.written[0]?.content ?? "")).toEqual({ agent: "work" });
  });

  it("writes the WebID and the Pod as the URL parser writes them", () => {
    const t = target({});
    expect(
      writeStartValue(
        t,
        "webid",
        " HTTPS://Pod.Example:443/julia/profile/card#me ",
      ),
    ).toBe("https://pod.example/julia/profile/card#me");
  });

  it.each([
    ["an unknown key", "colour", "blue"],
    [
      "the key of the classification, which never goes into the file",
      "KP_CLASSIFICATION_KEY",
      "k",
    ],
    ["a WebID that is no https address", "webid", "ftp://pod.example/julia#me"],
    [
      "a WebID on http elsewhere than this machine",
      "webid",
      "http://pod.example/julia#me",
    ],
    [
      "a WebID with a password",
      "webid",
      "https://julia:pw@pod.example/julia#me",
    ],
    ["a Pod with a query", "pod", "https://pod.example/julia/?a"],
    ["a Pod with a bare fragment", "pod", "https://pod.example/julia/#"],
    ["an agent name that leaves the folder", "agent", "../work"],
    ["an agent name Windows keeps for a device", "agent", "con"],
    ["a machine that is no UUID", "machine", "laptop"],
    [
      "an endpoint that is no https address",
      "classification.endpoint",
      "ftp://c.example/",
    ],
    [
      "an endpoint with a user name",
      "classification.endpoint",
      "https://me@c.example/",
    ],
    [
      "an endpoint with a query, which could hold a key",
      "classification.endpoint",
      "https://c.example/v1?key=sk-1",
    ],
    [
      "an endpoint with a bare query",
      "classification.endpoint",
      "https://c.example/v1?",
    ],
    [
      "an endpoint with a fragment",
      "classification.endpoint",
      "https://c.example/v1#x",
    ],
    [
      "an endpoint with a character Turtle cannot hold",
      "classification.endpoint",
      "https://c.example/a|b",
    ],
    ["an empty model", "classification.model", "  "],
    ["a model with a line break", "classification.model", "a\nb"],
  ])("refuses %s and writes nothing", (_, key, value) => {
    const t = target({});
    expect(() => writeStartValue(t, key, value)).toThrow(StartValuesError);
    expect(t.written).toEqual([]);
  });

  it("never names the refused value, which may hold a secret", () => {
    const t = target({});
    let message = "";
    try {
      writeStartValue(t, "webid", "https://julia:hunter2@pod.example/#me");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toContain("hunter2");
    expect(message).not.toBe("");
  });

  it("accepts http on this machine, for the local Solid server", () => {
    const t = target({});
    expect(writeStartValue(t, "pod", "http://localhost:3000/julia/")).toBe(
      "http://localhost:3000/julia/",
    );
  });
});

describe("checkAddress", () => {
  it("is the one rule the command line and the file share", () => {
    expect(checkAddress("pod", "https://pod.example/julia/")).toBe(
      "https://pod.example/julia/",
    );
    expect(() => checkAddress("pod", "https://pod.example/julia/?")).toThrow(
      StartValuesError,
    );
  });
});
