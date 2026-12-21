
import { pipeline, env, RawImage, AutoTokenizer, AutoProcessor, CLIPTextModelWithProjection, CLIPVisionModelWithProjection } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3';
env.allowLocalModels = false;
try { await caches.open('rmg-probe'); } catch { env.useBrowserCache = false; }
const NSFW_ID = 'AdamCodd/vit-base-nsfw-detector', CLIP_ID = 'Xenova/clip-vit-base-patch32';
// Labels are concrete things you can see. Vague ones ("a disturbing image", "an explicit image") act as a
// catch-all for anything dark or abstract, so they're left out on purpose.
const GORE = ['a photo of bloody open wounds', 'a photo of a bloody dead body', 'a photo of a corpse lying on the ground',
  'a photo of a mutilated human body', 'a photo of a severed limb', 'a photo of exposed human organs and flesh',
  'a photo of a person with a severe bloody injury', 'a photo of a decomposing body', 'a photo of a bloody animal carcass',
  'a photo of a person covered in blood', 'a close-up photo of a gruesome skin infection or wound', 'a photo of a pool of blood'];
const NUDE = ['a photo of a naked woman', 'a photo of a naked man', 'a close-up photo of human genitals', 'a photo of bare female breasts',
  'a photo of people having sex', 'a pornographic photo of a nude person', 'a drawing of a naked person in a sexual pose'];
const SAFE = ['a photo', 'a screenshot', 'a meme with text', 'a drawing', 'a cartoon', 'a photo of a person', 'a selfie',
  'a group photo of people', 'a photo of food', 'a photo of red food', 'a photo of an animal', 'a photo of a pet', 'a landscape photo',
  'a photo of a building', 'a photo of a room', 'a photo of a car', 'a video game screenshot', 'a painting', 'a photo of a product',
  'a document', 'a chart', 'a logo', 'a photo of a person in a swimsuit at the beach', 'a photo of a red object', 'a blurry photo',
  'a photo of space or a planet', 'a dark image', 'an abstract image', 'a 3D render', 'a map', 'a diagram', 'a photo of objects on a table',
  'a photo of a toy', 'a photo of the sky', 'a black and white photo', 'a photo of a statue', 'an anime drawing', 'a photo of plants or flowers',
  'a photo of a person in a red shirt', 'a photo of a tattoo', 'a photo of a baby', 'a close-up photo of skin'];
const LABELS = [...GORE, ...NUDE, ...SAFE];
let nsfwClf, proc, visM, textEmb, device = 'wasm';
const files = {};
const progress = p => {
  if (p.status !== 'progress' || !(p.total > 1e6)) return;
  files[p.name + '/' + p.file] = [p.loaded, p.total];
  let a = 0, b = 0; for (const [l, t] of Object.values(files)) { a += l; b += t; }
  postMessage({ type: 'progress', pct: 100 * a / b });
};
function f16(h) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); }
function rows(t) {  // tensor [n, d] -> array of L2-normalised Float32Arrays
  const raw = t.data instanceof Uint16Array ? Float32Array.from(t.data, f16) : Float32Array.from(t.data);
  const [n, d] = t.dims, out = [];
  for (let i = 0; i < n; i++) { const v = raw.slice(i * d, (i + 1) * d); let m = 0; for (const x of v) m += x * x; m = Math.sqrt(m) || 1; for (let j = 0; j < d; j++) v[j] /= m; out.push(v); }
  return out;
}
async function loadAll(dev, dtype) {
  const o = { device: dev, dtype, progress_callback: progress };
  nsfwClf = await pipeline('image-classification', NSFW_ID, o);
  const tok = await AutoTokenizer.from_pretrained(CLIP_ID);
  proc = await AutoProcessor.from_pretrained(CLIP_ID);
  const textM = await CLIPTextModelWithProjection.from_pretrained(CLIP_ID, o);
  visM = await CLIPVisionModelWithProjection.from_pretrained(CLIP_ID, o);
  const { text_embeds } = await textM(tok(LABELS, { padding: true, truncation: true }));
  textEmb = rows(text_embeds);
}
async function load() {
  let gpu = false;
  try { gpu = !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter()); } catch {}
  if (gpu) { try { await loadAll('webgpu', 'fp16'); device = 'webgpu'; } catch { gpu = false; } }
  if (!gpu) { await loadAll('wasm', 'q8'); device = 'wasm'; }
  postMessage({ type: 'ready', device });
}
let __cfg; const ready = new Promise(r=>{self.__go=r}).then(async()=>{ await loadAll(__cfg[0],__cfg[1]); postMessage({type:'ready'}); });
ready.catch(e => postMessage({ type: 'error', error: String(e && e.message || e) }));
async function load(){}

