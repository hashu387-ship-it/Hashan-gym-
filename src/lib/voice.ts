/** Spoken coaching with the phone's built-in voices (Web Speech API). Silent where unsupported. */
import type { Lang } from '../i18n/strings';

function voices(): SpeechSynthesisVoice[] {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis.getVoices() : [];
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function hasTamilVoice(): boolean {
  return voices().some((v) => v.lang.toLowerCase().startsWith('ta'));
}

/** Speaks the Tamil text with a Tamil voice when asked and available, otherwise the English text. */
export function speak(text: { en: string; ta: string }, lang: Lang): void {
  if (!canSpeak()) return;
  const all = voices();
  const tamil = lang === 'ta' ? all.find((v) => v.lang.toLowerCase().startsWith('ta')) : undefined;
  const u = new SpeechSynthesisUtterance(tamil ? text.ta : text.en);
  if (tamil) {
    u.voice = tamil;
    u.lang = tamil.lang;
  } else {
    const en = all.find((v) => v.lang.toLowerCase().startsWith('en') && v.localService) ?? all.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (en) u.voice = en;
    u.lang = en?.lang ?? 'en-US';
  }
  u.rate = 1;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
