# ElevenLabs generation log — sponsors/elevenlabs/

> Repository copy. The account e-mail and the Drive folder / file IDs are left out here; the full log is in the crew Drive folder. See the addendum at the end for what changed after this log was written.

- Spec / browser brief: `BROWSER_BRIEF.md` (narration N1–N4 + SFX S01–S12).
- Status: **DONE — browser batch 2026-12-07 12:33–13:03 KST, 16/16 generated, downloaded, and uploaded to Drive.** Local copies in `narr/` + `sfx/` (same filenames, MD5-verified against the browser downloads).
- Account: Creator plan (studio owner account). Credits 93,349 → 93,133 (used 216). No plan / subscription / payment change.
- Voice: Amara — Warm Storytelling Voice (`Lp5SU1ckjyd2NepgKkhH`), Eleven v4, MP3 44.1 kHz, stability 0.5 / similarity 0.75 / style 0 (browser defaults). SFX: Sound Effects v3, MP3 44.1 kHz, auto-enhance off, 1 take each.
- CLI history (stopped per Aldol 2026-12-07 12:29): `status` = connected; one `estimate_only` call for N1 (27.998 credits / $0.0051, 1 take) — nothing generated, nothing charged; flow `J5CfZPny4QoCjmqYta4V` created and unused. No CLI audio exists.

## Narration — ⚠️ DURATION DEVIATION: all 4 lines run 2.5–2.9 s, over the ≤ 1.5 s spec

