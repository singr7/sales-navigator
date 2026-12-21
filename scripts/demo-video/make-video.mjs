// Narrated walkthrough video for Panacea Bioedge · Sales Navigator.
//   cd scripts/demo-video && npm install && npm run build
// Output: scripts/demo-video/out/Sales-Navigator-Walkthrough.mp4
//
// Pipeline: seed sample data → start a private app server → Kokoro (local TTS)
// voices each sentence → headless Chrome performs each scene in sync with the
// narration while we capture screencast frames → ffmpeg assembles scenes with
// burned-in captions (phone scenes are composited into a phone frame).
import fs from 'fs';
import path from 'path';
import { spawn, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';
import ffmpegPath from 'ffmpeg-static';
import { KokoroTTS } from 'kokoro-js';
import { SCENES as ALL_SCENES } from './script.mjs';
// ONLY=04-checkin,05-leads renders just those scenes to out/preview.mp4
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const SCENES = ONLY ? ALL_SCENES.filter((s) => ONLY.includes(s.id)) : ALL_SCENES;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VOICE = process.env.VOICE || 'af_heart';
const SPEED = Number(process.env.SPEED || 1.1);
const PORT = Number(process.env.DEMO_PORT || 4317);
const BASE = `http://localhost:${PORT}`;
const FONTS_DIR = process.env.CAPTION_FONTS || '/System/Library/Fonts';
const CAPTION_FONT = process.env.CAPTION_FONT || 'Avenir Next';
const W = 1920, H = 1080, FPS = 30;
const LEAD_IN = 0.45, GAP = 0.32, TAIL = 0.7;

const RUN = path.join(HERE, 'work', `run-${Date.now()}`);
const OUT = path.join(HERE, 'out');
fs.mkdirSync(RUN, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('•', ...a);

// ------------------------------------------------------------------ 1. narration
async function narrate() {
  const cacheDir = path.join(HERE, 'work', 'tts-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  let tts = null;
  for (const sc of SCENES) {
    const pieces = [];
    for (const s of sc.say) {
      const key = Buffer.from(`${VOICE}|${SPEED}|${s}`).toString('base64url').slice(0, 120);
      const file = path.join(cacheDir, key + '.f32');
      let samples;
      if (fs.existsSync(file)) samples = new Float32Array(fs.readFileSync(file).buffer.slice(0));
      else {
        if (!tts) {
          log('Loading Kokoro (first run downloads the model)…');
          tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: process.env.DTYPE || 'fp32', device: 'cpu' });
        }
        const a = await tts.generate(s, { voice: VOICE, speed: SPEED });
        samples = a.audio;
        fs.writeFileSync(file, Buffer.from(samples.buffer));
      }
      pieces.push(samples);
    }
    // assemble: lead-in, sentence, gap, sentence…
    const sr = 24000;
    const total = Math.round(sr * (LEAD_IN + GAP * (pieces.length - 1))) + pieces.reduce((a, p) => a + p.length, 0);
    const buf = new Float32Array(total);
    let pos = Math.round(sr * LEAD_IN);
    sc.timeline = [];
    pieces.forEach((p, i) => {
      sc.timeline.push({ start: pos / sr, end: (pos + p.length) / sr, text: sc.say[i] });
      buf.set(p, pos);
      pos += p.length + Math.round(sr * GAP);
    });
    sc.audioDur = total / sr;
    sc.wav = path.join(RUN, `${sc.id}.wav`);
    writeWav(sc.wav, buf, sr);
    log(`${sc.id}: ${sc.audioDur.toFixed(1)}s narration`);
  }
}
function writeWav(file, f32, sr) {
  const data = Buffer.alloc(f32.length * 2);
  for (let i = 0; i < f32.length; i++) data.writeInt16LE(Math.max(-1, Math.min(1, f32[i])) * 32767, i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(sr, 24);
  h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

// ------------------------------------------------------------------ 2. app server with sample data
async function startApp() {
  const dataDir = path.join(RUN, 'data');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/seed-demo.js')], { env: { ...process.env, DATA_DIR: dataDir }, stdio: 'ignore' });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], { env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/api/auth/state')).ok) return srv; } catch {}
    await sleep(200);
  }
  throw new Error('App server did not start');
}

