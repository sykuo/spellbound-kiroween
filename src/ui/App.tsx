import { AudioDiag } from './AudioDiag';
import { Create } from './Create';
import { PERF } from './perf';
import { PerfOverlay } from './PerfOverlay';
import { DevHarness } from './DevHarness';
import { Grimoire } from './Grimoire';
import { LofiExperiment } from './LofiExperiment';
import { EdmKeys, MagicKeys } from './MagicKeys';
import { LivePerform } from './LivePerform';
import { PhraseExperiment } from './PhraseExperiment';
import { Play } from './Play';
import { ReferenceAudition } from './ReferenceAudition';
import { RiffPrototype } from './RiffPrototype';
import { RuneExperiment } from './RuneExperiment';
import { Slice } from './Slice';
import { SoundDemo } from './SoundDemo';
import { Spellbound } from './Spellbound';
import { StylophoneTest } from './StylophoneTest';

/**
 * Default (`/`, and `?slice` for old links): Spellbound, the progressive creation journey
 * (Create → Build → Cast → Replay).
 * Older experiences, kept reachable: `?live` (the previous default, the grimoire into the live composition),
 * `?classic` (Compose, Inscribe, Perform), `?dev` (developer harness), `?sound` (signature-sound demo),
 * and the experiments `?runes`, `?phrase`, `?lofi`, `?keys`, `?edm`, `?perform`, `?stylo`, `?play`, `?create`.
 */
export function App() {
  return (
    <>
      <Route />
      {PERF && <PerfOverlay />}
    </>
  );
}

function Route() {
  const q = new URLSearchParams(window.location.search);
  if (q.has('classic')) return <Grimoire />;
  if (q.has('diag')) return <AudioDiag />;
  if (q.has('dev')) return <DevHarness />;
  if (q.has('runes')) return <RuneExperiment />;
  if (q.has('phrase')) return <PhraseExperiment />;
  if (q.has('lofi')) return <LofiExperiment />;
  if (q.has('keys')) return <MagicKeys />;
  if (q.has('edm')) return <EdmKeys />;
  if (q.has('perform')) return <LivePerform />;
  if (q.has('stylo')) return <StylophoneTest />;
  if (q.has('play')) return <Play />;
  if (q.has('create')) return <Create />;
  if (q.has('sound')) return <SoundDemo />; // signature-sound listening demo
  if (q.has('reference')) return <ReferenceAudition />; // musical-quality reference (listening only)
  if (q.has('riff')) return <RiffPrototype />; // guitar riff experiment (local audio only, dev server)
  if (q.has('live')) return <Spellbound />; // the previous default experience
  return <Slice />; // the product (also `?slice`)
}
