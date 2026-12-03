import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import { useEffect, useReducer, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import * as Tone from 'tone';
import { SliceEngine } from '../audio/slice/engine';
import { guideAndSound } from '../audio/slice/guide';
import { combineCharge } from '../audio/slice/cast';
import { captureProgress } from '../audio/slice/create';
import { BAR, KEYS, KEY_LETTERS, MOODS, S16, chordAt, ctxOf, endStep, onBeat, sectionAt, type Ending, type Mood, type SpellName } from '../audio/slice/music';
import { mod } from '../audio/signature/score';
import { GuideVoice } from '../audio/guideVoice';
import { songFileName } from '../audio/wav';
import { Guide, loadGuideMuted, saveGuideMuted } from './slice/Guide';
import { LivingPage } from './slice/LivingPage';
import { sigilOf } from './slice/sigil';
import { capsKeyupIsSamePress, needsSecondPress } from './slice/keys';
import { BookEmblem } from './slice/BookCover';
import { UI_STRINGS as T, fill } from './slice/strings';
import './ritual/ritual.css';
import './slice.css';

/**
 * Spellbound: the progressive creation journey, Create → Build → Cast → Replay (the app's default route; `?slice` too).
 * Keys A–K play · Create: the first note starts a two-turn capture of your own melody, which then plays round;
 * Enter keeps it, Backspace tries again ("Play me one" is the fallback) · Build: a pulse invites your beat ·
 * Space: tap · Enter: keep · Esc: skip (a ready groove joins) · Backspace: try again ·
 * Cast: tap the constellation's stars in order (Space or ↑ also catch the lit star).
 * Replay: Enter hears the song again; N creates again from a clean start.
 * All user-visible wording lives in `./slice/strings` (UI_STRINGS).
 */
type Phase = 'closed' | 'loading' | 'choose' | 'open' | 'afterglow' | 'error';
/** Seconds for a held ↑ to draw it all the way up. */
const KEY_CAST_SEC = 3;
/** Build is followed by the optional Enchant step, then the Cast stage. */
type BuildStep = 'groove' | 'guitar' | 'enchant' | 'cast';
const SPELLS: SpellName[] = ['veil', 'echo', 'shimmer'];
/** Stars to join in the cast ritual. */
const CAST_STARS = 5;
/** Each grimoire's constellation (percent of the instrument): a crescent, a broken cross, a crown. */
const CONSTELLATIONS: Record<Mood, [number, number][]> = {
  moonlit: [[27, 44], [37, 28], [54, 23], [69, 32], [74, 52]],
  haunted: [[30, 29], [47, 44], [33, 66], [64, 63], [72, 36]],
  radiant: [[50, 21], [70, 40], [62, 69], [38, 69], [30, 40]],
};
/** An SVG four-point star centred on (x, y). */
const starPath = (x: number, y: number, r: number) => {
  const k = r * 0.28;
  return `M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`;
};
const starPos = (mood: Mood, idx: number) => {
  const p = CONSTELLATIONS[mood][Math.min(idx, CAST_STARS - 1)];
  return { left: p[0], top: p[1] };
};
type Revisit = 'melody' | 'groove' | 'guitar';
/**
 * The cast's timing, like a rhythm game: each star lights half a beat after a beat and its ring closes over a beat
 * and a half (6 steps), so the close always lands exactly on a beat.
 * Within a sixteenth of the close is Perfect, within ~two and a half is Great, later or earlier still counts as
 * Good; a star not caught two beats after it lights is missed and lights again on the next beat.
 */
type Grade = 'perfect' | 'great' | 'good' | 'miss';
const RING_STEPS = 6;
/** Steps after the next beat that a star lights, so its ring (RING_STEPS long) closes on a beat. */
const RING_LEAD = 8 - RING_STEPS;
const MISS_AFTER = 12;
const gradeOf = (d: number): Exclude<Grade, 'miss'> => (Math.abs(d) <= 1 ? 'perfect' : Math.abs(d) <= 2.5 ? 'great' : 'good');
const GRADE_SCORE: Record<Exclude<Grade, 'miss'>, number> = { perfect: 1, great: 0.7, good: 0.4 };
/** "3 Perfect · 1 Great": the cast's timing calls, best first, leaving out any with none. */
const gradeWords = (g: { perfect: number; great: number; good: number }) =>
  (['perfect', 'great', 'good'] as const)
    .filter((k) => g[k] > 0)
    .map((k) => `${g[k]} ${T.replay.gradeNames[k]}`)
    .join(' · ') || T.replay.gradeNone;
/** Seconds to write a spell's name in, letter by letter: slow enough to watch, longer for longer names. */
const writeSec = (name: string) => Math.max(2.8, Math.min(7, 1.6 + 0.32 * name.length));
const CHAPTERS = T.chapters;
const ENDING_WORDS: Record<Ending, { label: string; hint: string }> = {
  resolve: { label: T.cast.resolve, hint: T.cast.resolveHint },
  float: { label: T.cast.float, hint: T.cast.floatHint },
};

const beatsLeft = (at: number, now: number) => Math.max(1, Math.ceil((at - now) / 4 - 0.05));
const beatsWord = (n: number) => `${n} ${n === 1 ? T.units.beat : T.units.beats}`;
const blur = (ev: { currentTarget: HTMLElement }) => ev.currentTarget.blur();
/** How long the chosen book takes to open before Create appears (milliseconds; a UI animation, not music timing). */
const BOOK_OPEN_MS = 1500;
/** How long the first load may take before it gives up and offers a retry (milliseconds). */
const LOAD_TIMEOUT_MS = 90000;
/** After a stopped song, how long its reverb is left to fade before an inscription starts it again (milliseconds). */
const TAIL_CLEAR_MS = 2500;
const focusedButton = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('button');
const prefersReduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Hand a file to the browser's downloads. */
const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
};

