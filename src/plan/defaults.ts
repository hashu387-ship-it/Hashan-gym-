import { DEFAULT_BREAKFAST } from './foods';
import type { Settings } from './types';

export const PLAN_VERSION = 2;

/** The current plan: 96 kg to 80 kg from Sunday 27 December 2026 at 1,650 kcal. */
export const PLAN_FIELDS = {
  startDate: '2026-12-27',
  startWeightKg: 96,
  goalWeightKg: 80,
  kcalTarget: 1650,
  proteinTarget: 160,
  stepsBonus: 0,
  lipoEndDate: '2027-02-07',
  planVersion: PLAN_VERSION,
} as const;

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  ...PLAN_FIELDS,
  heightCm: 165,
  age: 32,
  lipoEnabled: true,
  ramadanStart: '2027-02-08',
  ramadanEnd: '2027-03-09',
  defaultBreakfast: DEFAULT_BREAKFAST,
  swaps: {},
  foodOverrides: {},
  lang: 'en',
  largeText: false,
  voiceCoach: false,
  seenBadges: [],
};
