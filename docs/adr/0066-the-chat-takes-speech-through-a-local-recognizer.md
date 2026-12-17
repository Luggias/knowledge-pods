---
summary: The chat's composer has a microphone; the page records, turns the recording into a WAV file of 16 kHz and sends it to the app's server, which passes it to a speech recognizer named by the start value `speech.endpoint`, whisper.cpp's server on this machine in the documented setup, and gives back the text, which goes into the message field for the person to send; the audio is kept nowhere; without the start value the microphone says which value is missing; the browser's own speech recognition and hosted speech services were not taken; amends ADR-0039.
read_when:
  - Changing the microphone, the route `/api/speech` or the start value `speech.endpoint`.
  - Setting up a machine for the app or the presentation.
---

# 0066. The chat takes speech through a local recognizer

- Status: accepted
- Date: 2026-12-06
- Deciders: Lukas Kapferer
- Issue: #149

## Context and problem statement

The project film shows a message spoken into the chat's composer. The
app of ADR-0063 has only a text field. Speech has to become text
somewhere: in the browser, on this machine, or at a service on the
network. What a person says to their agent is as private as what they
type, and the app keeps every credential and every piece of content on
the person's machine unless they choose otherwise (ADR-0062, ADR-0063).

## Decision drivers

- The person's words stay on their machine, as with the local model.
- No recurring cost (AGENTS.md, section 3).
- The page keeps its policy: its own scripts only, no `eval`
  (ADR-0063).
- Works in the browsers the app is used in.

## Considered options

1. A recognizer on this machine (whisper.cpp's server), reached by the
   app's server.
2. The browser's own speech recognition (Web Speech API).
3. A hosted speech service.
4. A recognizer in the page (a Whisper model in WebAssembly).
5. No microphone.

## Decision outcome

Chosen: "Option 1", because the words stay on the machine as the
model's do, it costs nothing, and the page needs no new permission in
its policy and no model of its own.

- A microphone button in the composer starts and stops a recording.
  The page records with the browser's `MediaRecorder`, decodes the
  recording at 16 kHz, mono, and writes it as a WAV file.
- The page sends it as `POST /api/speech` with `{"audio": <base64>}`,
  through the token of ADR-0063. The route takes at most 8 MiB, about
  three minutes of speech; the page stops a recording before that.
- The server checks that the body is a WAV file and passes it to
  `<speech.endpoint>/inference` as a form (whisper.cpp's server),
  follows no redirect and waits at most 120 seconds. It answers the
  recognizer's text.
- The text goes into the message field; the person reads it and sends
  it. Nothing spoken is sent to the chat by itself.
- The audio is kept nowhere: not in the Pod, not in a file, not in a
  log. An error names the recognizer's host, never what was said.
- The start value `speech.endpoint` (`KP_SPEECH_ENDPOINT`) is an
  address, checked as `chat.endpoint` is (ADR-0039). Without it the
  app starts, and the microphone answers `speech-not-configured`,
  naming the value to set.
- The documented setup is whisper.cpp's server on this machine, started
  by the person, as the local model is (ADR-0056).

Amendment of ADR-0039. This ADR adds to one rule of ADR-0039, under
"Start values", as ADR-0062 did for the chat:

> The start values lie in one file in the configuration folder of
> ADR-0023 (for example `~/.config/knowledge-pods/config.json`), the
> same for the memory server and the command line: the owner's WebID
> and Pod, the endpoint and model of the classification, the name of
> the default agent, and the name of this machine's owner credentials
> (specification 1.5).

It now reads as ADR-0062 amended it, and the list of start values
in the one file now also holds the address of the speech recognizer.
It is not kept in the Pod and not compared with it, since it decides
nothing that is read or released. Every other rule of ADR-0039 stays
in force.

### Consequences

- Good: speech stays on the machine; nothing new leaves it.
- Good: the policy of the page stays; recording is a browser function.
- Good: one more start value, no new dependency of the workspace.
- Bad: one more program to install and start on every machine, and a
  model of some hundred megabytes to download.
- Bad: the text appears after the recording ends, not while speaking,
  unlike the film.

### Limits

- If the person sets `speech.endpoint` to a service on the network, the
  audio goes there, as the chat's messages go to a hosted model when
  `chat.endpoint` names one. The app does not prevent it.

### Not verified

- How well the chosen model recognizes German and English on the
  presentation's laptops, and how long it takes; to be measured when
  the stand is set up (#264).

## Pros and cons of the options

### Option 1: A recognizer on this machine

- Good: local, free, any browser that records.
- Bad: a program and a model to set up; text after the recording.

### Option 2: The browser's own speech recognition

- Good: nothing to install; text while speaking.
- Bad: in Chrome the audio goes to Google's servers; not in every
  browser; the person cannot see where their words go.

### Option 3: A hosted speech service

- Good: good recognition, nothing to install.
- Bad: the words leave the machine; a key to keep and a cost per
  minute.

### Option 4: A recognizer in the page

- Good: local, nothing but the browser.
- Bad: a model of some hundred megabytes in the page, a new dependency,
  and WebAssembly compilation the policy would have to allow
  (`'wasm-unsafe-eval'`).

### Option 5: No microphone

- Good: nothing to build.
- Bad: not the app of the film.

## Links

- ADR-0062 (the chat), ADR-0063 (the local app), ADR-0065 (the
  composer's glow while recording), ADR-0039 (start values), which
  this ADR amends, ADR-0056
  (the local model's setup).
- whisper.cpp, github.com/ggml-org/whisper.cpp, MIT.
- Issue #149.