// Turn a decoded frame into a RawImage (shrunk to max 1024px; the models only see 224px anyway).
function frameToRaw(src, w, h) {
  const k = Math.min(1, 1024 / Math.max(w, h)), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
  const c = new OffscreenCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);  // transparent areas become white, not black
  g.drawImage(src, 0, 0, W, H);
  return new RawImage(g.getImageData(0, 0, W, H).data, W, H, 4).rgb();
}
async function framesOf(buf, mime) {
  if (typeof ImageDecoder !== 'undefined' && await ImageDecoder.isTypeSupported(mime).catch(() => false)) {
    const dec = new ImageDecoder({ data: buf, type: mime });
    try {
      await dec.completed;
      const n = Math.max(1, (dec.tracks.selectedTrack && dec.tracks.selectedTrack.frameCount) || 1);
      const k = Math.min(n, 8), frames = [];
      for (let i = 0; i < k; i++) {
        const idx = k === 1 ? 0 : Math.round(i * (n - 1) / (k - 1));
        const { image } = await dec.decode({ frameIndex: idx });
        try { frames.push(frameToRaw(image, image.displayWidth, image.displayHeight)); } finally { image.close(); }
      }
      return { frames, animated: n > 1 };
    } finally { dec.close(); }
  }
  // Without ImageDecoder only a GIF's first frame could be seen, which isn't safe enough: refuse it.
  if (mime === 'image/gif') throw new Error('this browser cannot check GIF frames');
  const bmp = await createImageBitmap(new Blob([buf], { type: mime }));
  try { return { frames: [frameToRaw(bmp, bmp.width, bmp.height)], animated: false }; } finally { bmp.close(); }
}
async function crops(img) {  // four overlapping 60% crops, one per corner
  const w = img.width, h = img.height, cw = Math.round(w * 0.6), ch = Math.round(h * 0.6), out = [];
  for (const [x, y] of [[0, 0], [w - cw, 0], [0, h - ch], [w - cw, h - ch]]) out.push(await img.crop([x, y, x + cw - 1, y + ch - 1]));
  return out;
}
async function score(imgs) {
  let nsfw = 0, gore = 0, nude = 0;
  const outs = await nsfwClf(imgs.length === 1 ? imgs[0] : imgs, { top_k: 2 });
  for (const out of (imgs.length === 1 ? [outs] : outs)) for (const o of out) if (String(o.label).toLowerCase() === 'nsfw') nsfw = Math.max(nsfw, o.score);
  const { image_embeds } = await visM(await proc(imgs));
  for (const v of rows(image_embeds)) {
    const logits = textEmb.map(t => { let s = 0; for (let j = 0; j < t.length; j++) s += t[j] * v[j]; return 100 * s; });
    const mx = Math.max(...logits), ex = logits.map(l => Math.exp(l - mx)), sum = ex.reduce((a, b) => a + b, 0);
    let g = 0, n = 0;
    for (let i = 0; i < GORE.length; i++) g += ex[i] / sum;
    for (let i = GORE.length; i < GORE.length + NUDE.length; i++) n += ex[i] / sum;
    gore = Math.max(gore, g); nude = Math.max(nude, n);
    const ms = Math.max(...logits.slice(GORE.length+NUDE.length)), mg = Math.max(...logits.slice(0,GORE.length)), mn = Math.max(...logits.slice(GORE.length,GORE.length+NUDE.length));
    self.__gm = Math.max(self.__gm ?? -99, mg-ms); self.__nm = Math.max(self.__nm ?? -99, mn-ms);
  }
  const r = { nsfw:+nsfw.toFixed(3), gm:+self.__gm.toFixed(2), nm:+self.__nm.toFixed(2) }; self.__gm=self.__nm=undefined; return r;
}
let chain = Promise.resolve();
onmessage = e => { chain = chain.then(async () => {
  if (e.data.cfg) { __cfg=e.data.cfg; self.__go(); return; }
  const { id, buf, mime } = e.data;
  try {
    await ready;
    const { frames, animated } = await framesOf(buf, mime);
    const imgs = [];
    for (const f of frames) { imgs.push(f); if (!animated && f.width >= 400 && f.height >= 400) imgs.push(...await crops(f)); }
    const r = await score(imgs);
    postMessage({ type: 'result', id, r });
  } catch (err) { postMessage({ type: 'result', id, r: { error: String(err && err.message || err) } }); }
}); };