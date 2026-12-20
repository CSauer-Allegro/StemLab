/* StemLab Player — part of Curt Sauer's classroom app family (FretLab, StemLab).
   No accounts, no uploads: every file stays on this device. */
(() => {
'use strict';
const VERSION = '__VERSION__';
const EDITION = '__EDITION__';
const TEACHER = EDITION === 'teacher' || /(^|[#&])teacher\b/.test(location.hash);

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const UA = navigator.userAgent;
const isIOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMac = !isIOS && /Mac/.test(navigator.platform || UA);
const isSafari = /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(UA);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const store = {
  get(k, d) { try { const v = localStorage.getItem('stemlab.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('stemlab.' + k, JSON.stringify(v)); } catch (e) {} }
};

/* ---------- roles & names ---------- */
const ROLES = [
  { id: 'bass',   re: /bass/i,                            label: 'Bass',   color: '#4cc38a' },
  { id: 'guitar', re: /guit|gtr/i,                        label: 'Guitar', color: '#f0a030' },
  { id: 'drums',  re: /drum|kit\b|perc/i,                 label: 'Drums',  color: '#e5534b' },
  { id: 'keys',   re: /piano|keys?\b|keyboard|synth|organ/i, label: 'Keys', color: '#b48cf2' },
  { id: 'vocals', re: /vocal|vox|voice|sing/i,            label: 'Vocals', color: '#3fa7f5' },
  { id: 'lead',   re: /lead|melody|solo/i,                label: 'Lead',   color: '#f2d36b' },
  { id: 'other',  re: /other|inst|backing|rest|accomp/i,  label: 'Other',  color: '#9aa3b2' }
];
const ROLE_ORDER = ['guitar', 'bass', 'drums', 'keys', 'lead', 'vocals', 'other', 'mix'];
const SPARE = ['#e0779f', '#56c9c9', '#c9a35a', '#8fb4ff'];
function roleOf(name) { for (const r of ROLES) if (r.re.test(name)) return r; return null; }
function cleanName(file) {
  let b = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').replace(/([a-z])-(?=[a-z])/gi, '$1 ').replace(/^\s*\d+\s*[-.)\s]\s*/, '').trim();
  const r = roleOf(b);
  if (r && b.length > 16) return r.label;
  b = b.replace(/[()[\]]/g, '').trim();
  return b ? b.charAt(0).toUpperCase() + b.slice(1) : 'Track';
}
const isAudioName = n => /\.(mp3|wav|m4a|aac|mp4|ogg|oga|opus|flac|aif|aiff|webm)$/i.test(n);
const fmt = t => { if (!isFinite(t) || t < 0) t = 0; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
const fmtShort = t => { const m = Math.floor(t / 60), s = Math.floor(t - m * 60); return m + ':' + (s < 10 ? '0' : '') + s; };

/* ---------- state ---------- */
const S = {
  title: '', stems: [], dur: 0, sr: 44100,
  myPart: -1, mode: 'full', speed: 1, semis: 0,
  loop: { a: null, b: null, on: false }, view: null,
  countIn: false, bpm: 100, beats: 4,
  trainer: { on: false, start: 70, step: 5, every: 2, target: 100 },
  teacherNote: '', notes: '',
  playing: false, pos: 0, pending: null, loading: false
};
let ac = null, master = null, limiter = null, analyser = null, node = null, splitter = null;
let clickNodes = [], lastT = 0, passes = 0, lastUpdPerf = 0, nodeLatency = 0.1;

/* ---------- status / messages ---------- */
let msgTimer = 0;
function msg(text, kind) {
  const m = $('#msg'); m.textContent = text || ''; m.className = kind || '';
  clearTimeout(msgTimer);
  if (text && kind !== 'stay') msgTimer = setTimeout(() => { m.textContent = ''; m.className = ''; }, kind === 'err' ? 9000 : 5000);
}
function updSound() {
  const el = $('#sound');
  if (!ac) { el.textContent = '🔈 Sound: tap ▶ to start'; return; }
  el.textContent = ac.state === 'running' ? '🔊 Sound on' : '🔇 Sound paused — tap ▶';
}

/* ---------- audio context ---------- */
async function ensureAC() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ac = new AC({ latencyHint: 'playback' });
    master = ac.createGain(); master.gain.value = 0.9;
    limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 12;
    limiter.attack.value = 0.003; limiter.release.value = 0.12;
    analyser = ac.createAnalyser(); analyser.fftSize = 2048;
    master.connect(limiter); limiter.connect(analyser); analyser.connect(ac.destination);
    ac.onstatechange = updSound;
    window.stemlabAudio = { get ac() { return ac; }, get analyser() { return analyser; } };
  }
  if (ac.state !== 'running') { try { await ac.resume(); } catch (e) {} }
  updSound();
  return ac;
}
function beep() {
  ensureAC().then(() => {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + 0.02;
    o.frequency.value = 660; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.55);
    msg(ac.state === 'running' ? 'Beep! If you heard nothing, check the volume and the output device.' : 'Sound is blocked — click ▶ once, then try again.');
  });
}

/* ---------- loading ---------- */
async function loadFiles(list) {
  const files = [...list];
  if (!files.length) return;
  const pack = files.find(f => /\.(stemlab|zip)$/i.test(f.name));
  try {
    if (pack) return await loadPack(await pack.arrayBuffer(), pack.name);
    const audio = files.filter(f => isAudioName(f.name) || (f.type || '').startsWith('audio/'));
    if (!audio.length) return msg("Those don't look like audio files. Try MP3, WAV or M4A — or a .stemlab pack.", 'err');
    const items = [];
    for (const f of audio) items.push({ name: f.name, bytes: await f.arrayBuffer(), type: f.type || '' });
    await loadStems(items, { title: guessTitle(audio.map(f => f.name)) });
  } catch (e) { console.error(e); busy(false); msg('Could not open that: ' + (e.message || e), 'err'); }
}
function guessTitle(names) {
  if (names.length === 1) return names[0].replace(/\.[^.]+$/, '');
  let p = names[0];
  for (const n of names) { let i = 0; while (i < p.length && i < n.length && p[i] === n[i]) i++; p = p.slice(0, i); }
  p = p.replace(/[\s_\-(.[]+$/, '').replace(/^\d+[\s_-]*/, '').trim();
  return p.length >= 3 ? p : 'My song';
}
function busy(on, text) {
  S.loading = !!on;
  $('#openBtn').disabled = $('#demoBtn').disabled = !!on;
  if (on) msg(text || 'Loading…', 'stay'); else if ($('#msg').className === 'stay') msg('');
}

async function loadStems(items, opt = {}) {
  stopPlayback(true);
  busy(true, 'Loading stems…');
  await ensureAC();
  if (items.length > 8) { msg('StemLab plays up to 8 stems — using the first 8.', 'err'); items = items.slice(0, 8); }
  const decoded = [], fails = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    msg(`Loading stems… ${i + 1} of ${items.length}: ${it.name}`, 'stay');
    try { const ab = await decode(ac, it.bytes); decoded.push({ it, mono: toMono(ab, ab.length) }); }
    catch (e) { fails.push(it.name); }
  }
  if (!decoded.length) { busy(false); return msg("Couldn't read " + fails.join(', ') + '. Try MP3, WAV or M4A.', 'err'); }
  const sr = ac.sampleRate;
  const len = Math.max(...decoded.map(d => d.mono.length));
  let spare = 0;
  const stems = decoded.map(({ it, mono: m0 }) => {
    let mono = m0;
    if (mono.length < len) { mono = new Float32Array(len); mono.set(m0); }
    const role = it.role ? (ROLES.find(r => r.id === it.role) || null) : roleOf(it.name);
    return {
      name: it.label || cleanName(it.name), role: role ? role.id : (decoded.length === 1 ? 'mix' : 'other'),
      color: it.color || (role ? role.color : SPARE[spare++ % SPARE.length]),
      file: { name: it.name, bytes: it.bytes, type: it.type || '' },
      peaks: makePeaks(mono, sr), peakMax: 0, vol: it.volume != null ? it.volume : 1,
      mute: !!it.mute, solo: false, eff: 1, data: mono
    };
  });
  stems.forEach(s => { let m = 0; for (const p of s.peaks) if (p > m) m = p; s.peakMax = m || 1; });
  if (!opt.keepOrder) stems.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  S.stems = stems; S.sr = sr; S.dur = len / sr; S.title = opt.title || 'My song';
  S.pos = 0; S.loop = { a: null, b: null, on: false }; S.view = null; S.myPart = -1; S.mode = 'full';
  S.teacherNote = opt.teacherNote || ''; S.notes = opt.notes || '';
  if (opt.bpm) S.bpm = opt.bpm; if (opt.beats) S.beats = opt.beats;
  try { await buildEngine(); }
  catch (e) { console.error(e); busy(false); return msg('Audio engine failed to start: ' + (e.message || e) + ' — try Chrome or update your browser.', 'err'); }
  stems.forEach(s => { s.data = null; });
  if (opt.practice) applyPractice(opt.practice);
  buildLanes(); refreshAll();
  busy(false);
  updMixUI(!opt.fromSplit);
  if (fails.length) msg("Skipped (couldn't read): " + fails.join(', '), 'err');
  else if (stems.length === 1) msg('One track loaded — a full mix. Split it into stems, or just slow it down and loop it.', 'ok');
  else if (opt.practice && S.myPart >= 0) msg(`Pack loaded: you're on ${S.stems[S.myPart].name}, ${S.mode === 'along' ? 'Play-along' : S.mode === 'focus' ? 'Focus' : 'Full mix'}, ${Math.round(S.speed * 100)}% speed. Press ▶.`, 'ok');
  else msg(`Loaded ${stems.length} stems. Pick your part on the left. 🎸`, 'ok');
}
function decode(ctx, bytes) {
  const copy = bytes.slice(0);
  return new Promise((res, rej) => {
    const p = ctx.decodeAudioData(copy, res, rej);
    if (p && p.then) p.then(res, rej);
  });
}
function toMono(ab, len) {
  const out = new Float32Array(len), n = ab.numberOfChannels;
  for (let c = 0; c < n; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) out[i] += d[i]; }
  if (n > 1) { const k = 1 / n; for (let i = 0; i < len; i++) out[i] *= k; }
  return out;
}
const PPS = 200;
function makePeaks(d, sr) {
  const step = sr / PPS, n = Math.ceil(d.length / step), out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    let m = 0; const a = Math.floor(k * step), b = Math.min(d.length, Math.floor((k + 1) * step));
    for (let i = a; i < b; i += 2) { const v = d[i] < 0 ? -d[i] : d[i]; if (v > m) m = v; }
    out[k] = m;
  }
  return out;
}

/* ---------- engine (Signalsmith Stretch, one multi-channel node = perfect sync) ---------- */
async function buildEngine() {
  if (node) { try { node.schedule({ active: false }); node.disconnect(); } catch (e) {} node = null; }
  const n = S.stems.length;
  node = await SignalsmithStretch(ac, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [n] });
  splitter = ac.createChannelSplitter(n);
  node.connect(splitter);
  S.stems.forEach((s, i) => {
    s.gain = ac.createGain(); s.pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    splitter.connect(s.gain, i, 0);
    if (s.pan) { s.gain.connect(s.pan); s.pan.connect(master); } else s.gain.connect(master);
  });
  const chans = S.stems.map(s => s.data);
  await node.addBuffers(chans, chans.map(c => c.buffer));
  try { nodeLatency = clamp(await node.latency(), 0.02, 0.4); } catch (e) { nodeLatency = 0.1; }
  node.setUpdateInterval(0.03, onTime);
  node.schedule({ active: false, input: 0, rate: 1 });
  $('#engineInfo').textContent = `${n} stem${n > 1 ? 's' : ''} · ${(S.sr / 1000).toFixed(1)} kHz`;
}
function loopOn() { return S.loop.on && S.loop.a != null && S.loop.b != null && S.loop.b - S.loop.a >= 0.2; }
function loopParams() { return loopOn() ? { loopStart: S.loop.a, loopEnd: S.loop.b } : { loopStart: 0, loopEnd: 0 }; }
function sched(extra) {
  if (!node || !ac) return;
  if (S.pending && ac.currentTime < S.pending.t) {
    // still counting in: re-plan the start
    if (extra && extra.input != null) S.pending.input = extra.input;
    node.schedule(Object.assign({ output: S.pending.t, active: true, input: S.pending.input, rate: S.speed, semitones: S.semis }, loopParams()));
    return;
  }
  node.schedule(Object.assign({ output: ac.currentTime + 0.03, active: S.playing, rate: S.speed, semitones: S.semis }, loopParams(), extra || {}));
}
function onTime(t) {
  if (!S.playing) return;
  if (S.pending && ac.currentTime < S.pending.t) return;
  if (loopOn() && t < lastT - 0.1) onLoopWrap();
  lastT = t; S.pos = t; lastUpdPerf = performance.now();
  if (!loopOn() && t >= S.dur) { pause(); S.pos = S.dur; draw(); msg('End of song. Press ▶ to go again from the top.'); }
}
function livePos() {
  if (!S.playing || (S.pending && ac.currentTime < S.pending.t)) return S.pos;
  let p = S.pos + (performance.now() - lastUpdPerf) / 1000 * S.speed;
  if (loopOn() && p >= S.loop.b) p = S.loop.a + (p - S.loop.b);
  return Math.min(p, S.dur);
}

/* ---------- transport ---------- */
async function play() {
  if (!S.stems.length || S.loading) { if (!S.stems.length) msg('Open some stems first (or try the demo).'); return; }
  await ensureAC();
  if (ac.state !== 'running') { msg('The browser is blocking sound — click ▶ again.', 'err'); return; }
  let start = S.pos;
  if (start >= S.dur - 0.05) start = 0;
  if (loopOn() && (start < S.loop.a || start >= S.loop.b)) start = S.loop.a;
  if (S.trainer.on) {
    if (!loopOn()) { msg('Speed trainer needs a loop — drag across the waveform first.', 'err'); }
    else { S.speed = clamp(S.trainer.start / 100, 0.25, 1.5); passes = 0; updSpeedUI(); trainerStatus(); }
  }
  const t0 = ac.currentTime + Math.max(0.06, nodeLatency);
  let tStart = t0;
  if (S.countIn) {
    const beat = 60 / (S.bpm * S.speed);
    clickNodes = scheduleClicks(ac, master, t0, S.beats, beat);
    tStart = t0 + S.beats * beat;
    countVisual(t0, beat, S.beats);
  }
  S.playing = true; S.pos = start; lastT = start; lastUpdPerf = performance.now();
  S.pending = { t: tStart, input: start };
  node.schedule(Object.assign({ output: tStart, active: true, input: start, rate: S.speed, semitones: S.semis }, loopParams()));
  setTimeout(() => { if (S.pending && S.pending.t === tStart) { S.pending = null; lastUpdPerf = performance.now(); } }, (tStart - ac.currentTime) * 1000 + 5);
  $('#playBtn').textContent = '⏸'; $('#playBtn').title = 'Pause (Space)';
  tick();
}
function pause() {
  if (!S.playing) return;
  S.pos = livePos();
  S.playing = false; S.pending = null;
  if (node) node.schedule({ output: ac.currentTime, active: false, input: S.pos });
  stopClicks();
  $('#playBtn').textContent = '▶'; $('#playBtn').title = 'Play (Space)';
  draw();
}
function stopPlayback(reset) { pause(); if (reset) S.pos = 0; }
function togglePlay() { S.playing ? pause() : play(); }
function seek(t, keepLoop) {
  t = clamp(t, 0, S.dur);
  if (loopOn() && !keepLoop && (t < S.loop.a || t >= S.loop.b)) { S.loop.on = false; msg('Loop off — you jumped outside it. Press L to turn it back on.'); updLoopUI(); }
  S.pos = t; lastT = t; lastUpdPerf = performance.now();
  if (S.playing) sched({ input: t, active: true });
  draw();
}
function goHome() { seek(loopOn() ? S.loop.a : 0, true); }
function setSpeed(v, quiet) {
  S.speed = clamp(Math.round(v * 100) / 100, 0.25, 1.5);
  if (S.playing) { S.pos = livePos(); lastUpdPerf = performance.now(); sched({ active: true }); }
  updSpeedUI();
  if (!quiet && S.trainer.on && S.playing) trainerStatus();
}
function setSemis(v) { S.semis = clamp(v, -12, 12); if (S.playing) { S.pos = livePos(); lastUpdPerf = performance.now(); sched({ active: true }); } updKeyUI(); }
function onLoopWrap() {
  passes++;
  if (!S.trainer.on) return;
  const tr = S.trainer, every = Math.max(1, tr.every | 0);
  if (passes % every === 0 && S.speed * 100 < tr.target - 0.01) {
    const next = Math.min(tr.target, Math.round(S.speed * 100) + tr.step);
    setSpeed(next / 100, true);
    msg(`Speed trainer: up to ${next}% 💪`, 'ok');
  }
  trainerStatus();
}
function trainerStatus() {
  const el = $('#trainerStatus');
  if (!S.trainer.on) { el.textContent = ''; return; }
  const tr = S.trainer, every = Math.max(1, tr.every | 0), sp = Math.round(S.speed * 100);
  if (sp >= tr.target) el.textContent = `At ${sp}% — target reached! 🎉`;
  else el.textContent = `Loop pass ${passes} · ${sp}% · next +${tr.step}% in ${every - (passes % every)} loop${every - (passes % every) > 1 ? 's' : ''}`;
}

/* clicks */
function scheduleClicks(ctx, dest, t0, n, beat) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = t0 + i * beat, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = i === 0 ? 1760 : 1175;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.09); out.push(o);
  }
  return out;
}
function stopClicks() { clickNodes.forEach(o => { try { o.stop(); } catch (e) {} }); clickNodes = []; $('#countBig').style.display = 'none'; }
function countVisual(t0, beat, n) {
  const el = $('#countBig');
  const step = () => {
    if (!S.playing || !S.pending) { el.style.display = 'none'; return; }
    const k = Math.floor((ac.currentTime - t0) / beat);
    if (k >= n) { el.style.display = 'none'; return; }
    if (k >= 0) { el.style.display = 'block'; el.textContent = k + 1; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- mixing ---------- */
function applyGains() {
  const anySolo = S.stems.some(s => s.solo);
  S.stems.forEach((s, i) => {
    let g = s.vol;
    if (s.mute) g = 0;
    if (anySolo && !s.solo) g = 0;
    if (S.myPart >= 0 && S.mode !== 'full') {
      if (S.mode === 'focus') g *= (i === S.myPart ? 1.25 : 0.3);
      else if (S.mode === 'along' && i === S.myPart) g = 0;
    }
    s.eff = g;
    if (s.gain && ac) s.gain.gain.setTargetAtTime(g, ac.currentTime, 0.015);
  });
}
function setMode(m) {
  if (m !== 'full' && S.myPart < 0 && S.stems.length) {
    msg('Pick your part first (left panel), then choose ' + (m === 'focus' ? 'Focus.' : 'Play-along.'), 'err');
    $('#myPart').focus(); return;
  }
  S.mode = m; refreshAll();
}

/* ---------- loop helpers ---------- */
function setLoop(a, b, on) {
  if (a == null || b == null) return;
  if (b < a) [a, b] = [b, a];
  a = clamp(a, 0, S.dur); b = clamp(b, 0, S.dur);
  if (b - a < 0.2) return msg('That loop is too short — make it at least a beat long.', 'err');
  S.loop.a = a; S.loop.b = b; if (on != null) S.loop.on = on;
  if (S.playing) {
    const p = livePos();
    if (loopOn() && (p < a || p >= b)) seek(a, true); else sched({ active: true });
  }
  if (S.view && S.loop.on) S.view = zoomRange();
  updLoopUI(); draw();
}
function setA() {
  const p = livePos();
  if (S.loop.b != null && p < S.loop.b - 0.2) setLoop(p, S.loop.b, true);
  else { S.loop.a = p; S.loop.b = Math.min(S.dur, p + 4); S.loop.on = true; setLoop(S.loop.a, S.loop.b, true); msg('Loop start set. Press B where the loop should end.'); }
}
function setB() {
  const p = livePos();
  if (S.loop.a != null && p > S.loop.a + 0.2) setLoop(S.loop.a, p, true);
  else setLoop(Math.max(0, p - 4), p, true);
}
function toggleLoop() {
  if (S.loop.a == null) return msg('Choose the loop first: drag across the waveform, or press A and B while it plays.', 'err');
  S.loop.on = !S.loop.on;
  if (S.playing) { const p = livePos(); if (loopOn() && (p < S.loop.a || p >= S.loop.b)) seek(S.loop.a, true); else sched({ active: true }); }
  updLoopUI(); draw();
}
function clearLoop() { S.loop = { a: null, b: null, on: false }; S.view = null; if (S.playing) sched({ active: true }); updLoopUI(); draw(); }
function nudge(k, d) {
  if (S.loop.a == null) return;
  const a = S.loop.a + (k === 'a' ? d : 0), b = S.loop.b + (k === 'b' ? d : 0);
  if (b - a >= 0.2) setLoop(a, b);
}
function zoomRange() {
  if (S.loop.a != null) { const pad = Math.max(1, (S.loop.b - S.loop.a) * 0.15); return { a: Math.max(0, S.loop.a - pad), b: Math.min(S.dur, S.loop.b + pad) }; }
  const p = livePos(); return { a: Math.max(0, p - 10), b: Math.min(S.dur, p + 10) };
}
function toggleZoom() { if (!S.stems.length) return; S.view = S.view ? null : zoomRange(); $('#zoomBtn').classList.toggle('on', !!S.view); drawWaves(); draw(); }

/* ---------- UI build ---------- */
function buildLanes() {
  const heads = $('#heads');
  heads.querySelectorAll('.lane').forEach(e => e.remove());
  S.stems.forEach((s, i) => {
    const el = document.createElement('div'); el.className = 'lane'; el.dataset.i = i;
    el.innerHTML = `<div class="top"><span class="dot" style="background:${s.color}"></span><span class="name" title="${esc(s.file.name)}">${esc(s.name)}</span></div>
      <div class="ctl"><button class="m" title="Mute (${i + 1})">M</button><button class="s" title="Solo (Shift+${i + 1})">S</button>
      <input type="range" min="0" max="150" value="${Math.round(s.vol * 100)}" aria-label="${esc(s.name)} volume" title="Volume"></div>`;
    el.querySelector('.m').onclick = () => { s.mute = !s.mute; refreshAll(); };
    el.querySelector('.s').onclick = () => { s.solo = !s.solo; refreshAll(); };
    el.querySelector('input').oninput = e => { s.vol = e.target.value / 100; applyGains(); drawWaves(); };
    el.querySelector('.name').ondblclick = () => { const n = prompt('Rename this track:', s.name); if (n && n.trim()) { s.name = n.trim().slice(0, 40); buildLanes(); refreshAll(); } };
    heads.appendChild(el);
  });
  const sel = $('#myPart');
  sel.innerHTML = '<option value="-1">— pick your part —</option>' + S.stems.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('');
  $('#stemCount').textContent = S.stems.length + (S.stems.length === 1 ? ' track' : ' stems');
  $('#lanes').hidden = !S.stems.length; $('#empty').style.display = S.stems.length ? 'none' : '';
  layout();
}
function esc(t) { return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function refreshAll() {
  applyGains();
  $$('#heads .lane').forEach((el, i) => {
    const s = S.stems[i]; if (!s) return;
    el.querySelector('.m').classList.toggle('on', s.mute);
    el.querySelector('.s').classList.toggle('on', s.solo);
    el.classList.toggle('mine', i === S.myPart);
    const top = el.querySelector('.top'); let tag = top.querySelector('.mine-tag');
    if (i === S.myPart && !tag) { tag = document.createElement('span'); tag.className = 'mine-tag'; tag.textContent = 'ME'; top.appendChild(tag); }
    if (i !== S.myPart && tag) tag.remove();
  });
  $('#myPart').value = String(S.myPart);
  $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
  const tips = {
    full: 'Pick your part, then choose <b>Focus</b> to learn it or <b>Play-along</b> to perform it with the band.',
    focus: '<b>Focus:</b> your part is loud, the band is quieter. Great while you\'re still learning.',
    along: '<b>Play-along:</b> your part is gone — you\'re the missing piece. 🎤'
  };
  $('#modeTip').innerHTML = tips[S.mode];
  $('#songTitle').textContent = S.title ? '🎵 ' + S.title : '';
  document.title = (S.title ? S.title + ' — ' : '') + 'StemLab Player';
  $('#savePackBtn').disabled = $('#exportBtn').disabled = !S.stems.length;
  const tn = $('#teacherNote'); tn.hidden = !S.teacherNote; tn.textContent = S.teacherNote ? '📌 From your teacher: ' + S.teacherNote : '';
  $('#notesIn').value = S.notes;
  if (TEACHER) $('#notesIn').placeholder = 'Teacher mode: this note shows to students as "From your teacher" when you save the pack.';
  $('#bpmIn').value = S.bpm;
  $('#countBtn').classList.toggle('on', S.countIn);
  updSpeedUI(); updKeyUI(); updLoopUI(); updTrainerUI(); drawWaves(); draw();
}
function updSpeedUI() { const p = Math.round(S.speed * 100); $('#speedRange').value = p; $('#speedVal').textContent = p + '%'; $$('.sp').forEach(b => b.classList.toggle('on', +b.dataset.sp === p)); }
function updKeyUI() { $('#keyVal').textContent = (S.semis > 0 ? '+' : '') + S.semis; }
function updLoopUI() {
  $('#loopBtn').classList.toggle('on', loopOn());
  $('#loopAVal').textContent = S.loop.a == null ? '–' : fmt(S.loop.a);
  $('#loopBVal').textContent = S.loop.b == null ? '–' : fmt(S.loop.b);
  $('#zoomBtn').classList.toggle('on', !!S.view);
}
function updTrainerUI() {
  const t = S.trainer;
  $('#trStart').value = t.start; $('#trStep').value = t.step; $('#trEvery').value = t.every; $('#trTarget').value = t.target;
  const b = $('#trainerBtn'); b.classList.toggle('on', t.on); b.textContent = '🏋️ Speed trainer: ' + (t.on ? 'ON' : 'off');
  trainerStatus();
}

/* ---------- drawing ---------- */
const RULER = 26;
let LH = 80;
function layout() {
  const stage = $('#stage'), box = $('#waveBox');
  const n = Math.max(1, S.stems.length);
  LH = clamp(Math.floor((stage.clientHeight - RULER - 2) / n), 56, 130);
  $$('#heads .lane').forEach(el => el.style.height = LH + 'px');
  const h = RULER + n * LH, w = box.clientWidth || 300, dpr = window.devicePixelRatio || 1;
  box.style.height = h + 'px';
  for (const cv of [$('#waveCv'), $('#overCv')]) {
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + 'px'; cv.style.height = h + 'px';
  }
  drawWaves(); draw();
}
function viewA() { return S.view ? S.view.a : 0; }
function viewB() { return S.view ? S.view.b : Math.max(S.dur, 0.001); }
function tToX(t, w) { return (t - viewA()) / (viewB() - viewA()) * w; }
function xToT(x, w) { return viewA() + x / w * (viewB() - viewA()); }
function drawWaves() {
  const cv = $('#waveCv'); if (!cv || !S.stems.length) return;
  const g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1, W = cv.width / dpr, H = cv.height / dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  // ruler
  g.fillStyle = '#2a2f37'; g.fillRect(0, 0, W, RULER);
  const span = viewB() - viewA(); const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  let st = steps.find(s => s / span * W >= 64) || 120;
  g.fillStyle = '#9aa3b2'; g.font = '11px system-ui,-apple-system,sans-serif'; g.strokeStyle = '#3d4451';
  for (let t = Math.ceil(viewA() / st) * st; t <= viewB(); t += st) {
    const x = Math.round(tToX(t, W)) + 0.5; g.beginPath(); g.moveTo(x, RULER - 7); g.lineTo(x, H); g.stroke();
    g.fillText(st < 1 ? fmt(t) : fmtShort(t), x + 3, 15);
  }
  S.stems.forEach((s, i) => {
    const y0 = RULER + i * LH, mid = y0 + LH / 2, amp = (LH / 2 - 6) / s.peakMax;
    if (i === S.myPart) { g.fillStyle = 'rgba(240,160,48,.08)'; g.fillRect(0, y0, W, LH); }
    g.strokeStyle = '#3d4451'; g.beginPath(); g.moveTo(0, y0 + LH - 0.5); g.lineTo(W, y0 + LH - 0.5); g.stroke();
    g.globalAlpha = s.eff > 0.001 ? (s.eff < 0.5 ? 0.55 : 1) : 0.18;
    g.fillStyle = s.color;
    const P = s.peaks, pxSec = span / W;
    for (let x = 0; x < W; x++) {
      const t0 = viewA() + x * pxSec, k0 = Math.floor(t0 * PPS), k1 = Math.max(k0 + 1, Math.floor((t0 + pxSec) * PPS));
      let m = 0; for (let k = k0; k < k1 && k < P.length; k++) if (P[k] > m) m = P[k];
      const hh = Math.max(0.5, m * amp); g.fillRect(x, mid - hh, 1, hh * 2);
    }
    g.globalAlpha = 1;
  });
}
function draw() {
  const cv = $('#overCv'); if (!cv) return;
  const g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1, W = cv.width / dpr, H = cv.height / dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (!S.stems.length) return;
  if (S.loop.a != null) {
    const xa = tToX(S.loop.a, W), xb = tToX(S.loop.b, W);
    g.fillStyle = loopOn() ? 'rgba(63,167,245,.16)' : 'rgba(154,163,178,.10)'; g.fillRect(xa, 0, xb - xa, H);
    g.fillStyle = loopOn() ? '#3fa7f5' : '#6b7383'; g.fillRect(xa - 1, 0, 2, H); g.fillRect(xb - 1, 0, 2, H);
    g.font = 'bold 11px system-ui,-apple-system,sans-serif'; g.fillText('A', xa + 4, RULER - 4); g.fillText('B', xb - 11, RULER - 4);
  }
  const p = livePos(), x = tToX(p, W);
  g.fillStyle = '#ffffff'; g.fillRect(Math.round(x) - 1, 0, 2, H);
  g.beginPath(); g.moveTo(x - 6, 0); g.lineTo(x + 6, 0); g.lineTo(x, 8); g.closePath(); g.fill();
  $('#lcd').textContent = fmt(p) + ' / ' + fmt(S.dur);
}
let rafOn = false;
function tick() {
  if (rafOn) return; rafOn = true;
  const loop = () => { draw(); if (S.playing) requestAnimationFrame(loop); else rafOn = false; };
  requestAnimationFrame(loop);
}

/* ---------- waveform mouse/touch ---------- */
function initWavePointer() {
  const box = $('#waveBox');
  let down = null;
  box.addEventListener('pointerdown', e => {
    if (!S.stems.length || e.button > 0) return;
    const r = box.getBoundingClientRect(), x = e.clientX - r.left, W = r.width;
    box.setPointerCapture(e.pointerId);
    let edge = null;
    if (S.loop.a != null) {
      if (Math.abs(x - tToX(S.loop.a, W)) < 8) edge = 'a'; else if (Math.abs(x - tToX(S.loop.b, W)) < 8) edge = 'b';
    }
    down = { x, t: xToT(x, W), W, moved: false, edge };
  });
  box.addEventListener('pointermove', e => {
    const r = box.getBoundingClientRect(), x = e.clientX - r.left;
    if (!down) { box.style.cursor = (S.loop.a != null && (Math.abs(x - tToX(S.loop.a, r.width)) < 8 || Math.abs(x - tToX(S.loop.b, r.width)) < 8)) ? 'ew-resize' : 'crosshair'; return; }
    if (Math.abs(x - down.x) > 6) down.moved = true;
    if (!down.moved) return;
    const t = clamp(xToT(x, down.W), 0, S.dur);
    if (down.edge === 'a') S.loop.a = Math.min(t, S.loop.b - 0.2);
    else if (down.edge === 'b') S.loop.b = Math.max(t, S.loop.a + 0.2);
    else { S.loop.a = Math.min(down.t, t); S.loop.b = Math.max(down.t, t); }
    updLoopUI(); draw();
  });
  const up = () => {
    if (!down) return;
    const d = down; down = null;
    if (d.moved) { if (S.loop.b - S.loop.a >= 0.2) setLoop(S.loop.a, S.loop.b, true); else { clearLoop(); } msg('Loop set: ' + fmt(S.loop.a) + ' → ' + fmt(S.loop.b) + '. Press ▶ — it repeats until you stop it.'); }
    else seek(d.t);
  };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', () => { down = null; });
}

/* ---------- practice settings in/out ---------- */
function practiceState() {
  return {
    myPart: S.myPart, mode: S.mode, speed: S.speed, semitones: S.semis,
    loop: { a: S.loop.a, b: S.loop.b, on: S.loop.on }, countIn: S.countIn,
    trainer: Object.assign({}, S.trainer)
  };
}
function applyPractice(p) {
  if (!p) return;
  if (p.myPart != null && p.myPart < S.stems.length) S.myPart = p.myPart | 0;
  if (['full', 'focus', 'along'].includes(p.mode)) S.mode = S.myPart >= 0 ? p.mode : 'full';
  if (p.speed) S.speed = clamp(+p.speed, 0.25, 1.5);
  if (p.semitones != null) S.semis = clamp(p.semitones | 0, -12, 12);
  if (p.loop && p.loop.a != null && p.loop.b != null && p.loop.b - p.loop.a >= 0.2) S.loop = { a: +p.loop.a, b: Math.min(+p.loop.b, S.dur), on: !!p.loop.on };
  if (p.countIn != null) S.countIn = !!p.countIn;
  if (p.trainer) Object.assign(S.trainer, p.trainer);
}

/* ---------- zip (store-only writer, store/deflate reader) ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(entries) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const e of entries) {
    const name = enc.encode(e.name), d = e.data, crc = crc32(d);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, d);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(c.buffer, name);
    off += 30 + name.length + d.length;
  }
  const cdSize = central.reduce((a, b) => a + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder();
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('not a valid .stemlab/.zip file');
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const out = [];
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(name)) continue;
    const start = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true);
    const raw = u8.slice(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot open compressed zips — update it, or use a pack saved from StemLab');
      data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    } else throw new Error('unsupported zip compression in ' + name);
    out.push({ name, data });
  }
  return out;
}

/* ---------- packs ---------- */
async function loadPack(buf, fname) {
  busy(true, 'Opening pack…');
  const files = await unzip(buf);
  const jf = files.find(f => /(^|\/)pack\.json$/i.test(f.name));
  let meta = null;
  if (jf) { try { meta = JSON.parse(new TextDecoder().decode(jf.data)); } catch (e) { meta = null; } }
  let items;
  if (meta && Array.isArray(meta.stems)) {
    const base = jf.name.replace(/pack\.json$/i, '');
    items = meta.stems.map(s => {
      const f = files.find(x => x.name === base + s.file) || files.find(x => x.name.endsWith(s.file));
      return f ? { name: s.file.split('/').pop(), label: s.name, role: s.role, color: s.color, volume: s.volume, mute: s.mute, bytes: f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength), type: '' } : null;
    }).filter(Boolean);
  } else {
    items = files.filter(f => isAudioName(f.name)).map(f => ({ name: f.name.split('/').pop(), bytes: f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength), type: '' }));
  }
  if (!items.length) { busy(false); return msg('No audio found inside ' + fname + '.', 'err'); }
  await loadStems(items, {
    title: (meta && meta.title) || fname.replace(/\.(stemlab|zip)$/i, ''),
    keepOrder: !!meta, bpm: meta && meta.bpm, beats: meta && meta.beatsPerBar,
    teacherNote: meta && meta.teacherNote, notes: meta && meta.notes, practice: meta && meta.practice
  });
}
function savePack() {
  if (!S.stems.length) return;
  S.notes = $('#notesIn').value;
  const used = new Set();
  const stems = S.stems.map((s, i) => {
    const ext = (s.file.name.match(/\.([a-z0-9]{2,5})$/i) || [, 'wav'])[1].toLowerCase();
    let fn = `stems/${String(i + 1).padStart(2, '0')}-${s.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'track'}.${ext}`;
    while (used.has(fn)) fn = fn.replace(/(\.[^.]+)$/, '-x$1'); used.add(fn);
    return { s, fn };
  });
  const meta = {
    app: 'StemLab', format: 1, savedWith: VERSION, title: S.title, bpm: S.bpm, beatsPerBar: S.beats,
    stems: stems.map(({ s, fn }) => ({ file: fn, name: s.name, role: s.role, color: s.color, volume: s.vol, mute: s.mute })),
    practice: practiceState(),
    teacherNote: TEACHER ? S.notes : S.teacherNote, notes: TEACHER ? '' : S.notes
  };
  const entries = [{ name: 'pack.json', data: new TextEncoder().encode(JSON.stringify(meta, null, 2)) }]
    .concat(stems.map(({ s, fn }) => ({ name: fn, data: new Uint8Array(s.file.bytes) })));
  download(zipStore(entries), safeName(S.title) + '.stemlab');
  msg('Saved ' + safeName(S.title) + '.stemlab — open it any time with 📂 Open.', 'ok');
}
function safeName(t) { return (t || 'StemLab').replace(/[^\w\- ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'StemLab'; }
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- WAV ---------- */
function encodeWav(chans, sr) {
  const n = chans[0].length, nc = chans.length, buf = new ArrayBuffer(44 + n * nc * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, nc, true); v.setUint32(24, sr, true); v.setUint32(28, sr * nc * 2, true);
  v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * nc * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) { const s = Math.max(-1, Math.min(1, chans[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7FFF, true); o += 2; }
  return buf;
}

/* ---------- export ---------- */
function openExport() {
  if (!S.stems.length) return;
  $('#exSpeed').textContent = Math.round(S.speed * 100) + '%';
  $('#exKey').textContent = (S.semis > 0 ? '+' : '') + S.semis;
  const hasLoop = S.loop.a != null;
  $('#exLoopRadio').disabled = !hasLoop; if (!hasLoop) document.querySelector('input[name=exRange][value=all]').checked = true;
  else if (loopOn()) $('#exLoopRadio').checked = true;
  $('#exCount').checked = S.countIn;
  $('#exProg').hidden = true; $('#exInfo').textContent = ''; $('#exGo').disabled = false;
  openModal('#exportModal');
}
async function doExport() {
  const range = document.querySelector('input[name=exRange]:checked').value;
  const reps = range === 'loop' ? clamp(+$('#exRepeats').value || 1, 1, 20) : 1;
  const withCount = $('#exCount').checked;
  const inA = range === 'loop' ? S.loop.a : 0, inB = range === 'loop' ? S.loop.b : S.dur;
  const rate = S.speed, semis = S.semis, sr = 44100;
  const musicLen = (inB - inA) * reps / rate;
  if (musicLen > 20 * 60) return msg('That export would be over 20 minutes — try fewer repeats.', 'err');
  $('#exGo').disabled = true; $('#exProg').hidden = false; const bar = $('#exProg div'); bar.style.width = '2%';
  $('#exInfo').textContent = 'Preparing the stems…';
  try {
    applyGains();
    const len = Math.ceil((musicLen + 0.25) * sr);
    const oc = new OfflineAudioContext(2, len, sr);
    const lim = oc.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.12;
    const mg = oc.createGain(); mg.gain.value = 0.9; mg.connect(lim); lim.connect(oc.destination);
    const monos = [];
    let maxLen = 0;
    for (let i = 0; i < S.stems.length; i++) {
      $('#exInfo').textContent = `Decoding ${i + 1} of ${S.stems.length}…`;
      const ab = await decode(oc, S.stems[i].file.bytes); monos.push(ab); maxLen = Math.max(maxLen, ab.length);
    }
    const chans = monos.map(ab => toMono(ab, maxLen));
    const gains = S.stems.map(s => s.eff);
    if (rate === 1 && semis === 0) {
      chans.forEach((d, i) => {
        if (gains[i] < 1e-4) return;
        const b = oc.createBuffer(1, d.length, sr); b.copyToChannel(d, 0);
        const src = oc.createBufferSource(); src.buffer = b;
        const g = oc.createGain(); g.gain.value = gains[i]; src.connect(g); connectPan(oc, g, mg);
        if (range === 'loop') { src.loop = true; src.loopStart = inA; src.loopEnd = inB; }
        src.start(0, inA, musicLen);
      });
    } else {
      const n = chans.length;
      const nd = await SignalsmithStretch(oc, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [n] });
      const sp = oc.createChannelSplitter(n); nd.connect(sp);
      gains.forEach((gv, i) => { const g = oc.createGain(); g.gain.value = gv; sp.connect(g, i, 0); connectPan(oc, g, mg); });
      await nd.addBuffers(chans, chans.map(c => c.buffer));
      nd.schedule(Object.assign({ output: 0, active: true, input: inA, rate, semitones: semis },
        range === 'loop' ? { loopStart: inA, loopEnd: inB } : { loopStart: 0, loopEnd: 0 }));
    }
    const total = len / sr;
    if (oc.suspend) {
      for (let t = 2; t < total; t += 2) {
        oc.suspend(t).then(() => { bar.style.width = Math.round(10 + 85 * t / total) + '%'; $('#exInfo').textContent = `Rendering… ${Math.round(100 * t / total)}%`; oc.resume(); }).catch(() => {});
      }
    }
    $('#exInfo').textContent = 'Rendering… (long songs can take a minute)';
    const out = await oc.startRendering();
    let L = out.getChannelData(0), R = out.getChannelData(1);
    if (withCount) {
      const beat = 60 / (S.bpm * rate), ci = Math.round(S.beats * beat * sr);
      const L2 = new Float32Array(ci + L.length), R2 = new Float32Array(ci + R.length);
      for (let b = 0; b < S.beats; b++) {
        const st = Math.round(b * beat * sr), f = b === 0 ? 1760 : 1175;
        for (let i = 0; i < 0.07 * sr; i++) { const v = 0.6 * Math.sin(2 * Math.PI * f * i / sr) * Math.exp(-i / (0.015 * sr)); L2[st + i] += v; R2[st + i] += v; }
      }
      L2.set(L, ci); R2.set(R, ci); L = L2; R = R2;
    }
    bar.style.width = '100%';
    const modeName = S.myPart >= 0 && S.mode !== 'full' ? (S.mode === 'focus' ? 'focus ' : 'play-along ') + S.stems[S.myPart].name : 'mix';
    const name = `${safeName(S.title)} - ${modeName} ${Math.round(rate * 100)}%${semis ? ' key' + (semis > 0 ? '+' : '') + semis : ''}${range === 'loop' ? ' loop x' + reps : ''}.wav`;
    download(new Blob([encodeWav([L, R], sr)], { type: 'audio/wav' }), name.replace(/[^\w\-+%. ]+/g, ''));
    closeModals();
    msg('Exported ' + name, 'ok');
  } catch (e) {
    console.error(e); $('#exInfo').textContent = 'Export failed: ' + (e.message || e); $('#exGo').disabled = false;
  }
}
function connectPan(ctx, from, to) { from.connect(to); }

/* ---------- demo song (original, synthesized on the spot) ---------- */
function makeDemo(sr) {
  const bpm = 96, beat = 60 / bpm, bars = 8, total = Math.ceil((bars * 4 * beat + 2.6) * sr);
  const mk = () => new Float32Array(total);
  const drums = mk(), bass = mk(), gtr = mk(), lead = mk();
  const mf = m => 440 * Math.pow(2, (m - 69) / 12);
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  const at = b => Math.round(b * beat * sr);
  // drums
  const kick = (b, a = 1) => { const s = at(b); for (let i = 0; i < 0.35 * sr && s + i < total; i++) { const t = i / sr, f = 45 + 80 * Math.exp(-t * 28); drums[s + i] += a * 0.9 * Math.sin(2 * Math.PI * (45 * t + 80 * (1 - Math.exp(-t * 28)) / 28)) * Math.exp(-t * 9) * (f > 0 ? 1 : 1); } };
  const snare = b => { const s = at(b); let lp = 0; for (let i = 0; i < 0.22 * sr && s + i < total; i++) { const t = i / sr, n = rnd(); lp += 0.5 * (n - lp); drums[s + i] += (0.45 * (n - lp) * Math.exp(-t * 18) + 0.35 * Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 30)); } };
  const hat = (b, a) => { const s = at(b); let prev = 0; for (let i = 0; i < 0.05 * sr && s + i < total; i++) { const n = rnd(), h = n - prev; prev = n; drums[s + i] += a * 0.18 * h * Math.exp(-i / sr * 90); } };
  const crash = b => { const s = at(b); let prev = 0; for (let i = 0; i < 1.6 * sr && s + i < total; i++) { const n = rnd(), h = n - prev; prev = n; drums[s + i] += 0.16 * h * Math.exp(-i / sr * 2.6); } };
  for (let bar = 0; bar < bars; bar++) {
    const o = bar * 4; kick(o); kick(o + 2); kick(o + 2.5, 0.7); snare(o + 1); snare(o + 3);
    for (let h = 0; h < 8; h++) hat(o + h / 2, h % 2 ? 0.6 : 1);
    if (bar === 0 || bar === 4) crash(o);
  }
  kick(32); crash(32);
  // chords
  const CH = {
    Am: { root: 33, g: [45, 52, 57, 60, 64] }, F: { root: 29, g: [41, 48, 53, 57, 60, 65] },
    C: { root: 36, g: [48, 52, 55, 60, 64] }, G: { root: 31, g: [43, 47, 50, 55, 59, 67] }, E: { root: 28, g: [40, 47, 52, 56, 59, 64] }
  };
  const prog = ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'E', 'Am'];
  // bass: filtered saw
  const bassNote = (b, d, m, a = 1) => {
    const s = at(b), n = Math.round(d * beat * sr * 0.92), f = mf(m); let ph = 0, lp = 0;
    for (let i = 0; i < n && s + i < total; i++) {
      ph += f / sr; if (ph >= 1) ph -= 1; const saw = 2 * ph - 1; lp += 0.08 * (saw - lp);
      const env = Math.min(1, i / (0.004 * sr)) * (0.65 + 0.35 * Math.exp(-i / sr * 6)) * Math.min(1, (n - i) / (0.01 * sr));
      bass[s + i] += a * 0.8 * lp * env;
    }
  };
  // guitar: Karplus-Strong
  const pluck = (b, m, a, ring) => {
    const s = at(b), f = mf(m), N = Math.max(2, Math.round(sr / f)), buf = new Float32Array(N);
    for (let i = 0; i < N; i++) buf[i] = rnd();
    const n = Math.round(ring * sr);
    for (let i = 0; i < n && s + i < total; i++) {
      const k = i % N, y = buf[k]; buf[k] = 0.4985 * (y + buf[(k + 1) % N]);
      gtr[s + i] += a * y * Math.min(1, (n - i) / (0.02 * sr));
    }
  };
  const strum = (b, ch, up, a, ring) => {
    const g = up ? ch.g.slice(-4).reverse() : ch.g;
    g.forEach((m, j) => pluck(b + j * 0.012 / beat, m, a * (up ? 0.6 : 1) * 0.22, ring));
  };
  for (let bar = 0; bar < bars; bar++) {
    const ch = CH[prog[bar]], o = bar * 4;
    [[0, 0], [1, 0], [1.5, 1], [2.5, 1], [3, 0], [3.5, 1]].forEach(([p, up], k, arr) => {
      const next = k + 1 < arr.length ? arr[k + 1][0] : 4;
      strum(o + p, ch, up, 1, (next - p) * beat);
    });
    const r = ch.root;
    [[0, 0.5, r], [0.5, 0.5, r], [1, 0.5, r + 12], [1.5, 0.5, r], [2, 0.5, r], [2.5, 0.5, r + 7], [3, 0.5, r + 12], [3.5, 0.5, r + 7]].forEach(([p, d, m]) => bassNote(o + p, d, m));
  }
  strum(32, CH.Am, 0, 1.1, 2.4); bassNote(32, 3.5, 33);
  // lead: triangle with vibrato
  const mel = [[0, 1, 69], [1, 1, 72], [2, 1, 76], [3, 1, 74], [4, 2, 72], [6, 1, 69], [7, 1, 67], [8, 1, 67], [9, 1, 72], [10, 1, 76], [11, 1, 79],
    [12, 3, 74], [15, 1, 71], [16, 1, 76], [17, 1, 74], [18, 1, 72], [19, 1, 69], [20, 1.5, 72], [21.5, 0.5, 74], [22, 2, 69],
    [24, 1, 67], [25, 1, 72], [26, 1, 76], [27, 1, 79], [28, 2, 68], [30, 1, 71], [31, 1, 76], [32, 3.5, 69]];
  mel.forEach(([b, d, m]) => {
    const s = at(b), n = Math.round(d * beat * sr * 0.95), f = mf(m); let ph = 0;
    for (let i = 0; i < n && s + i < total; i++) {
      const t = i / sr, vib = t > 0.18 ? 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t) : 1;
      ph += f * vib / sr; if (ph >= 1) ph -= 1;
      const tri = 1 - 4 * Math.abs(ph - 0.5), env = Math.min(1, t / 0.015) * (0.75 + 0.25 * Math.exp(-t * 4)) * Math.min(1, (n - i) / (0.03 * sr));
      lead[s + i] += 0.5 * (tri + 0.25 * Math.sin(4 * Math.PI * ph)) * env;
    }
  });
  const norm = (d, p) => { let m = 0; for (const v of d) { const a = Math.abs(v); if (a > m) m = a; } const k = m ? p / m : 1; for (let i = 0; i < d.length; i++) d[i] *= k; };
  norm(drums, 0.5); norm(bass, 0.42); norm(gtr, 0.4); norm(lead, 0.33);
  return { bpm, stems: [['Rhythm Guitar.wav', gtr, 'guitar'], ['Bass.wav', bass, 'bass'], ['Drums.wav', drums, 'drums'], ['Lead (melody).wav', lead, 'lead']] };
}
async function loadDemo() {
  if (S.loading) return;
  busy(true, 'Building the demo song…');
  await new Promise(r => setTimeout(r, 30));
  const sr = 44100, d = makeDemo(sr);
  const items = d.stems.map(([name, data, role]) => ({ name, role, bytes: encodeWav([data], sr), type: 'audio/wav' }));
  await loadStems(items, { title: 'Demo — "Night Drive" (StemLab original)', bpm: d.bpm, beats: 4, keepOrder: true,
    teacherNote: 'Try this: pick Rhythm Guitar as your part → Focus. Loop bars 1–4 (drag across the first half). Then switch to Play-along and strum Am – F – C – G along with the band.' });
}

/* ---------- full mix → stems (splitter) ---------- */
// Uses unblend (MIT) + ONNX Runtime Web (MIT), loaded only when the user starts a split.
// Models: Demucs v4 (htdemucs / htdemucs_6s, Meta) fetched once from Hugging Face and cached by the browser.
const STEM_LABELS = { guitar: 'Guitar', bass: 'Bass', drums: 'Drums', piano: 'Keys', vocals: 'Vocals', other: 'Other' };
const STEM_ORDER = ['guitar', 'bass', 'drums', 'piano', 'vocals', 'other'];
let splitJob = null;
function isFullMix() { return S.stems.length === 1; }
function updMixUI(showCard) {
  $('#splitBtn').hidden = !isFullMix();
  $('#mixCard').hidden = !(isFullMix() && showCard);
}
async function webgpuOK() {
  try { if (!navigator.gpu) return false; const ad = await navigator.gpu.requestAdapter(); return !!ad; } catch (e) { return false; }
}
async function openSplit() {
  if (!isFullMix()) return;
  $('#mixCard').hidden = true;
  $('#spProg').hidden = true; $('#spStatus').textContent = ''; $('#spGo').disabled = false; $('#spGo').textContent = 'Start splitting';
  openModal('#splitModal');
  const dev = $('#spDevice');
  if (location.protocol === 'file:') { dev.innerHTML = '⚠️ The splitter needs the <b>online or installed</b> StemLab (csauer-allegro.github.io/StemLab). The offline file copy can\'t load the AI parts.'; $('#spGo').disabled = true; return; }
  dev.textContent = 'Checking this computer…';
  const gpu = await webgpuOK();
  const mins = S.dur / 60;
  dev.innerHTML = gpu
    ? `✅ Graphics chip ready (WebGPU). A ${mins.toFixed(1)}-minute song usually takes a few minutes. Keep this tab open.`
    : `⚠️ No WebGPU here, so the processor does the work — <b>much slower</b> (can be 10–30 minutes for a song). Chrome or Edge on a laptop is best. On a Mac, Safari needs macOS 26.`;
  if (mins > 8) dev.innerHTML += '<br>Long song: this needs a lot of memory. Close other tabs first.';
}
async function startSplit() {
  if (splitJob) return;
  const model = document.querySelector('input[name=spModel]:checked').value;
  const shifts = $('#spExtra').checked ? 2 : 1;
  const dropQuiet = $('#spDrop').checked;
  const bar = $('#spProg div'), st = $('#spStatus');
  const say = (t, p) => { st.textContent = t; if (p != null) bar.style.width = Math.round(p * 100) + '%'; };
  $('#spProg').hidden = false; $('#spGo').disabled = true; say('Starting…', 0.01);
  const ctrl = new AbortController(); splitJob = ctrl;
  let sep = null;
  try {
    stopPlayback(false);
    const mod = await import(new URL('split/unblend/index.js', location.href).href);
    const gpu = await webgpuOK();
    let dlStart = 0;
    sep = await mod.Separator.load(model, {
      backend: gpu ? 'webgpu' : 'wasm', precision: 'fp16', numThreads: 1, signal: ctrl.signal,
      wasmPaths: new URL('split/ort/', location.href).href,
      onProgress: (phase, loaded, total, source) => {
        if (phase === 'download') {
          if (!dlStart) dlStart = performance.now();
          const f = total ? loaded / total : 0;
          say(source === 'cache' ? 'Loading the AI model from this computer…' : `Downloading the AI model (once): ${Math.round(loaded / 1e6)} of ${Math.round((total || 0) / 1e6)} MB`, 0.02 + 0.18 * f);
        } else if (phase === 'compile') say('Preparing the AI model…', 0.21);
      }
    });
    say('Reading the song…', 0.22);
    const buf = await decode(new OfflineAudioContext(2, 44100, 44100), S.stems[0].file.bytes);
    const t0 = performance.now();
    const res = await sep.separate(buf, {
      shifts, signal: ctrl.signal,
      onProgress: p => {
        const f = p.fraction || 0, el = (performance.now() - t0) / 1000;
        const eta = f > 0.03 ? Math.max(0, el / f - el) : null;
        say(`Separating… ${Math.round(f * 100)}%` + (eta != null ? ` · about ${eta > 90 ? Math.round(eta / 60) + ' min' : Math.round(eta) + ' s'} left` : ''), 0.24 + 0.7 * f);
      }
    });
    say('Building the stems…', 0.95);
    const names = Object.keys(res.stems).sort((x, y) => STEM_ORDER.indexOf(x) - STEM_ORDER.indexOf(y));
    const items = [], skipped = [];
    for (const name of names) {
      const il = res.stems[name], n = il.length >> 1, mono = new Float32Array(n);
      let peak = 0;
      for (let i = 0; i < n; i++) { const v = (il[2 * i] + il[2 * i + 1]) * 0.5; mono[i] = v; const a = v < 0 ? -v : v; if (a > peak) peak = a; }
      res.stems[name] = null;
      if (dropQuiet && peak < 0.01) { skipped.push(STEM_LABELS[name] || name); continue; }
      const label = STEM_LABELS[name] || (name.charAt(0).toUpperCase() + name.slice(1));
      items.push({ name: label + '.wav', label, role: name === 'piano' ? 'keys' : name, bytes: encodeWav([mono], 44100), type: 'audio/wav' });
    }
    try { await sep.unload(); } catch (e) {}
    sep = null;
    const secs = Math.round((performance.now() - t0) / 1000);
    const keep = { title: S.title, bpm: S.bpm, beats: S.beats, notes: S.notes, teacherNote: S.teacherNote };
    closeModals();
    await loadStems(items, Object.assign(keep, { keepOrder: true, fromSplit: true }));
    msg(`Split into ${items.length} stems in ${secs > 90 ? Math.round(secs / 60) + ' min' : secs + ' s'}${skipped.length ? ' (skipped silent: ' + skipped.join(', ') + ')' : ''}. 💾 Save pack to keep them.`, 'ok');
  } catch (e) {
    console.error(e);
    const aborted = ctrl.signal.aborted;
    const m = String(e && e.message || e);
    let help = m;
    if (/fetch|network|Failed to fetch|download/i.test(m)) help = "Couldn't download the AI model. Check the internet connection — a school network may block huggingface.co. Try at home, or use another way to split.";
    else if (/memory|allocation|OOM/i.test(m)) help = 'Ran out of memory. Close other tabs, try a shorter song, or choose 4 stems.';
    say(aborted ? 'Cancelled.' : 'Split failed: ' + help, 0);
    $('#spGo').disabled = false; $('#spGo').textContent = 'Try again';
  } finally {
    if (sep) { try { await sep.unload(); } catch (e) {} }
    splitJob = null;
  }
}
function cancelSplit() { if (splitJob) splitJob.abort(); }

/* ---------- tap tempo ---------- */
let taps = [];
function tap() {
  const now = performance.now();
  taps = taps.filter(t => now - t < 3000); taps.push(now);
  if (taps.length >= 3) {
    const d = []; for (let i = 1; i < taps.length; i++) d.push(taps[i] - taps[i - 1]);
    const avg = d.reduce((a, b) => a + b, 0) / d.length;
    S.bpm = clamp(Math.round(60000 / avg / (S.playing ? S.speed : 1)), 30, 300); $('#bpmIn').value = S.bpm;
    msg(`Tempo: ${S.bpm} BPM${S.playing && S.speed !== 1 ? ' (corrected for the ' + Math.round(S.speed * 100) + '% speed)' : ''}`, 'ok');
  } else msg('Keep tapping along with the beat…');
}

/* ---------- practice timer ---------- */
function today() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
let practice = store.get('practice', { day: today(), secs: 0 });
function showPractice() { if (practice.day !== today()) practice = { day: today(), secs: 0 }; $('#practiceTime').textContent = '⏱ ' + Math.floor(practice.secs / 60) + ' min today'; }
setInterval(() => { if (S.playing && ac && ac.state === 'running') { if (practice.day !== today()) practice = { day: today(), secs: 0 }; practice.secs++; if (practice.secs % 10 === 0) store.set('practice', practice); showPractice(); } }, 1000);

/* ---------- modals ---------- */
function openModal(id) { const m = $(id); m.classList.add('open'); const b = m.querySelector('.btns .primary') || m.querySelector('button'); if (b) b.focus({ preventScroll: true }); m.querySelector('.box').scrollTop = 0; }
function closeModals() { $$('.modal.open').forEach(m => m.classList.remove('open')); }
$$('.modal').forEach(m => { m.addEventListener('click', e => { if (e.target === m && m.id === 'splitModal' && splitJob) return; if (e.target === m || e.target.hasAttribute('data-close')) { if (m.id === 'splitModal') cancelSplit(); closeModals(); } }); });

/* ---------- install ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; msg('Installed! StemLab now has its own icon.', 'ok'); });
function install() {
  if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; }); return; }
  let h;
  if (location.protocol === 'file:') h = '<p>You\'re using the <b>offline copy</b> — it already lives on your computer. Double-click <b>StemLab.html</b> to open it any time.</p><p class="lbl">For an app icon that updates itself, open StemLab online and install from there.</p>';
  else if (isIOS) h = '<ol><li>Tap the <b>Share</b> button (square with an arrow).</li><li>Choose <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. StemLab gets its own icon and works offline.</li></ol>';
  else if (isMac && isSafari) h = '<ol><li>In the menu bar, click <b>File → Add to Dock…</b></li><li>Click <b>Add</b>.</li><li>StemLab now opens from the Dock like any app, and works offline.</li></ol><p class="lbl">Needs macOS Sonoma or newer. In Chrome, use the install icon in the address bar instead.</p>';
  else h = '<ol><li>Look for the <b>install icon</b> at the right end of the address bar (a screen with a ⬇ arrow), or open the browser menu <b>⋮ → Cast, save and share → Install page as app</b>.</li><li>Click <b>Install</b>.</li></ol><p class="lbl">Already installed? Look for StemLab in your apps, Dock or Start menu.</p>';
  $('#installText').innerHTML = h; openModal('#installModal');
}
if (standalone) $('#installBtn').hidden = true;
if ('serviceWorker' in navigator && /^https:|^http:\/\/localhost/.test(location.href)) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- wiring ---------- */
const fileIn = $('#fileIn');
const pick = () => { fileIn.value = ''; fileIn.click(); };
$('#openBtn').onclick = pick; $('#emptyOpen').onclick = pick;
fileIn.onchange = () => { ensureAC(); loadFiles(fileIn.files); };
$('#demoBtn').onclick = () => { ensureAC(); loadDemo(); }; $('#emptyDemo').onclick = $('#demoBtn').onclick;
$('#splitBtn').onclick = openSplit; $('#mcSplit').onclick = openSplit; $('#spGo').onclick = startSplit;
$('#mcOther').onclick = () => { $('#mixCard').hidden = true; openModal('#splitHelpModal'); };
$('#spHelp').onclick = () => { if (splitJob) return; closeModals(); openModal('#splitHelpModal'); };
$('#mcClose').onclick = () => { $('#mixCard').hidden = true; msg('Tip: ✂️ Split (top bar) is there whenever you want stems.'); };
$('#savePackBtn').onclick = savePack; $('#exportBtn').onclick = openExport; $('#exGo').onclick = doExport;
$('#helpBtn').onclick = () => openModal('#helpModal'); $('#installBtn').onclick = install; $('#beepBtn').onclick = beep;
$('#playBtn').onclick = togglePlay; $('#homeBtn').onclick = goHome;
$('#speedRange').oninput = e => setSpeed(e.target.value / 100);
$('#slowerBtn').onclick = () => setSpeed(S.speed - 0.05); $('#fasterBtn').onclick = () => setSpeed(S.speed + 0.05);
$$('.sp').forEach(b => b.onclick = () => setSpeed(+b.dataset.sp / 100));
$('#keyDownBtn').onclick = () => setSemis(S.semis - 1); $('#keyUpBtn').onclick = () => setSemis(S.semis + 1);
$('#setABtn').onclick = setA; $('#setBBtn').onclick = setB; $('#loopBtn').onclick = toggleLoop; $('#zoomBtn').onclick = toggleZoom;
$('#clearLoopBtn').onclick = clearLoop;
$$('.nudge').forEach(b => b.onclick = () => nudge(b.dataset.k, +b.dataset.d));
$('#countBtn').onclick = () => { S.countIn = !S.countIn; $('#countBtn').classList.toggle('on', S.countIn); if (S.countIn) msg(`Count-in on: ${S.beats} clicks at ${S.bpm} BPM. Wrong tempo? Tap along to the beat with Tap.`); };
$('#bpmIn').onchange = e => { S.bpm = clamp(+e.target.value || 100, 30, 300); e.target.value = S.bpm; };
$('#tapBtn').onclick = tap;
$('#myPart').onchange = e => { S.myPart = +e.target.value; if (S.myPart < 0) S.mode = 'full'; else if (S.mode === 'full') S.mode = 'focus'; refreshAll(); };
$$('#modeSeg button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('#trainerBtn').onclick = () => {
  S.trainer.on = !S.trainer.on;
  if (S.trainer.on && !loopOn()) msg('Speed trainer is on — now set a loop (drag across the waveform) and press ▶.');
  if (S.trainer.on && S.playing && loopOn()) { passes = 0; setSpeed(S.trainer.start / 100, true); }
  updTrainerUI();
};
['trStart', 'trStep', 'trEvery', 'trTarget'].forEach(id => $('#' + id).onchange = () => {
  const t = S.trainer;
  t.start = clamp(+$('#trStart').value || 70, 25, 150); t.step = clamp(+$('#trStep').value || 5, 1, 25);
  t.every = clamp(+$('#trEvery').value || 2, 1, 20); t.target = clamp(+$('#trTarget').value || 100, 25, 150);
  if (t.target < t.start) t.target = t.start;
  updTrainerUI();
});
$('#notesIn').oninput = e => { S.notes = e.target.value; };
initWavePointer();

// drag & drop
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { dragDepth++; document.body.classList.add('drag'); e.preventDefault(); } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('drag'); });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; document.body.classList.remove('drag'); if (e.dataTransfer.files.length) { ensureAC(); loadFiles(e.dataTransfer.files); } });

