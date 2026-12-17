const API_URL = "https://script.google.com/macros/s/AKfycbzrJkSSLTv4oZjeOGHpQg9p9z9imFRC7yptTNFp9ZGOBuam1UFqDcQ7zoKS1SiZSJ-B/exec";

const $ = id => document.getElementById(id);
const cv = $("stage");
const ctx = cv.getContext("2d");
const STYLES = {
  cartoon: {
    char: ", cute 3D cartoon character for kids, full body, centered, plain solid white background, no text",
    bg: ", colorful 3D cartoon children's storybook background scene, no people, no text"
  },
  realistic: {
    char: ", photorealistic, full body, standing naturally, realistic proportions and skin texture, soft studio lighting, plain solid white background, no text",
    bg: ", photorealistic natural scenery, soft daylight, cinematic, no people, no animals, no text"
  }
};
const voiceRate = () => Number($("voice").selectedOptions[0].dataset.rate) || 1;
const styleKey = () => $("style").value;

let story = { title: "", characters: [], scenes: [] };
let current = 0;
let audioCtx = null;
let musicBuffer = null;
let playing = null;

const setStatus = m => { $("status").textContent = m; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- API ---------- */
async function api(action, payload = {}) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, ...payload })
  });
  const raw = await res.text();
  let data;
  try { data = JSON.parse(raw); }
  catch (_) { throw new Error("Backend నుంచి సరైన JSON రాలేదు. Apps Script deployment తనిఖీ చేయండి."); }
  if (data.success === false || data.error) throw new Error(data.error || "API error");
  return data;
}

async function retry(fn, n = 2) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (i >= n - 1) throw e; await sleep(1500); }
  }
}

async function pool(tasks, limit, onDone) {
  let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < tasks.length) {
      const task = tasks[i++];
      try { await task(); } catch (e) { console.warn(e); }
      onDone();
    }
  }));
}

/* ---------- Audio / image helpers ---------- */
function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

async function decodeBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return ensureAudio().decodeAudioData(bytes.buffer);
}

const loadImg = src => new Promise((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => no(new Error("Image load failed"));
  img.src = src;
});

