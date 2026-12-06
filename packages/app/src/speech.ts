// The app's microphone: the page records, and the recording goes to a
// speech recognizer on this machine (whisper.cpp's server), never to a
// service elsewhere. The text comes back into the message field, where
// the person reads it before sending. Nothing is logged or kept.
import type { RouteAnswer } from "./server.js";

/** The start value `speech.endpoint` and the fetch to reach it. */
export interface SpeechOptions {
  endpoint?: string;
  fetch: typeof fetch;
}

/** The largest recording the page may send: about three minutes. */
export const maxSpeechBody = 8 * 1024 * 1024;

const recognizerTimeoutMs = 120_000;

const failure = (status: number, code: string, message: string) =>
  ({ status, body: { error: { code, message } } }) satisfies RouteAnswer;

// A WAV file: RIFF, then WAVE.
function isWav(audio: Buffer): boolean {
  return (
    audio.length > 44 &&
    audio.subarray(0, 4).toString("latin1") === "RIFF" &&
    audio.subarray(8, 12).toString("latin1") === "WAVE"
  );
}

export function speechRoutes(options: SpeechOptions) {
  return {
    "POST /api/speech": async (body: unknown): Promise<RouteAnswer> => {
      const audio = (body as { audio?: unknown } | null)?.audio;
      if (typeof audio !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(audio))
        return failure(400, "usage", "Send the recording as WAV in base64.");
      const bytes = Buffer.from(audio, "base64");
      if (!isWav(bytes))
        return failure(400, "usage", "Send the recording as WAV in base64.");
      const { endpoint } = options;
      if (endpoint === undefined)
        return failure(
          400,
          "speech-not-configured",
          "The microphone has no speech.endpoint; set it with kp config set speech.endpoint <value>.",
        );
      const host = URL.canParse(endpoint)
        ? new URL(endpoint).host
        : "the endpoint";
      const form = new FormData();
      form.set("file", new Blob([bytes], { type: "audio/wav" }), "speech.wav");
      form.set("response_format", "json");
      form.set("temperature", "0");
      let text: unknown;
      try {
        const response = await options.fetch(
          `${endpoint.replace(/\/$/, "")}/inference`,
          {
            method: "POST",
            body: form,
            redirect: "manual",
            signal: AbortSignal.timeout(recognizerTimeoutMs),
          },
        );
        if (response.status !== 200)
          return failure(
            502,
            "speech-failed",
            `The speech recognizer at ${host} answered ${response.status.toString()}.`,
          );
        text = ((await response.json()) as { text?: unknown }).text;
      } catch {
        // The host only: never what was said.
        return failure(
          502,
          "speech-failed",
          `The speech recognizer at ${host} did not answer.`,
        );
      }
      if (typeof text !== "string")
        return failure(
          502,
          "speech-failed",
          `The speech recognizer at ${host} answered without a text.`,
        );
      return { status: 200, body: { text: text.trim() } };
    },
  };
}
