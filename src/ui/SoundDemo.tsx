import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { SignatureDemo, type PianoBalance } from '../audio/signature/demo';
import { DEMO_PIECE, type Mode, type Piece } from '../audio/signature/score';
import { SKETCH_PIECE } from '../audio/signature/sketch';
import './ritual/ritual.css';
import './sound.css';

/**
 * Temporary listening demo for the signature sound (`?sound`). Isolated: remove this file, its css,
 * src/audio/signature/, public/audio/signature/, the prepare script and the App route to undo it.
 * Keys 1–4 choose a version (pressing it again stops), Space stops, Tab switches piece.
 * `?sound&measure` records each version's average level (window.__sigLevels) for loudness matching.
 */
interface Version {
  id: Mode;
  label: string;
  hint: string;
}
interface Choice {
  piece: Piece;
  title: string;
  lede: string;
  versions: Version[];
}
const CHOICES: Choice[] = [
  {
    piece: SKETCH_PIECE,
    title: 'New sketch',
    lede: 'A new original sketch: a piano hook, answered by guitar, that grows into a full electronic lift and comes home changed. About 35 seconds.',
    versions: [
      { id: 'full', label: 'The sketch', hint: 'piano hook, guitar, bass, beat and pad, building to the payoff' },
      { id: 'piano', label: 'Piano only', hint: 'just the piano part: the hook, its answers, and the octaves at the end' },
    ],
  },
  {
    piece: DEMO_PIECE,
    title: 'Previous demo',
    lede: 'The first eight-bar demo, kept for comparison. Same melody four ways.',
    versions: [
      { id: 'piano', label: 'Piano', hint: 'the melody and chords on a recorded grand piano' },
      { id: 'guitar', label: 'Guitar', hint: 'the same melody and chords on a recorded electric guitar' },
      { id: 'full', label: 'Full track', hint: 'piano, guitar and the electronic lift into the drop' },
      { id: 'before', label: 'Before', hint: 'the full track on the current Spellbound instruments' },
    ],
  },
];
const MEASURE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('measure');

