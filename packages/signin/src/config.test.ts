// The start values of the memory server (specification 1.5, "Start
// values"; ADR-0039, ADR-0023).
import { describe, expect, it } from "vitest";
import {
  accountHome,
  credentialsPath,
  readStartValues,
  StartValuesError,
  writeMachine,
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
    });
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
