/** The voice coach switch, the same one in Train, in the live workout and in Settings. */
import { showToast } from './components/ui';
import { saveSettings } from './db/queries';
import { both } from './lib/lines';
import { canSpeak, hasTamilVoice, speak } from './lib/voice';
import { SESSIONS } from './plan/program';
import type { SessionId } from './plan/types';
import { useApp, useT } from './state';

export function useVoice(sessionId?: SessionId): { on: boolean; toggle: () => void; intro: () => void } {
  const { settings } = useApp();
  const t = useT();
  const session = sessionId && SESSIONS[sessionId];
  const intro = () => {
    if (canSpeak() && session) speak({ en: both('voice.start', { session: session.title, n: session.items.length }).en, ta: both('voice.start', { session: both(session.title).ta, n: session.items.length }).ta }, settings.lang);
  };
  return {
    on: settings.voiceCoach,
    // Speaking straight from the tap also unlocks speech on iPhone.
    intro: () => settings.voiceCoach && intro(),
    toggle: () => {
      const on = !settings.voiceCoach;
      void saveSettings({ voiceCoach: on });
      if (!on) return canSpeak() ? window.speechSynthesis.cancel() : undefined;
      if (!canSpeak()) return showToast(t('This phone cannot speak from a web page.'));
      if (settings.lang === 'ta' && window.speechSynthesis.getVoices().length > 0 && !hasTamilVoice()) showToast(t('voice.noTamil'));
      intro();
    },
  };
}
