/* MYcete — offline field guide & photo identifier for Oregon fungi, lichens, mosses and slime molds. */
'use strict';

// ---------------------------------------------------------------- data & state
const S = {
  species: [], byId: new Map(), genusDesc: {},
  model: { status: 'unknown', session: null, labels: null, info: null },   // status: unknown|absent|ready|loading|error
  current: null,       // the identification in progress: {photos: [{blob, url, probs}], probs: combined Map<id,p>|null, filters, coords, when}
};

const SAFETY = {
  deadly:          { label: 'Deadly',            text: 'Can kill. Some cause no symptoms until organ damage has begun.' },
  poisonous:       { label: 'Poisonous',         text: 'Known to cause poisoning, sometimes severe.' },
  psychoactive:    { label: 'Psychoactive',      text: 'Contains mind-altering compounds; poisonous in practice and easy to confuse with deadly look-alikes.' },
  caution:         { label: 'Caution',           text: 'Belongs to a group with harmful members, or causes reactions in some people.' },
  edible_reported: { label: 'Reported edible',   text: 'Reported as edible in references — but never eat anything based on this app. Confirm with an expert in person; deadly look-alikes exist.' },
  inedible:        { label: 'Not food',          text: 'Not considered food (tough, bitter, tiny, or not a mushroom at all).' },
  unknown:         { label: 'Edibility unknown', text: 'Edibility and toxicity are not known. Treat as poisonous.' },
};
const DANGER = new Set(['deadly', 'poisonous', 'psychoactive']);

const FORM_LABEL = {
  gilled: 'Gilled mushroom', bolete: 'Bolete (pores under cap)', chanterelle: 'Chanterelle-like (ridges)', tooth: 'Tooth fungus',
  polypore: 'Polypore / bracket', crust: 'Crust fungus', coral_club: 'Coral, club or cauliflower', jelly: 'Jelly fungus',
  cup: 'Cup fungus', morel_saddle: 'Morel, false morel or saddle', puffball: 'Puffball, earthball or earthstar',
  birds_nest: "Bird's nest fungus", stinkhorn: 'Stinkhorn', truffle: 'Truffle (underground)', mold_parasite: 'Mold or parasitic fungus',
  plant_disease: 'Plant disease (rust, mildew, leaf spot)', lichen_foliose: 'Leafy lichen', lichen_fruticose: 'Shrubby or hair lichen',
  lichen_crustose: 'Crusty lichen', moss: 'Moss', slime_mold: 'Slime mold', other: 'Other',
};
const GROUP_LABEL = { fungus: 'Fungus', lichen: 'Lichen', moss: 'Moss', slime_mold: 'Slime mold' };

// Checklist questions. `forms` lists which species forms each answer matches.
const Q_FORM = [
  ['gilled', 'Gills under the cap', ['gilled']],
  ['bolete', 'Sponge-like pores under the cap', ['bolete']],
  ['chanterelle', 'Blunt, forked ridges under the cap', ['chanterelle']],
  ['tooth', 'Teeth or spines hanging down', ['tooth']],
  ['polypore', 'Shelf or bracket (often on wood)', ['polypore']],
  ['crust', 'Flat crust or patch on wood', ['crust']],
  ['coral_club', 'Coral, club or cauliflower', ['coral_club']],
  ['jelly', 'Jelly-like or rubbery blob', ['jelly']],
  ['cup', 'Cup, disc or ear shape', ['cup']],
  ['morel_saddle', 'Morel, brain or saddle cap', ['morel_saddle']],
  ['puffball', 'Ball, puffball or earthstar', ['puffball']],
  ['birds_nest', 'Tiny nest with "eggs"', ['birds_nest']],
  ['stinkhorn', 'Stinkhorn (slimy, smelly tip)', ['stinkhorn']],
  ['truffle', 'Dug up, underground lump', ['truffle']],
  ['mold_parasite', 'Mold, or fungus on a mushroom or insect', ['mold_parasite']],
  ['plant_disease', 'Spots, rust or mildew on a plant', ['plant_disease']],
  ['lichen', 'Lichen', ['lichen_foliose', 'lichen_fruticose', 'lichen_crustose']],
  ['moss', 'Moss', ['moss']],
  ['slime_mold', 'Slime mold (blob, beads or foam)', ['slime_mold']],
];
const Q_STEM = [['ring', 'Ring or skirt on the stem'], ['volva', 'Cup or sack at the base'], ['bare', 'Neither']];
const Q_SPORE = [['pale', 'White, cream or yellow'], ['pink', 'Pink or salmon'], ['brown', 'Brown, rusty or olive'], ['dark', 'Purple-brown or black']];
const Q_GROWS = [['wood', 'On wood (logs, stumps, trees)'], ['ground', 'On the ground'], ['organism', 'On another mushroom or an insect']];

// ---------------------------------------------------------------- helpers
const $ = (sel, el = document) => el.querySelector(sel);
const view = () => $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (p) => (p >= 0.995 ? '99' : p < 0.01 ? '<1' : Math.round(p * 100)) + '%';
const displayName = (s) => s.c ? cap(s.c) : s.s;
function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function badge(saf) { return `<span class="badge ${saf}">${esc(SAFETY[saf].label)}</span>`; }
function fmtDate(ts) {
  return new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}

// ---------------------------------------------------------------- tiny IndexedDB store for the field log
const DB = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('mycete', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('finds', { keyPath: 'id' });
      r.onsuccess = () => { this._db = r.result; res(r.result); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('finds', mode); const store = t.objectStore('finds');
      let out; const r = fn(store); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  },
  all() { return this.tx('readonly', (s) => s.getAll()); },
  get(id) { return this.tx('readonly', (s) => s.get(id)); },
  put(f) { return this.tx('readwrite', (s) => s.put(f)); },
  del(id) { return this.tx('readwrite', (s) => s.delete(id)); },
};

// ---------------------------------------------------------------- model
async function checkModel() {
  try {
    const [info, labels] = await Promise.all([
      fetch('model/model_info.json').then((r) => { if (!r.ok) throw 0; return r.json(); }),
      fetch('model/labels.json').then((r) => { if (!r.ok) throw 0; return r.json(); }),
    ]);
    S.model.info = info; S.model.labels = labels; S.model.status = 'available';
  } catch { S.model.status = 'absent'; }
}

async function ensureSession() {
  if (S.model.session) return S.model.session;
  if (S.model.status === 'absent') return null;
  S.model.status = 'loading';
  if (!window.ort) await loadScript('vendor/ort/ort.wasm.min.js');
  ort.env.wasm.wasmPaths = new URL('vendor/ort/', location.href).href;
  ort.env.wasm.numThreads = 1;              // no cross-origin isolation on simple hosting
  S.model.session = await ort.InferenceSession.create('model/mycete.onnx', { executionProviders: ['wasm'] });
  S.model.status = 'ready';
  return S.model.session;
}

