# Hashan Fit

![Hashan Fit: Today, Train, the live workout, Body and Vitals](docs/design-preview.jpg)

A phone web app for Hashan's fat-loss plan: 96 kg to 80 kg from Sunday 27 December 2026. Install it to the iPhone home screen and it works offline.

- **Today**: a living 3D figure that shows calories, water, steps, pulse and warm muscles, then the whole day minute by minute with what to do and a button to do it. Energy balance, coach, goal date and streaks below.
- **Train**: the session of the day from the first warm-up step to the last stretch. Every exercise has its own 3D figure with tempo, breathing, camera angles, muscle heat and common mistakes, and its sets, weight, plates, rest and warm-up sets. The live workout counts reps, runs the rest timer and speaks.
- **Body**: muscle recovery, a body time machine from 96 to 80 kg, weigh-ins, check-in photos, strength, weekly averages and badges.
- **Fuel**: water, meals with a one-tap usual breakfast, and a Sri Lankan / Indian delivery guide.
- **Vitals**: 18 measurements from Fitbit through Google Health, each with its source, status and last check. Missing data is never shown as zero. Also routes (only their shape), irregular rhythm alerts, ECG results, food, water and mindfulness from Google Health, and the battery of the band. Ten read-only permissions; the app shows which ones are missing.
- **Settings**: Tamil, bigger text, voice coach, Fitbit, backup, calendar reminders, targets, and the full written plan.

Plan document: [`docs/health-plan.md`](docs/health-plan.md) (Tamil: [`docs/health-plan.ta.md`](docs/health-plan.ta.md)). Fitbit setup: [`docs/google-health-setup.md`](docs/google-health-setup.md). Design: [`docs/superpowers/specs/2026-11-07-hashan-fitness-design.md`](docs/superpowers/specs/2026-11-07-hashan-fitness-design.md).

## Develop

```bash
npm install
npm run dev        # local app (Fitbit sync needs the Vercel functions)
npm test           # unit tests
npm run build      # calendar files + tests + type check + production build
npm run e2e        # phone-size smoke test against the build (uses the installed Playwright)
```

Data is stored on the phone (IndexedDB). The only server code is in `api/`: five Vercel functions for Google sign-in. They need these environment variables in Vercel: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENC_KEY`, `ALLOWED_EMAIL`, `APP_ORIGIN`. Without them the app works and Fitbit sync says it is not set up.

3D exercise models come from [talktofit-3d-exercises](https://github.com/cihataykas/talktofit-3d-exercises) by Mustafa Cihat Aykaş (MIT); its gym machines come from [gym3d](https://github.com/devteamdrew/gym3d) by devteamdrew (MIT). To refresh them: `node scripts/import-3d.mjs /path/to/talktofit-3d-exercises`. To bake the body again and take new still pictures: `npx tsx scripts/bake-body.ts` and `node scripts/posters.mjs`. The typeface is Archivo (SIL Open Font License). This is general fitness guidance, not medical advice.