export function SoundDemo() {
  const demo = useRef<SignatureDemo>();
  const [phase, setPhase] = useState<'closed' | 'loading' | 'ready' | 'error'>('closed');
  const [err, setErr] = useState('');
  const [choiceIdx, setChoiceIdxState] = useState(0);
  const choiceRef = useRef(0);
  const [mode, setModeState] = useState<Mode | null>(null);
  const modeRef = useRef<Mode | null>(null);
  const [beat, setBeat] = useState(-1);
  const acc = useRef({ sum: 0, n: 0 });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const choice = CHOICES[choiceIdx];
  const [balance, setBalanceState] = useState<PianoBalance>('balanced');
  const balanceRef = useRef<PianoBalance>('balanced');
  /** Before/after for the piano fix: takes effect from the next note. */
  const setBalance = (b: PianoBalance) => {
    balanceRef.current = b;
    setBalanceState(b);
    if (demo.current) demo.current.pianoBalance = b;
  };

  const setMode = (m: Mode | null) => {
    modeRef.current = m;
    setModeState(m);
  };

  const begin = async () => {
    if (phaseRef.current !== 'closed' && phaseRef.current !== 'error') return;
    setPhase('loading');
    try {
      // Larger audio buffers: a few ms more latency, far fewer dropouts (same choice as the main engine).
      if (Tone.getContext().latencyHint !== 'playback') Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));
      await Tone.start();
      const d = new SignatureDemo();
      await d.load();
      demo.current = d;
      setPhase('ready');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  };

  const finishMeasure = (key: string) => {
    if (!MEASURE || !acc.current.n) return;
    const w = window as unknown as { __sigLevels?: Record<string, number> };
    w.__sigLevels = { ...w.__sigLevels, [key]: +(10 * Math.log10(acc.current.sum / acc.current.n)).toFixed(2) };
  };

  const stop = () => {
    demo.current?.stop();
    setMode(null);
  };

  const choose = (m: Mode) => {
    const d = demo.current;
    if (!d) return;
    if (modeRef.current === m) return stop();
    const c = CHOICES[choiceRef.current];
    acc.current = { sum: 0, n: 0 };
    setMode(m);
    void d.play(
      m,
      () => {
        finishMeasure(`${c.piece.id}:${m}`);
        setMode(null);
      },
      c.piece,
    );
  };

  const switchPiece = (i: number) => {
    if (i === choiceRef.current) return;
    stop();
    choiceRef.current = i;
    setChoiceIdxState(i);
  };

  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (phaseRef.current === 'closed' && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        void begin();
        return;
      }
      if (phaseRef.current !== 'ready') return;
      const versions = CHOICES[choiceRef.current].versions;
      const i = ['1', '2', '3', '4'].indexOf(ev.key);
      if (i >= 0 && versions[i]) choose(versions[i].id);
      else if (ev.key === ' ') stop();
      else if (ev.key === 'Tab') switchPiece((choiceRef.current + 1) % CHOICES.length);
      else if (ev.key.toLowerCase() === 'b') setBalance(balanceRef.current === 'balanced' ? 'original' : 'balanced');
      else return;
      ev.preventDefault();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  // where the piece is (once per beat) and, with ?measure, its level
  useEffect(() => {
    const id = window.setInterval(() => {
      const d = demo.current;
      if (!d) return;
      const s = d.step();
      setBeat((b) => {
        const nb = s < 0 ? -1 : Math.floor(s / 4);
        return nb === b ? b : nb;
      });
      if (MEASURE && modeRef.current && s >= 0 && s < CHOICES[choiceRef.current].piece.endStep) {
        const db = d.meter.getValue() as number;
        acc.current.sum += Number.isFinite(db) ? 10 ** (db / 10) : 0;
        acc.current.n++;
      }
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => () => demo.current?.dispose(), []);

  const bar = beat < 0 ? -1 : Math.floor(beat / 4);
  return (
    <div className="rt sd">
      <main className="sd-main">
        <div className="sd-brand display">Spellbound</div>
        <h1 className="display">Finding our sound</h1>

        {phase !== 'ready' ? (
          <div className="sd-begin-wrap">
            <p className="sd-lede">{CHOICES[0].lede}</p>
            <button className="sd-begin display" onClick={() => void begin()} disabled={phase === 'loading'}>
              {phase === 'loading' ? 'Loading the piano and guitar…' : 'Begin listening'}
            </button>
            <p className="sd-small">{phase === 'loading' ? 'about 13 MB, once' : 'or press Enter. Headphones or good speakers help.'}</p>
            {phase === 'error' && <pre className="error">{err}</pre>}
          </div>
        ) : (
          <>
            <div className="sd-pieces" role="tablist" aria-label="Piece">
              {CHOICES.map((c, i) => (
                <button key={c.piece.id} role="tab" aria-selected={i === choiceIdx} className={i === choiceIdx ? 'on' : ''} onClick={() => switchPiece(i)}>
                  {c.title}
                </button>
              ))}
              <kbd>Tab</kbd>
            </div>
            <p className="sd-lede">{choice.lede}</p>
            <div className="sd-pieces sd-balance" role="group" aria-label="Piano balance (B)">
              <span className="sd-balance-label">Piano</span>
              {(['balanced', 'original'] as const).map((b) => (
                <button key={b} className={balance === b ? 'on' : ''} onClick={() => setBalance(b)}>
                  {b === 'balanced' ? 'Balanced' : 'Original'}
                </button>
              ))}
              <kbd>B</kbd>
            </div>
            <div className={`sd-modes n${choice.versions.length}`} role="group" aria-label="Versions">
              {choice.versions.map((m, i) => (
                <button key={m.id} className={`sd-mode ${m.id}${mode === m.id ? ' on' : ''}`} onClick={() => choose(m.id)} aria-pressed={mode === m.id}>
                  <span className="sd-mode-label display">{m.label}</span>
                  <span className="sd-mode-hint">{m.hint}</span>
                  <span className="sd-mode-foot">
                    <kbd>{i + 1}</kbd>
                    <span>{mode === m.id ? 'Playing · press again to stop' : 'Play'}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="sd-arc" aria-label="Where the piece is">
              {choice.piece.sections.map((s) => (
                <div key={s.name} className={`sd-section${bar >= s.from / 16 && bar < s.to / 16 ? ' now' : ''}`}>
                  <div className="sd-bars">
                    {Array.from({ length: (s.to - s.from) / 16 }, (_, k) => {
                      const b = s.from / 16 + k;
                      return <span key={b} className={`sd-bar${b === bar ? ' now' : b < bar ? ' past' : ''}`} />;
                    })}
                  </div>
                  <span className="sd-section-name">{s.name}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <footer className="sd-credits">
          Piano: Kawai grand from the Versilian Community Sample Library (CC0). Guitar: Gretsch Anniversary from Karoryfer Samples’ Black And
          Green Guitars, recorded by Brian Wood (CC0). Pad, lead, bass and drums are synthesized.
        </footer>
      </main>
    </div>
  );
}