async function classify(blob) {
  const session = await ensureSession();
  if (!session) return null;
  const { input_size: size, resize_to: resizeTo, mean, std } = S.model.info;
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const scale = resizeTo / Math.min(bmp.width, bmp.height);
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const cv = document.createElement('canvas'); cv.width = size; cv.height = size;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, (size - w) / 2, (size - h) / 2, w, h);   // centre crop
  bmp.close && bmp.close();
  const px = ctx.getImageData(0, 0, size, size).data;
  const n = size * size;
  const runOnce = async (flip) => {
    const t = new Float32Array(3 * n);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const sx = flip ? size - 1 - x : x; const i = (y * size + sx) * 4; const o = y * size + x;
      t[o] = (px[i] / 255 - mean[0]) / std[0];
      t[n + o] = (px[i + 1] / 255 - mean[1]) / std[1];
      t[2 * n + o] = (px[i + 2] / 255 - mean[2]) / std[2];
    }
    const out = await session.run({ image: new ort.Tensor('float32', t, [1, 3, size, size]) });
    return softmax(out.logits.data);
  };
  const a = await runOnce(false), b = await runOnce(true);       // average with a mirrored copy: steadier guesses
  const probs = new Map();
  S.model.labels.forEach(([tid], i) => probs.set(tid, (a[i] + b[i]) / 2));
  return probs;
}
function softmax(logits) {
  let m = -Infinity; for (const v of logits) if (v > m) m = v;
  const e = new Float32Array(logits.length); let sum = 0;
  for (let i = 0; i < logits.length; i++) { e[i] = Math.exp(logits[i] - m); sum += e[i]; }
  for (let i = 0; i < e.length; i++) e[i] /= sum;
  return e;
}

// ---------------------------------------------------------------- scoring: photo guess × checklist answers
function formsFor(key) { const q = Q_FORM.find((f) => f[0] === key); return q ? q[2] : null; }

function rank(cur) {
  const f = cur.filters; const forms = f.form ? new Set(formsFor(f.form)) : null;
  const maxN = Math.log(1 + S.species.reduce((m, s) => Math.max(m, s.n), 1));
  const scored = [];
  for (const s of S.species) {
    if (forms && !forms.has(s.f) && s.f !== 'other') continue;
    let score;
    if (cur.probs) { score = cur.probs.get(s.id); if (score === undefined) score = 1e-7; }
    else score = 0.05 + Math.log(1 + s.n) / maxN;        // no photo model: rank by how common it is in Oregon
    if (f.stem && s.st) {
      if (f.stem === 'ring' && !s.st.includes('ring')) score *= 0.15;
      if (f.stem === 'volva' && !s.st.includes('volva')) score *= 0.1;
      if (f.stem === 'bare' && (s.st.includes('ring') || s.st.includes('volva'))) score *= 0.2;
    }
    if (f.spore && s.sp && !s.sp.includes(f.spore)) score *= 0.1;
    if (f.grows && s.e) {
      if (f.grows === 'wood' && s.e.length === 1 && s.e[0] === 'myco') score *= 0.3;
      if (f.grows === 'organism' && !s.e.includes('para')) score *= 0.3;
      if (f.grows === 'ground' && s.e.length === 1 && s.e[0] === 'para') score *= 0.5;
    }
    scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const total = scored.reduce((t, x) => t + x.score, 0) || 1;
  for (const x of scored) x.p = x.score / total;
  return scored;
}

function genusSummary(ranked) {
  const g = new Map();
  for (const x of ranked) g.set(x.s.gen, (g.get(x.s.gen) || 0) + x.p);
  return [...g.entries()].sort((a, b) => b[1] - a[1]);
}


// ---------------------------------------------------------------- reference photos (one per species, stored offline)
// Photos come from iNaturalist under Creative Commons licences; each species page credits its photographer.
// They're packed into a few bundle files; each picture is a slice of one bundle.
const RefPhotos = {
  index: null, loading: null, packs: new Map(), urls: new Map(),
  load() {
    if (this.index) return Promise.resolve(this.index);
    return this.loading || (this.loading = fetch('refphotos/index.json').then((r) => { if (!r.ok) throw 0; return r.json(); })
      .then((j) => (this.index = j)).catch(() => (this.index = { packs: [], items: {} })));
  },
  has(id) { return !!this.index?.items[id]; },
  credit(id) { const it = this.index?.items[id]; return it ? { who: it[3], lic: it[4] } : null; },
  pack(n) {
    if (!this.packs.has(n)) this.packs.set(n, fetch(`refphotos/${this.index.packs[n]}`).then((r) => { if (!r.ok) throw 0; return r.blob(); })
      .catch((e) => { this.packs.delete(n); throw e; }));
    return this.packs.get(n);
  },
  async url(id) {
    await this.load();
    const it = this.index.items[id]; if (!it) return null;
    if (this.urls.has(id)) return this.urls.get(id);
    const blob = await this.pack(it[0]);
    const u = URL.createObjectURL(blob.slice(it[1], it[1] + it[2], 'image/webp'));
    this.urls.set(id, u); return u;
  },
  // Fill every <img data-ref="id"> inside el once its photo is ready.
  fill(el) {
    el.querySelectorAll('img[data-ref]:not([src])').forEach((img) => {
      this.url(Number(img.dataset.ref)).then((u) => { if (u) { img.src = u; img.classList.add('ready'); } else img.parentElement.classList.add('nophoto'); })
        .catch(() => img.parentElement.classList.add('nophoto'));
    });
  },
  // On Wi-Fi/with signal, quietly fetch every bundle once so they're on the phone for the trail.
  async prefetchAll() {
    await this.load();
    for (let n = 0; n < this.index.packs.length; n++) { try { await this.pack(n); } catch {} }
  },
};
function refThumb(id, cls = 'ref-thumb') { return `<span class="${cls}"><img data-ref="${id}" alt="" loading="lazy"></span>`; }
const LIC_LABEL = { 'cc0': 'CC0', 'cc-by': 'CC BY', 'cc-by-nc': 'CC BY-NC', 'cc-by-sa': 'CC BY-SA', 'cc-by-nd': 'CC BY-ND', 'cc-by-nc-sa': 'CC BY-NC-SA', 'cc-by-nc-nd': 'CC BY-NC-ND' };

// ---------------------------------------------------------------- danger alerts (pop-up art + sound + buzz)
// Animated emoji: Google Noto Animated Emoji (CC BY 4.0), played with lottie-web (MIT).
const Emoji = {
  data: null, loading: null,
  load() {
    if (this.data) return Promise.resolve(this.data);
    if (!this.loading) this.loading = (async () => {
      if (!window.lottie) await loadScript('vendor/lottie/lottie_light.min.js');
      const r = await fetch('emoji/emoji.json'); if (!r.ok) throw new Error('no emoji');
      this.data = await r.json(); return this.data;
    })().catch((e) => { this.loading = null; throw e; });
    return this.loading;
  },
  play(el, key, loop) {
    return lottie.loadAnimation({ container: el, renderer: 'svg', loop, autoplay: true,
      animationData: JSON.parse(JSON.stringify(this.data[key])) });   // lottie edits the data it's given, so pass a copy
  },
};

const Sound = {
  ctx: null,
  enabled() { try { return localStorage.getItem('mycete-sound') !== 'off'; } catch { return true; } },
  setEnabled(on) { try { localStorage.setItem('mycete-sound', on ? 'on' : 'off'); } catch {} },
  // Phones only allow sound after a tap: call this from tap handlers so the result sound can play later.
  unlock() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      const b = this.ctx.createBuffer(1, 1, 22050), src = this.ctx.createBufferSource();
      src.buffer = b; src.connect(this.ctx.destination); src.start(0);
    } catch {}
  },
  _out() {
    const c = this.ctx, comp = c.createDynamicsCompressor(), master = c.createGain();
    master.gain.value = 0.55; master.connect(comp); comp.connect(c.destination);
    return master;
  },
  _tone(out, type, f0, f1, t, dur, peak, filterFrom, filterTo) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.015);
    g.gain.setValueAtTime(peak, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filterFrom) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
      f.frequency.setValueAtTime(filterFrom, t); f.frequency.exponentialRampToValueAtTime(filterTo, t + dur);
      o.connect(f); node = f;
    }
    node.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  },
  deadly() {   // urgent and doomy: sub-bass hit, three dissonant alarm blasts, then a falling tritone drone
    if (!this.ctx || !this.enabled()) return;
    const out = this._out(), t = this.ctx.currentTime + 0.05;
    this._tone(out, 'sine', 70, 28, t, 1.4, 0.9);
    for (let i = 0; i < 3; i++) {
      const s = t + i * 0.42;
      this._tone(out, 'sawtooth', 220, 205, s, 0.34, 0.32, 2600, 380);
      this._tone(out, 'sawtooth', 311, 290, s, 0.34, 0.26, 2600, 380);
    }
    const d = t + 1.3;
    this._tone(out, 'sawtooth', 110, 55, d, 1.8, 0.4, 900, 120);
    this._tone(out, 'sawtooth', 155.6, 77.8, d, 1.8, 0.32, 900, 120);
    this._tone(out, 'sine', 55, 30, d, 1.9, 0.6);
  },
  poisonous() {   // less serious: a woozy "blehh" slide and a couple of gross little bloops
    if (!this.ctx || !this.enabled()) return;
    const c = this.ctx, out = this._out(), t = c.currentTime + 0.05;
    const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(), f = c.createBiquadFilter();
    o.type = 'square'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.75);
    lfo.frequency.value = 11; lg.gain.value = 28; lfo.connect(lg); lg.connect(o.frequency);
    f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.75);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.03); g.gain.setValueAtTime(0.5, t + 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    o.connect(f); f.connect(g); g.connect(out); o.start(t); lfo.start(t); o.stop(t + 0.85); lfo.stop(t + 0.85);
    [0.9, 1.08, 1.24].forEach((dt, i) => this._tone(out, 'sine', 260 + i * 60, 900 + i * 120, t + dt, 0.09, 0.55));
  },
};

