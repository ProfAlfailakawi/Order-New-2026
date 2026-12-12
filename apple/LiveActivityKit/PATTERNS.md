# The shared patterns (plan section 7)

Phase 3. Ten patterns, built once. Models are pure (Foundation only) and tested with `swift test`; the views draw a model on seven
surfaces. Nothing is mounted in an app yet and no app target lists these files: an app adopts them in its own PR.

| # | Pattern | Model (`LiveKitPatterns.swift`) | View (`LiveKitPatternViews.swift`) |
|---|---|---|---|
| 1 | Long job | `LiveLongJob` (named stages, percentage, ready, stale-aware) | `LiveLongJobView` |
| 2 | Shared card | `LiveSharedCard` (participants count, completed count, status; `fingerprint`) | `LiveSharedCardView` |
| 3 | Queue waiting for you | `LiveQueue`, `LiveHeatPolicy`, `LiveHeat` (3 bands) | `LiveQueueView(... action:)` |
| 4 | Approval path | `LiveApprovalPath` (stations, current lit; tracking only) | `LiveApprovalPathView` |
| 5 | Deadline counter | `LiveDeadline`, `LiveDeadlineZone` (comfortable, near, overdue) | `LiveDeadlineView` |
| 6 | Audio | `LiveAudio`, `LiveSleepTimer`, `LiveAudioControl` | `LiveAudioView(... control:)`, `LiveAudioGlyph` |
| 7 | Handoff to the widget | `LiveWidgetNext`, `LiveHandoff.plan` | model only |
| 8 | Broadcast | `LiveBroadcastChannel`, `LiveBroadcastGate`, `batches` | model only |
| 9 | Stand mode | `LiveStandScale` | `LiveStandView`, surface `.stand` |
| 10 | Priority chip «و2 غيرها» | `LivePick.chip` (calm charter) | `LivePriorityChip`, `summary.withChip(from:)` |

## One renderer, one hero
Every model gives `summary(now:english:) -> LivePatternSummary`: exactly one `hero` (the big element), a `title`, a `footnote`, a
`compactValue` of a few characters, a `tone` and a `LiveProgressData`. `LivePatternView` draws it on every `LiveSurface`:

| Surface | What it shows |
|---|---|
| `lockScreen`, `expanded` | symbol (or the ring/badge), title, hero, footnote, chip, the progress shape, then the app's `accessory` |
| `compact` | the symbol on one side, `compactValue` on the other. No words. `compactGlyph` replaces the value for done and overdue |
| `minimal` | one symbol |
| `alwaysOn` | the Lock Screen layout, black, colours at 65% |
| `small` | symbol (or ring), hero, a thin shape. No title, no footnote (Smart Stack, `.liveSmallFamily()`) |
| `stand` | the hero fitted by `LiveStandScale.heroSize`, the same shape, the accessory |

At accessibility text sizes (`DynamicTypeSize.isAccessibilitySize`) the footnote goes. Text is capped at `accessibility1`.

## The app's identity: `LiveTheme`
`LiveTheme(accent:symbol:progress:warm:hot:done:)`. The symbol is an SF Symbol name and the colours are the app's own: no image, so no
logo can enter the card. `progress` is one of the nine shapes of section 4.2:

| `LiveProgressStyle` | Shape | Reads from `LiveProgressData` |
|---|---|---|
| `dotsTrail` | dots with the symbol travelling on them | `resolvedFraction`, `steps` |
| `heatTiles` | three tiles that heat | `heat` |
| `giantRing` | ring with the hero inside | `resolvedFraction` |
| `orbitRing` | thin ring, moon, symbol inside; the moon stops red when `stuck` | `resolvedFraction`, `stuck` |
| `severityBadge` | coloured badge with the symbol | tone |
| `drainGauge` | gauge that drains | `resolvedFraction` (what is left) |
| `timelineNow` | line with a «now» mark | `markFraction` |
| `audioWave` | still bars, flat when paused | `resolvedFraction`, `active` |
| `numberedSteps` | numbered circles, the current one lit | `steps`, `step`, `returned` |

Any style can draw any pattern; the pairing in the plan (table 4.2) is the app's choice.

## Rules the patterns keep
- **Never lie.** A long job never shows a frozen «0%» (it shows «2/5» until a real number exists) and never «100%» before `isReady`.
  A number past its stale date is drawn old (dimmed, «Last update is old») and, much later, hidden. A deadline or sleep timer never
  shows `0:00`: it becomes «Past due» or ends. `LiveDeadline.nextZoneChange` and `LiveQueue.nextHeatChange` give the one date at
  which the app or server must send the next update; `mustRewriteBy` the date before which the card must be rewritten or ended.
- **Tracking only for anything payment-adjacent.** No model has an action, a link or an amount. The only action slots are the
  queue's `action` and the audio `control`; the app decides what goes in them, and a payment button never does.
- **No names.** Shared card and queue hold counts. The broadcast channel id and the widget kind are static labels (the same check
  as a metrics kind: a name or an id is refused).
- **Audio makes no sound.** `LiveAudioView` takes `control: (LiveAudioControl) -> some View`. The app returns
  `Button(intent: PlayPauseIntent()) { LiveAudioGlyph(...) }` for each, with its own `LiveActivityIntent` (`AudioPlaybackIntent`
  where the app must start playback from the Lock Screen). Controls that cannot work (no next item) are not drawn.
- **No continuous motion.** The shapes are still. Numbers roll (`contentTransition(.numericText())`).
- **Right to left.** The language sets the direction; Latin digits in both languages. Positions, alignments and offsets mirror
  by themselves in SwiftUI; the ring is drawn left to right and mirrored once on purpose (see the comment in the source).

## Adopting a pattern in an app (per-app work, later)
1. Add `LiveKitPatterns.swift` (and `LiveKitPatternViews.swift` to the widget extension) to the targets by relative path.
2. Build the model from what the app knows; call `summary(now:english:)`; pick the surface from the ActivityKit region
   (`DynamicIsland` leading/trailing -> `.compact`, expanded -> `.expanded`, the Lock Screen -> `.lockScreen`; `LiveFamily` for `.small`).
3. Pass the priority engine's pick (`pick:`) so the chip shows when other moments wait.
4. Attach the gallery (see `GALLERY.md`).

## Not verified yet
Compiled on macOS (SwiftPM, Swift 5 and 6 language modes) and for iOS (`xcodebuild`, generic iOS). Rendered on macOS with
`ImageRenderer`. Not run on a device or an iOS simulator, not placed inside a real `ActivityConfiguration`, and the Apple
documentation for broadcast channels (iOS 18), tinted and clear styles, and update budgets was not re-read in this phase.
`LiveBroadcastGate` is a pure decision about when one batch goes out; the sending is server work.
