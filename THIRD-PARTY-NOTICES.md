# Third-party notices

Code and ideas from other projects that IONEXA carries, with the notice each
licence asks for. The Apache License 2.0 text is in
`docs/licenses/Apache-2.0.txt`.

## Open Ultron — Apache License 2.0

The Assistant's orb (`src/lib/assistant/orb/neural-orb.ts`,
`src/lib/assistant/orb/orb-states.ts`) is ported from Open Ultron's frontend
(github.com/codeWithNitish01/OpenUltron), changed for IONEXA: the import path,
the accent it is tinted to, and the reply-stream status frames and demo tour
left out. The Assistant's order of "instant commands before any model" and the
open palm as "stop" are Open Ultron's ideas, written anew in
`src/lib/assistant/decide.ts` and `src/lib/assistant/gestures.ts`.

Open Ultron's NOTICE, as it asks:

> Ultron (Open Ultron)
> Copyright 2026 Nitish (https://github.com/codeWithNitish01)
>
> This software is a derivative work based on OpenJarvis
> (https://github.com/open-jarvis/OpenJarvis), used under the Apache License,
> Version 2.0.
>
> OpenJarvis
> Copyright The OpenJarvis Authors and contributors.
> Developed at Hazy Research and the Scaling Intelligence Lab, Stanford University.
> Authors: Jon Saad-Falcon, Avanika Narayan, Robby Manihani, Tanvir Bhathal,
> Herumb Shandilya, Hakki Orhun Akengin, Gabriel Bo, Andrew Park, Matthew Hart,
> Caia Costello, Chuan Li, Christopher Re and Azalia Mirhoseini.
> Paper: "OpenJarvis: Personal AI, On Personal Devices", arXiv:2605.17172.
>
> Open Ultron is an independent project and is not affiliated with or endorsed
> by the OpenJarvis authors or Stanford University.

IONEXA is not affiliated with or endorsed by Open Ultron, the OpenJarvis
authors or Stanford University. Neither project's names are used for the
Assistant: each person names their own.

## MediaPipe Tasks Vision — Apache License 2.0, Google

The hand landmarker that reads both hands from the camera, in the browser, by
`src/components/assistant/use-hands.ts`; and the same library inside the IOWork
app, placed there by `apps/iowork/desktop/scripts/fetch-hand-tracker.mjs`
(version 0.10.14, checked against its published checksum).

On the web (npm `@mediapipe/tasks-vision`, version 0.10.32 since 2026-12-31) the
library, the hand model (`public/models/NOTICE-hand-landmarker.txt`) and the
selfie segmentation model (`public/models/NOTICE-selfie-segmenter.txt`, also used
by `src/components/assistant/use-person-glow.ts`) are served from IONEXA's own
domain. Nothing from the camera leaves the device. The version is held there on
purpose: later ones send usage figures to Google
(`scripts/tests/video-background.test.mjs`).

## sysinfo — MIT

The IOWork app reads how busy the computer is (processor, memory and disk
totals) with the Rust crate `sysinfo`, version 0.37.2, by Guillaume Gomez, MIT
License (load.rs in the agent crate, `apps/iowork/agent`).

## Weather — MET Norway, CC BY 4.0

The Assistant's weather (`src/app/api/assistant/weather/route.ts`,
`src/lib/assistant/weather.ts`) is from the Norwegian Meteorological Institute
(api.met.no), licensed CC BY 4.0. The credit is on the screen beside it.

The place comes from the browser's time zone, through the coordinates in the IANA
time zone database (`src/lib/assistant/zone-coords.ts`), which is in the public
domain.

## Not used

A third project from the same search, a voice assistant with webcam hand
tracking, carries no licence, so none of its code is used; the hand-control
code here is IONEXA's own.

## Beat-sync editing — techniques, not code (the Auto Edit)

The Auto Edit's brain (`src/lib/editing/cine.ts`) was written here, but its
approach follows well-established open-source beat-sync editors, none of whose
code is copied:

- **Onset detection by energy flux.** Beats are found as peaks of the
  half-wave-rectified loudness increase (the "onset envelope"), not of the raw
  level, so a long loud note is not mistaken for a hit — the method librosa's
  `onset_strength` and the lightweight `lwbd` detector (used by `moritzef/
  AutoCutter`, MIT) use. Re-implemented from the description, in our own code.
- **Source alternation with no A-B-A-B.** The clip for each shot is never the
  same as the last and the least-used source comes next, the giveaway of an
  automatic cut that Beatcut and similar editors (e.g. `ZiadAbdelkarim/
  beat-synced-edit`) call out and avoid. Our `pickClipOrder` is our own code.
- **Strong cuts on real energy.** The flash/whip lands on the loudest onsets
  (top of the strength distribution), not every N-th cut — "beats, energy and
  scenes" as beat-synced-edit puts it.

IONEXA is not affiliated with or endorsed by any of these projects, and copies
no code from them.
