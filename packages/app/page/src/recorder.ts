// The microphone for the chat: records with the browser's MediaRecorder,
// then decodes the recording at 16 kHz, mono, and writes it as a WAV
// file, the form whisper.cpp's server reads without a converter. The
// audio goes only to the app's server (`POST /api/speech`).

export interface Recording {
  /** The microphone's stream, for the voice glow. */
  stream: MediaStream;
  /** Ends the recording and gives it as a WAV file. */
  stop: () => Promise<Blob>;
  /** Ends the recording and drops it. */
  cancel: () => void;
}

const rate = 16000;

export const canRecord = () =>
  typeof navigator.mediaDevices?.getUserMedia === "function" &&
  typeof MediaRecorder === "function";

/** Asks for the microphone and starts recording. */
export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.start();
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
  };
  return {
    stream,
    stop: () =>
      new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => {
          release();
          void toWav(new Blob(chunks, { type: recorder.mimeType })).then(
            resolve,
            reject,
          );
        };
        recorder.stop();
      }),
    cancel: () => {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
  };
}

// Decoding in a context of 16 kHz resamples on the way.
async function toWav(recorded: Blob): Promise<Blob> {
  const decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(
    await recorded.arrayBuffer(),
  );
  const length = decoded.length;
  const mono = new Float32Array(length);
  for (let c = 0; c < decoded.numberOfChannels; c += 1) {
    const channel = decoded.getChannelData(c);
    for (let i = 0; i < length; i += 1)
      mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / decoded.numberOfChannels;
  }
  const out = new DataView(new ArrayBuffer(44 + length * 2));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) out.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  out.setUint32(4, 36 + length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, "data");
  out.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i += 1) {
    const s = Math.max(-1, Math.min(1, mono[i] ?? 0));
    out.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([out.buffer], { type: "audio/wav" });
}
