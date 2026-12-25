# Hashan Fit

![Hashan Fit screens: welcome, home, statistics, workout, dark mode](docs/design-preview.jpg)

A phone web app for Hashan's fat-loss plan: 96 kg to 80 kg from Sunday 27 December 2026. Install it to the iPhone home screen and it works offline.

- **Today**: calorie, protein, steps and water targets; meals with a one-tap usual breakfast and a Sri Lankan / Indian delivery guide; Lipo 6 window; Friday weigh-in; two-week check.
- **Workout**: the Body Masters program for each day and phase, with a **How to** demo (looping start/end photos, steps, mistakes) for every exercise, set logging, rest timer and swaps.
- **Progress**: weight against the plan line, weekly averages, strength trend.
- **Plan**: the full written plan, settings, backup, calendar reminders and Fitbit Air sync.
- **Weight-loss hub** (96 to 80 kg from 27 Dec 2026 at 1,650 kcal): energy balance against a daily burn goal, a predicted goal date from your weigh-ins, a daily coach card and day score, streaks, badges, a week in review, body check-in photos with a before and after slider, a voice coach for the gym, bigger text, and Tamil.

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

3D exercise models come from [talktofit-3d-exercises](https://github.com/cihataykas/talktofit-3d-exercises) by Mustafa Cihat Aykaş (MIT); its gym machines come from [gym3d](https://github.com/devteamdrew/gym3d) by devteamdrew (MIT). To refresh them: `node scripts/import-3d.mjs /path/to/talktofit-3d-exercises`. Exercise photos come from [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) (public domain, Unlicense). This is general fitness guidance, not medical advice.
