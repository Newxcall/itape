// Packt WAV und AIFF im Hintergrund, damit die Seite flüssig bleibt.
import { parse, samples, flac, toWav } from "./pcm.js";
onmessage = ({ data: { buffer, to } }) => {
  const s = samples(buffer, parse(buffer));
  postMessage({ blob: to === "wav" ? new Blob([toWav(s)], { type: "audio/wav" }) : new Blob(flac(s, (progress) => postMessage({ progress })), { type: "audio/flac" }) });
};
