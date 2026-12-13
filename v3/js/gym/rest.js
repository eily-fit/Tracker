/* The rest clock between sets, and the sound at its end. */
import { S } from '../state.js';
import { $, toast } from '../ui.js';
import { fmtTime } from './model.js';

export let rest = null;          // { total, left } while counting
let timer = null, audio = null, onEnd = () => {};
export const whenRestEnds = fn => { onEnd = fn; };

export const restFor = ex => (S.restEx && S.restEx[ex]) || S.restDef;

/* iPhone plays sound only after a tap; call this on a tap before the clock may need to ring */
export function wakeSound() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume && audio.resume(); } catch (_) {}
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
    setTimeout(() => { try { const u = new SpeechSynthesisUtterance(S.phrase || 'סט חדש!'); u.lang = 'he-IL'; speechSynthesis.speak(u); } catch (_) {} }, 250);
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
  rest = { total: seconds, left: seconds };
  paint();
  timer = setInterval(() => {
    rest.left--;
    paint();
    if (rest.left <= 0) {
      stopRest();
      playEndSound();
      toast(S.sound === 'voice' && S.phrase ? S.phrase : 'נגמרה המנוחה, יאללה עוד סט');
      onEnd();
    }
  }, 1000);
}

export function stopRest() { clearInterval(timer); rest = null; }

export function adjustRest(sec) {
  if (!rest) return;
  rest.left = Math.max(0, rest.left + sec);
  rest.total = Math.max(15, rest.total + sec);
  paint();
}