// ------------------------------------------------------------------ 3. browser helpers
const CURSOR_JS = `(() => {
  const mk = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.style.cssText = 'position:fixed;z-index:2147483647;left:-100px;top:-100px;pointer-events:none;width:28px;height:28px;transform:translate(-4px,-3px);';
    c.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M5 3l16 9.5-7 1.6-3.6 6.6z" fill="#151a33" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const t = document.createElement('div');
    t.id = '__tap';
    t.style.cssText = 'position:fixed;z-index:2147483647;left:-100px;top:-100px;pointer-events:none;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(66,82,201,.22);border:2px solid rgba(66,82,201,.55);opacity:0;transition:opacity .2s';
    document.documentElement.append(c, t);
    const move = (x, y) => { c.style.left = x + 'px'; c.style.top = y + 'px'; t.style.left = x + 'px'; t.style.top = y + 'px'; };
    document.addEventListener('mousemove', (e) => move(e.clientX, e.clientY), true);
    window.__pt = move;
    const ripple = (x, y) => {
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;left:' + x + 'px;top:' + y + 'px;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:rgba(240,161,47,.45);transition:all .45s ease-out';
      document.documentElement.append(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(5)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    };
    window.__ripple = ripple;
    document.addEventListener('mousedown', (e) => ripple(e.clientX, e.clientY), true);
  };
  window.__setPointer = (mode) => { mk(); document.getElementById('__cur').style.display = mode === 'touch' ? 'none' : 'block'; document.getElementById('__tap').style.opacity = mode === 'touch' ? '1' : '0'; };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', mk) : mk();
})();`;