// keyboard
window.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;            // leave ⌘/Ctrl/⌥ shortcuts to the browser & OS
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'textarea' || (tag === 'input' && !['range', 'checkbox', 'radio'].includes(e.target.type)) || tag === 'select') return;
  if ($('.modal.open')) { if (e.key === 'Escape') { if ($('#splitModal.open')) cancelSplit(); closeModals(); } return; }
  const k = e.key;
  if (k === ' ') { e.preventDefault(); if (tag === 'button' || tag === 'input') e.target.blur(); if (!e.repeat) togglePlay(); }
  else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (tag === 'input') return; e.preventDefault(); seek(livePos() + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 5)); }
  else if (k === 'ArrowUp' || k === 'ArrowDown') { if (tag === 'input') return; e.preventDefault(); setSpeed(S.speed + (k === 'ArrowUp' ? 0.05 : -0.05)); }
  else if (k === 'Home') { e.preventDefault(); goHome(); }
  else if (/^[1-8]$/.test(k) || (e.shiftKey && /^Digit[1-8]$/.test(e.code))) {
    const i = (/^[1-8]$/.test(k) ? +k : +e.code.slice(5)) - 1, s = S.stems[i]; if (!s) return;
    if (e.shiftKey) s.solo = !s.solo; else s.mute = !s.mute; refreshAll();
  }
  else {
    const K = k.toLowerCase();
    if (K === 'a') setA(); else if (K === 'b') setB(); else if (K === 'l') toggleLoop(); else if (K === 'z') toggleZoom();
    else if (K === 'n') setMode('full'); else if (K === 'f') setMode('focus'); else if (K === 'p') setMode('along');
    else if (K === 'c') $('#countBtn').click(); else if (K === 't') tap(); else if (K === 'o') pick();
    else if (k === '?' || k === '/') openModal('#helpModal');
  }
});
window.addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(layout, 80); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) updSound(); });

// opened from the computer's file manager (installed app, Chrome/Edge)
if ('launchQueue' in window) launchQueue.setConsumer(async p => { if (p.files && p.files.length) { const fs = []; for (const h of p.files) fs.push(await h.getFile()); ensureAC(); loadFiles(fs); } });

// test hooks
window.stemlab = { S, openSplit, startSplit, cancelSplit, play, pause, seek, setSpeed, setSemis, setLoop, toggleLoop, setMode, loadDemo, loadFiles, loadPack, savePack, doExport, openExport, zipStore, unzip, livePos, get node() { return node; }, version: VERSION, edition: EDITION, teacher: TEACHER };

showPractice(); updSound(); refreshAll(); layout();
if (TEACHER) $('#verBadge').textContent = 'Player · v' + VERSION + ' · teacher';
})();