ffprobe durations (not the browser player's rounded 0:02 display). Silence analysis
shows only ~0.07–0.19 s of silence at the ends, so the spoken lines themselves are
~2.5–2.9 s — Amara's storytelling pace is slower than the 1.5 s budget allows for
5–7 word sentences. No trimming can fix this; a re-take would need a faster voice
setting or shorter scripts. Decision pending with Aldol — files are uploaded as-is.

| File | Bytes | Duration (ffprobe) | MD5 |
|---|---|---|---|
| `narr-01-dot-to-line.mp3` | 61240 | 2.769 s | 06af39ede9ab7dab00231bc53818a9ff |
| `narr-02-line-to-face.mp3` | 63748 | 2.926 s | dd6397c22d96f0c3cf85b160edc07f76 |
| `narr-03-face-to-fold.mp3` | 59986 | 2.691 s | 42d42a1f0bdeee52e489fd9c5fb8f7d5 |
| `narr-04-dot-becomes-world.mp3` | 57061 | 2.508 s | 554202d7a91d671c83132309e90d5688 |

- N4 note: the browser's auto-transcription heard "dot" as Duts/Dots; a re-generation
  showed the same pattern, so the browser operator judged the pronunciation itself
  to be "dot" and kept take 1 (N4 includes 1 re-generation). **Confirmed by Aldol
  2026-12-07 15:56 KST ("일단 확정" — provisional; revisit if it sounds wrong in
  playtest).**
- All 4 MD5s are distinct; all 4 Drive sizes match the local bytes exactly.

## SFX — all 12 on target (except the three 0.4 s targets, see note)

| File | Bytes | Duration (ffprobe) | Target | MD5 |
|---|---|---|---|---|
| `sfx-01-start.mp3` | 20781 | 0.807 s | 0.8 s | aa6b71dc1fda76bf397c12f01576c449 |
| `sfx-02-pickup.mp3` | 13293 | 0.487 s | 0.4 s | def6ad2f6d91c8c65bbf9b220efdc3c5 |
| `sfx-03-dash.mp3` | 13293 | 0.487 s | 0.5 s | 286ab30d5239dd64f84713ffaa45e088 |
| `sfx-04-magnet.mp3` | 16173 | 0.607 s | 0.6 s | a6388a397b746238d378dd46b9b9749c |
| `sfx-05-shot.mp3` | 13293 | 0.487 s | 0.4 s | 3932d9ca1ed24a221caf1c770bed9ef2 |
| `sfx-06-cut.mp3` | 13293 | 0.487 s | 0.5 s | 46a11f67b89e53dc60fa01eb66422b45 |
| `sfx-07-face-close.mp3` | 20781 | 0.807 s | 0.8 s | ac96b4fec067427d4f9b329b4bb9bd4e |
| `sfx-08-hit.mp3` | 13293 | 0.487 s | 0.5 s | 3ff5ec14b80987f91492aa8466dca945 |
| `sfx-09-evolve.mp3` | 25389 | 1.000 s | 1.0 s | 2904102905204e90e7f5d7fd6a602bce |
| `sfx-10-fold.mp3` | 17901 | 0.687 s | 0.7 s | cd1e0d897beda4cbe398f29baa0d15f4 |
| `sfx-11-toast.mp3` | 13293 | 0.487 s | 0.4 s | a368d4a8d1287314097d20836e60cc13 |
| `sfx-12-voice-wave.mp3` | 25389 | 1.000 s | 1.0 s | 57f7b2ae04dd9086d0cd62c1287ad8d8 |

- Note: the three 0.4 s targets (S02/S05/S11) came out 0.487 s — the Sound Effects
  length slider's manual minimum is 0.5 s (0.4 s flips to auto mode). 0.09 s over,
  accepted as-is unless Aldol wants them re-cut.
- All 12 MD5s are distinct; all 12 Drive sizes match the local bytes exactly.

## Totals

- 16 files, 448,207 bytes total (narr 242,035 + sfx 206,172) — inside the ≤ 0.5 MB
  ElevenLabs allocation in ASSET_SPEC.md.
- Drive save: the crew handoff folder, `sponsor-assets-20261207/elevenlabs/`, `narr/` (4/4) + `sfx/`
  (12/12). Verified by Drive listing after upload.
  The browser task itself could not upload (native file picker never appeared, file
  grants refused); the upload was completed by the main agent via the Drive connector
  from the browser's downloaded artifacts, sizes re-verified.
- Excluded (do NOT generate): Ion landing 0.48 s (already exists, download blocked),
  Ark turret tension 0.5 s (already in a Drive ZIP). See BROWSER_BRIEF.md.
- Wiring is NOT done: `src/audio.js` is still WebAudio synthesis. Replacing the
  12 SFX hooks + `playVoiceWave()` with these preloaded MP3s is the next step,
  after the narration-duration decision.

## Addendum — 2026-12-07 evening (repository copy)

- **Wiring is done.** `src/audio.js` plays the 12 SFX and the 4 narration lines from
  these files, with the WebAudio tones kept as the fallback. The narration lines play
  over the 0D → 1D and 1D → 2D evolutions, as the fold begins, and on a win.
- **Landing sound recovered — `sfx/sfx-13-land.mp3`.** This is the "Ion landing 0.48 s"
  listed above as excluded. It was not generated again: Moa retrieved the original from
  the ElevenLabs history and uploaded it to the Drive `sfx/` folder at 20:15 KST.

| File | Bytes | Duration | Format | MD5 |
|---|---|---|---|---|
| `sfx-13-land.mp3` | 25946 | 0.480 s decoded (ffprobe container 0.522 s) | MP3 44.1 kHz, 128 kbps, stereo | 6d49e8bead6916c8fa51727189349329 |

  - Generation `iMow0QouNxpuG4OgjsgC`, model `eleven_text_to_sound_v2`, created
    2026-12-07 11:45:35 KST. The same generation ID is inside the file's own C2PA
    provenance tag (signed by Eleven Labs Inc.), which is how the file was matched
    to the original.
  - 17,170 of the 25,946 bytes are that provenance tag; the audio itself is 8,776 bytes.
    The tag is kept as downloaded.
  - The sound peaks at full scale and is audible for the first 0.21 s, so the game
    plays it at reduced volume.
- Totals with the landing sound: 17 files, 474,153 bytes (narr 242,035 + sfx 232,118) —
  still inside the ≤ 0.5 MB ElevenLabs allocation.
- **Four quiet effects raised, without re-encoding.** Measured as the loudest 100 ms of
  each clip, the hit, magnet, start and dash effects sat 12–26 dB under the rest of the
  set, so a hit was close to inaudible next to a fold. Their level was raised by adding
  to the `global_gain` field of every MP3 frame (1.5 dB per step, `tools/mp3_gain.py` at
  the repository root). The audio data is still the original encoder's: decoding before
  and after gives the same samples times a constant, size and length are unchanged, and
  running the tool with the negative step count gives back the original files byte for
  byte. The MD5s in the SFX table above are the originals; these four now differ:

| File | Change | Loudest 100 ms | Peak | MD5 now |
|---|---|---|---|---|
| `sfx-01-start.mp3` | +8 steps (+12.0 dB) | −36.2 → −24.1 dB | −14.7 → −2.7 dB | 98073e8d02fc3fdb201ff60def390885 |
| `sfx-03-dash.mp3` | +8 steps (+12.0 dB) | −36.3 → −24.3 dB | −20.9 → −8.8 dB | 3ca28ce10c5b8dbd1fb471778f49d103 |
| `sfx-04-magnet.mp3` | +11 steps (+16.5 dB) | −40.8 → −24.3 dB | −28.0 → −11.4 dB | db2ab274b2105b50b430f0cbee12cc20 |
| `sfx-08-hit.mp3` | +13 steps (+19.5 dB) | −44.2 → −24.7 dB | −24.5 → −5.0 dB | e6e9b9ad9a5b9742e39fa7bf967a991c |

  - The target was the level of the shot and pickup effects (−24 to −27 dB). The other
    nine were left alone: cut −29.5, toast −31.5 (played quietly on purpose), and the
    fold, landing, face-close, evolve and voice-wave effects at −18 to −20 dB.
  - These are measurements, not a mix made by ear. The set still needs a listen on
    real speakers.
