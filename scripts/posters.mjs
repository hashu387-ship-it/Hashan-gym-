// Draws one picture of every exercise, warm-up and stretch from its 3D clip into public/3d/posters.
// Needs Playwright with Chromium. Run after import-3d.mjs: node scripts/posters.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 5198;
const OUT = 'public/3d/posters';
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
for (let i = 0; i < 80; i++) {
  if (await fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false)) break;
  await new Promise((r) => setTimeout(r, 250));
}
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${PORT}/blank.html`);
  await page.setContent('<body></body>');
  const pictures = await page.evaluate(async () => {
    const [{ MotionEngine }, { CLIPS, coachFor }] = await Promise.all([import('/src/motion/engine.ts'), import('/src/plan/clips.ts')]);
    const engine = new MotionEngine('/3d/data');
    engine.theme(true);
    const out = {};
    for (const [id, info] of Object.entries(CLIPS)) {
      if (out[info.clip]) continue;
      const coach = coachFor(id);
      await engine.load(info.clip, info.muscles.map((m) => m.share), coach);
      const [, turn] = engine.keyMoments();
      out[info.clip] = engine.snapshot(coach.style === 'rep' ? turn : 0.22, 560, 500);
    }
    return out;
  });
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (const [clip, url] of Object.entries(pictures)) writeFileSync(`${OUT}/${clip}.webp`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${readdirSync(OUT).length} posters`);
} finally {
  await browser.close();
  server.kill();
}
