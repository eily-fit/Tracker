/* The rest clock between sets, and the sound at its end. */
import { S } from '../state.js';
import { $, toast } from '../ui.js';
import { fmtTime } from './model.js';

export let rest = null;          // { total, left } while counting
let timer = null, audio = null, onEnd = () => {};
export const whenRestEnds = fn => { onEnd = fn; };
/* the screen shows the rest clock only while a rest runs: told when it starts and when it stops */
let onChange = () => {};
export const whenRestChanges = fn => { onChange = fn; };

export const restFor = ex => (S.restEx && S.restEx[ex]) || S.restDef;

/* iPhone plays sound only after a tap; call this on a tap before the clock may need to ring */
let voiceReady = false;
export function wakeSound() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume && audio.resume(); } catch (_) {}
  /* iPhone speaks later (when the rest ends) only if speech was started once from a tap: a silent word now opens it */
  if (!voiceReady && S.sound === 'voice' && window.speechSynthesis) {
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'he-IL'; speechSynthesis.speak(u); voiceReady = true; } catch (_) {}
  }
  keepAwake();
}

/* the screen stays on during a workout, so the clock keeps counting and the sound is heard */
let lock = null;
async function keepAwake() {
  try { if (!lock && navigator.wakeLock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch (_) {}
}
export function letSleep() { try { lock && lock.release(); } catch (_) {} lock = null; }

const heVoice = () => { try { return speechSynthesis.getVoices().find(v => /^he/i.test(v.lang)) || null; } catch (_) { return null; } };
function say(text) {
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text), v = heVoice();
    u.lang = 'he-IL'; if (v) u.voice = v; u.rate = 1; u.volume = 1;
    speechSynthesis.speak(u);
  } catch (_) {}
}

function tone(freq, start, len, gain = .25) {
  try {
    wakeSound();
    const o = audio.createOscillator(), v = audio.createGain(), t = audio.currentTime + start;
    o.frequency.value = freq; o.type = 'sine';
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(gain, t + .02); v.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(v).connect(audio.destination); o.start(t); o.stop(t + len + .05);
  } catch (_) {}
}

export function playEndSound() {
  const k = S.sound || 'chime';
  if (k === 'none') return;
  if (k === 'chime') { tone(880, 0, .6); tone(1175, .18, .6); tone(1568, .36, .9); }
  if (k === 'beeps') { tone(1000, 0, .18, .4); tone(1000, .3, .18, .4); tone(1400, .6, .35, .45); }
  if (k === 'voice') {
    tone(1000, 0, .15, .3);
    setTimeout(() => say(S.phrase || 'סט חדש!'), 350);
  }
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (_) {}
}

const paint = () => {
  const t = fmtTime(Math.max(rest ? rest.left : 0, 0));
  const a = $('#restSmall'), b = $('#restBig');
  if (a) a.textContent = t;
  if (b) b.textContent = t;
};

export function startRest(seconds) {
  clearInterval(timer);
  wakeSound();
  rest = { total: seconds, left: seconds, end: Date.now() + seconds * 1000 };
  onChange();
  paint();
  timer = setInterval(() => {
    rest.left = Math.ceil((rest.end - Date.now()) / 1000);
    paint();
    if (rest.left <= 0) {
      stopRest();
      playEndSound();
      toast(S.sound === 'voice' && S.phrase ? S.phrase : 'נגמרה המנוחה, יאללה עוד סט');
      onEnd();
    }
  }, 1000);
}

export function stopRest() { clearInterval(timer); rest = null; onChange(); }

export function adjustRest(sec) {
  if (!rest) return;
  rest.left = Math.max(0, rest.left + sec);
  rest.end = Date.now() + rest.left * 1000;
  rest.total = Math.max(15, rest.total + sec);
  paint();
}

/* back to the app after the screen was off: catch up at once, and ask for the screen to stay on again */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (rest) { rest.left = Math.ceil((rest.end - Date.now()) / 1000); paint(); }
  if (rest || lock === null && S.active) keepAwake();
});