function showDangerAlert(kind, list) {
  document.querySelector('.alert-backdrop')?.remove();
  const deadly = kind === 'deadly';
  const names = list.slice(0, 3).map((s) => esc(displayName(s))).join(', ');
  const el = document.createElement('div');
  el.className = 'alert-backdrop';
  el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', deadly ? 'Deadly species warning' : 'Poisonous species warning');
  el.innerHTML = `<div class="alert-card ${deadly ? 'alert-deadly' : 'alert-poison'}"><div class="${deadly ? 'alert-shake' : ''}">
      <div class="art-row">
        <div class="badge-anim"></div>
        <div class="main-anim"><div class="a1"><span class="fallback">${deadly ? '💀' : '🤢'}</span></div><div class="a2"></div></div>
        <div class="badge-anim"></div>
      </div>
      <div class="k">${deadly ? 'Deadly' : 'Poisonous'}</div>
      <div class="who">${deadly ? 'A deadly species is among the matches' : 'A poisonous species is among the matches'}${names ? `:<br><strong>${names}</strong>` : '.'}</div>
      <div class="tip">${deadly ? 'Don’t eat it. Wash your hands after touching it.' : 'Not food! Wash your hands after handling it.'}</div>
      <button type="button">Got it</button></div></div>`;
  const anims = [];
  const close = () => { anims.forEach((a) => a.destroy()); el.remove(); };
  el.addEventListener('click', (e) => { if (e.target === el || e.target.tagName === 'BUTTON') close(); });
  document.body.appendChild(el);
  el.querySelector('button').focus({ preventScroll: true });
  if (deadly) Sound.deadly(); else Sound.poisonous();
  if (navigator.vibrate) navigator.vibrate(deadly ? [400, 120, 400, 120, 700] : [120, 80, 120]);

  Emoji.load().then(() => {
    if (!el.isConnected) return;
    const a1 = el.querySelector('.a1'), a2 = el.querySelector('.a2');
    a1.innerHTML = '';
    el.querySelectorAll('.badge-anim').forEach((b) => anims.push(Emoji.play(b, deadly ? 'warning' : 'biohazard', true)));
    if (deadly) { anims.push(Emoji.play(a1, 'skull', true)); return; }
    // Poisonous: queasy first, then it all comes up.
    const t0 = performance.now();
    const queasy = Emoji.play(a1, 'nauseated', false); anims.push(queasy);
    queasy.addEventListener('complete', () => {
      if (performance.now() - t0 < 1400) { queasy.goToAndPlay(0, true); return; }
      anims.push(Emoji.play(a2, 'vomit', true));
      a2.classList.add('show'); a1.classList.add('hide');
    });
  }).catch(() => {});   // without the files, the emoji character stays as a still fallback
}


// ---------------------------------------------------------------- intro video
const Intro = {
  mode() { try { return localStorage.getItem('mycete-intro') || 'daily'; } catch { return 'daily'; } },
  setMode(m) { try { localStorage.setItem('mycete-intro', m); } catch {} },
  shouldPlay() {
    const m = this.mode();
    if (m === 'off') return false;
    if (m === 'always') return true;
    const today = new Date().toLocaleDateString();
    try { if (localStorage.getItem('mycete-intro-last') === today) return false; localStorage.setItem('mycete-intro-last', today); } catch {}
    return true;
  },
  play(force) {
    if (!force && !this.shouldPlay()) return;
    const el = $('#intro'), v = $('#introVideo'), logo = el.querySelector('.intro-logo');
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      el.classList.add('out');
      setTimeout(() => { el.hidden = true; el.classList.remove('out'); logo.classList.remove('show'); v.removeAttribute('src'); v.load(); }, 480);
    };
    logo.classList.remove('show');
    el.hidden = false;
    el.onclick = finish;
    v.onended = finish;
    v.onerror = finish;
    v.ontimeupdate = () => { if (v.currentTime > 3.9) logo.classList.add('show'); };
    v.src = 'intro/intro.mp4';
    v.currentTime = 0;
    const p = v.play();
    if (p && p.catch) p.catch(finish);          // e.g. iPhone Low Power Mode blocks autoplay: just skip the intro
    setTimeout(finish, 9000);                   // never let the intro get stuck
  },
};

