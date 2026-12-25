/** Short beeps for the timers. Phones without vibration still give a signal. */
let audio: AudioContext | null = null;

/** Must run inside a tap once, or iPhone keeps the sound off. */
export function wakeSound(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;
  }
}

export function beep(kind: 'tick' | 'go' | 'done'): void {
  navigator.vibrate?.(kind === 'tick' ? 40 : [160, 80, 160]);
  if (!audio || audio.state !== 'running') return;
  const notes = kind === 'tick' ? [660] : kind === 'go' ? [880] : [660, 990];
  notes.forEach((hz, i) => {
    const at = audio!.currentTime + i * 0.14;
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.18, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    osc.connect(gain).connect(audio!.destination);
    osc.start(at);
    osc.stop(at + 0.16);
  });
}

/** Keeps the screen on during the workout. Returns a function that lets it sleep again. */
export function stayAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let over = false;
  const ask = async () => {
    if (over || document.hidden || !('wakeLock' in navigator)) return;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (over) void lock.release();
    } catch {
      // Low power mode can refuse. The workout still works.
    }
  };
  void ask();
  document.addEventListener('visibilitychange', ask);
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release().catch(() => undefined);
  };
}