function helpers(page, mode) {
  let pos = { x: mode === 'mobile' ? 195 : 900, y: mode === 'mobile' ? 600 : 400 };
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const h = {
    page, sleep,
    async moveTo(x, y, ms = 520) {
      const from = { ...pos };
      const steps = Math.max(8, Math.round(ms / 16));
      for (let i = 1; i <= steps; i++) {
        const k = ease(i / steps);
        const px = from.x + (x - from.x) * k, py = from.y + (y - from.y) * k;
        // emulated phones ignore synthetic mouse input: move the tap marker directly
        if (mode === 'mobile') await page.evaluate((a, b) => window.__pt?.(a, b), px, py);
        else await page.mouse.move(px, py);
        await sleep(ms / steps);
      }
      pos = { x, y };
    },
    async el(sel, { text, index = 0, timeout = 6000 } = {}) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const handle = await page.evaluateHandle((sel, text, index) => {
          const all = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || e.getClientRects().length);
          const m = text ? all.filter((e) => e.textContent.trim().toLowerCase().includes(text.toLowerCase())) : all;
          return m[index] || null;
        }, sel, text || '', index);
        if (await handle.evaluate((e) => !!e)) return handle;
        await sleep(120);
      }
      throw new Error(`Element not found: ${sel} ${text || ''}`);
    },
    async point(sel, opts = {}) {
      const e = await h.el(sel, opts);
      await e.evaluate((n) => {
        const r = n.getBoundingClientRect();
        if (r.top < 70 || r.bottom > innerHeight - 90) n.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      await sleep(350);
      const r = await e.evaluate((n) => { const b = n.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
      if (process.env.DEBUG) console.log('      target', sel, JSON.stringify(r), (performance.now() / 1000).toFixed(1));
      await h.moveTo(r.x, r.y, opts.ms || 520);
      if (process.env.DEBUG) console.log('      moved', (performance.now() / 1000).toFixed(1));
      return e;
    },
    async click(sel, opts = {}) {
      if (process.env.DEBUG) console.log(`    click ${sel} @${(performance.now() / 1000).toFixed(1)}s`);
      const e = await h.point(sel, opts);
      await sleep(120);
      if (mode === 'mobile') {
        // emulated touch input lands at the wrong coordinates in headless Chrome, so
        // show the tap and then activate the element itself
        await page.evaluate((x, y) => window.__ripple?.(x, y), pos.x, pos.y);
        await e.evaluate((n) => { if (/INPUT|TEXTAREA|SELECT/.test(n.tagName)) n.focus(); n.click(); });
      } else {
        await page.mouse.down();
        await sleep(70);
        await page.mouse.up();
      }
      await sleep(opts.after ?? 350);
    },
    async type(sel, text, { delay = 55, ...opts } = {}) {
      await h.click(sel, { ...opts, after: 150 });
      await page.keyboard.type(text, { delay });
      await sleep(200);
    },
    async setValue(sel, value) {
      await page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, value);
    },
    async go(hash, wait = 1100) {
      await page.evaluate((hsh) => { location.hash = hsh; }, hash);
      await sleep(wait);
    },
    async scroll(y, sel) {
      await page.evaluate((y, sel) => (sel ? document.querySelector(sel) : window).scrollTo({ top: y, behavior: 'smooth' }), y, sel || null);
      await sleep(700);
    },
  };
  return h;
}

// Desktop: CDP screencast (window pixels; the window is sized to exactly 1920×1080).
// Mobile: an emulated 390×844 @2x viewport is not what the screencast sees, so we
// take screenshots in a tight loop instead (~13 fps, timed exactly).
async function record(page, sc, act, { width, height, shots = false }) {
  const client = await page.createCDPSession();
  const frames = [];
  client.on('Page.screencastFrame', (f) => {
    frames.push({ t: f.metadata.timestamp, data: f.data });
    client.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  const first = await page.screenshot({ type: 'jpeg', quality: 92 });
  const t0 = Date.now() / 1000;
  frames.push({ t: t0, data: first.toString('base64') });
  let shooting = shots;
  const shooter = shots
    ? (async () => {
        while (shooting) {
          const a = Date.now();
          try {
            const b = await page.screenshot({ type: 'jpeg', quality: 88, optimizeForSpeed: true });
            frames.push({ t: (a + Date.now()) / 2000, data: b.toString('base64') });
          } catch { await sleep(30); }
        }
      })()
    : null;
  if (!shots) await client.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
  const start = Date.now();
  const at = async (i, extra = 0) => {
    const target = (sc.timeline[Math.min(i, sc.timeline.length - 1)].start + extra) * 1000;
    const left = target - (Date.now() - start);
    if (left > 0) await sleep(left);
  };
  try {
    await act({ at, elapsed: () => (Date.now() - start) / 1000 });
  } catch (e) {
    console.warn(`  ! scene ${sc.id}: ${e.message}`);
  }
  const minEnd = (sc.audioDur + TAIL) * 1000;
  if (Date.now() - start < minEnd) await sleep(minEnd - (Date.now() - start));
  if (shots) { shooting = false; await shooter; } else await client.send('Page.stopScreencast');
  await sleep(150);
  const tEnd = Date.now() / 1000;
  await client.detach().catch(() => {});
  // write frames + concat list with exact durations
  const dir = path.join(RUN, sc.id);
  fs.mkdirSync(dir, { recursive: true });
  frames.sort((a, b) => a.t - b.t);
  const lines = [];
  frames.forEach((f, i) => {
    const name = `f${String(i).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
    const next = i < frames.length - 1 ? frames[i + 1].t : tEnd;
    lines.push(`file '${name}'`, `duration ${Math.max(0.001, next - Math.max(f.t, t0)).toFixed(4)}`);
  });
  lines.push(`file 'f${String(frames.length - 1).padStart(5, '0')}.jpg'`);
  fs.writeFileSync(path.join(dir, 'frames.txt'), lines.join('\n'));
  sc.dir = dir;
  sc.dur = tEnd - t0;
  log(`${sc.id}: recorded ${sc.dur.toFixed(1)}s, ${frames.length} frames`);
}

// ------------------------------------------------------------------ 4. stills (title cards, phone frame)
const fontUrl = (f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'public/fonts', f)).toString('base64')}) format('woff2')`;
const fontCss = `@font-face{font-family:Manrope;font-weight:400 800;src:${fontUrl('manrope.woff2')}}@font-face{font-family:'Instrument Serif';src:${fontUrl('instrument-serif.woff2')}}@font-face{font-family:'Instrument Serif';font-style:italic;src:${fontUrl('instrument-serif-italic.woff2')}}`;
const MARK = `<svg width="84" height="84" viewBox="0 0 40 40"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5b456"/><stop offset="1" stop-color="#e0742f"/></linearGradient></defs><rect width="40" height="40" rx="11" fill="url(#g)"/><path d="M13 29V11h8a5.5 5.5 0 0 1 0 11h-8" fill="none" stroke="#1a1438" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="30.5" cy="10" r="2.4" fill="#1a1438"/></svg>`;
const BG = `background:radial-gradient(900px 600px at 85% 110%, rgba(240,161,47,.45), transparent 60%),radial-gradient(900px 700px at 0% 0%, rgba(91,63,208,.5), transparent 60%),linear-gradient(160deg,#121634 0%,#1d2360 55%,#2a2f7a 100%);`;
async function still(browser, html, file, transparent = false) {
  const p = await browser.newPage();
  await p.setViewport({ width: W, height: H });
  await p.setContent(`<!doctype html><html><head><style>${fontCss}*{box-sizing:border-box}html,body{margin:0;width:${W}px;height:${H}px;font-family:Manrope,sans-serif;color:#fff;${transparent ? 'background:transparent' : BG}}</style></head><body>${html}</body></html>`, { waitUntil: 'load' });
  await p.evaluate(async () => { await document.fonts.load('40px Manrope'); await document.fonts.load('40px "Instrument Serif"'); await document.fonts.load('italic 40px "Instrument Serif"'); await document.fonts.ready; });
  await p.screenshot({ path: file, omitBackground: transparent });
  await p.close();
}
const card = (sc) => `
  <div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:0 170px">
    <div style="display:flex;align-items:center;gap:22px;margin-bottom:46px">${MARK}<div style="font-weight:800;font-size:30px;letter-spacing:-.01em">Panacea Bioedge<div style="font-weight:600;font-size:20px;color:#a9aed6;letter-spacing:.04em">Sales Navigator</div></div></div>
    <div style="font-family:'Instrument Serif';font-size:128px;line-height:1;letter-spacing:-.01em">${sc.card.title}</div>
    <div style="margin-top:30px;font-size:30px;color:#c8cce6;font-weight:600;max-width:1100px">${sc.card.sub}</div>
  </div>`;
// phone scenes: background + device bezel with a transparent screen "hole"
const PH = { x: 1180, y: 80, w: 425, h: 920, r: 46 }; // screen area
const phoneFrame = (sc) => `
  <svg width="${W}" height="${H}" style="position:absolute;inset:0">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#121634"/><stop offset=".55" stop-color="#1d2360"/><stop offset="1" stop-color="#2a2f7a"/></linearGradient>
      <radialGradient id="glow" cx=".9" cy="1" r=".6"><stop offset="0" stop-color="#f0a12f" stop-opacity=".45"/><stop offset="1" stop-color="#f0a12f" stop-opacity="0"/></radialGradient>
      <mask id="m"><rect width="${W}" height="${H}" fill="#fff"/><rect x="${PH.x}" y="${PH.y}" width="${PH.w}" height="${PH.h}" rx="${PH.r}" fill="#000"/></mask>
    </defs>
    <g mask="url(#m)">
      <rect width="${W}" height="${H}" fill="url(#bg)"/><rect width="${W}" height="${H}" fill="url(#glow)"/>
      <rect x="${PH.x - 16}" y="${PH.y - 16}" width="${PH.w + 32}" height="${PH.h + 32}" rx="${PH.r + 14}" fill="#0a0c1c" stroke="#3a4080" stroke-width="2"/>
    </g>
  </svg>
  <div style="position:absolute;left:150px;top:210px;width:860px">
    <div style="font-size:22px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#f5b456">${sc.panel.eyebrow}</div>
    <div style="font-family:'Instrument Serif';font-size:92px;line-height:1.02;margin:18px 0 34px">${sc.panel.title}</div>
    ${sc.panel.points.map((t) => `<div style="display:flex;gap:16px;align-items:center;font-size:29px;font-weight:600;color:#d9dcf2;margin:16px 0"><span style="width:12px;height:12px;border-radius:50%;background:#f5b456;flex:none"></span>${t}</div>`).join('')}
  </div>`;

// ------------------------------------------------------------------ 5. captions + encoding
const assTime = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = (s % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${x}`; };
function captions(sc, file) {
  const mobile = sc.mode === 'mobile';
  const style = mobile
    ? `Style: Cap,${CAPTION_FONT},40,&H00FFFFFF,&H00FFFFFF,&H00101226,&H9A101226,0,0,0,0,100,100,0,0,3,14,0,1,150,960,90,1`
    : `Style: Cap,${CAPTION_FONT},42,&H00FFFFFF,&H00FFFFFF,&H00101226,&H5A101226,0,0,0,0,100,100,0,0,3,16,0,2,260,260,56,1`;
  const ev = [];
  for (const s of sc.timeline) {
    const words = s.text.split(/\s+/);
    const chunks = [];
    if (words.length <= 14) chunks.push(s.text);
    else {
      let cut = Math.round(words.length / 2);
      const mid = (re, lo, hi) => words.findIndex((w, i) => i >= words.length * lo && i <= words.length * hi && re.test(w));
      const stop = mid(/[.!?]$/, 0.2, 0.8);
      const comma = mid(/[,;:—]$/, 0.3, 0.7);
      if (stop > 0) cut = stop + 1;
      else if (comma > 0) cut = comma + 1;
      chunks.push(words.slice(0, cut).join(' '), words.slice(cut).join(' '));
    }
    const total = chunks.reduce((a, c) => a + c.length, 0);
    let t = s.start;
    for (const c of chunks) {
      const d = (s.end - s.start) * (c.length / total);
      ev.push(`Dialogue: 0,${assTime(t)},${assTime(t + d)},Cap,,0,0,0,,${c.replace(/[{}]/g, '')}`);
      t += d;
    }
  }
  fs.writeFileSync(file, `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${style}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${ev.join('\n')}\n`);
}
function ff(args, cwd) {
  execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, stdio: 'inherit' });
}
function encode(sc) {
  const dir = sc.dir || path.join(RUN, sc.id);
  fs.mkdirSync(dir, { recursive: true });
  const D = Math.max(sc.dur || 0, sc.audioDur + TAIL);
  captions(sc, path.join(dir, 'cap.ass'));
  fs.copyFileSync(sc.wav, path.join(dir, 'voice.wav'));
  const subs = `subtitles=cap.ass:fontsdir='${FONTS_DIR}'`;
  const fade = `fade=t=in:st=0:d=0.35,fade=t=out:st=${(D - 0.35).toFixed(2)}:d=0.35`;
  const aud = `[a]apad,atrim=0:${D.toFixed(3)},afade=t=in:d=0.15,afade=t=out:st=${(D - 0.3).toFixed(2)}:d=0.3[ao]`;
  const common = ['-map', '[v]', '-map', '[ao]', '-t', D.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', 'scene.mp4'];
  if (sc.mode === 'card') {
    ff(['-loop', '1', '-framerate', String(FPS), '-i', 'card.png', '-i', 'voice.wav', '-filter_complex', `[0:v]format=yuv420p,${subs},${fade}[v];[1:a]anull[a];${aud}`, ...common], dir);
  } else if (sc.mode === 'mobile') {
    ff(['-f', 'concat', '-safe', '0', '-i', 'frames.txt', '-loop', '1', '-framerate', String(FPS), '-i', path.join(RUN, 'phone-' + sc.id + '.png'), '-i', 'voice.wav', '-filter_complex',
      `color=c=#0a0c1c:s=${W}x${H}:r=${FPS}[base];[0:v]fps=${FPS},scale=${PH.w}:${PH.h}:flags=lanczos[ph];[base][ph]overlay=${PH.x}:${PH.y}:shortest=1[t];[t][1:v]overlay=0:0:shortest=1,format=yuv420p,${subs},${fade}[v];[2:a]anull[a];${aud}`, ...common], dir);
  } else {
    ff(['-f', 'concat', '-safe', '0', '-i', 'frames.txt', '-i', 'voice.wav', '-filter_complex',
      `[0:v]fps=${FPS},scale=${W}:${H}:flags=lanczos:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=#f4f5f8,format=yuv420p,${subs},${fade}[v];[1:a]anull[a];${aud}`, ...common], dir);
  }
  sc.final = path.join(dir, 'scene.mp4');
  sc.finalDur = D;
}

// ------------------------------------------------------------------ main
(async () => {
  const t0 = Date.now();
  await narrate();
  const total = SCENES.reduce((a, s) => a + s.audioDur + TAIL, 0);
  log(`Narration total ≈ ${total.toFixed(0)}s`);
  const srv = await startApp();
  const common = ['--hide-scrollbars', '--force-color-profile=srgb', '--lang=en-IN'];
  // desktop: a real 1440×810 window at 4/3 scale gives true 1920×1080 screencast frames
  const desk = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: null, args: [...common, '--window-size=1440,897', `--force-device-scale-factor=${W / 1440}`] });
  const mob = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, args: common });
  const pages = {};
  try {
    for (const [mode, browser] of [['desktop', desk], ['mobile', mob]]) {
      await browser.defaultBrowserContext().overridePermissions(BASE, ['geolocation']);
      const [page] = await browser.pages();
      await page.evaluateOnNewDocument(CURSOR_JS);
      if (process.env.DEBUG) {
        page.on('console', (m) => console.log(`      [${mode} console]`, m.text()));
        page.on('pageerror', (e) => console.log(`      [${mode} error]`, e.message));
        page.on('response', (r) => r.request().method() !== 'GET' && console.log(`      [${mode}]`, r.request().method(), r.url().replace(BASE, ''), r.status()));
      }
      // headless Chrome's geolocation stalls while we screenshot continuously: answer with a fixed spot (Mumbai)
      if (mode === 'mobile') await page.evaluateOnNewDocument(() => {
        const fix = () => ({ coords: { latitude: 19.0760, longitude: 72.8777, accuracy: 18 }, timestamp: Date.now() });
        navigator.geolocation.getCurrentPosition = (ok) => setTimeout(() => ok(fix()), 400);
      });
      await page.evaluateOnNewDocument(() => localStorage.setItem('rsg-theme', 'light'));
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }]);
      await page.emulateTimezone(process.env.TZ || 'Asia/Kolkata');
      await page.setGeolocation({ latitude: 19.076, longitude: 72.8777, accuracy: 18 });
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      if (mode === 'desktop') {
        // make the inner viewport exactly 810 css px tall, whatever the browser chrome takes
        const ih = await page.evaluate(() => innerHeight);
        if (ih !== 810) {
          const cdp = await page.createCDPSession();
          const { windowId, bounds } = await cdp.send('Browser.getWindowForTarget');
          await cdp.send('Browser.setWindowBounds', { windowId, bounds: { height: bounds.height + 810 - ih } });
          await sleep(300);
          await cdp.detach();
        }
        log('desktop viewport', await page.evaluate(() => `${innerWidth}×${innerHeight} @${devicePixelRatio}`));
      }
      await page.waitForSelector('input[name=email]');
      await page.type('input[name=email]', 'demo@example.com');
      await page.type('input[name=password]', 'demo12345');
      await page.click('button[type=submit]');
      await page.waitForSelector('.hero', { timeout: 15000 });
      await page.evaluate((m) => window.__setPointer?.(m), mode === 'mobile' ? 'touch' : 'mouse');
      pages[mode] = page;
    }
    await sleep(800);

    for (const sc of SCENES) {
      if (sc.mode === 'card') {
        fs.mkdirSync(path.join(RUN, sc.id), { recursive: true });
        await still(desk, card(sc), path.join(RUN, sc.id, 'card.png'));
        sc.dur = sc.audioDur + TAIL;
        continue;
      }
      const page = pages[sc.mode];
      await page.bringToFront();
      if (sc.mode === 'mobile') await still(desk, phoneFrame(sc), path.join(RUN, 'phone-' + sc.id + '.png'), true);
      const h = helpers(page, sc.mode);
      if (sc.setup) await sc.setup(h);
      await page.evaluate((m) => window.__setPointer?.(m), sc.mode === 'mobile' ? 'touch' : 'mouse');
      await sleep(500);
      await record(page, sc, (t) => sc.act(h, t), sc.mode === 'mobile' ? { width: 780, height: 1688, shots: true } : { width: W, height: H });
    }
  } finally {
    await desk.close();
    await mob.close();
    srv.kill();
  }
  log('Encoding scenes…');
  for (const sc of SCENES) encode(sc);
  const list = SCENES.map((s) => `file '${s.final}'`).join('\n');
  fs.writeFileSync(path.join(RUN, 'scenes.txt'), list);
  const out = path.join(OUT, ONLY ? 'preview.mp4' : 'Sales-Navigator-Walkthrough.mp4');
  ff(['-f', 'concat', '-safe', '0', '-i', 'scenes.txt', '-c', 'copy', '-movflags', '+faststart', out], RUN);
  const dur = SCENES.reduce((a, s) => a + s.finalDur, 0);
  // also export the narration script as subtitles-friendly text
  fs.writeFileSync(path.join(OUT, 'narration.txt'), SCENES.map((s) => s.say.join(' ')).join('\n\n'));
  log(`Done: ${out}  (${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')}, built in ${Math.round((Date.now() - t0) / 1000)}s)`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
