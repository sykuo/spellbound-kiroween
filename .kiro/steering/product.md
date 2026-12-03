---
inclusion: always
---

# Spellbound — Product Steering

`docs/PRD.md` is the source of truth for **product intent**. Read it before writing or changing any spec.

> *Public release note:* during development this file included the full PRD (`#[[file:docs/PRD.md]]`). The PRD, the decision log and the other milestones' specs stay in the private development repository; the rules below are unchanged. What ships is described in `README.md`.

## Rules for every spec and task

- **Hackathon, not SaaS.** Time-boxed Kiroween 2026 demo. Prefer the simplest thing that works; cut scope before risking a working demo.
- **Priority order:** (1) music quality, (2) user agency over layers and sound choices, (3) reliable spells, (4) visual distinction, (5) extras.
- **The user makes creative decisions; Spellbound handles musical correctness.**
- **No DAW vocabulary or controls in the main UI** (no "bar", "BPM", "quantize", "low-pass", "delay"). Technical terms appear only inside an optional fine-tune area.
- **Play over theory.** Never require music-theory knowledge. Every offered choice is pre-curated to be compatible, and choices must be audibly distinct.
- **User time is scarce (~12 h total).** Specs must call out every point needing human input (listening, assets, decisions) and keep those asks small and batched.
- **Do not silently decide PRD §13 open questions.** Surface them with a recommendation and wait for approval.
- **Out of scope** (PRD §7): DAW features, accounts/back-end, generative-AI music APIs, large libraries, saving/sharing (stretch), mobile polish.
- **$0 asset budget.** No unlicensed audio, no purchased packs, commissions, paid APIs or subscriptions. Use CC0 or properly attributed CC-BY assets only, verified per asset. Record the source and license of every audio asset in `docs/audio-licenses.md`.
- **PRD vs specs:** the PRD holds product intent only. Technical detail lives in `.kiro/specs/<feature>/`. If a spec implies a change in product intent, propose a PRD edit; don't make it silently.
- **Sequencing:** audio feasibility is validated before grimoire/visual work begins.

## Enchanted Instrument milestone (spec: `enchanted-instrument`)
- The default route's journey is Grimoire → Create → Build → Enchant (optional) → Cast → Replay (PRD v0.11 §3a). Moods are chord loops in E major ending on Bsus4 → B (`MOOD_LOOPS` in `music.ts`); spells apply to the melody only (its own sampler path in `demo.ts`).
- Since the "Restore the joy of building music" Milestone 1 (owner request): Create records the user's own two-turn melody over an atmospheric foundation (Hear → Perform → Capture → Loop → Keep or Retry); the Seed_Phrase is only the "Play me one" fallback. Build invites a tapped beat (Skip brings a ready groove). The guitar step is set aside until Milestone 2's playable second voice.
- Colour and Bass (PRD §3) are not part of this milestone's route.
- `docs/PRD.md` is not edited by this spec's tasks; proposed PRD edits wait for owner approval.
