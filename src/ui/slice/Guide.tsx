/**
 * Vesper, the guide: a small hooded spirit of light who gives each step's instruction. A new line is "spoken"
 * as a wordless babble (see guideVoice.ts) while the words appear, letter by letter. The voice can be silenced
 * (remembered between visits); with reduced motion the words appear at once and the spirit keeps still.
 */
import { useEffect, useRef, useState } from 'react';
import type { GuideVoice } from '../../audio/guideVoice';
import type { Mood } from '../../audio/slice/music';
import { UI_STRINGS as T } from './strings';

const MUTE_KEY = 'spellbound.vesper.muted';
export const loadGuideMuted = () => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
};
export const saveGuideMuted = (on: boolean) => {
  try {
    localStorage.setItem(MUTE_KEY, on ? '1' : '0');
  } catch {
    /* private browsing: not remembered */
  }
};

export function Guide({
  text,
  mood,
  voice,
  muted,
  onToggleMute,
  quiet = false,
  glow = 0,
  reduced,
}: {
  text: string;
  mood: Mood | 'none';
  voice: GuideVoice | null;
  muted: boolean;
  onToggleMute: () => void;
  /** Show the line without speaking it (while the user is recording or tapping). */
  quiet?: boolean;
  /** 0–1: the spirit brightens with the spell (the cast). */
  glow?: number;
  reduced: boolean;
}) {
  const [shown, setShown] = useState(text.length);
  const [speaking, setSpeaking] = useState(false);
  const said = useRef('');
  useEffect(() => {
    if (text === said.current) return;
    said.current = text;
    if (!text) return setShown(0);
    const len = !muted && !quiet && voice ? voice.say(text, mood) : 0;
    if (reduced) {
      setShown(text.length);
      return;
    }
    // the words appear as they are said (or briskly, when the voice is silenced)
    const dur = Math.max(0.35, len || text.length * 0.012) * 1000;
    const t0 = performance.now();
    setSpeaking(true);
    let id = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur);
      setShown(Math.ceil(p * text.length));
      if (p < 1) id = requestAnimationFrame(tick);
      else setSpeaking(false);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [text, mood, voice, muted, quiet, reduced]);
  // silencing mid-line stops the voice at once
  useEffect(() => {
    if (muted) voice?.hush();
  }, [muted, voice]);

  return (
    <div className={`sl-guide sl-guide-${mood}${speaking ? ' speaking' : ''}${reduced ? ' still' : ''}`} style={{ ['--glow' as string]: String(Math.max(0, Math.min(1, glow))) }}>
      <div className="sl-guide-spirit" aria-hidden="true">
        <svg viewBox="0 0 60 76">
          <defs>
            <radialGradient id="sl-guide-aura">
              <stop offset="0" stopColor="var(--guide)" stopOpacity="0.55" />
              <stop offset="1" stopColor="var(--guide)" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="sl-guide-robe" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--guide)" stopOpacity="0.95" />
              <stop offset="0.7" stopColor="var(--guide)" stopOpacity="0.45" />
              <stop offset="1" stopColor="var(--guide)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle className="aura" cx="30" cy="34" r="30" fill="url(#sl-guide-aura)" />
          {/* the hooded robe, fading into mist at the hem */}
          <path className="robe" d="M30 5 C17 5 11 18 11 32 C11 44 14 53 11 66 C17 61 21 69 27 63 C31 69 35 62 39 67 C43 61 46 66 49 64 C46 53 49 44 49 32 C49 18 43 5 30 5 Z" fill="url(#sl-guide-robe)" />
          {/* the hollow of the hood */}
          <ellipse className="hollow" cx="30" cy="30" rx="11.5" ry="12.5" />
          <g className="eyes">
            <ellipse cx="25.5" cy="30" rx="2.1" ry="2.6" />
            <ellipse cx="34.5" cy="30" rx="2.1" ry="2.6" />
          </g>
          <circle className="mote m1" cx="8" cy="20" r="1.2" />
          <circle className="mote m2" cx="53" cy="44" r="1" />
        </svg>
      </div>
      <div className="sl-guide-say">
        <span className="sl-guide-name">{T.guide.name}</span>
        <p className="sl-instruction" aria-hidden="true">
          {text.slice(0, shown)}
          <span className="sl-guide-rest">{text.slice(shown)}</span>
        </p>
        <p className="sl-sr" aria-live="polite">
          {text}
        </p>
      </div>
      {voice && <button className={`sl-guide-mute${muted ? ' off' : ''}`} onClick={(ev) => (ev.currentTarget.blur(), onToggleMute())} aria-pressed={muted} aria-label={muted ? T.guide.unmute : T.guide.mute} title={`${muted ? T.guide.unmute : T.guide.mute} (${T.keycaps.v})`}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          {muted ? <path className="x" d="M16 9l5 6M21 9l-5 6" /> : <path className="w" d="M16 8.5c1.6 1.8 1.6 5.2 0 7M18.5 6c3 3.2 3 8.8 0 12" />}
        </svg>
      </button>}
    </div>
  );
}
