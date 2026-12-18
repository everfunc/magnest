/// <reference lib="dom" />
// GitHub social preview: one trip of the landing hero (site/sky.js), dark theme, 1280×640 GIF.
//   deno run -A scripts/social.ts   → assets/social.gif (needs Chrome; GitHub takes up to 1 MB)
// The first frame is the magpie perched on its nest, which is all most link previews show.
import puppeteer from "puppeteer-core";
import { dirname, fromFileUrl, join } from "@std/path";
import { MAGPIE, PALETTE } from "../src/banner.ts";

const ROOT = join(dirname(fromFileUrl(import.meta.url)), "..");
const CHROME = Deno.env.get("CHROME") ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const GIFENC = "https://cdn.jsdelivr.net/npm/gifenc@1.0.3/dist/gifenc.esm.js";
const W = 1280, H = 640, STEP = 100; // ms per frame

// expose the magpie's state so the capture knows when the trip is over
const sky = (await Deno.readTextFile(join(ROOT, "site/sky.js")))
  .replace("  setup();\n  start();", "  window.__state = () => bird.state;\n  setup();\n  start();");
const vars = (await Deno.readTextFile(join(ROOT, "site/layout.html")))
  .match(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)![1]; // the dark theme's tokens

const html = `<!doctype html><html><head><style>:root{${vars}} body{margin:0}
canvas.sky{display:block;width:${W}px;height:${H}px}</style></head><body><canvas class="sky"></canvas>
<script>
  // a clock the capture drives: one call to __frame(ms) is one tick of the hero's loop
  let now = 0, cb = null;
  performance.now = () => now;
  requestAnimationFrame = (f) => (cb = f, 1);
  cancelAnimationFrame = () => {};
  window.ResizeObserver = window.IntersectionObserver = class { observe() {} };
  window.__frame = (ms) => { now = ms; const f = cb; cb = null; f && f(ms); };
</script>
<script>const MAGPIE = ${JSON.stringify(MAGPIE)};\nconst PALETTE = ${
  JSON.stringify(PALETTE)
};\n${sky}</script>
</body></html>`;

const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--force-color-profile=srgb"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  await page.setContent(html);
  // inline the encoder: a page set from a string cannot import across origins
  const enc = (await (await fetch(GIFENC)).text()).replace(
    /export\{([^}]*)\};?/,
    (_, names: string) =>
      `window.gifenc={${names.split(",").map((n) => n.split(" as ").reverse().join(":")).join(",")}};`,
  );
  await page.addScriptTag({ content: enc });
  await page.waitForFunction(() => "gifenc" in window);
  const b64: string = await page.evaluate(
    async (W: number, H: number, STEP: number) => {
      // deno-lint-ignore no-explicit-any
      const w = window as any, { GIFEncoder, quantize, applyPalette } = w.gifenc;
      const src = document.querySelector("canvas.sky") as HTMLCanvasElement;
      const out = document.createElement("canvas");
      out.width = W, out.height = H;
      const ctx = out.getContext("2d", { willReadFrequently: true })!;
      ctx.imageSmoothingEnabled = false;
      await document.fonts.ready;
      const frame = (ms: number) => {
        w.__frame(ms);
        ctx.drawImage(src, 0, 0, W, H);
        // the wordmark centred, in the landing's serif (600, -0.02em)
        const serif = `"Iowan Old Style", Charter, "Bitstream Charter", Georgia, serif`;
        ctx.textAlign = "center";
        ctx.letterSpacing = "-2px";
        ctx.fillStyle = "#f2f4f8";
        ctx.font = `600 120px ${serif}`;
        ctx.fillText("magnest", W / 2, 512);
        ctx.letterSpacing = "0px";
        ctx.fillStyle = "#c9d1e6";
        ctx.font = `28px ${serif}`;
        ctx.fillText("Scattered references, gathered for you and your agents.", W / 2, 566);
        return ctx.getImageData(0, 0, W, H).data;
      };
      const gif = GIFEncoder();
      let palette: number[][] = [], prev: Uint8Array | null = null, flew = false, end = -1;
      for (let i = 0, ms = STEP; i < 400 && (end < 0 || i < end); i++, ms += STEP) {
        const rgba = frame(ms);
        if (!prev) {
          palette = quantize(rgba, 250);
          // colours that only show mid-flight (gold, sparks, tail) keep exact slots
          for (const c of ["#ffd76a", "#e9eeff", "#2fd3c1", "#5fcf8f", "#8a6cff", "#3f8cff"]) {
            palette.push([1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)));
          }
          while (palette.length < 255) palette.push([0, 0, 0]);
          palette.push([255, 0, 255]); // 255: transparent, "same as the last frame"
        }
        const idx: Uint8Array = applyPalette(rgba, palette);
        const shown = idx.slice();
        if (prev) { for (let p = 0; p < idx.length; p++) if (idx[p] === prev[p]) idx[p] = 255; }
        gif.writeFrame(idx, W, H, {
          palette: prev ? undefined : palette,
          delay: STEP,
          transparent: !!prev,
          transparentIndex: 255,
          dispose: 1,
        });
        prev = shown;
        if (w.__state() !== "perched") flew = true;
        else if (flew && end < 0) end = i + 15; // 1.5 s back on the nest, then loop
      }
      gif.finish();
      let s = "";
      for (const b of gif.bytes()) s += String.fromCharCode(b);
      return btoa(s);
    },
    W,
    H,
    STEP,
  );
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  await Deno.writeFile(join(ROOT, "assets/social.gif"), bytes);
  console.log(`assets/social.gif ${W}×${H}, ${(bytes.length / 1024).toFixed(0)} KB`);
} finally {
  await browser.close();
}