export function Slice() {
  const engine = useRef<SliceEngine>();
  const [phase, setPhaseState] = useState<Phase>('closed');
  const phaseRef = useRef<Phase>('closed');
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const [err, setErr] = useState('');
  const [, refresh] = useReducer((x: number) => x + 1, 0);
  /** Build is a short sequence shown one group at a time: Groove, then Guitar, then the Cast stage. */
  const [buildStep, setBuildStep] = useState<BuildStep>('groove');
  /** A finished layer reopened from its indicator (music keeps playing); null when on the stage the user left. */
  const [revisiting, setRevisiting] = useState<Revisit | null>(null);
  const [now, setNow] = useState(-1);
  const [, setPlayed] = useState(0);
  const [held, setHeld] = useState<Set<number>>(new Set());
  const heldRef = useRef(held);
  /** Keys held now whose note was eased to fit the chord (shown on the key). */
  const [eased, setEased] = useState<Set<number>>(new Set());
  const [reduced] = useState(prefersReduced);
  /** The grimoire being opened (its cover swinging open), before Create appears. */
  const [opening, setOpening] = useState<Mood | null>(null);
  const openingRef = useRef<Mood | null>(null);
  /** Vesper's wordless voice, and whether the user has silenced it (remembered between visits). */
  const guideVoice = useRef(new GuideVoice());
  const [guideMuted, setGuideMuted] = useState(loadGuideMuted);
  const toggleGuideMuted = () =>
    setGuideMuted((m) => {
      saveGuideMuted(!m);
      return !m;
    });
  /**
   * Inscribing the spell (saving the song): 'naming' while the user signs it, then 'writing' while the song plays
   * through and is written into the file (`instant` when a full listen was already recorded: a short flourish).
   */
  const [inscribe, setInscribeState] = useState<null | { step: 'naming' } | { step: 'writing'; name: string; instant: boolean }>(null);
  const inscribeRef = useRef(inscribe);
  const setInscribe = (v: typeof inscribe) => {
    inscribeRef.current = v;
    setInscribeState(v);
  };
  const [nameDraft, setNameDraft] = useState('');
  /** The name the user gave their spell ('' if left unnamed); null until it is inscribed. */
  const [spellName, setSpellName] = useState<string | null>(null);
  /** Progress of an instant inscription (0–1). */
  const [inkT, setInkT] = useState(0);
  /**
   * Casting inputs, kept apart: `drag` is the pointer's charge, `held` is what ↑ has accumulated (never lowered
   * by releasing). The engine gets combineCharge(drag, held), so switching inputs never makes the charge jump.
   */
  const keyCast = useRef({ up: false, drag: 0, held: 0, dirty: false });
  /** True only while the Cast stage is showing (or the rise is under way): casting is impossible before. */
  const castOpenRef = useRef(false);
  /** The cast ritual's lit star (its place in the sequence and the step it lights on), and how many are caught. */
  const [star, setStarState] = useState<{ idx: number; spawn: number } | null>(null);
  const starRef = useRef(star);
  const setStar = (s: { idx: number; spawn: number } | null) => {
    starRef.current = s;
    setStarState(s);
  };
  const [caught, setCaught] = useState(0);
  const caughtRef = useRef(0);
  const [bursts, setBursts] = useState<{ id: number; idx: number; grade: Grade | 'begin' }[]>([]);
  /** When the lit star's ring started closing, in seconds from its first render (so the ring animates smoothly). */
  const ringFor = useRef<{ spawn: number; delay: number } | null>(null);
  /** The timing call over each star caught (or missed), shown briefly where it happened. */
  const [judges, setJudges] = useState<{ id: number; idx: number; grade: Grade }[]>([]);
  /** Each timed catch's score (perfect 1, great 0.7, good 0.4): their average is how brightly the spell shines. */
  const gradesRef = useRef<number[]>([]);
  const [shine, setShine] = useState(1);
  const judge = (idx: number, grade: Grade) => setJudges((j) => [...j.slice(-4), { id: performance.now() + Math.random(), idx, grade }]);
  /** Drawing the constellation: the pointer is down, and where it is (percent of the instrument). */
  const [pen, setPen] = useState<{ x: number; y: number } | null>(null);
  const drawingRef = useRef(false);
  /** A short confirmation after something is kept ("Melody saved"). */
  const [saved, setSaved] = useState('');
  const savedTimer = useRef(0);
  const confirm = (text: string) => {
    setSaved(text);
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSaved(''), 2200);
  };
  const setHeldKeys = (f: (s: Set<number>) => void) => {
    const s = new Set(heldRef.current);
    f(s);
    heldRef.current = s;
    setHeld(s);
  };

  const open = async () => {
    if (phaseRef.current !== 'closed' && phaseRef.current !== 'error') return;
    setPhase('loading');
    let made: SliceEngine | null = null;
    try {
      // larger audio buffers: a few ms more latency, far fewer dropouts (same choice as the other experiences)
      if (Tone.getContext().latencyHint !== 'playback') Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));
      await Tone.start();
      guideVoice.current.init();
      const e = (made = new SliceEngine());
      // a download that stalls ends in the retry message instead of loading forever
      await Promise.race([e.load(), new Promise<never>((_, no) => window.setTimeout(() => no(new Error('The sounds took too long to load.')), LOAD_TIMEOUT_MS))]);
      engine.current = e;
      // `?slice&probe`: expose the engine to the automated smoke test (read-only use)
      if (new URLSearchParams(location.search).has('probe')) (window as unknown as { __slice?: SliceEngine }).__slice = e;
      e.subscribe(refresh);
      // the song has come home: Replay opens and plays the finished piece from the top once, by itself
      // the song has come home: Replay opens on what the user made (they just heard it, so it waits for Play)
      e.onEnd = () => setPhase('afterglow');
      // audio is unlocked: now the grimoires can whisper
      setPhase('choose');
    } catch (x) {
      // a failed or stalled load leaves nothing running: the next try starts clean
      try {
        made?.dispose();
      } catch {
        /* already half-built: nothing more to release */
      }
      if (engine.current === made) engine.current = undefined;
      setErr(String(x));
      setPhase('error');
    }
  };

  /** A grimoire whispers while it is hovered or focused (its foundation alone, quietly). */
  const whisper = (m: Mood | null) => {
    const x = engine.current;
    if (!x || phaseRef.current !== 'choose' || openingRef.current) return;
    if (m) x.preview(m);
    else x.stopPreview();
  };
  /** The grimoire that calls to the user: the piece is built on it, and Create begins. */
  const choose = (m: Mood) => {
    const x = engine.current;
    if (!x || phaseRef.current !== 'choose' || openingRef.current) return;
    x.stopPreview();
    x.mood = m;
    // the music begins at once; the book swings open, its first page glows, and Create appears on it
    x.begin();
    openingRef.current = m;
    setOpening(m);
    confirm(fill(T.grimoire.chosen, { name: T.grimoire.books[m].name }));
    window.setTimeout(() => {
      openingRef.current = null;
      setOpening(null);
      setPhase('open');
    }, reduced ? 250 : BOOK_OPEN_MS);
  };

  const noteOn = (i: number) => {
    // the keys play in Create, over the climax, and along with the Replay (only Create records)
    if (phaseRef.current !== 'open' && phaseRef.current !== 'afterglow') return;
    const x = engine.current;
    x?.noteOn(i);
    // a key that clashes with the chord on a beat is eased a half step down: show it on the key, never silently
    if (x && x.mode !== 'stopped') {
      const h = x.heardStep();
      const sounded = guideAndSound(i, chordAt(Math.max(0, Math.floor(h)), ctxOf(x.plan)), onBeat(h)).sounded;
      if (sounded !== KEYS[i]) setEased((s) => new Set(s).add(i));
    }
    setHeldKeys((s) => s.add(i));
    setPlayed((n) => n + 1);
  };
  const noteOff = (i: number) => {
    engine.current?.noteOff(i);
    setHeldKeys((s) => s.delete(i));
    setEased((s) => {
      if (!s.has(i)) return s;
      const n = new Set(s);
      n.delete(i);
      return n;
    });
  };
  const releaseAll = () => {
    engine.current?.releaseAll();
    setHeldKeys((s) => s.clear());
    setEased(new Set());
    keyCast.current.up = false;
  };
  /** Which group of controls is showing (a revisited layer, or the stage the user is on). */
  const viewRef = useRef<'create' | 'melody' | 'groove' | 'guitar' | 'enchant' | 'cast'>('create');
  /** Space taps only while the Groove group is showing (it opens the beat-making, then records taps). */
  const tap = () => {
    const x = engine.current;
    if (phaseRef.current !== 'open' || !x || x.creating) return;
    if (x.plan.beatMode || viewRef.current === 'groove') x.tap();
  };

  const e = engine.current;
  const live = phase === 'open' && e?.mode === 'live';
  const motif = e?.plan.motif ?? null;
  const R = e?.plan.riseBar ?? null;
  const Rel = e?.plan.releaseBar ?? null;
  const rising = R !== null;
  const creating = !!e?.creating;
  const canLayer = live && !!motif && !rising && !creating;
  const beat = e?.plan.beat ?? null;
  const beatTake = e?.beatTake ?? null;
  const guitarOn = !!e?.guitarPartOn();
  const charge = e?.plan.charge ?? 0;
  const grooveUsing = e?.grooveUsing ?? null;
  const hasGroove = !!e?.plan.groove || !!beat;
  const castShown = rising || buildStep === 'cast';
  const view: 'create' | 'melody' | 'groove' | 'guitar' | 'enchant' | 'cast' = creating ? 'create' : revisiting ?? (castShown ? 'cast' : buildStep);
  viewRef.current = view;
  castOpenRef.current = !creating && !!motif && (rising || view === 'cast');

  /**
   * Build begins with a reward: the moment the melody is kept, the full groove (kick, backbeat, hats, bass following
   * the chords, pad) joins at the next bar line under it. The user then makes it theirs by tapping (Space): their
   * taps become the kick and the bass rhythm. Started once per Create.
   */
  const grooveStarted = useRef(false);
  useEffect(() => {
    if (grooveStarted.current || phase !== 'open' || !e || e.mode !== 'live' || e.creating || !e.plan.motif || e.plan.riseBar !== null) return;
    grooveStarted.current = true;
    // Build opens on a clear stage: the melody and a soft click to keep time, no other drums. The user's taps are
    // the only rhythm heard; when their turn ends the full band joins on it. "Use a ready rhythm" starts the groove.
    if (!e.plan.groove && !e.plan.beat && !e.plan.beatMode) e.makeBeat();
  });
  // a fresh Create (first run, Retry or Create again) starts the Build sequence over
  useEffect(() => {
    if (creating) {
      grooveStarted.current = false;
      setBuildStep('groove');
      setRevisiting(null);
    }
  }, [creating]);
  /** When the melody capture closes, say so: it is the user's, and it is playing round. */
  const captured = e?.captureState ?? 'listening';
  const lastCaptured = useRef(captured);
  useEffect(() => {
    if (lastCaptured.current === 'recording' && captured === 'looping') confirm(T.saved.captured);
    lastCaptured.current = captured;
  }, [captured]);
  // the cast ritual: a fresh piece starts with no stars caught; the Cast stage lights the first star at once; a star
  // left too long (a bar and a half) fades and the next one lights elsewhere on the next beat; once released, none
  useEffect(() => {
    if (creating) {
      caughtRef.current = 0;
      setCaught(0);
      setStar(null);
      setBursts([]);
      setJudges([]);
      gradesRef.current = [];
      setShine(1);
    }
  }, [creating]);
  useEffect(() => {
    const x = engine.current;
    if (!x || phase !== 'open' || view !== 'cast' || !motif) return;
    if (Rel !== null) {
      if (starRef.current) setStar(null);
      return;
    }
    const st = starRef.current;
    if (!st && caughtRef.current < CAST_STARS) setStar({ idx: caughtRef.current, spawn: -1 });
    // a star not caught in time is missed: it lights again on the next beat, in the same place
    else if (st && st.spawn >= 0 && now > st.spawn + MISS_AFTER) {
      judge(st.idx, 'miss');
      setStar({ idx: st.idx, spawn: x.nextBeat() + RING_LEAD });
    }
  });
  // the same safety net for Replay and its inscription: a replay whose end was missed (the page was hidden) is ended
  // as soon as the page shows again; the file itself is finished on the audio clock meanwhile
  useEffect(() => {
    const x = engine.current;
    if (x && phase === 'afterglow' && x.mode === 'journey') x.endIfOver(now);
  });
  // safety net: if the song's end was somehow missed, open Replay a bar after the end should have come
  useEffect(() => {
    const x = engine.current;
    if (!x || phase !== 'open' || Rel === null || x.mode !== 'live') return;
    if (now > endStep(Rel) + BAR) {
      x.stop();
      setPhase('afterglow');
    }
  });

  const toggleGuitar = () => {
    const x = engine.current;
    if (!x || !canLayer || (viewRef.current !== 'guitar')) return;
    x.setGuitarPart(!x.guitarPartOn());
  };
  /**
   * Back one step: Create → the grimoires, Build → Create (the melody kept, the rhythm set aside), Enchant → Build,
   * Cast → Enchant (only before the first star is caught). Once the cast has begun the song is committed.
   */
  const backTo: string | null = (() => {
    const x = engine.current;
    if (!x || phase !== 'open' || rising) return null;
    if (x.creating) return x.take ? null : T.chapters[0];
    if (x.beatTake) return null;
    if (buildStep === 'cast') return T.chapters[3];
    if (buildStep === 'enchant') return T.chapters[2];
    return T.chapters[1];
  })();
  const goBack = () => {
    const x = engine.current;
    if (!x || phaseRef.current !== 'open' || !backTo || x.plan.riseBar !== null) return;
    setRevisiting(null);
    if (x.creating) return createAgain();
    if (buildStep === 'cast') return setBuildStep('enchant');
    if (buildStep === 'enchant') return setBuildStep('groove');
    if (x.plan.beatMode) x.dropBeat();
    x.backToCreate();
  };
  /** Keep / Skip / Back on a finished group: back to the stage the user left, or on to the next group. */
  const goOn = () => {
    if (revisiting) return setRevisiting(null);
    // rhythm leads to the optional spells, then to the cast (the guitar step stays set aside)
    if (buildStep === 'groove' || buildStep === 'guitar') return setBuildStep('enchant');
    if (buildStep === 'enchant') return setBuildStep('cast');
  };
  const toggleSpell = (s: SpellName) => {
    const x = engine.current;
    if (!x || viewRef.current !== 'enchant') return;
    const on = !x.plan.spells[s];
    x.setSpell(s, on);
    if (on) confirm(fill(T.enchant.spells[s].name + ' · {on}', { on: T.enchant.on }));
  };
  /** Back out of a beat being tried: the groove that was playing simply carries on. */
  const skipRhythm = () => {
    const x = engine.current;
    if (!x?.plan.beatMode) return;
    x.dropBeat();
    if (!x.plan.beat && !x.plan.groove) x.startGroove();
    confirm(T.saved.groove);
  };
  /** Skip on the guitar group: whatever was added is removed, then on. */
  const skipGuitar = () => {
    const x = engine.current;
    if (x?.guitarPartOn()) x.setGuitarPart(false);
    goOn();
  };
  const toggleEnding = () => {
    const x = engine.current;
    if (!x) return;
    x.setEnding(x.plan.ending === 'resolve' ? 'float' : 'resolve');
  };
  /** Keep the melody (Mine, or the seed when nothing was changed), with a confirmation; the Build stage follows. */
  const keepMelody = () => {
    const x = engine.current;
    if (!x?.creating || x.mode !== 'live' || x.captureState !== 'looping') return;
    x.keepMelody();
    confirm(fill(T.saved.melody, { n: x.motifNotes().length, voice: T.voices[x.plan.mood] }));
  };
  const retryMelody = () => engine.current?.creating && engine.current.retryMelody();

  const useSeedMelody = () => engine.current?.creating && engine.current.useSeedMelody();
  /** Keep the beat being tried, with a confirmation; with no taps a ready groove joins. Then on to the cast. */
  const keepBeat = () => {
    const x = engine.current;
    if (!x?.plan.beatMode) return;
    const had = !!x.beatDraft;
    x.keepBeat();
    if (had) confirm(fill(T.saved.beat, { n: x.plan.beat?.taps.length ?? 0 }));
    else if (!x.plan.beat && !x.plan.groove) x.startGroove();
    // stay in Build: it now shows "Ready to cast" with Continue to Cast as the one next action
    if (revisiting) setRevisiting(null);
  };
  /** Cast button: pressing and holding gathers, exactly like a held ↑ (the same combined charge). */
  const holdCast = (on: boolean) => {
    const kc = keyCast.current;
    const x = engine.current;
    if (!on) {
      kc.up = false;
      return;
    }
    if (!x || !castOpenRef.current || !x.canCast || phaseRef.current !== 'open') return;
    kc.held = Math.max(kc.held, x.plan.charge);
    kc.up = true;
  };
  /**
   * The cast ritual: stars light one at a time on the circle (each on a beat, an approach ring closing on it). Catching
   * one (click, Space or ↑) gathers a quarter of the spell; the first catch begins the rise. A star not caught within
   * a bar and a half fades and another lights elsewhere: nothing is lost. The fourth catch completes the cast, and the
   * music takes its breath and releases on the bar line, as before.
   */
  const castHit = () => {
    const x = engine.current;
    const st = starRef.current;
    if (!x || phaseRef.current !== 'open' || !castOpenRef.current || !x.canCast || !st) return;
    const h = x.heardStep();
    if (st.spawn > h) return; // not lit yet
    // the first star only begins the spell (untimed); every later one is judged against its closing ring
    let g: Exclude<Grade, 'miss'> | 'begin' = 'begin';
    if (st.spawn >= 0) {
      g = gradeOf(h - (st.spawn + RING_STEPS));
      gradesRef.current.push(GRADE_SCORE[g]);
      const avg = gradesRef.current.reduce((a, b) => a + b, 0) / gradesRef.current.length;
      setShine(avg);
      x.shine = avg;
      x.castGrades = { ...x.castGrades, [g]: x.castGrades[g] + 1 };
      judge(st.idx, g);
    }
    // the catch rings out at once, a step higher with each star
    x.catchChime(st.idx, g);
    const n = caughtRef.current + 1;
    caughtRef.current = n;
    setCaught(n);
    setBursts((b) => [...b.slice(-4), { id: performance.now(), idx: st.idx, grade: g }]);
    x.setCharge(n / CAST_STARS);
    setStar(n < CAST_STARS ? { idx: n, spawn: x.nextBeat() + RING_LEAD } : null);
    // the last star: the same summary the recap will show
    if (n === CAST_STARS) confirm(fill(T.saved.cast, { grades: gradeWords(x.castGrades) }));
  };
  /** Seconds until the lit star's ring starts closing, measured once per star from the heard clock. */
  const ringDelay = (spawn: number) => {
    if (ringFor.current?.spawn !== spawn) ringFor.current = { spawn, delay: (spawn - (engine.current?.heardStep() ?? spawn)) * S16 };
    return ringFor.current.delay;
  };
  /** The pen moves while drawing: reaching the lit star joins it to the constellation. */
  const penMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * 100;
    const y = ((ev.clientY - r.top) / r.height) * 100;
    setPen({ x, y });
    const st = starRef.current;
    const x0 = engine.current;
    if (!st || !x0) return;
    const p = starPos(x0.plan.mood, st.idx);
    if (Math.hypot(p.left - x, p.top - y) < 7) castHit();
  };
  /** Replay: the finished song again, from the start (your melody, then your layers, then the cast). */
  const replay = () => {
    const x = engine.current;
    if (phaseRef.current !== 'afterglow' || !x || x.mode === 'journey') return;
    x.journey();
  };
  /** Stop a replay (the Replay screen stays). */
  const stopReplay = () => {
    const x = engine.current;
    // stopping the song stops an inscription that was writing it
    const ins = inscribeRef.current;
    if (ins?.step === 'writing' && !ins.instant) setInscribe(null);
    if (x && (x.mode === 'journey' || x.mode === 'ending')) x.stop();
  };
  /** Pause or carry on the replay where it is. */
  const togglePause = () => {
    const x = engine.current;
    if (phaseRef.current !== 'afterglow' || !x || x.mode !== 'journey') return;
    if (x.paused) x.resume();
    else x.pause();
  };
  /** The music's sound off or on (Vesper has her own switch; the saved file is never muted). */
  const toggleMute = () => {
    const x = engine.current;
    if (x) x.setMuted(!x.muted);
  };
  /** Inscribe my spell: first the user signs it (optional). */
  const openInscribe = () => {
    const x = engine.current;
    if (phaseRef.current !== 'afterglow' || !x || !x.capture.available || inscribeRef.current?.step === 'writing') return;
    setInscribe({ step: 'naming' });
  };
  /**
   * Begin writing: the song plays from the top while it is recorded into the file (every replay is recorded, so
   * after one full listen the file already exists and the inscription is a short flourish).
   */
  const beginInscribe = () => {
    const x = engine.current;
    if (!x || inscribeRef.current?.step !== 'naming') return;
    const name = nameDraft.trim().slice(0, 24);
    if (x.songWav && x.mode !== 'journey') return setInscribe({ step: 'writing', name, instant: true });
    const ins = { step: 'writing' as const, name, instant: false };
    setInscribe(ins);
    // a song still playing is stopped first, and its reverb left to fade, so none of it leaks into the file's opening
    if (x.mode === 'journey' || x.mode === 'ending') {
      x.stop();
      window.setTimeout(() => inscribeRef.current === ins && x.journey(), TAIL_CLEAR_MS);
    } else x.journey();
  };
  const finishInscribe = (name: string) => {
    const x = engine.current;
    if (!x?.songWav) return;
    download(x.songWav, songFileName(T.grimoire.books[x.plan.mood].name, name));
    setSpellName(name);
    setInscribe(null);
    confirm(T.replay.inscribed);
  };
  /** After inscribing, the same file again (no waiting). */
  const saveAgain = () => {
    const x = engine.current;
    if (!x?.songWav || spellName === null) return;
    download(x.songWav, songFileName(T.grimoire.books[x.plan.mood].name, spellName));
  };
  const songWav = engine.current?.songWav ?? null;
  useEffect(() => {
    const ins = inscribeRef.current;
    if (songWav && ins?.step === 'writing' && !ins.instant) finishInscribe(ins.name);
  }, [songWav]);
  // an instant inscription: the name and the constellation are written in over a couple of seconds
  useEffect(() => {
    if (inscribe?.step !== 'writing' || !inscribe.instant) return;
    const name = inscribe.name;
    const t0 = performance.now();
    let id = 0;
    const tick = (t: number) => {
      // long enough to watch the name being written in full
      const p = Math.min(1, (t - t0) / ((writeSec(name) + 1) * 1000));
      setInkT(p);
      if (p < 1) id = requestAnimationFrame(tick);
      else finishInscribe(name);
    };
    setInkT(0);
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [inscribe]);
  /** Start over: nothing kept; back to the grimoires, to choose again. */
  const createAgain = () => {
    const x = engine.current;
    if (!x) return;
    releaseAll();
    keyCast.current = { up: false, drag: 0, held: 0, dirty: false };
    setPlayed(0);
    setSaved('');
    setInscribe(null);
    setSpellName(null);
    setNameDraft('');
    x.stop();
    if (x.muted) x.setMuted(false);
    setPhase('choose');
  };

  const actions = useRef<Record<string, () => void>>({});
  /** When the last Caps Lock keydown was handled (0: none pending), so its own keyup is not counted again. */
  const capsAt = useRef(0);
  /** When a keyboard Retry was first pressed with something to lose (0: not waiting for the second press). */
  const retryArmedAt = useRef(0);
  // one meaning per key: Enter keeps / goes on, Backspace tries again, Esc drops / goes back
  const inReplay = () => phaseRef.current === 'afterglow';
  actions.current = {
    enter: () => {
      if (inReplay()) return replay();
      if (!e) return;
      if (e.creating) return e.captureState === 'exploring' ? e.arm() : keepMelody();
      if (e.plan.beatMode) return e.beatTake ? undefined : keepBeat();
      if (view === 'guitar' && !guitarOn) return; // add it first (1), or skip with Esc
      if (view === 'groove' || view === 'guitar' || view === 'melody' || view === 'enchant') goOn();
    },
    ' ': () => (inReplay() ? togglePause() : viewRef.current === 'cast' ? castHit() : tap()),
    m: () => inReplay() && toggleMute(),
    v: () => toggleGuideMuted(),
    cast: () => !inReplay() && castHit(),
    backspace: () => {
      if (!e || inReplay()) return;
      // in free play there is nothing to retry (and nothing should start recording)
      if (e.creating && e.captureState === 'exploring') return;
      // a melody or a rhythm made and playing is only discarded by a second press (Caps Lock sits next to A, so a
      // stray press is easy); the Retry button on screen still works at once
      const losing = (e.creating && e.captureState === 'looping') || (e.plan.beatMode && !!e.beatDraft && !e.beatTake);
      const t = performance.now();
      if (needsSecondPress(losing, retryArmedAt.current, t)) {
        retryArmedAt.current = t;
        return confirm(T.saved.retryAgain);
      }
      retryArmedAt.current = 0;
      if (e.creating) return retryMelody();
      if (e.plan.beatMode) return e.retryBeat();
    },
    escape: () => {
      if (inReplay()) return stopReplay();
      if (!e || e.creating) return; // nothing to back out of while creating: Retry starts over
      if (e.plan.beatMode) return revisiting ? e.dropBeat() : skipRhythm();
      if (view === 'guitar') return skipGuitar();
      if (view === 'groove' || view === 'melody' || view === 'enchant') goOn();
    },
    n: () => inReplay() && createAgain(),
    '1': () => !inReplay() && (view === 'enchant' ? toggleSpell('veil') : toggleGuitar()),
    '2': () => !inReplay() && view === 'enchant' && toggleSpell('echo'),
    '3': () => !inReplay() && view === 'enchant' && toggleSpell('shimmer'),
  };
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      // typing a name: the keys write letters, they don't play or control anything
      if ((ev.target as HTMLElement | null)?.closest?.('input, textarea')) return;
      const k = ev.key.toLowerCase();
      // a button reached with Tab: Enter and Space press that button (the browser's own behaviour), nothing else
      if ((k === 'enter' || k === ' ') && focusedButton(ev.target)) return;
      if (phaseRef.current === 'closed' || phaseRef.current === 'error') {
        if (k === 'enter' || k === ' ') {
          ev.preventDefault();
          if (!ev.repeat) void open();
        }
        return;
      }
      if (phaseRef.current === 'choose' || phaseRef.current === 'loading') {
        // V silences Vesper here too: the grimoire page is the one place she speaks aloud
        if (k === 'v') {
          ev.preventDefault();
          if (!ev.repeat) actions.current.v?.();
          return;
        }
        const i = ['1', '2', '3'].indexOf(k);
        if (i >= 0 && phaseRef.current === 'choose' && !ev.repeat) {
          ev.preventDefault();
          choose(MOODS[i]);
        }
        return;
      }
      if (k === 'arrowup' || k === 'arrowdown') {
        ev.preventDefault();
        // ↑ catches the lit star, like a click on it (the cast is gathered star by star)
        if (k === 'arrowup' && !ev.repeat) actions.current.cast?.();
        return; // ↓ does nothing
      }
      const i = KEY_LETTERS.indexOf(k);
      if (i >= 0) {
        ev.preventDefault();
        if (!ev.repeat) noteOn(i);
        return;
      }
      // Caps Lock sits next to A: it retries, exactly like Backspace
      if (k === 'capslock') {
        capsAt.current = performance.now();
        actions.current.backspace?.();
        return;
      }
      const f = actions.current[k];
      if (!f) return;
      ev.preventDefault();
      if (!ev.repeat) f();
    };
    const up = (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      const i = KEY_LETTERS.indexOf(k);
      if (i >= 0) noteOff(i);
      if (k === 'arrowup') keyCast.current.up = false;
      // macOS sends Caps Lock as a keydown when it turns on and only a keyup when it turns off: a keyup with no
      // keydown just before it is a press of its own (a keyup right after a keydown is the same press)
      if (k === 'capslock') {
        if (!capsKeyupIsSamePress(capsAt.current, performance.now()) && phaseRef.current !== 'closed') actions.current.backspace?.();
        capsAt.current = 0;
      }
      if (ev.key === ' ') ev.preventDefault();
    };
    const lost = () => releaseAll();
    const vis = () => document.hidden && releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', lost);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', lost);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  // what is being heard (drives the labels); keyboard casting advances here too
  useEffect(() => {
    let id = 0;
    let last = performance.now();
    const loop = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const x = engine.current;
      const h = x?.heardStep() ?? -1;
      setNow((p) => (Math.abs(p - h) < 0.12 ? p : h));
      const kc = keyCast.current;
      if (x?.canCast && castOpenRef.current && phaseRef.current === 'open') {
        if (kc.up) {
          kc.held = Math.min(1, kc.held + dt / KEY_CAST_SEC);
          kc.dirty = true;
        }
        if (kc.dirty) {
          x.setCharge(combineCharge(kc.drag, kc.held));
          kc.dirty = false;
        }
      } else {
        kc.dirty = false;
        if (!x?.canCast) {
          kc.up = false;
          kc.drag = 0;
          kc.held = 0;
        }
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => () => engine.current?.dispose(), []);

  // ── where we are ──
  const sec = sectionAt(Math.floor(Math.max(0, now) / BAR), R, Rel);
  const stage: 'create' | 'summon' | 'cast' = creating ? 'create' : castShown ? 'cast' : 'summon';
  // Create (change the seed melody, keep it) → Build (beat, guitar) → Cast (the rise, until the song ends) → Replay
  // Grimoire → Create → Build → Enchant (optional) → Cast → Replay
  const enchanting = stage === 'summon' && view === 'enchant';
  const chapterAt = phase === 'afterglow' ? 5 : stage === 'cast' ? 4 : enchanting ? 3 : stage === 'summon' ? 2 : 1;
  const chapter: string = CHAPTERS[chapterAt];
  const panelTitle =
    phase === 'afterglow'
      ? T.titles.replay
      : stage === 'create'
        ? T.titles.create
        : enchanting
          ? T.enchant.title
          : stage === 'summon'
            ? T.titles.build
            : sec.name === 'afterglow' || sec.name === 'final'
              ? T.titles.home
              : T.titles.cast;

  const beatMode = !!e?.plan.beatMode;
  const draft = e?.beatDraft ?? null;
  const capture = e?.captureState ?? 'listening';
  const captureAt = e ? captureProgress(capture, now, e.take, e.plan.motif) : 0;
  const example = !!e?.exampleMelody;
  /** The one next thing to do (shown as the highlighted action). */
  const next: 'keepMelody' | 'tap' | 'keepBeat' | 'keepGroove' | 'guitar' | 'keepGuitar' | 'back' | 'cast' | null =
    view === 'create'
      ? 'keepMelody'
      : view === 'melody'
        ? 'back'
        : view === 'groove'
          ? beatMode
            ? draft
              ? 'keepBeat'
              : 'tap'
            : 'keepGroove'
          : view === 'guitar'
            ? guitarOn
              ? 'keepGuitar'
              : 'guitar'
            : !rising
              ? 'cast'
              : null;

  // one line of guidance: what to do now (the panel on the right holds the buttons)
  let hint: string;
  if (phase !== 'open' || !e) hint = '';
  else if (beatMode && beatTake) hint = T.hints.tapping;
  else if (beatMode && draft) hint = T.hints.beatDraft;
  else if (beatMode) hint = T.hints.beatMode;
  else if (stage === 'create') hint = capture === 'looping' && example ? T.hints.example : T.hints[capture];
  else if (view === 'melody') hint = T.hints.melodyKept;
  else if (view === 'groove') hint = T.hints.groove;
  else if (view === 'enchant') hint = T.enchant.say;
  else if (view === 'guitar' && !guitarOn) hint = T.hints.guitarAdd;
  else if (view === 'guitar') hint = T.hints.guitarIn;
  else if (stage === 'cast' && Rel === null && !rising && charge <= 0.005) hint = T.hints.castStart;
  else if (Rel === null) hint = T.hints.castGather;
  else if (now < Rel * BAR) hint = fill(T.hints.released, { when: beatsWord(beatsLeft(Rel * BAR, now)) });
  else if (sec.name === 'afterglow' || sec.name === 'final') hint = T.hints.coming;
  else hint = T.hints.playAlong;

  const guitarPending = (() => {
    if (!e) return '';
    const pick = e.guitarPickupAt();
    const at = pick ?? e.guitarPartLandsAt();
    return at > now ? fill(guitarOn ? T.pending.joining : T.pending.leaving, { when: beatsWord(beatsLeft(at, now)) }) : '';
  })();
  const groove = e?.plan.groove ?? null;
  const groovePending = (() => {
    const at = grooveUsing === 'default' ? groove?.at : beat?.at;
    return at && at * BAR > now ? fill(T.pending.joining, { when: beatsWord(beatsLeft(at * BAR, now)) }) : '';
  })();

  // No per-key "fits the chord" marks: the chords change every few seconds, so the marks hopped around and read as
  // noise, and every key already sounds good (a clash on a beat is eased to the nearest chord note, shown while held).

  const castHandlers = {
    onCharge: (v: number) => {
      keyCast.current.drag = v;
      keyCast.current.dirty = true;
    },
    // one cast action only: the Cast button (↑ is its key). The circle draws no rune and takes no drag.
    canCast: () => false,
    charge: () => engine.current?.plan.charge ?? 0,
  };

  const showWorld = (phase === 'open' || phase === 'afterglow') && e;
  const stageKey: 'create' | 'build' | 'enchant' | 'cast' | 'replay' = phase === 'afterglow' ? 'replay' : stage === 'create' ? 'create' : stage === 'cast' ? 'cast' : enchanting ? 'enchant' : 'build';
  const stageNo = chapterAt + 1;
  const mood = e?.plan.mood ?? 'moonlit';
  const book = T.grimoire.books[mood];
  const spells = e?.plan.spells;
  const spellNames = spells ? SPELLS.filter((s) => spells[s]).map((s) => T.enchant.spells[s].name).join(' · ') : '';
  /** Cast, shown as four distinct moments, read from the Transport position (never from a UI timer). */
  const castPhase: 'ready' | 'gather' | 'tension' | 'release' | 'afterglow' = !rising ? 'ready' : Rel === null ? 'gather' : now < Rel * BAR ? 'tension' : sec.name === 'release' ? 'release' : 'afterglow';
  /** On Replay the finished constellation rests, breathing gently. */
  const figPhase = stageKey === 'replay' ? 'afterglow' : castPhase;
  /** Inscribing: how far the spell is written (the song's progress, or the short flourish). */
  const writing = inscribe?.step === 'writing' ? inscribe : null;
  const songRel = e?.plan.releaseBar ?? null;
  const inkProgress = !writing ? 1 : writing.instant ? inkT : e?.mode === 'journey' && songRel !== null ? Math.max(0, Math.min(1, now / endStep(songRel))) : 1;
  /** Stars shown joined: as caught in the cast; all once cast; star by star while the spell is inscribed. */
  const figCaught = stageKey === 'replay' && writing ? Math.min(CAST_STARS, Math.floor(inkProgress * CAST_STARS + 1e-6)) : Rel !== null ? CAST_STARS : caught;
  /** The user's sigil, from their melody, rhythm and spells; and how much of it is drawn (0–1). */
  const sigil = e && (stageKey === 'cast' || stageKey === 'replay') && motif ? sigilOf(e.motifNotes(), e.story?.taps ?? e.plan.beat?.taps ?? e.plan.groove?.taps ?? [], e.plan.spells, mood) : null;
  const sigilDraw = stageKey === 'replay' ? (writing ? inkProgress : 1) : Rel !== null ? 1 : caught / CAST_STARS;
  const rhythmMine = grooveUsing === 'tapped' && !beatMode;
  /**
   * Under the finished Grimoire step: the book's name, the one earlier choice not otherwise visible later. The other
   * steps' results are on the circle (and recapped on Replay), so they carry no caption.
   */
  const stepCaptions: string[] = ['', '', '', '', '', ''];
  /** The layers so far, for the strip every stage shows. */
  const layerState = {
    melody: creating ? (capture === 'recording' ? T.layers2.recording : capture === 'looping' ? (example ? T.layers2.example : T.layers2.yours) : T.layers2.waiting) : example ? T.layers2.example : T.layers2.yours,
    melodyOn: !creating || capture === 'looping',
    rhythm: creating ? T.layers2.notYet : beatTake ? T.layers2.tapping : beatMode && draft ? T.layers2.trying : rhythmMine ? T.layers2.yours : hasGroove ? T.layers2.ready : T.layers2.notYet,
    rhythmOn: !creating && hasGroove,
  };
  /** The rhythm on a 16-step grid: the taps being recorded, the rhythm being tried, or the one kept. */
  const gridTaps = new Set<number>(beatTake ? beatTake.taps.map((t) => mod(Math.round(t - beatTake.start), BAR)) : (draft?.taps ?? (rhythmMine ? (beat?.taps ?? []) : [])));
  const gridAt = beatMode || rhythmMine || hasGroove ? Math.floor(mod(Math.max(0, now), BAR)) : -1;
  const instruction = stageKey === 'cast' ? T.castStage.say[castPhase] : hint;
  /** The eight keys: big in Create, small for playing along over the climax and in Replay. */
  const keyboard = (kind: 'melody' | 'along') => (
    <div className={`sl-keys sl-keys-${kind}`} role="group" aria-label={T.keys.group}>
      {KEY_LETTERS.map((l, i) => (
        <button
          key={l}
          className={`sl-key${held.has(i) ? ' held' : ''}${eased.has(i) ? ' eased' : ''}`}
          disabled={phase !== 'open' && phase !== 'afterglow'}
          onPointerDown={(ev: ReactPointerEvent<HTMLButtonElement>) => {
            ev.preventDefault();
            ev.currentTarget.setPointerCapture(ev.pointerId);
            noteOn(i);
          }}
          onPointerUp={() => noteOff(i)}
          onPointerCancel={() => noteOff(i)}
          onLostPointerCapture={() => noteOff(i)}
          tabIndex={-1}
          aria-label={fill(T.keys.key, { l: l.toUpperCase() })}
        >
          <kbd>{l.toUpperCase()}</kbd>
        </button>
      ))}
    </div>
  );
  const layerStrip = (
    <ul className="sl-strip" aria-label={T.layers2.label}>
      <li className="on gold">
        <span className="sl-dot" />
        {T.layers2.foundation} <em>{book.name}</em>
      </li>
      <li className={`${layerState.melodyOn ? 'on ' : ''}cyan`}>
        <span className="sl-dot" />
        {T.layers2.melody} <em>{layerState.melody}</em>
      </li>

      <li className={`${layerState.rhythmOn ? 'on ' : ''}ember`}>
        <span className="sl-dot" />
        {T.layers2.rhythm} <em>{layerState.rhythm}</em>
      </li>
      {stageNo >= 4 && (
        <li className={`${e?.anySpell ? 'on ' : ''}violet`}>
          <span className="sl-dot" />
          {T.finale.spells} <em>{spellNames || T.enchant.none}</em>
        </li>
      )}
    </ul>
  );

  return (
    <div className={`rt sl${showWorld ? ' sl-on' : ''}`}>
      {phase === 'choose' && (
        <section className={`sl-choose${opening ? ' sl-opening' : ''}`} aria-labelledby="sl-choose-title">
          {/* the Spellbound mark, as on every later page, from the first page on */}
          <span className="display sl-brand sl-choose-brand">{T.brand}</span>
          <h1 id="sl-choose-title" className="display sl-title">
            {T.grimoire.title}
          </h1>
          <Guide text={T.grimoire.say} mood="none" voice={guideVoice.current} muted={guideMuted} onToggleMute={toggleGuideMuted} reduced={reduced} />
          <div className="sl-books" role="list">
            {MOODS.map((m, i) => {
              const b = T.grimoire.books[m];
              const live = engine.current?.previewing === m;
              return (
                <button
                  key={m}
                  role="listitem"
                  className={`sl-book-card ${m}${live ? ' whisper' : ''}${opening === m ? ' opening' : ''}`}
                  onPointerEnter={() => whisper(m)}
                  onPointerLeave={() => whisper(null)}
                  onFocus={() => whisper(m)}
                  onBlur={() => whisper(null)}
                  onClick={() => choose(m)}
                  disabled={opening !== null}
                  aria-label={`${b.name}: ${b.mood}. ${b.line}`}
                >
                  {/* the first page, under the cover: it glows as the book opens */}
                  <span className="sl-book-inside" aria-hidden="true">
                    <span className="sl-book-inside-emblem">
                      <BookEmblem mood={m} id="page" />
                    </span>
                  </span>
                  <span className="sl-book-pages" aria-hidden="true" />
                  {/* the cover swings open on the spine: its face, and the endpaper on its back */}
                  <span className="sl-book-cover">
                    <span className="sl-book-face">
                      <span className="sl-book-clasp" aria-hidden="true" />
                      <span className="sl-book-frame" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="sl-book-seal" aria-hidden="true">
                        <BookEmblem mood={m} />
                      </span>
                      <span className="sl-book-mood">{b.mood}</span>
                      <strong className="sl-book-name">{b.name}</strong>
                      <span className="sl-book-line">{b.line}</span>
                      <span className="sl-book-foot">
                        {live ? T.grimoire.whisper : T.grimoire.choose} <kbd>{i + 1}</kbd>
                      </span>
                    </span>
                    <span className="sl-book-back" aria-hidden="true" />
                  </span>
                  <span className="sl-book-spine" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <p className="sl-note">{T.grimoire.keys}</p>
        </section>
      )}

      {!showWorld && phase !== 'choose' && (
        <section className="sl-entry">
          <h1 className="display">{T.brand}</h1>
          <p className="sl-entry-line">{T.entry.tagline}</p>
          <button className="sl-btn primary sl-big" onClick={() => void open()} disabled={phase === 'loading'} autoFocus>
            {phase === 'loading' ? T.loading : T.entry.begin} {phase !== 'loading' && <kbd>{T.keycaps.enter}</kbd>}
          </button>
          <p className="sl-note">{T.entry.note}</p>
          {phase === 'error' && (
            <div className="sl-error" role="alert">
              <p>{T.error.message}</p>
              <details>
                <summary>{T.error.details}</summary>
                <code>{err}</code>
              </details>
            </div>
          )}
        </section>
      )}

      {showWorld && (
        <div className={`sl-world sl-at-${stageKey} sl-mood-${mood}`}>
          <header className="sl-head">
            <span className="display sl-brand">{T.brand}</span>
            <Progress
              at={CHAPTERS.indexOf(chapter)}
              captions={stepCaptions}
              groove={hasGroove && !creating}
              grooveMine={grooveUsing === 'tapped'}
              guitar={guitarOn}
              revisiting={revisiting}
              canRevisit={phase === 'open' && !rising && !beatMode && !creating}
              onRevisit={(r) => setRevisiting(revisiting === r ? null : r)}
            />
            <span className={`sl-saved${saved ? ' on' : ''}`} role="status" aria-live="polite">
              {saved && fill(T.saved.prefix, { text: saved })}
            </span>
          </header>

          <main className="sl-stage">
            <div className="sl-canvas">
              <LivingPage engine={e} cast={castHandlers} reduced={reduced} />
              {/* the constellation: drawn during the cast, then shown finished on Replay as the user's own spell */}
              {(stageKey === 'cast' || (stageKey === 'replay' && Rel !== null)) && (
                <div
                  className={`sl-targets${Rel === null ? ' drawing' : ''} sl-cast-${figPhase}${stageKey === 'replay' ? ' sl-finished' : ''}`}
                  style={{ ['--caught' as string]: String(figCaught), ['--shine' as string]: String(e?.shine ?? shine) }}
                  onPointerDown={(ev) => {
                    if (Rel !== null) return;
                    ev.preventDefault();
                    ev.currentTarget.setPointerCapture(ev.pointerId);
                    drawingRef.current = true;
                    penMove(ev);
                  }}
                  onPointerMove={(ev) => drawingRef.current && penMove(ev)}
                  onPointerUp={() => ((drawingRef.current = false), setPen(null))}
                  onPointerCancel={() => ((drawingRef.current = false), setPen(null))}
                >
                  <svg className="sl-constellation" viewBox="0 0 100 100" aria-hidden="true">
                    {/* the spell's halo: two turning rings that wake as stars are joined and race in the breath, the
                        release's shock rings and rays, then a slow breathing glow in the afterglow */}
                    <g className="sl-halo">
                      <circle className="h1" cx="50" cy="50" r="47" />
                      <circle className="h2" cx="50" cy="50" r="42.5" />
                      <circle className="h3" cx="50" cy="50" r="38" />
                    </g>
                    {(figPhase === 'release' || figPhase === 'afterglow') && stageKey === 'cast' && (
                      <g className="sl-shock">
                        <circle cx="50" cy="50" r="10" />
                        <circle cx="50" cy="50" r="10" />
                        <circle cx="50" cy="50" r="10" />
                        {Array.from({ length: 16 }, (_, i) => {
                          const a = (i / 16) * Math.PI * 2;
                          return <line key={i} x1={50 + Math.cos(a) * 12} y1={50 + Math.sin(a) * 12} x2={50 + Math.cos(a) * 49} y2={50 + Math.sin(a) * 49} />;
                        })}
                      </g>
                    )}
                    <defs>
                      <radialGradient id="sl-star-halo">
                        <stop offset="0" stopColor="rgb(255, 244, 214)" stopOpacity="0.55" />
                        <stop offset="1" stopColor="rgb(255, 244, 214)" stopOpacity="0" />
                      </radialGradient>
                      <radialGradient id="sl-sigil-haze">
                        <stop offset="0.4" stopColor="rgb(140, 120, 230)" stopOpacity="0" />
                        <stop offset="0.85" stopColor="rgb(140, 120, 230)" stopOpacity="0.16" />
                        <stop offset="1" stopColor="rgb(140, 120, 230)" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    {/* the user's own sigil: their melody as a glyph, their rhythm as a ring of marks, their
                        enchantments as its ornaments. It waits faintly, draws itself in star by star, and is whole
                        once cast (and again while the spell is inscribed) */}
                    {sigil && (
                      <g className={`sl-sigil ${mood}`} style={{ ['--draw' as string]: String(sigilDraw) }}>
                        {sigil.spells.veil && <circle className="haze" cx="50" cy="50" r="38" fill="url(#sl-sigil-haze)" />}
                        {/* the seal's frame: two fine rings with a rune tick on every step of the bar, and the rhythm's notches */}
                        <circle className="sring" cx="50" cy="50" r={sigil.ringR} />
                        <circle className="sring thin" cx="50" cy="50" r={sigil.ringR + 2.6} />
                        <g className="ticks">
                          {Array.from({ length: 48 }, (_, i) => {
                            const a = (i / 48) * Math.PI * 2;
                            const r0 = sigil.ringR + (i % 3 === 0 ? 0.6 : 1.3);
                            const r1 = sigil.ringR + 2.6;
                            return <line key={i} x1={50 + Math.sin(a) * r0} y1={50 - Math.cos(a) * r0} x2={50 + Math.sin(a) * r1} y2={50 - Math.cos(a) * r1} />;
                          })}
                        </g>
                        {sigil.marks.map((m, i) => (
                          <line key={i} className="mark" x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />
                        ))}
                        {/* the petals: the user's melody, mirrored and repeated around the heart */}
                        {Array.from({ length: sigil.fold }, (_, k) => {
                          const rot = `rotate(${(360 / sigil.fold) * k} 50 50)`;
                          return (
                            <g key={k} transform={rot}>
                              {sigil.spells.echo && <path className="echo" d={sigil.petal} transform="translate(50 50) scale(1.13) translate(-50 -50)" />}
                              <path className="glyph-glow" d={sigil.petal} pathLength={1} />
                              <path className="glyph" d={sigil.petal} pathLength={1} />
                              {sigil.nodes.map((pt, i) =>
                                sigil.spells.shimmer ? <path key={i} className="node shimmer" d={starPath(pt.x, pt.y, 1.1)} /> : <circle key={i} className="node" cx={pt.x} cy={pt.y} r="0.45" />,
                              )}
                            </g>
                          );
                        })}
                        <path className="core" d={sigil.core} pathLength={1} />
                        <circle className="sring" cx="50" cy="50" r="8.5" />
                      </g>
                    )}
                    {/* the lines already drawn, star to star (all of them once the spell is cast), each over a soft glow */}
                    {Array.from({ length: Math.max(0, figCaught - 1) }, (_, i) => {
                      const a = starPos(mood, i);
                      const b = starPos(mood, i + 1);
                      return (
                        <g key={i}>
                          <line className="drawn-glow" x1={a.left} y1={a.top} x2={b.left} y2={b.top} />
                          <line className="drawn" x1={a.left} y1={a.top} x2={b.left} y2={b.top} />
                        </g>
                      );
                    })}
                    {/* the way to the next star: a dotted line from the last star joined to the one lighting next */}
                    {star && caught > 0 && Rel === null && stageKey === 'cast' && (
                      <line
                        className="guide-path"
                        x1={starPos(mood, caught - 1).left}
                        y1={starPos(mood, caught - 1).top}
                        x2={starPos(mood, star.idx).left}
                        y2={starPos(mood, star.idx).top}
                      />
                    )}
                    {/* the line being drawn from the last star joined to the pen */}
                    {pen && caught > 0 && Rel === null && (
                      <line className="pen" x1={starPos(mood, caught - 1).left} y1={starPos(mood, caught - 1).top} x2={pen.x} y2={pen.y} />
                    )}
                    {/* every star of the constellation: faint until joined, the next one lit with its ring closing */}
                    {Array.from({ length: CAST_STARS }, (_, i) => {
                      const p = starPos(mood, i);
                      const got = i < figCaught;
                      const next = !got && star?.idx === i && Rel === null;
                      return (
                        <g key={i} className={got ? 'got' : next ? 'next' : 'later'}>
                          {/* the approach ring: wide when the star lights, closing onto it exactly on the beat. It is a
                              CSS animation timed from the heard clock, so it moves smoothly (none on the first star) */}
                          {next && star && star.spawn >= 0 && (
                            <circle
                              key={star.spawn}
                              className="ring"
                              cx={p.left}
                              cy={p.top}
                              r={3.6}
                              vectorEffect="non-scaling-stroke"
                              style={{ animationDuration: `${RING_STEPS * S16}s`, animationDelay: `${ringDelay(star.spawn)}s` }}
                            />
                          )}
                          {(got || next) && <circle className="halo" cx={p.left} cy={p.top} r={got ? 4 : 4.5} fill="url(#sl-star-halo)" />}
                          <path d={starPath(p.left, p.top, got ? 2.1 : next ? 2.8 : 1.3)} />
                          {/* the order: each star is numbered, so the figure reads as a path to follow */}
                          {Rel === null && !got && (
                            <text className="order" x={p.left} y={p.top + (next ? 7.4 : 5.2)}>
                              {i + 1}
                            </text>
                          )}
                          {next && caught === 0 && (
                            <text className="cue" x={p.left} y={p.top - 7}>
                              {T.castStage.tapHere}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                  {star && Rel === null && (
                    <button
                      className="sl-target-key"
                      style={{ left: `${starPos(mood, star.idx).left}%`, top: `${starPos(mood, star.idx).top}%` }}
                      onClick={() => castHit()}
                      aria-label={fill(T.castStage.catchStar, { n: caught + 1, total: CAST_STARS })}
                    />
                  )}
                  {judges.map((j) => {
                    const p = starPos(mood, j.idx);
                    return (
                      <span
                        key={j.id}
                        className={`sl-judge ${j.grade}`}
                        style={{ left: `${p.left}%`, top: `${p.top}%` }}
                        onAnimationEnd={() => setJudges((all) => all.filter((x) => x.id !== j.id))}
                        aria-live="polite"
                      >
                        {T.castStage.grades[j.grade]}
                      </span>
                    );
                  })}
                  {bursts.map((b) => {
                    const p = starPos(mood, b.idx);
                    return (
                      <span
                        key={b.id}
                        className={`sl-target-burst ${b.grade}`}
                        style={{ left: `${p.left}%`, top: `${p.top}%` }}
                        onAnimationEnd={() => setBursts((all) => all.filter((x) => x.id !== b.id))}
                        aria-hidden="true"
                      />
                    );
                  })}
                </div>
              )}
              {/* inscribing: the spell's name is written beneath the constellation, and the song's progress fills under it */}
              {stageKey === 'replay' && writing && (
                <div className="sl-inscription">
                  {writing.name && (
                    <span className="sl-script" style={{ ['--write' as string]: `${writeSec(writing.name)}s` }} aria-label={writing.name}>
                      <span className="sl-script-text">{writing.name}</span>
                      <span className="sl-nib" aria-hidden="true" />
                    </span>
                  )}
                  <span className="sl-label" aria-live="polite">
                    {inkProgress < 1 ? fill(T.replay.inscribing, { pct: Math.round(inkProgress * 100) }) : T.replay.sealing}
                  </span>
                  <span className="sl-ink" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(inkProgress * 100)} aria-label={T.replay.inscribingLabel}>
                    <span style={{ width: `${inkProgress * 100}%` }} />
                  </span>
                </div>
              )}
            </div>

            <section className="sl-panel" aria-label={T.controlsLabel} key={stageKey}>
              {/* always a way back one step (until the cast begins) */}
              {backTo && (
                <button className="sl-back" onClick={(ev) => (blur(ev), goBack())}>
                  <span aria-hidden="true">←</span> {fill(T.nav.back, { step: backTo })}
                </button>
              )}
              <h2 className="display sl-title">{panelTitle}</h2>
              <Guide
                text={stageKey === 'replay' ? T.guide.replay : instruction}
                mood={mood}
                /* Vesper speaks aloud only on the first page; after that her words never talk over the music */
                voice={null}
                muted={guideMuted}
                onToggleMute={toggleGuideMuted}
                quiet
                glow={stageKey === 'cast' ? charge : 0}
                reduced={reduced}
              />

              {stageKey === 'create' && (
                <>
                  <div className={`sl-capture sl-capture-${capture}`} title={T.create.window}>
                    <span className="sl-label">{capture === 'looping' && example ? T.create.status.example : T.create.status[capture]}</span>
                    <span className="sl-capture-line" role="progressbar" aria-label={fill(T.create.progress, { pct: Math.round(captureAt * 100) })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(captureAt * 100)}>
                      <span className="sl-capture-fill" style={{ width: `${captureAt * 100}%` }} />
                      {Array.from({ length: 7 }, (_, i) => (
                        <i key={i} className={i === 3 ? 'half' : ''} style={{ left: `${((i + 1) / 8) * 100}%` }} />
                      ))}
                    </span>
                  </div>
                  {keyboard('melody')}
                  <div className="sl-actions">
                    {capture === 'exploring' && (
                      <button className="sl-btn primary" onClick={(ev) => (blur(ev), e.arm())} disabled={!live}>
                        <span className="sl-rec" aria-hidden="true" /> {T.create.record} <kbd>{T.keycaps.enter}</kbd>
                      </button>
                    )}
                    {capture === 'looping' && (
                      <button className="sl-btn primary" onClick={(ev) => (blur(ev), keepMelody())} disabled={!live}>
                        {T.create.keep} <kbd>{T.keycaps.enter}</kbd>
                      </button>
                    )}
                    {(capture === 'recording' || capture === 'looping') && (
                      <button className="sl-btn" onClick={(ev) => (blur(ev), retryMelody())} disabled={!live}>
                        {T.create.retry} <kbd>{T.keycaps.back}</kbd>
                      </button>
                    )}
                    {(capture === 'exploring' || capture === 'listening') && (
                      <button className="sl-link" onClick={(ev) => (blur(ev), useSeedMelody())} disabled={!live}>
                        {T.create.useBook}
                      </button>
                    )}
                    {capture === 'exploring' && (
                      <button className="sl-link" onClick={(ev) => (blur(ev), createAgain())}>
                        {T.create.otherBook}
                      </button>
                    )}
                  </div>
                </>
              )}

              {stageKey === 'build' && (
                <>
                  <div className="sl-tapzone">
                    <button
                      className={`sl-pad${beatTake ? ' live' : ''}`}
                      onPointerDown={(ev) => (ev.preventDefault(), tap())}
                      disabled={!live}
                      aria-label={T.tap.ariaTap}
                    >
                      <span className="sl-pad-word">{beatTake ? T.tap.tapping : T.build.tapPad}</span>
                      <span className="sl-pad-hint">{T.build.padHint}</span>
                    </button>
                    <div className="sl-tapinfo">
                      <div className="sl-meter" aria-hidden="true">
                        <span style={{ width: `${beatTake ? Math.max(0, Math.min(1, (now - beatTake.start) / BAR)) * 100 : draft || rhythmMine ? 100 : 0}%` }} />
                      </div>
                      <span className="sl-note">
                        {beatTake ? T.tap.taps : beatMode && draft ? T.tap.draft : beatMode ? T.tap.idle : e.noBeatRecorded ? T.groove.none : groovePending || (rhythmMine ? T.groove.yours : T.groove.playing)}
                      </span>
                    </div>
                  </div>
                  <div className="sl-grid" aria-hidden="true">
                    {Array.from({ length: BAR }, (_, s) => (
                      <i key={s} className={`${s % 4 === 0 ? 'beat ' : ''}${gridTaps.has(s) ? 'hit ' : ''}${s === gridAt ? 'now' : ''}`} />
                    ))}
                  </div>
                  {!beatMode && <p className="sl-done">✦ {T.build.ready}</p>}
                  <div className="sl-actions">
                    {beatMode && draft && !beatTake && (
                      <>
                        <button className="sl-btn primary" onClick={(ev) => (blur(ev), keepBeat())}>
                          {T.tap.keepIt} <kbd>{T.keycaps.enter}</kbd>
                        </button>
                        <button className="sl-btn" onClick={(ev) => (blur(ev), e.retryBeat())}>
                          {T.tap.tryAgain} <kbd>{T.keycaps.back}</kbd>
                        </button>
                      </>
                    )}
                    {beatMode && !beatTake && (
                      <button className="sl-link" onClick={(ev) => (blur(ev), revisiting ? e.dropBeat() : skipRhythm())}>
                        {revisiting ? T.tap.back : T.tap.skip} <kbd>{T.keycaps.esc}</kbd>
                      </button>
                    )}
                    {!beatMode && (
                      <button className="sl-btn primary" onClick={(ev) => (blur(ev), goOn())}>
                        {T.build.toCast} <kbd>{T.keycaps.enter}</kbd>
                      </button>
                    )}
                  </div>
                </>
              )}

              {stageKey === 'enchant' && spells && (
                <>
                  <div className="sl-spells" role="group" aria-label={T.enchant.title}>
                    {SPELLS.map((s, i) => {
                      const on = spells[s];
                      return (
                        <button key={s} className={`sl-spell ${s}${on ? ' on' : ''}`} aria-pressed={on} onClick={(ev) => (blur(ev), toggleSpell(s))} disabled={!live}>
                          <span className="sl-sigil-orb" aria-hidden="true">
                            <span className="sl-star" />
                            <span className="sl-orbit" />
                          </span>
                          <strong>{T.enchant.spells[s].name}</strong>
                          <span className="sl-spell-line">{T.enchant.spells[s].line}</span>
                          <span className="sl-spell-state">
                            {on ? `✦ ${T.enchant.on}` : T.enchant.off} <kbd>{i + 1}</kbd>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="sl-actions">
                    <button className="sl-btn primary" onClick={(ev) => (blur(ev), goOn())}>
                      {e.anySpell ? T.enchant.toCast : T.enchant.skip} <kbd>{T.keycaps.enter}</kbd>
                    </button>
                  </div>
                </>
              )}

              {stageKey === 'cast' && motif && (
                <>
                  <ol className="sl-phases" aria-label={T.cast.rise}>
                    {(['gather', 'tension', 'release', 'afterglow'] as const).map((p, i) => {
                      const order = ['ready', 'gather', 'tension', 'release', 'afterglow'];
                      const at = order.indexOf(castPhase);
                      const mine = order.indexOf(p);
                      return (
                        <li key={p} className={mine === at ? 'now' : mine < at ? 'done' : ''} aria-current={mine === at ? 'step' : undefined}>
                          <span>{i + 1}</span> {T.castStage.phases[p]}
                        </li>
                      );
                    })}
                  </ol>
                  {Rel === null && (
                    <div className="sl-castzone" aria-label={fill(T.cast.gathered, { pct: Math.round(charge * 100) })}>
                      <div className="sl-caught">
                        {Array.from({ length: CAST_STARS }, (_, i) => (
                          <span key={i} className={`sl-star big${i < caught ? ' got' : ''}`} />
                        ))}
                      </div>
                      <span className="sl-note">
                        {fill(T.castStage.count, { n: caught, total: CAST_STARS })} · {T.castStage.keys} <kbd>Space</kbd> <kbd>↑</kbd>
                      </span>
                    </div>
                  )}
                  {Rel !== null && (
                    <div className="sl-castdone">
                      <div className="sl-caught">
                        {Array.from({ length: CAST_STARS }, (_, i) => (
                          <span key={i} className="sl-star big got" />
                        ))}
                      </div>
                      <p className="sl-castdone-title display">{now < Rel * BAR ? T.castStage.breath : T.castStage.spellCast}</p>
                      <div className="sl-meter sl-home" aria-hidden="true">
                        <span style={{ width: `${Math.max(0, Math.min(1, (now - Rel * BAR) / (endStep(Rel) - Rel * BAR))) * 100}%` }} />
                      </div>
                      <span className="sl-note">{T.castStage.home}</span>
                      {/* the climax is the user's to play over: the same eight keys, small, always in tune */}
                      <p className="sl-note sl-along-note">{T.hints.alongCast}</p>
                      {keyboard('along')}
                    </div>
                  )}
                </>
              )}

              {stageKey === 'replay' && (
                <Replay
                  engine={e}
                  now={now}
                  onReplay={replay}
                  onStop={stopReplay}
                  onCreateAgain={createAgain}
                  onPause={togglePause}
                  onMute={toggleMute}
                  inscribe={inscribe}
                  nameDraft={nameDraft}
                  spellName={spellName}
                  onName={setNameDraft}
                  onOpenInscribe={openInscribe}
                  onBeginInscribe={beginInscribe}
                  onCancelInscribe={() => setInscribe(null)}
                  onSaveAgain={saveAgain}
                />
              )}
              {stageKey === 'replay' && e.mode === 'journey' && (
                <>
                  <p className="sl-note sl-along-note">{T.hints.alongReplay}</p>
                  {keyboard('along')}
                </>
              )}

              {/* what each step made now sits under it in the stepper at the top; the strip here is retired */}
              {void layerStrip}
            </section>
          </main>
          <p className="sl-credits">{T.credits}</p>
        </div>
      )}
    </div>
  );
}

/** The journey, Create → Build → Cast → Replay: where you are, what you have made, and what comes next. */
function Progress({
  at,
  captions,
  groove,
  grooveMine,
  guitar,
  revisiting,
  canRevisit,
  onRevisit,
}: {
  at: number;
  /** What each finished step made (shown under it): the grimoire, the melody, the rhythm, the spells, the cast. */
  captions: string[];
  groove: boolean;
  grooveMine: boolean;
  guitar: boolean;
  revisiting: Revisit | null;
  canRevisit: boolean;
  onRevisit: (r: Revisit) => void;
}) {
  // a diamond stepper: done steps are filled gold diamonds joined by a gold line; the current step is an outlined
  // diamond with a bright core and an underline; later steps are hollow and quiet. (Layer revisiting is retired.)
  void groove;
  void grooveMine;
  void guitar;
  void revisiting;
  void canRevisit;
  void onRevisit;
  return (
    <ol className="sl-progress sl-stepper" aria-label={T.chaptersLabel}>
      {CHAPTERS.map((c, i) => {
        const state = i < at ? 'done' : i === at ? 'now' : 'later';
        return (
          <li key={c} className={state} aria-current={i === at ? 'step' : undefined}>
            <span className="sl-diamond" aria-hidden="true" />
            <span className="sl-step-label">
              <span className="sl-step-no">{String(i + 1).padStart(2, '0')}</span> {c}
            </span>
            {state === 'done' && captions[i] && <span className="sl-step-made">{captions[i]}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** A finished layer, as a small quiet mark around the Instrument. Selecting it reopens just that layer's controls. */
function LayerChip({ colour, name, shown, active, disabled, onSelect }: { colour: string; name: string; shown: boolean; active: boolean; disabled: boolean; onSelect: () => void }) {
  if (!shown) return null;
  return (
    <button className={`sl-chip ${colour}${active ? ' open' : ''}`} onClick={(ev) => (blur(ev), onSelect())} disabled={disabled} aria-pressed={active} tabIndex={-1} title={fill(T.layers.revisit, { name: name.toLowerCase() })}>
      <span className="sl-swatch" />
      {name}
    </button>
  );
}

function EndingChoice({ ending, onChoose }: { ending: Ending; onChoose: (e: Ending) => void }) {
  return (
    <div className="sl-ending" role="radiogroup" aria-label={T.cast.endingGroup}>
      <span className="sl-label">
        {T.castStage.endingTitle} <kbd>{T.keycaps.e}</kbd>
      </span>
      <div className="sl-ending-cards">
        {(['resolve', 'float'] as const).map((x) => (
          <button key={x} role="radio" aria-checked={ending === x} className={`sl-ending-card${ending === x ? ' on' : ''}`} onClick={(ev) => (blur(ev), onChoose(x))}>
            <strong>
              {ENDING_WORDS[x].label}
              {x === 'resolve' && <em> · {T.castStage.default}</em>}
            </strong>
            <span>{ENDING_WORDS[x].hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Replay: the user's finished song is the centrepiece. Only two choices: hear it again (Stop while it plays), or create again. */
function Replay({
  engine: e,
  now,
  onReplay,
  onStop,
  onCreateAgain,
  onPause,
  onMute,
  inscribe,
  nameDraft,
  spellName,
  onName,
  onOpenInscribe,
  onBeginInscribe,
  onCancelInscribe,
  onSaveAgain,
}: {
  engine: SliceEngine;
  now: number;
  onReplay: () => void;
  onStop: () => void;
  onCreateAgain: () => void;
  onPause: () => void;
  onMute: () => void;
  inscribe: null | { step: 'naming' } | { step: 'writing'; name: string; instant: boolean };
  nameDraft: string;
  spellName: string | null;
  onName: (s: string) => void;
  onOpenInscribe: () => void;
  onBeginInscribe: () => void;
  onCancelInscribe: () => void;
  onSaveAgain: () => void;
}) {
  const writing = inscribe?.step === 'writing' ? inscribe : null;

  const notes = e.motifNotes();
  const s = e.story;
  const playing = e.mode === 'journey';
  const paused = e.paused;
  const parts = [fill(e.exampleMelody ? T.replay.example : T.replay.melody, { notes: fill(notes.length === 1 ? T.replay.note : T.replay.notes, { n: notes.length }) })];
  if (s?.taps) parts.push(T.replay.beat);
  else if (s?.groove) parts.push(T.replay.groove);
  if (s?.guitar) parts.push(T.replay.guitar);
  const made = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}${T.replay.and}${parts[parts.length - 1]}` : parts[0];
  const F = T.finale;
  const n = notes.length;
  const sp = e.plan.spells;
  const cast = (['veil', 'echo', 'shimmer'] as const).filter((x) => sp[x]).map((x) => T.enchant.spells[x].name);
  // a recap of what the user did, in the same words each step confirmed it with
  const rows: [string, string, string][] = [
    ['cyan', T.layers2.melody, fill(e.exampleMelody ? F.melodyExample : F.melodyYours, { n, voice: T.voices[e.plan.mood] })],
    ['ember', T.layers2.rhythm, s?.taps ? fill(F.rhythmYours, { n: s.taps.length }) : F.rhythmReady],
    ['ivory', F.cast, gradeWords(e.castGrades)],
  ];
  const book = T.grimoire.books[e.plan.mood];
  return (
    <div className="sl-afterglow">
      {/* the user's spell, first: the grimoire it was cast from and the spells woven into it */}
      <div className={`sl-spellcard ${e.plan.mood}`}>
        {/* once inscribed, the spell carries the name the user gave it */}
        {spellName && !writing && <span className="sl-spellcard-name">{spellName}</span>}
        <span className="sl-spellcard-k">{fill(T.replay.castFrom, { mood: book.mood })}</span>
        <strong className="display">{book.name}</strong>
        <span className="sl-spellcard-spells">{cast.length ? cast.map((c) => `✦ ${c}`).join('   ') : T.replay.noSpells}</span>
        <span className="sl-spellcard-shine" style={{ ['--shine' as string]: String(e.shine) }}>
          {e.shine >= 0.85 ? T.replay.shine.brilliant : e.shine >= 0.55 ? T.replay.shine.bright : T.replay.shine.soft}
        </span>
      </div>
      <ul className="sl-summary">
        {rows.map(([c, k, v]) => (
          <li key={k} className={c}>
            <span className="sl-dot" />
            <span className="sl-summary-k">{k}</span>
            <span className="sl-summary-v">{v}</span>
          </li>
        ))}
      </ul>
      <p className="sl-note sl-playing" aria-live="polite">{playing ? (now < (e.plan.riseBar ?? 0) * BAR ? T.replay.fromStart : T.replay.theRise) : ''}</p>
      {/* inscribing comes first: it is the one thing to do here; listening again and starting over follow */}
      {e.capture.available && (
        <div className="sl-save">
          {inscribe?.step === 'naming' && (
            <form
              className="sl-sign"
              onSubmit={(ev) => {
                ev.preventDefault();
                onBeginInscribe();
              }}
            >
              <label className="sl-label" htmlFor="sl-sign-name">
                {T.replay.signPrompt}
              </label>
              <div className="sl-sign-row">
                <input
                  id="sl-sign-name"
                  className="sl-sign-input"
                  value={nameDraft}
                  maxLength={24}
                  autoFocus
                  autoComplete="off"
                  placeholder={T.replay.namePlaceholder}
                  onChange={(ev) => onName(ev.target.value)}
                  onKeyDown={(ev) => ev.key === 'Escape' && onCancelInscribe()}
                />
                <button type="submit" className="sl-btn primary">
                  {T.replay.begin} <kbd>{T.keycaps.enter}</kbd>
                </button>
              </div>
              <button type="button" className="sl-link" onClick={onCancelInscribe}>
                {T.replay.cancel}
              </button>
            </form>
          )}
          {/* the progress itself is shown under the spell, on the circle */}
          {writing && !writing.instant && <span className="sl-note">{T.replay.inscribeNote}</span>}
          {!inscribe && spellName === null && (
            <>
              <button className="sl-btn primary sl-inscribe" onClick={(ev) => (blur(ev), onOpenInscribe())}>
                ✦ {T.replay.inscribe}
              </button>
              <span className="sl-note">{T.replay.saveHint}</span>
            </>
          )}
          {!inscribe && spellName !== null && (
            <button className="sl-link" onClick={(ev) => (blur(ev), onSaveAgain())}>
              {T.replay.saveAgain}
            </button>
          )}
        </div>
      )}
      <div className="sl-actions sl-replay-controls">
        {playing ? (
          <>
            <button className="sl-btn" onClick={(ev) => (blur(ev), onPause())} aria-pressed={paused}>
              {paused ? T.replay.resume : T.replay.pause} <kbd>{T.keycaps.space}</kbd>
            </button>
            <button className="sl-btn" onClick={(ev) => (blur(ev), onStop())}>
              {T.replay.stop} <kbd>{T.keycaps.esc}</kbd>
            </button>
          </>
        ) : (
          // Play is the main action only once the spell is inscribed (or when saving is unavailable)
          <button className={`sl-btn${spellName !== null || !e.capture.available ? ' primary' : ''}`} onClick={(ev) => (blur(ev), onReplay())}>
            {T.replay.replay} <kbd>{T.keycaps.enter}</kbd>
          </button>
        )}
        <button className="sl-btn" onClick={(ev) => (blur(ev), onMute())} aria-pressed={e.muted}>
          {e.muted ? T.replay.unmute : T.replay.mute} <kbd>{T.keycaps.m}</kbd>
        </button>
        <button className="sl-btn" onClick={(ev) => (blur(ev), onCreateAgain())}>
          {F.startOver} <kbd>{T.keycaps.n}</kbd>
        </button>
      </div>
    </div>
  );
}