/* ---------- Story generation ---------- */
async function generateStory() {
  const text = $("story").value.trim();
  if (!text) { alert("ముందుగా తెలుగులో కథను రాయండి."); return; }

  const btn = $("generateBtn");
  btn.disabled = true;
  btn.textContent = "⏳ AI పని చేస్తోంది...";
  stop();

  try {
    setStatus("Gemini కథను సీన్లుగా విభజిస్తోంది...");
    const r = await api("analyzeStory", { story: text });

    const scenes = (r.scenes || []).map(s => ({
      text: String(s.text || "").trim(),
      characters: Array.isArray(s.characters) ? s.characters : [],
      action: String(s.action || "idle").toLowerCase(),
      bgPrompt: s.backgroundPrompt || s.imagePrompt || "",
      duration: Number(s.duration) || 5
    })).filter(s => s.text);

    if (!scenes.length) throw new Error("AI responseలో scenes కనిపించలేదు.");

    story = { title: r.title || "", characters: r.characters || [], scenes };
    current = 0;
    renderList();
    updateUI();
    drawFrame(story.scenes[0], 0);
    await makeAssets();
  } catch (e) {
    console.error(e);
    setStatus("Error: " + e.message);
    alert("సమస్య వచ్చింది: " + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ Generate Video Assets";
  }
}

function buildTasks() {
  const tasks = [];
  story.characters.forEach(c => {
    if (c.img) return;
    tasks.push(async () => {
      const prompt = (c.imagePrompt || c.description || c.name) + STYLES[styleKey()].char;
      const r = await retry(() => api("generateImage", { prompt }));
      c.img = await loadImg(r.dataUrl);
    });
  });
  story.scenes.forEach(s => {
    if (!s.bg) {
      tasks.push(async () => {
        const prompt = (s.bgPrompt || "happy forest village") + STYLES[styleKey()].bg;
        const r = await retry(() => api("generateImage", { prompt }));
        s.bg = await loadImg(r.dataUrl);
      });
    }
    if (!s.buffer) {
      tasks.push(async () => {
        const spk = $("voice").value;
        const r = await retry(() => api("generateVoice", { text: s.text, speaker: spk }));
        s.buffer = await decodeBase64(r.audioBase64);
        s.speaker = spk;
      });
    }
  });
  return tasks;
}

async function makeAssets() {
  ensureAudio();
  const tasks = buildTasks();
  let done = 0;
  const total = tasks.length;
  const btn = $("retryBtn");
  btn.disabled = true;

  await pool(tasks, 3, () => {
    done++;
    setStatus(`చిత్రాలు, వాయిస్ తయారవుతున్నాయి ${done}/${total}`);
  });

  const missing = buildTasks().length;
  btn.disabled = false;
  renderList();
  drawFrame(story.scenes[current], 0);
  setStatus(missing
    ? `${missing} అంశాలు విఫలమయ్యాయి. "Retry Missing" నొక్కండి.`
    : "అన్నీ సిద్ధం. ▶ Play నొక్కండి.");
}

/* ---------- Scene list / editor ---------- */
const sceneReady = s => !!(s.bg && s.buffer);

function renderList() {
  const list = $("sceneList");
  list.replaceChildren();
  story.scenes.forEach((s, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "scene-item" + (sceneReady(s) ? "" : " missing");
    b.textContent = `${sceneReady(s) ? "✅" : "⚠️"} Scene ${i + 1} (${s.action}): ${s.text}`;
    b.addEventListener("click", () => {
      stop();
      current = i;
      updateUI();
      drawFrame(s, 0);
    });
    list.appendChild(b);
  });
}

function updateUI() {
  const s = story.scenes[current];
  if (!s) return;
  $("sceneNumber").textContent = `${current + 1} / ${story.scenes.length}`;
  $("editScene").value = s.text;
  [...$("sceneList").children].forEach((el, i) => el.classList.toggle("active", i === current));
}

function moveScene(d) {
  if (!story.scenes.length) return;
  stop();
  current = Math.max(0, Math.min(story.scenes.length - 1, current + d));
  updateUI();
  drawFrame(story.scenes[current], 0);
}

function saveScene() {
  const s = story.scenes[current];
  if (!s) return;
  const text = $("editScene").value.trim();
  if (!text) { alert("Scene text cannot be empty."); return; }
  s.text = text;
  s.buffer = null;
  renderList();
  updateUI();
  drawFrame(s, 0);
  setStatus('Scene సేవ్ అయింది. కొత్త వాయిస్ కోసం "Retry Missing" నొక్కండి.');
}

/* ---------- Drawing ---------- */
function wrapLines(text, maxW) {
  const lines = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function drawFrame(s, t) {
  if (!s) return;
  const W = cv.width, H = cv.height;

  // background
  if (s.bg) {
    const r = Math.max(W / s.bg.width, H / s.bg.height) * 1.1;
    const w = s.bg.width * r, h = s.bg.height * r;
    ctx.drawImage(s.bg, (W - w) / 2 + Math.sin(t * 0.4) * W * 0.02, (H - h) / 2, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#79c7ed"); g.addColorStop(0.55, "#b7e8a1"); g.addColorStop(1, "#f6d78b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // characters
  let names = s.characters.length ? s.characters : story.characters.slice(0, 1).map(c => c.name);
  const list = names.map(n => story.characters.find(c => c.name === n)).filter(Boolean).slice(0, 3);
  const size = H * 0.5;
  const a = s.action;

  list.forEach((c, i) => {
    const baseX = W * (i + 1) / (list.length + 1);
    let x = baseX, y = H * 0.6, rot = 0;
    const heavy = styleKey() === "realistic";
    if (a === "walk") {
      const f = heavy ? 3 : 7;
      x += Math.sin(t * (heavy ? 0.4 : 0.8)) * W * 0.12;
      y -= Math.abs(Math.sin(t * f)) * H * (heavy ? 0.018 : 0.04);
      rot = Math.sin(t * f) * (heavy ? 0.02 : 0.06);
    }
    else if (a === "cry") { x += Math.sin(t * 35) * 4; rot = 0.05; }
    else if (a === "jump" || a === "laugh") { y -= Math.abs(Math.sin(t * 5)) * H * 0.12; }
    else if (a === "talk") { rot = Math.sin(t * 9) * 0.04; y -= Math.abs(Math.sin(t * 9)) * H * 0.015; }
    else { y += Math.sin(t * 2) * H * 0.01; }

    const k0 = c.img ? size / Math.max(c.img.width, c.img.height) : 1;
    const ground = H * 0.6 + (c.img ? c.img.height * k0 / 2 : size * 0.25);
    const lift = Math.max(0.5, 1 - (H * 0.6 - y) / (H * 0.3));
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.beginPath();
    ctx.ellipse(x, ground, size * 0.3 * lift, size * 0.06 * lift, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    if (c.img) {
      ctx.globalCompositeOperation = "multiply"; // white background disappears
      const k = size / Math.max(c.img.width, c.img.height);
      ctx.drawImage(c.img, -c.img.width * k / 2, -c.img.height * k / 2, c.img.width * k, c.img.height * k);
    } else {
      ctx.font = `${size * 0.5}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("🧒", 0, 0);
    }
    ctx.restore();

    if (a === "cry") {
      ctx.font = `${H * 0.05}px sans-serif`;
      ctx.textAlign = "center";
      for (let k = 0; k < 3; k++) {
        const fall = (t * 150 + k * 60) % (H * 0.15);
        ctx.fillText("💧", x + (k - 1) * size * 0.12, y - size * 0.25 + fall);
      }
    }
  });

  // subtitle
  const fs = Math.round(W * 0.032);
  ctx.font = `bold ${fs}px "Noto Sans Telugu", Arial, sans-serif`;
  ctx.textAlign = "center";
  const lines = wrapLines(s.text, W * 0.86).slice(0, 4);
  const lh = fs * 1.4, barH = lines.length * lh + fs * 0.6;
  ctx.fillStyle = "rgba(0,0,0,.55)";
  ctx.fillRect(0, H - barH, W, barH);
  ctx.fillStyle = "#fff";
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H - barH + fs * 0.3 + (i + 1) * lh - lh * 0.25));
}

/* ---------- Playback / export ---------- */
function stop() {
  if (!playing) return;
  cancelAnimationFrame(playing.raf);
  playing.sources.forEach(s => { try { s.stop(); } catch (_) {} });
  playing = null;
}

async function play(record) {
  const sc = story.scenes;
  if (!sc.length) { alert("ముందుగా Generate నొక్కండి."); return; }
  stop();
  ensureAudio();
  await audioCtx.resume();

  const starts = [];
  let total = 0;
  sc.forEach(s => {
    s.len = s.buffer ? s.buffer.duration / voiceRate() + 0.6 : Math.max(s.duration, 3);
    starts.push(total);
    total += s.len;
  });

  const dest = audioCtx.createMediaStreamDestination();
  const out = audioCtx.createGain();
  out.connect(audioCtx.destination);
  out.connect(dest);

  const t0 = audioCtx.currentTime + 0.2;
  const sources = [];
  sc.forEach((s, i) => {
    if (!s.buffer) return;
    const src = audioCtx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = voiceRate();
    src.connect(out);
    src.start(t0 + starts[i]);
    sources.push(src);
  });
  if (!musicBuffer) {
    addDefaultMusic(t0, total, out, sources);
  } else {
    const m = audioCtx.createBufferSource();
    const g = audioCtx.createGain();
    m.buffer = musicBuffer;
    m.loop = true;
    g.gain.value = 0.25;
    m.connect(g);
    g.connect(out);
    m.start(t0);
    sources.push(m);
  }

  let rec = null;
  const chunks = [];
  if (record) {
    if (!cv.captureStream || !window.MediaRecorder) { alert("ఈ బ్రౌజర్‌లో వీడియో రికార్డింగ్ లేదు."); return; }
    const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mt = ["video/webm;codecs=vp9,opus", "video/webm"].find(t => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, { mimeType: mt });
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "kids-story.webm";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setStatus("వీడియో డౌన్‌లోడ్ అయింది (WebM).");
    };
    rec.start();
  }

  playing = { raf: 0, sources };
  setStatus(record ? "వీడియో రికార్డ్ అవుతోంది. ఈ ట్యాబ్ తెరిచే ఉంచండి..." : "ప్లే అవుతోంది...");
  let last = -1;

  const tick = () => {
    const now = Math.max(0, audioCtx.currentTime - t0);
    if (now >= total) {
      stop();
      if (rec && rec.state === "recording") rec.stop();
      else setStatus("ప్రివ్యూ ముగిసింది.");
      return;
    }
    let i = 0;
    while (i + 1 < sc.length && starts[i + 1] <= now) i++;
    if (i !== last) { last = i; current = i; updateUI(); }
    drawFrame(sc[i], now - starts[i]);
    playing.raf = requestAnimationFrame(tick);
  };
  tick();
}

function addDefaultMusic(t0, total, out, sources) {
  const g = audioCtx.createGain();
  g.gain.value = 0.07;
  g.connect(out);
  const notes = [261.6, 329.6, 392, 440, 392, 329.6, 293.7, 329.6, 392, 523.3, 440, 392, 329.6, 293.7, 261.6, 196];
  for (let t = 0, i = 0; t < total; t += 0.6, i++) {
    const o = audioCtx.createOscillator();
    const e = audioCtx.createGain();
    o.type = "triangle";
    o.frequency.value = notes[i % notes.length];
    e.gain.setValueAtTime(0.0001, t0 + t);
    e.gain.linearRampToValueAtTime(1, t0 + t + 0.05);
    e.gain.exponentialRampToValueAtTime(0.001, t0 + t + 0.55);
    o.connect(e);
    e.connect(g);
    o.start(t0 + t);
    o.stop(t0 + t + 0.6);
    sources.push(o);
  }
}

async function previewVoice() {
  const s = story.scenes[current];
  if (!s || !s.buffer) { alert("ఈ సీన్ వాయిస్ ఇంకా సిద్ధం కాలేదు."); return; }
  ensureAudio();
  await audioCtx.resume();
  const src = audioCtx.createBufferSource();
  src.buffer = s.buffer;
  src.playbackRate.value = voiceRate();
  src.connect(audioCtx.destination);
  src.start();
}

/* ---------- Other controls ---------- */
function setFormat() {
  const portrait = $("format").value === "portrait";
  cv.width = portrait ? 720 : 1280;
  cv.height = portrait ? 1280 : 720;
  cv.classList.toggle("portrait", portrait);
  if (story.scenes.length) drawFrame(story.scenes[current], 0);
}

async function loadMusic(e) {
  const file = e.target.files[0];
  musicBuffer = null;
  if (!file) return;
  try {
    musicBuffer = await ensureAudio().decodeAudioData(await file.arrayBuffer());
    setStatus("సంగీతం సిద్ధం.");
  } catch (_) {
    setStatus("ఈ సంగీత ఫైల్ చదవలేకపోయాం. వేరే ఫైల్ ప్రయత్నించండి.");
  }
}

$("generateBtn").addEventListener("click", generateStory);
$("retryBtn").addEventListener("click", () => story.scenes.length && makeAssets());
$("previousBtn").addEventListener("click", () => moveScene(-1));
$("nextBtn").addEventListener("click", () => moveScene(1));
$("saveBtn").addEventListener("click", saveScene);
$("playBtn").addEventListener("click", () => play(false));
$("exportBtn").addEventListener("click", () => play(true));
$("voiceBtn").addEventListener("click", previewVoice);
$("format").addEventListener("change", setFormat);
$("music").addEventListener("change", loadMusic);
$("style").addEventListener("change", () => {
  story.characters.forEach(c => { c.img = null; });
  story.scenes.forEach(s => { s.bg = null; });
  if (story.scenes.length) {
    renderList();
    drawFrame(story.scenes[current], 0);
    setStatus('స్టైల్ మారింది. కొత్త చిత్రాల కోసం "Retry Missing" నొక్కండి.');
  }
});
$("voice").addEventListener("change", () => {
  const spk = $("voice").value;
  let changed = false;
  story.scenes.forEach(s => { if (s.speaker !== spk) { s.buffer = null; changed = true; } });
  if (!story.scenes.length) return;
  renderList();
  setStatus(changed
    ? 'వాయిస్ మారింది. కొత్త వాయిస్ కోసం "Retry Missing" నొక్కండి.'
    : "వాయిస్ మారింది. ప్లే చేసి చూడండి.");
});

ctx.fillStyle = "#79c7ed";
ctx.fillRect(0, 0, cv.width, cv.height);
