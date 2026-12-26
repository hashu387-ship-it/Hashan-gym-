// Drives the built app in a real browser, first as a phone, then as a desktop (run `npm run build` first).
// The clock stands on Tuesday 12 January 2027, 5:20 PM in Riyadh. Google Health is played by this script,
// with a real zero, a measurement without data and a missing permission, so the app must tell the three apart.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, expect } = (() => {
  const { chromium } = require('playwright');
  return { chromium, expect: (ok, msg) => { if (!ok) throw new Error(msg); } };
})();

const PORT = 4173;
const BASE = `http://localhost:${PORT}`;
const NOW = new Date('2027-01-12T14:20:00Z');
const SCOPE = 'https://www.googleapis.com/auth/googlehealth.';
const shots = process.env.SHOTS_DIR;
if (shots) mkdirSync(shots, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* already gone */ } };

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('preview server did not start');
}

/** What the sign-in gave: at first two permissions, later all ten. */
const FIRST = ['activity_and_fitness', 'sleep'];
const ALL = [...FIRST, 'health_metrics_and_measurements', 'nutrition', 'location', 'mindfulness', 'irn', 'ecg', 'settings', 'profile'];
let granted = FIRST;
const place = (lat, lon) => `<Trackpoint><Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lon}</LongitudeDegrees></Position></Trackpoint>`;
const ROUTE = Array.from({ length: 60 }, (_, i) => place(24.7 + Math.sin(i / 9.5) / 300, 46.6 + (1 - Math.cos(i / 9.5)) / 240)).join('');

/** Answers like Google Health: 14 days of steps and calories, a real 0, nothing for floors, no permission for pulse. */
async function fakeGoogle(context, log) {
  await context.route('**/api/token', (r) => r.fulfill({ json: { access_token: 'test', expires_in: 3600, scope: granted.map((x) => `${SCOPE}${x}.readonly`).join(' ') } }));
  await context.route('https://health.googleapis.com/**', (r) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    const url = new URL(r.request().url());
    const type = /dataTypes\/([^/]+)/.exec(url.pathname)?.[1] ?? url.pathname.split('/').at(-1);
    log.add(type);
    const days = (make) => ({ rollupDataPoints: Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 11, 30 + i));
      return { civilStartTime: { date: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }, time: {} }, ...make(i) };
    }) });
    if (url.pathname.endsWith(':rollUp')) return r.fulfill({ headers, json: { rollupDataPoints: type === 'steps' ? [{ startTime: '2027-01-12T05:00:00Z', steps: { countSum: '1200' } }] : [] } });
    if (url.pathname.endsWith(':exportExerciseTcx')) return r.fulfill({ headers, contentType: 'application/vnd.garmin.tcx+xml', body: ROUTE });
    if (type === 'exercise' && granted === ALL) return r.fulfill({ headers, json: { dataPoints: [{ name: 'users/1/dataTypes/exercise/dataPoints/77', exercise: { exerciseType: 'WALKING', displayName: 'Walk', activeDuration: '1860s', exerciseMetadata: { hasGps: true }, interval: { startTime: '2027-01-12T03:30:00Z', endTime: '2027-01-12T04:01:00Z' }, metricsSummary: { caloriesKcal: 160, distanceMillimeters: '2400000' } } }] } });
    if (type === 'hydration-log') return r.fulfill({ headers, json: days((i) => (i === 13 ? { hydrationLog: { amountConsumed: { millilitersSum: 750 } } } : {})) });
    if (type === 'pairedDevices') return r.fulfill({ headers, json: { pairedDevices: [{ deviceType: 'TRACKER', deviceVersion: 'Fitbit Air', batteryLevel: 18, lastSyncTime: '2027-01-12T14:12:00Z' }] } });
    if (type === 'irnProfile') return r.fulfill({ headers, json: { onboardingStatus: true, enrollmentStatus: true } });
    if (type === 'profile') return r.fulfill({ headers, json: { age: 32, autoWalkingStrideLengthMm: 684 } });
    if (type === 'steps') return r.fulfill({ headers, json: days((i) => ({ steps: { countSum: String(6000 + i * 100) } })) });
    if (type === 'total-calories') return r.fulfill({ headers, json: days((i) => ({ totalCalories: { kcalSum: 2300 + i } })) });
    if (type === 'active-energy-burned') return r.fulfill({ headers, json: days(() => ({ activeEnergyBurned: { kcalSum: 0 } })) });
    return r.fulfill({ headers, json: {} });
  });
}

