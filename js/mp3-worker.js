// Wandelt Ton in MP3 (320 kbit/s) um – im Hintergrund, damit die Seite flüssig bleibt.
importScripts("../vendor/lamejs.js");
const to16 = (f) => {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const s = Math.max(-1, Math.min(1, f[i])); o[i] = Math.round(s * 32767); }
  return o;
};
onmessage = ({ data: { left, right, rate } }) => {
  const enc = new lamejs.Mp3Encoder(2, rate, 320), l = to16(left), r = right ? to16(right) : l, out = [], STEP = 1152 * 20;
  for (let i = 0, n = 0; i < l.length; i += STEP, n++) {
    const b = enc.encodeBuffer(l.subarray(i, i + STEP), r.subarray(i, i + STEP));
    if (b.length) out.push(new Uint8Array(b));
    if (n % 10 === 0) postMessage({ progress: i / l.length });
  }
  const end = enc.flush();
  if (end.length) out.push(new Uint8Array(end));
  postMessage({ blob: new Blob(out, { type: "audio/mpeg" }) });
};