// ---------------------------------------------------------------- routing
const routes = [
  [/^#\/identify$/, renderIdentify, 'identify'],
  [/^#\/results$/, renderResults, 'identify'],
  [/^#\/checklist$/, renderResults, 'identify'],
  [/^#\/species\/(\d+)$/, renderSpecies, 'browse'],
  [/^#\/browse$/, renderBrowse, 'browse'],
  [/^#\/log$/, renderLog, 'log'],
  [/^#\/log\/([\w-]+)$/, renderFind, 'log'],
  [/^#\/about$/, renderAbout, 'about'],
];
async function router() {
  const h = location.hash || '#/identify';
  for (const [re, fn, tab] of routes) {
    const m = h.match(re);
    if (m) {
      document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
      $('#backBtn').hidden = !/species|log\/|results|checklist/.test(h);
      await fn(...m.slice(1));
      if (!router.keepScroll) window.scrollTo(0, 0);
      router.keepScroll = false;
      return;
    }
  }
  location.replace('#/identify');
}

// ---------------------------------------------------------------- views: identify
function renderIdentify() {
  const noModel = S.model.status === 'absent';
  view().innerHTML = `
    <div class="hero">
      <img src="icons/icon-192.png" alt="">
      <p>Snap a photo of a mushroom, lichen, moss or slime mold.<br>Everything runs on your phone — no signal needed.</p>
    </div>
    <button class="btn primary" id="takePhoto">📷 Take a photo</button>
    <button class="btn secondary" id="pickPhoto">🖼️ Choose from photos</button>
    <button class="btn ghost" id="noPhoto">📋 Identify with the checklist only</button>
    ${noModel ? `<div class="notice warn">Photo recognition isn't installed yet. Photos still go in your field log, and the checklist will narrow things down.</div>` : ''}
    <div class="notice">Tip: you can use up to 4 photos in one scan — the top, the underside and the base of the stem work best. When choosing from photos, select several at once. For gilled mushrooms, dig gently around the base — deadly Amanitas hide a cup there.</div>
    <p class="never-eat">MYcete is a field helper, not an expert. Never eat anything based on this app.</p>`;
  $('#takePhoto').onclick = () => pickPhotos('camera', 'new');
  $('#pickPhoto').onclick = () => pickPhotos('gallery', 'new');
  $('#noPhoto').onclick = () => { startIdentification(null); location.hash = '#/checklist'; };
}

const MAX_PHOTOS = 4;
function startIdentification(blobs) {
  if (S.current) for (const ph of S.current.photos) URL.revokeObjectURL(ph.url);
  S.current = { photos: [], probs: null, filters: {}, sel: 0, alertedIds: new Set(),
                when: Date.now(), coords: null, status: blobs?.length ? 'pending' : 'none', shown: 5, busy: 0 };
  if (blobs?.length && navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (p) => { if (S.current) S.current.coords = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy) }; },
      () => {}, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }
}

// Which button opened the photo picker: a brand-new scan, or another angle for the scan on screen.
let pickMode = 'new';
function pickPhotos(source, mode) { Sound.unlock(); pickMode = mode; $(source === 'camera' ? '#cameraInput' : '#galleryInput').click(); }

async function onPhotosChosen(files) {
  files = [...files].filter(Boolean);
  if (!files.length) return;
  const adding = pickMode === 'add' && S.current && S.current.photos.length && /#\/results/.test(location.hash);
  if (!adding) { startIdentification(files); location.hash = '#/results'; }
  const cur = S.current;
  const room = MAX_PHOTOS - cur.photos.length;
  if (files.length > room) toast(room ? `Using the first ${room} — a scan holds up to ${MAX_PHOTOS} photos` : `A scan holds up to ${MAX_PHOTOS} photos`);
  files = files.slice(0, Math.max(0, room));
  if (!files.length) return;
  const fresh = [];
  for (const file of files) {
    const blob = await shrinkPhoto(file, 1600, 0.85).catch(() => file);
    const ph = { blob, url: URL.createObjectURL(blob), probs: null };
    cur.photos.push(ph); fresh.push(ph);
  }
  cur.sel = cur.photos.length - 1;
  if (S.model.status === 'absent') { cur.status = 'nomodel'; return refreshIfCurrent(cur); }
  cur.busy += fresh.length; refreshIfCurrent(cur);
  for (const ph of fresh) {
    try { ph.probs = await classify(ph.blob); }
    catch (e) { console.error(e); ph.failed = true; }
    cur.busy--;
    combine(cur);
    refreshIfCurrent(cur);
  }
}

function removePhoto(cur, i) {
  const [ph] = cur.photos.splice(i, 1);
  if (ph) URL.revokeObjectURL(ph.url);
  if (!cur.photos.length) { S.current = null; location.hash = '#/identify'; return; }
  cur.sel = Math.min(cur.sel, cur.photos.length - 1);
  combine(cur); cur.shown = 5;
  router.keepScroll = true; renderResults();
}

// Blend the guesses from every angle. Half is a geometric mean, which rewards a species that looks right
// in all the photos; half is a plain average, so one blurry or odd photo can't sink the right answer.
function combine(cur) {
  const done = cur.photos.filter((ph) => ph.probs);
  if (!done.length) {
    cur.probs = null;
    cur.status = cur.busy ? 'pending' : cur.photos.some((ph) => ph.failed) ? 'error' : cur.photos.length ? 'pending' : 'none';
    return;
  }
  cur.status = 'done';
  if (done.length === 1) { cur.probs = done[0].probs; return; }
  const k = done.length, geo = new Map(); let gsum = 0;
  for (const [id] of done[0].probs) {
    let l = 0; for (const ph of done) l += Math.log(Math.max(ph.probs.get(id), 1e-7));
    const g = Math.exp(l / k); geo.set(id, g); gsum += g;
  }
  const out = new Map();
  for (const [id, g] of geo) {
    let a = 0; for (const ph of done) a += ph.probs.get(id);
    out.set(id, 0.5 * (g / gsum) + 0.5 * (a / k));
  }
  cur.probs = out;
}

function refreshIfCurrent(cur) { if (cur === S.current && /#\/(results|checklist)/.test(location.hash)) { router.keepScroll = true; renderResults(); } }

// ---------------------------------------------------------------- views: results + checklist
function renderResults() {
  const cur = S.current;
  if (!cur) { location.replace('#/identify'); return; }
  let html = '';
  if (cur.photos.length) html += photosHtml(cur);
  if (cur.status === 'pending') {
    html += `<div class="spinner"></div><p class="muted" style="text-align:center">Looking closely…${S.model.status === 'loading' ? '<br><span class="small">(first time takes a few seconds)</span>' : ''}</p>`;
    view().innerHTML = html; wirePhotos(cur); return;
  }
  if (cur.status === 'error') html += `<div class="notice warn">Photo recognition hit a problem on this phone. You can still narrow it down with the checklist below.</div>`;
  if (cur.status === 'nomodel') html += `<div class="notice warn">Photo recognition isn't installed yet — answer the questions below to narrow it down.</div>`;

  const ranked = rank(cur);
  const top = ranked.slice(0, cur.shown);
  const hasPhotoGuess = !!cur.probs;
  const anyFilter = Object.values(cur.filters).some(Boolean);

  if (hasPhotoGuess && top.length) {
    const p1 = top[0].p;
    let verdict;
    if (p1 >= 0.7) verdict = `<strong>Strong match</strong>Most likely ${esc(displayName(top[0].s))}.`;
    else if (p1 >= 0.35) verdict = `<strong>Possible match</strong>Check the details below — answering the questions helps a lot.`;
    else {
      const [gen, gp] = genusSummary(ranked)[0];
      verdict = `<strong>Not sure of the species</strong>` + (gp >= 0.4 ? `It looks most like the genus <em>${esc(gen)}</em> (${pct(gp)}).` : `Try another photo (underside and stem), or answer the questions below.`);
    }
    html += `<div class="verdict">${verdict}</div>`;
  } else {
    html += `<div class="matchcount">${ranked.length.toLocaleString()} species match${anyFilter ? '' : ' — answer the questions to narrow it down'}</div>`;
  }

  const danger = top.filter((x) => DANGER.has(x.s.saf));
  // Extra safety net with several photos: if any single photo's best guess is deadly, warn about it even
  // when the blended list has pushed it down.
  const extra = [];
  if (hasPhotoGuess && cur.photos.length > 1) for (const ph of cur.photos) {
    if (!ph.probs) continue;
    let best = null, bp = -1; for (const [id, p] of ph.probs) if (p > bp) { bp = p; best = id; }
    const s = S.byId.get(best);
    if (s && s.saf === 'deadly' && !danger.some((x) => x.s === s) && !extra.includes(s)) extra.push(s);
  }
  const alertList = [...danger.map((x) => x.s), ...extra];
  const unseen = alertList.filter((s) => !cur.alertedIds.has(s.id));
  if (hasPhotoGuess && !cur.busy && unseen.length) {
    alertList.forEach((s) => cur.alertedIds.add(s.id));
    const deadlyOnes = alertList.filter((s) => s.saf === 'deadly');
    setTimeout(() => showDangerAlert(deadlyOnes.length ? 'deadly' : 'poisonous', deadlyOnes.length ? deadlyOnes : alertList), 350);
  }
  if (danger.length || extra.length) {
    const worst = danger.some((x) => x.s.saf === 'deadly') || extra.length ? 'deadly' : 'poisonous';
    html += `<div class="notice danger"><strong>⚠ ${worst === 'deadly' ? 'Deadly' : 'Poisonous'} species among these matches.</strong> Don't touch your mouth after handling, and never eat it.`
      + (extra.length ? `<br><span class="small">One of your photos looked most like <strong>${extra.map((s) => esc(displayName(s))).join(', ')}</strong> (deadly).</span>` : '') + `</div>`;
  }

  let list = top.map((x, i) => candidateCard(x, i + 1, hasPhotoGuess)).join('');
  if (ranked.length > cur.shown) list += `<button class="btn ghost small" id="more">Show more matches</button>`;
  if (!ranked.length) list += `<div class="empty">Nothing matches every answer. Tap a highlighted answer again to undo it.</div>`;
  // With a photo guess, show the guesses first; in checklist-only mode, the questions come first.
  html += hasPhotoGuess ? list + checklistHtml(cur) : checklistHtml(cur) + `<h3>Most likely matches</h3>` + list;
  html += `<div style="margin-top:22px">${cur.photos.length ? `<button class="btn primary" id="saveFind">📓 Save to field log</button>` : ''}
           <button class="btn secondary" id="again">📷 Identify something else</button></div>
           <p class="never-eat">Never eat anything based on this app. Confirm with an expert in person.</p>`;
  view().innerHTML = html;
  wirePhotos(cur);
  RefPhotos.fill(view());

  $('#more') && ($('#more').onclick = () => { cur.shown += 10; router.keepScroll = true; renderResults(); });
  $('#again').onclick = () => { location.hash = '#/identify'; };
  $('#saveFind') && ($('#saveFind').onclick = () => saveFind(cur, ranked));
  view().querySelectorAll('.chip').forEach((c) => c.onclick = () => {
    const { q, v } = c.dataset;
    cur.filters[q] = cur.filters[q] === v ? null : v;
    if (q === 'form' && !['gilled', 'bolete'].includes(cur.filters.form)) { cur.filters.stem = null; cur.filters.spore = null; }
    cur.shown = 5; router.keepScroll = true; renderResults();
  });
}

function photosHtml(cur) {
  const sel = cur.photos[cur.sel] || cur.photos[0];
  const n = cur.photos.length;
  let h = `<img class="photo-preview" src="${sel.url}" alt="Your photo">`;
  h += `<div class="shots">` + cur.photos.map((ph, i) => `<div class="shot${i === cur.sel ? ' on' : ''}" data-i="${i}">
      <img src="${ph.url}" alt="Photo ${i + 1}">${!ph.probs && !ph.failed && cur.busy ? '<span class="shot-busy"></span>' : ''}
      <button class="shot-x" data-x="${i}" aria-label="Remove photo ${i + 1}">×</button></div>`).join('');
  if (n < MAX_PHOTOS) h += `<button class="shot add" id="addCam" aria-label="Take another photo">📷<span>Add</span></button>
      <button class="shot add" id="addPick" aria-label="Add from photos">🖼️<span>Add</span></button>`;
  h += `</div>`;
  if (cur.busy) h += `<p class="small muted shots-note">Looking at photo ${n - cur.busy + 1} of ${n}…${S.model.status === 'loading' ? ' (first time takes a few seconds)' : ''}</p>`;
  else if (n === 1 && cur.probs) h += `<p class="small muted shots-note">Add another angle — the underside and the base of the stem — for a better match.</p>`;
  else if (n > 1 && cur.probs) h += `<p class="small muted shots-note">Results combine all ${n} photos.</p>`;
  return h;
}
function wirePhotos(cur) {
  view().querySelectorAll('.shot[data-i]').forEach((el) => el.onclick = (e) => {
    if (e.target.closest('.shot-x')) return;
    cur.sel = Number(el.dataset.i); router.keepScroll = true; renderResults();
  });
  view().querySelectorAll('.shot-x').forEach((b) => b.onclick = (e) => { e.stopPropagation(); removePhoto(cur, Number(b.dataset.x)); });
  $('#addCam') && ($('#addCam').onclick = () => pickPhotos('camera', 'add'));
  $('#addPick') && ($('#addPick').onclick = () => pickPhotos('gallery', 'add'));
}

function candidateCard(x, n, hasPhotoGuess) {
  const s = x.s;
  return `<a class="cand" href="#/species/${s.id}">
    <div class="rank">${n}</div>${refThumb(s.id, 'ref-thumb cand-thumb')}
    <div class="body">
      <div class="name">${esc(displayName(s))}</div>
      ${s.c ? `<div class="sci">${esc(s.s)}</div>` : ''}
      <div class="meta">${badge(s.saf)}<span class="tag">${esc(FORM_LABEL[s.f] || s.f)}</span>${hasPhotoGuess ? `<span class="small muted">${pct(x.p)}</span>` : ''}</div>
      ${hasPhotoGuess ? `<div class="bar"><i style="width:${Math.max(2, Math.round(x.p * 100))}%"></i></div>` : ''}
    </div><div class="chev">›</div></a>`;
}

function chips(q, options, selected) {
  return `<div class="chips">${options.map(([v, label]) =>
    `<button class="chip${selected === v ? ' on' : ''}" data-q="${q}" data-v="${v}">${esc(label)}</button>`).join('')}</div>`;
}
function checklistHtml(cur) {
  const f = cur.filters; const mushroomish = !f.form || ['gilled', 'bolete'].includes(f.form);
  let h = `<h3>Narrow it down</h3><div class="muted small">Tap an answer; tap again to undo. Skip anything you're not sure about.</div>`;
  h += `<div class="q"><div class="qt">What does it look like?</div>${chips('form', Q_FORM.map(([k, l]) => [k, l]), f.form)}</div>`;
  if (mushroomish) {
    h += `<div class="q"><div class="qt">The stem</div><div class="hint">Dig gently around the base before deciding — a buried cup or sack is a key sign of deadly Amanitas.</div>${chips('stem', Q_STEM, f.stem)}</div>`;
    h += `<div class="q"><div class="qt">Spore print color</div><div class="hint">Set a cap gills-down on white and dark paper, cover it, and check after a few hours.</div>${chips('spore', Q_SPORE, f.spore)}</div>`;
  }
  h += `<div class="q"><div class="qt">Where is it growing?</div>${chips('grows', Q_GROWS, f.grows)}</div>`;
  return h;
}

async function saveFind(cur, ranked) {
  const find = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    when: cur.when, coords: cur.coords, photos: cur.photos.map((ph) => ph.blob),
    guesses: ranked.slice(0, 5).map((x) => ({ id: x.s.id, p: Math.round(x.p * 1000) / 1000 })),
    usedPhotoModel: !!cur.probs, filters: { ...cur.filters }, chosen: null, notes: '',
  };
  await DB.put(find);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  toast('Saved to your field log');
  location.hash = `#/log/${find.id}`;
}

// ---------------------------------------------------------------- views: species
function renderSpecies(id) {
  const s = S.byId.get(Number(id));
  if (!s) { view().innerHTML = `<div class="empty">Species not found.</div>`; return; }
  const facts = [
    ['Group', GROUP_LABEL[s.g]], ['Type', FORM_LABEL[s.f] || s.f], ['Family', s.fam], ['Genus', s.gen],
    s.st ? ['Stem', s.st.map((v) => ({ ring: 'ring or veil', volva: 'cup/sack at base', bare: 'bare' }[v])).join(', ')] : null,
    s.sp ? ['Spore print', s.sp.map((v) => ({ pale: 'white–cream', pink: 'pink', brown: 'brown–rusty', dark: 'purple-brown–black' }[v])).join(', ')] : null,
    s.e ? ['Lifestyle', s.e.map((v) => ({ myco: 'partners with tree roots', sapro: 'feeds on dead material', para: 'parasite', lichen: 'lichen partnership' }[v])).join(', ')] : null,
    ['Oregon sightings', `${s.n.toLocaleString()} verified on iNaturalist`],
  ].filter((r) => r && r[1]);
  const gdesc = !s.d && S.genusDesc[s.gen];
  const cr = RefPhotos.credit(s.id);
  view().innerHTML = `
    ${cr ? `<figure class="ref-hero"><span class="ref-hero-img"><img data-ref="${s.id}" alt="${esc(displayName(s))}"></span>
      <figcaption>Photo © ${esc(cr.who)} · ${esc(LIC_LABEL[cr.lic] || cr.lic)} · via iNaturalist</figcaption></figure>`
      : RefPhotos.index?.packs.length ? `<figure class="ref-hero"><span class="ref-hero-img ref-missing"><span class="ref-missing-icon"></span>
      <span class="ref-missing-t">No reference photo</span><span class="ref-missing-s">We couldn't find an openly licensed photo of this species that we're allowed to include.</span></span></figure>` : ''}
    <div class="sp-head">
      <div class="common">${esc(displayName(s))}</div>
      ${s.c ? `<div class="sci">${esc(s.s)}</div>` : ''}
    </div>
    <div class="safety-panel ${s.saf}">
      <div class="lvl">${esc(SAFETY[s.saf].label)}</div>
      <p>${esc(SAFETY[s.saf].text)}</p>
      ${s.note ? `<p><strong>${esc(s.note)}</strong></p>` : ''}
    </div>
    <dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${s.d ? `<h3>About</h3><p class="desc">${esc(s.d)}</p><p class="small muted">Description from Wikipedia (CC BY-SA).</p>` : ''}
    ${gdesc ? `<h3>About the genus <em>${esc(s.gen)}</em></h3><p class="desc">${esc(gdesc)}</p><p class="small muted">Description from Wikipedia (CC BY-SA).</p>` : ''}
    ${s.draft ? `<div class="notice">Feature details for this species were drafted from general knowledge and haven't been checked against a reference yet.</div>` : ''}
    <p class="small"><a href="https://www.inaturalist.org/taxa/${s.id}" target="_blank" rel="noopener">See photos on iNaturalist ↗</a> <span class="muted">(needs signal)</span></p>
    <p class="never-eat">Never eat anything based on this app.</p>`;
  RefPhotos.fill(view());
}

// ---------------------------------------------------------------- views: browse
let browseState = { q: '', group: '', shown: 60 };
function renderBrowse() {
  view().innerHTML = `
    <h2>Species</h2>
    <input class="search" id="q" type="search" placeholder="Search ${S.species.length.toLocaleString()} species (name or genus)" value="${esc(browseState.q)}" autocomplete="off">
    <div class="chips" style="margin:12px 0 4px">${[['', 'All'], ['fungus', 'Fungi'], ['lichen', 'Lichens'], ['moss', 'Mosses'], ['slime_mold', 'Slime molds']]
      .map(([v, l]) => `<button class="chip${browseState.group === v ? ' on' : ''}" data-g="${v}">${l}</button>`).join('')}</div>
    <div id="list"></div>`;
  const draw = () => {
    const q = browseState.q.trim().toLowerCase();
    const rows = S.species.filter((s) => (!browseState.group || s.g === browseState.group) &&
      (!q || s.s.toLowerCase().includes(q) || (s.c || '').toLowerCase().includes(q) || (s.fam || '').toLowerCase().includes(q)));
    const shown = rows.slice(0, browseState.shown);
    $('#list').innerHTML = (rows.length ? `<p class="small muted">${rows.length.toLocaleString()} species, most commonly seen first</p>` : `<div class="empty">No species match “${esc(q)}”.</div>`) +
      shown.map((s) => `<a class="list-item" href="#/species/${s.id}">${refThumb(s.id)}<div class="body"><div class="t">${esc(displayName(s))}</div>${s.c ? `<div class="s">${esc(s.s)}</div>` : ''}</div>${badge(s.saf)}</a>`).join('') +
      (rows.length > shown.length ? `<button class="btn ghost small" id="bmore" style="margin-top:12px">Show more</button>` : '');
    RefPhotos.fill($('#list'));
    $('#bmore') && ($('#bmore').onclick = () => { browseState.shown += 100; draw(); });
  };
  $('#q').oninput = (e) => { browseState.q = e.target.value; browseState.shown = 60; draw(); };
  view().querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { browseState.group = b.dataset.g; browseState.shown = 60; renderBrowse(); });
  draw();
}

// ---------------------------------------------------------------- views: field log
const thumbUrls = new Map();
function findPhotos(f) { return f.photos?.length ? f.photos : f.photo ? [f.photo] : []; }   // older finds kept a single photo
function photoUrl(find, i = 0) {
  const blob = findPhotos(find)[i];
  if (!blob) return null;
  const key = `${find.id}#${i}`;
  if (!thumbUrls.has(key)) thumbUrls.set(key, URL.createObjectURL(blob));
  return thumbUrls.get(key);
}
function findTitle(f) {
  const id = f.chosen || f.guesses?.[0]?.id; const s = id && S.byId.get(id);
  return s ? (f.chosen ? displayName(s) : `${displayName(s)}?`) : 'Unidentified find';
}

async function renderLog() {
  const finds = (await DB.all()).sort((a, b) => b.when - a.when);
  view().innerHTML = `
    <h2>Field log</h2>
    ${finds.length ? finds.map((f) => `<a class="find" href="#/log/${f.id}">
        ${findPhotos(f).length ? `<div class="thumbwrap"><img src="${photoUrl(f)}" alt="">${findPhotos(f).length > 1 ? `<span class="count">${findPhotos(f).length}</span>` : ''}</div>` : `<div class="noimg"></div>`}
        <div class="body"><div class="t">${esc(findTitle(f))}</div>
        <div class="small muted">${esc(fmtDate(f.when))}${f.coords ? ' · 📍' : ''}${f.by ? ` · from ${esc(f.by)}` : ''}</div></div>
        <div class="chev">›</div></a>`).join('')
      : `<div class="empty">No finds yet. Identify something and tap “Save to field log”.</div>`}
    <h3>Share with each other</h3>
    <p class="small muted">Send your log to the other phone as a file (works without internet over AirDrop, Nearby Share or a cable), then import it there. Finds already on the phone are skipped.</p>
    <div class="row"><button class="btn secondary small" id="exp" ${finds.length ? '' : 'disabled'}>⬆️ Export log</button>
    <button class="btn secondary small" id="imp">⬇️ Import log</button></div>`;
  $('#exp').onclick = exportLog;
  $('#imp').onclick = () => $('#importInput').click();
}

async function renderFind(id) {
  const f = await DB.get(id);
  if (!f) { view().innerHTML = `<div class="empty">This find was deleted.</div>`; return; }
  const guesses = (f.guesses || []).map((g) => ({ s: S.byId.get(g.id), p: g.p })).filter((g) => g.s);
  const danger = guesses.filter((g) => DANGER.has(g.s.saf));
  const options = guesses.map((g) => g.s);
  const chosen = f.chosen && S.byId.get(f.chosen);
  if (chosen && !options.includes(chosen)) options.unshift(chosen);
  view().innerHTML = `
    ${findPhotos(f).length ? `<img class="photo-preview" id="findBig" src="${photoUrl(f)}" alt="">` : ''}
    ${findPhotos(f).length > 1 ? `<div class="shots">${findPhotos(f).map((_, i) => `<div class="shot${i ? '' : ' on'}" data-i="${i}"><img src="${photoUrl(f, i)}" alt="Photo ${i + 1}"></div>`).join('')}</div>` : ''}
    <h2 style="margin-top:14px">${esc(findTitle(f))}</h2>
    <p class="muted small">${esc(fmtDate(f.when))}${f.by ? ` · shared by ${esc(f.by)}` : ''}</p>
    ${f.coords ? `<p class="small">📍 ${f.coords.lat.toFixed(5)}, ${f.coords.lon.toFixed(5)} (±${f.coords.acc} m) · <a href="https://www.google.com/maps/search/?api=1&query=${f.coords.lat},${f.coords.lon}" target="_blank" rel="noopener">Open in maps</a></p>` : `<p class="small muted">No location saved.</p>`}
    ${danger.length ? `<div class="notice danger"><strong>⚠ Poisonous or deadly species among the possible matches.</strong></div>` : ''}
    <h3>Your identification</h3>
    <select id="chosen"><option value="">Not decided yet</option>
      ${options.map((s) => `<option value="${s.id}"${f.chosen === s.id ? ' selected' : ''}>${esc(displayName(s))}${s.c ? ` (${esc(s.s)})` : ''}</option>`).join('')}</select>
    <h3>${f.usedPhotoModel ? 'What MYcete suggested' : 'Checklist matches'}</h3>
    ${guesses.map((g, i) => candidateCard({ s: g.s, p: g.p }, i + 1, f.usedPhotoModel)).join('') || '<p class="muted small">None saved.</p>'}
    <h3>Notes</h3>
    <textarea id="notes" placeholder="Smell, texture, what it was growing on, who found it…">${esc(f.notes || '')}</textarea>
    <div style="margin-top:22px"><button class="btn danger small" id="del">Delete this find</button></div>`;
  RefPhotos.fill(view());
  view().querySelectorAll('.shot[data-i]').forEach((el) => el.onclick = () => {
    $('#findBig').src = photoUrl(f, Number(el.dataset.i));
    view().querySelectorAll('.shot').forEach((s) => s.classList.toggle('on', s === el));
  });
  $('#chosen').onchange = async (e) => { f.chosen = e.target.value ? Number(e.target.value) : null; await DB.put(f); toast('Saved'); router.keepScroll = true; renderFind(id); };
  let t; $('#notes').oninput = (e) => { clearTimeout(t); t = setTimeout(async () => { f.notes = e.target.value; await DB.put(f); }, 500); };
  $('#del').onclick = async () => {
    if (!confirm('Delete this find? This can’t be undone.')) return;
    await DB.del(id); for (const k of [...thumbUrls.keys()]) if (k.startsWith(id + '#')) thumbUrls.delete(k); toast('Find deleted'); location.hash = '#/log';
  };
}

const blobToDataUrl = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
async function dataUrlToBlob(u) { return (await fetch(u)).blob(); }

async function exportLog() {
  const finds = await DB.all();
  let name = localStorage.getItem('mycete-name');
  if (!name) { name = (prompt('Your first name (so the other phone knows who found what):') || '').trim().slice(0, 30); if (name) localStorage.setItem('mycete-name', name); }
  const out = [];
  for (const f of finds) {
    const photos = []; for (const b of findPhotos(f)) photos.push(await blobToDataUrl(b));
    const { photo, ...rest } = f;
    out.push({ ...rest, photos, by: f.by || name || null });
  }
  const blob = new Blob([JSON.stringify({ app: 'MYcete', version: 2, exported: Date.now(), finds: out })], { type: 'application/json' });
  const fname = `MYcete log ${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([blob], fname, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'MYcete field log' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function importLog(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'MYcete' || !Array.isArray(data.finds)) throw new Error('not a MYcete log');
    const have = new Set((await DB.all()).map((f) => f.id));
    let added = 0;
    for (const f of data.finds) {
      if (!f.id || have.has(f.id)) continue;
      const urls = f.photos?.length ? f.photos : f.photo ? [f.photo] : [];
      const photos = []; for (const u of urls) photos.push(await dataUrlToBlob(u));
      const { photo, ...rest } = f;
      await DB.put({ ...rest, photos }); added++;
    }
    toast(added ? `Imported ${added} find${added === 1 ? '' : 's'}` : 'Nothing new to import');
    if (location.hash === '#/log') renderLog(); else location.hash = '#/log';
  } catch (e) { console.error(e); toast('That file isn’t a MYcete log'); }
}

// ---------------------------------------------------------------- views: about
async function renderAbout() {
  const finds = await DB.all();
  const m = S.model;
  const modelLine = m.status === 'absent' ? 'Not installed yet (checklist-only mode)'
    : m.info?.final ? `Installed — on unseen test photos: right species first guess ${pct(m.info.final.top1)}, in top 5 ${pct(m.info.final.top5)}, right genus ${pct(m.info.final.genus)}`
    : 'Installed';
  view().innerHTML = `
    <h2>About MYcete</h2>
    <div class="card">
      <p style="margin-top:0"><strong>${S.species.length.toLocaleString()} species</strong> of fungi, lichens, mosses and slime molds recorded in Oregon, chosen from verified iNaturalist sightings, plus rare dangerous species kept in on purpose.</p>
      <p class="small"><strong>Photo recognition:</strong> ${esc(modelLine)}</p>
      <p class="small"><strong>Field log:</strong> ${finds.length} find${finds.length === 1 ? '' : 's'} saved on this phone.</p>
      <p class="small" style="margin-bottom:0"><strong>Works offline:</strong> ${'serviceWorker' in navigator && navigator.serviceWorker.controller ? 'yes — everything is stored on this phone' : 'after the first full load'}</p>
    </div>
    <h3>Warnings</h3>
    <div class="card">
      <div class="setrow"><div><strong>Warning sounds</strong><div class="small muted">Plays with deadly and poisonous pop-ups. iPhones stay quiet when the ringer switch is on silent.</div></div>
        <input type="checkbox" class="toggle" id="soundToggle" ${Sound.enabled() ? 'checked' : ''} aria-label="Warning sounds"></div>
      <div class="row" style="margin-top:12px"><button class="btn ghost small" id="pvDeadly">☠ Preview deadly</button><button class="btn ghost small" id="pvPoison">🤢 Preview poisonous</button></div>
    </div>
    <h3>Intro video</h3>
    <div class="card">
      <div class="chips">${[['always', 'Every time'], ['daily', 'First open each day'], ['off', 'Off']].map(([k, l]) =>
        `<button class="chip${Intro.mode() === k ? ' on' : ''}" data-intro="${k}">${l}</button>`).join('')}</div>
      <button class="btn ghost small" id="pvIntro" style="margin-top:12px">▶ Play intro now</button>
    </div>
    <h3>Look &amp; feel</h3>
    <div class="skins">${SKINS.map(([k, l]) => `<button class="skin${currentSkin() === k ? ' on' : ''}" data-skin="${k}"><div class="sw"></div><span>${l}</span></button>`).join('')}</div>
    <h3>Safety</h3>
    <div class="notice danger">MYcete helps you figure out what you're looking at. It can be wrong, and photos can't show smell, spore prints, or what's under the soil. <strong>Never eat a wild mushroom based on this app.</strong> Many deadly species look like edible ones. Confirm with an experienced forager or mycologist in person.</div>
    <p class="small">If someone may have eaten a poisonous mushroom, call <strong>Poison Control: 1-800-222-1222</strong> right away, even before symptoms. Keep a sample of the mushroom.</p>
    <h3>Install on your home screen</h3>
    <p class="small"><strong>iPhone:</strong> open MYcete in Safari → Share button → <em>Add to Home Screen</em>.<br><strong>Android:</strong> open in Chrome → ⋮ menu → <em>Add to Home screen</em> or <em>Install app</em>.</p>
    <h3>Credits</h3>
    <p class="small muted">Species records, training photos and reference photos from iNaturalist contributors (openly licensed photos only; each species page credits its photographer). Descriptions from Wikipedia, CC BY-SA. Orbitron, IM Fell English, Press Start 2P and VT323 fonts under the SIL Open Font License. Animated emoji: Google Noto Animated Emoji, CC BY 4.0. Animation player: lottie-web (MIT). Intro footage from Pexels (Pexels License). Built with Claude for private use.</p>`;
  view().querySelectorAll('.skin').forEach((b) => b.onclick = () => { setSkin(b.dataset.skin); router.keepScroll = true; renderAbout(); });
  view().querySelectorAll('[data-intro]').forEach((b) => b.onclick = () => { Intro.setMode(b.dataset.intro); router.keepScroll = true; renderAbout(); });
  $('#pvIntro').onclick = () => Intro.play(true);
  $('#soundToggle').onchange = (e) => { Sound.setEnabled(e.target.checked); if (e.target.checked) { Sound.unlock(); toast('Warning sounds on'); } else toast('Warning sounds off'); };
  const sample = (saf) => S.species.filter((x) => x.saf === saf).slice(0, 2);
  $('#pvDeadly').onclick = () => { Sound.unlock(); showDangerAlert('deadly', sample('deadly')); };
  $('#pvPoison').onclick = () => { Sound.unlock(); showDangerAlert('poisonous', sample('poisonous')); };
}

// ---------------------------------------------------------------- themes
const SKINS = [['forest', 'Forest'], ['woods', 'Deep Woods'], ['aero', 'Frutiger Aero'], ['y2k', 'Y2K'], ['journal', 'Field Journal'], ['glow', 'Bioluminescent'], ['pixel', 'Retro Pixel'], ['autumn', 'Autumn Harvest'], ['coast', 'Coastal Fog'], ['chrome', 'Y2K Chrome'], ['cassette', 'Cassette Futurism'], ['myco', 'Mycelium']];
const SKIN_BAR = { forest: '#1c3828', woods: '#111613', aero: '#1aa7ec', y2k: '#dfe4ee', journal: '#3b2a1b', glow: '#050b10', pixel: '#14152b', autumn: '#8a3414', coast: '#56707b', chrome: '#c3c7d4', cassette: '#1e1a16', myco: '#0d0906' };
function currentSkin() { return document.documentElement.dataset.skin || 'forest'; }
function setSkin(k) {
  if (k === 'forest') delete document.documentElement.dataset.skin; else document.documentElement.dataset.skin = k;
  try { localStorage.setItem('mycete-skin', k); } catch {}
  applySkinBar();
}
function applySkinBar() { document.querySelector('meta[name=theme-color]').setAttribute('content', SKIN_BAR[currentSkin()]); }

// ---------------------------------------------------------------- photo utils
async function shrinkPhoto(file, maxSide, quality) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close && bmp.close();
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', quality));
}

// ---------------------------------------------------------------- boot
async function boot() {
  $('#backBtn').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#/identify'));
  $('#cameraInput').onchange = (e) => { onPhotosChosen(e.target.files); e.target.value = ''; };
  $('#galleryInput').onchange = (e) => { onPhotosChosen(e.target.files); e.target.value = ''; };
  $('#importInput').onchange = (e) => { if (e.target.files[0]) importLog(e.target.files[0]); e.target.value = ''; };
  const showNet = () => { $('#offlineDot').hidden = navigator.onLine; };
  addEventListener('online', showNet); addEventListener('offline', showNet); showNet();

  applySkinBar();
  Intro.play();
  view().innerHTML = `<div class="spinner"></div>`;
  const data = await (await fetch('data/species.json')).json();
  S.species = data.species.sort((a, b) => b.n - a.n);
  S.genusDesc = data.genus_desc;
  for (const s of S.species) S.byId.set(s.id, s);
  await Promise.all([checkModel(), RefPhotos.load()]);
  addEventListener('hashchange', router);
  router();
  setTimeout(() => Emoji.load().catch(() => {}), 4000);
  setTimeout(() => { if (navigator.onLine) RefPhotos.prefetchAll(); }, 9000);
  if (S.model.status === 'available') setTimeout(() => ensureSession().catch(() => { S.model.status = 'error'; }), 1500);   // warm up in the background

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'updated') toast('MYcete was updated'); });
  }
}
boot();