let browser;
let page;
const errors = [];
const shot = async (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

async function open(options) {
  const context = await browser.newContext({ colorScheme: 'dark', ...options });
  const asked = new Set();
  await fakeGoogle(context, asked);
  page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.setSystemTime(NOW);
  await page.goto(BASE);
  return { context, asked };
}

const button = (name, exact = true) => page.getByRole('button', { name, exact });
const tab = async (name) => {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(700);
};
/** New badges are celebrated on top of everything. */
async function celebrate(expected) {
  const party = page.getByRole('dialog', { name: 'New badge!' });
  await party.waitFor();
  if (expected) await party.getByText(expected).waitFor();
  await party.getByRole('button', { name: 'OK' }).click();
  await party.waitFor({ state: 'detached' });
}

async function phone() {
  const { context, asked } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true, serviceWorkers: 'block' });

  // First start
  await button("Let's start").waitFor();
  await page.locator('.body-canvas').waitFor();
  await shot('1-welcome');
  await button("Let's start").click();
  await page.getByRole('heading', { name: 'Good evening, Hashan' }).waitFor();

  // The day: usual breakfast in one tap, tandoori for lunch
  const day = page.getByRole('region', { name: 'Your day' });
  await button('Add usual breakfast', false).first().click();
  await day.getByText('2-egg omelette').waitFor();
  await day.getByRole('listitem').filter({ hasText: 'Lunch and a 10 minute walk' }).getByRole('button', { name: 'Add food' }).click();
  const food = page.getByRole('dialog', { name: 'Add to Lunch' });
  await food.getByRole('searchbox', { name: 'Search food' }).fill('tandoori');
  await food.getByRole('button', { name: 'Add Tandoori chicken' }).click();
  await food.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('region', { name: 'Energy balance' }).getByText('950').first().waitFor();
  for (const name of ['Today with your coach', 'Streaks', 'Goal 80 kg']) await page.getByRole('region', { name }).waitFor();
  await button('Hungry? Quick help').click();
  await page.getByRole('dialog', { name: 'Hungry? Try these first' }).getByRole('button', { name: 'Close' }).click();

  // Fuel: a glass of water
  await tab('Fuel');
  await button('+250 ml glass').last().click();
  await page.getByText('1 of 12 glasses').waitFor();
  await shot('2-fuel');

  // Vitals: a number, a real zero, no data and a missing permission are four different things
  await tab('Vitals');
  await button('Sync now').last().click();
  const row = (name) => page.locator('.vitals button').filter({ hasText: new RegExp(`^${name}`) });
  await row('Steps').getByText('7,300').first().waitFor();
  expect((await row('Active calories').textContent()).includes('From Fitbit'), 'a real zero must count as data');
  await row('Active calories').getByText('0', { exact: true }).first().waitFor();
  await row('Floors').getByText('No data').waitFor();
  await row('Floors').getByText('Google Health sent nothing in the last 14 days').waitFor();
  await row('Resting pulse').getByText('Permission missing', { exact: false }).waitFor();
  expect(asked.size === 11 && !asked.has('heart-rate'), `expected 11 kinds of data and none without permission, asked for ${[...asked]}`);
  await row('Steps').click();
  const steps = page.getByRole('dialog', { name: 'Steps' });
  await steps.getByText('Fitbit, through Google Health').waitFor();
  await steps.getByRole('button', { name: 'Show as a table' }).last().click();
  await steps.getByRole('cell', { name: '7,300' }).first().waitFor();
  await shot('3-vital');
  await steps.getByRole('button', { name: 'Close' }).click();

  // The other permissions: the app says what is missing, and shows the new data once Google gives them
  await page.getByText('8 permissions are missing.').first().waitFor();
  await button('Allow at Google').first().waitFor();
  granted = ALL;
  await page.reload();
  await tab('Vitals');
  await button('Sync now').last().click();
  await row('Water in Google Health').getByText('0.75').waitFor();
  await page.getByText('permissions are missing').first().waitFor({ state: 'detached' });
  await row('Irregular rhythm alerts').getByText('No alert', { exact: true }).waitFor();
  await row('ECG readings').getByText('No data', { exact: true }).waitFor();
  await page.getByText('Battery 18%').waitFor();
  await page.getByText('Charge it before you sleep', { exact: false }).waitFor();
  await page.getByText('Age 32, walking step 68 cm', { exact: false }).waitFor();
  expect(await page.getByText('Given', { exact: true }).count() === 10, 'all ten permissions must be given');
  await shot('3-vitals-all');
  await row('Routes').click();
  const routes = page.getByRole('dialog', { name: 'Routes' });
  await routes.getByRole('img', { name: 'Shape of the route' }).waitFor();
  await page.waitForTimeout(shots ? 3000 : 0);
  await shot('3-route');
  await routes.getByRole('button', { name: 'Close' }).click();

  // Train: another session, the 3D figure, a mistake, and a set by hand
  await tab('Train');
  await page.getByLabel('Do a different session').selectOption('upperA');
  await page.getByRole('heading', { name: 'Upper A' }).waitFor();
  const press = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Barbell bench press' }) });
  await press.locator('.motion-host').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await press.locator('.motion.live').waitFor();
  await press.getByText('Lower to your chest, 3 s.', { exact: false }).waitFor();
  for (const word of ['Rest', 'Breathing', 'Plates on each side', 'Warm-up sets first']) await press.getByText(word, { exact: true }).first().waitFor();
  await press.locator('.mistakes .chip').first().click();
  await press.locator('.verdict').waitFor();
  await page.waitForTimeout(1200);
  await shot('4-exercise');
  await press.getByLabel('Barbell bench press set 1 kg').fill('40');
  await press.getByRole('button', { name: 'press: Set 1 done' }).click();
  await celebrate('First workout');
  expect((await press.getByRole('button', { name: 'press: Set 1 done' }).getAttribute('aria-pressed')) === 'true', 'set not ticked');
  await button('Voice coach', false).click();
  await page.getByRole('button', { name: 'Voice coach: on' }).waitFor();

  // Live workout: one set with its rest, and it is saved on closing
  await button('Continue live').click();
  const live = page.getByRole('dialog', { name: 'Live workout' });
  await live.getByText('Set 2 of 3').waitFor();
  await live.getByRole('button', { name: 'Start', exact: true }).click();
  await live.getByRole('button', { name: 'Done', exact: true }).click();
  await live.getByRole('heading', { name: 'Rest' }).waitFor();
  await page.waitForTimeout(1200);
  await shot('5-rest');
  // Stepping back to a finished set and pressing done again must not change what he typed there.
  await live.getByRole('button', { name: 'Skip the rest' }).click();
  await live.getByText('Set 3 of 3').waitFor();
  await live.getByRole('button', { name: 'Step back' }).click();
  await live.getByRole('button', { name: 'Step back' }).click();
  await live.getByText('Set 1 of 3').waitFor();
  await live.getByRole('button', { name: 'Done', exact: true }).click();
  await live.getByRole('heading', { name: 'Rest' }).waitFor();
  await live.getByRole('button', { name: 'Close and save' }).click();
  await live.waitFor({ state: 'detached' });
  expect((await press.getByRole('button', { name: 'press: Set 2 done' }).getAttribute('aria-pressed')) === 'true', 'live set not saved');

  // Body: weigh-in, time machine, photos
  await tab('Body');
  await button('Time machine').click();
  await page.getByRole('slider', { name: 'Weight to show' }).fill('80');
  await page.getByText('An illustration, not a scan.', { exact: false }).waitFor();
  await button('Weigh in').click();
  await page.getByLabel('Weight (kg)').fill('95.4');
  await button('Save weigh-in').click();
  await page.getByText('95.4').first().waitFor();
  for (const name of ['Badges', 'Muscle recovery', 'Body check-in']) await page.getByRole('region', { name }).waitFor();
  await shot('6-body');

  // Settings: backup, Tamil, bigger text
  await button('Settings').click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const [download] = await Promise.all([page.waitForEvent('download'), settings.getByRole('button', { name: 'Save backup' }).click()]);
  expect(download.suggestedFilename().startsWith('hashan-fit-backup-'), 'backup file name');
  await settings.getByRole('button', { name: 'தமிழ்' }).click();
  await page.getByRole('heading', { name: 'காட்சி மற்றும் மொழி' }).waitFor();
  await page.getByRole('switch', { name: 'பெரிய எழுத்தும் பொத்தான்களும்' }).click();
  await page.waitForFunction(() => document.documentElement.classList.contains('large'));
  await page.getByRole('dialog').getByRole('button', { name: 'மூடு' }).click();
  await tab('பயிற்சி');
  await page.getByText('bench மீது படுங்கள்', { exact: false }).first().waitFor();
  await tab('இன்று');
  await page.getByRole('region', { name: 'சக்தி சமநிலை' }).waitFor();
  await shot('7-tamil');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide <= 0, `the page is ${wide} px too wide in big Tamil text`);
  await button('அமைப்புகள்').click();
  await page.getByRole('switch', { name: 'பெரிய எழுத்தும் பொத்தான்களும்' }).click();
  await button('English').click();
  await page.getByRole('heading', { name: 'Display and language' }).waitFor();

  // Everything is still there after a reload, and the welcome screen does not come back
  await page.reload();
  await page.getByText('2-egg omelette').first().waitFor();
  expect((await button("Let's start").count()) === 0, 'welcome screen shown again');
  await tab('Train');
  await page.getByRole('heading', { name: 'Upper A', level: 1 }).waitFor();
  expect((await page.getByLabel('Barbell bench press set 1 kg').inputValue()) === '40', 'the first set lost its weight');

  // The phone takes the graphics away (iOS does this after a lock): the 3D figure must come back by itself
  const figure = page.locator('article.exercise .motion').first();
  await figure.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const playing = page.locator('article.exercise .motion.live').first();
  await playing.waitFor();
  await page.evaluate(() => document.querySelector('.motion-canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await playing.waitFor({ state: 'detached' });
  await playing.waitFor();
  await context.close();
}

async function desktop() {
  const { context } = await open({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' });
  await button("Let's start").click();
  for (const [name, heading] of [['Today', 'Good evening, Hashan'], ['Train', 'Upper B'], ['Body', 'Your body'], ['Fuel', 'Fuel'], ['Vitals', 'Vitals']]) {
    await tab(name);
    await page.getByRole('heading', { name: heading, exact: true, level: 1 }).waitFor();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide <= 0, `${name} is ${wide} px too wide on a desktop`);
  }
  await shot('8-desktop');
  await context.close();
}

/** Installed on the phone, the app and the exercises he has seen must open in a gym without a signal. */
async function offline() {
  const { context } = await open({ viewport: { width: 390, height: 844 } });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 5000 }).catch(() => page.reload());
  await button("Let's start").click();
  await tab('Train');
  const figure = page.locator('article.exercise .motion').first();
  const see = () => figure.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await see();
  await page.locator('article.exercise .motion.live').first().waitFor();
  await page.waitForTimeout(800);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { name: 'Good evening, Hashan' }).waitFor();
  await tab('Train');
  await see();
  await page.locator('article.exercise .motion.live').first().waitFor();
  await shot('9-offline');
  await context.close();
  errors.length = 0; // failed requests are expected without a network
}

let code = 0;
try {
  await waitForServer();
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  await phone();
  await desktop();
  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  await offline();
  for (const file of ['/3d/data/clips/barbell-bench-press-male.bin', '/3d/posters/barbell-bench-press.webp', '/work-days.ics', '/ramadan.ics']) {
    expect((await fetch(`${BASE}${file}`)).headers.get('content-type')?.includes('html') === false, `${file} not served`);
  }
  console.log('smoke test passed');
} catch (e) {
  await shot('failure').catch(() => {});
  console.error(`FAIL: ${e.stack ?? e}`);
  code = 1;
} finally {
  await browser?.close();
  stop();
}
process.exit(code);
