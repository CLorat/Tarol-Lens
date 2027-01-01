# Changelog

All notable changes to Tarol Lens: the npm package `@clorat/tarol-lens` and the NuGet package `Tarol.Lens`. The format follows Keep a
Changelog; versions move in lockstep with Tarol. A pre-release has the section of its version.

## [Unreleased]

## [0.8.0]

The first version meant to be installed; its first pre-release is `0.8.0-beta.9`, built with the Tarol of that version (lockstep).
A pre-release is built with the Tarol of its own version; `0.8.0-beta.10` needs at least that one, whose reaction worker leaves out what is slow.

### In 0.8.0-beta.18: plans and places

Built with Tarol `0.8.0-beta.18`.

- Reads and plays models with `PlanSheets` and `PlaceOnPlan`, lists and entries on a plan, commands on a row, and the filters `placeOf` and `placeSheet`.
- A plan is shown as its sheets, a place as where it is (*on “Ground floor”, 25 % from the left, 50 % from the top*), on the timeline, in the picture and in
  *Play*. In *Play* a plan has a line for each sheet, and a place is pointed at; *As if …* offers the plans that were recorded, and *on no plan*.
- What a plan and a place must keep to is checked as the product does. Whether an uploaded picture is there, and how large it is, only the product says; the
  lens says that and doesn't count it as agreed.
- The inspector says how many sheets a plan may have, whose plans a place may be on, which commands place, move and take off, and that the pictures are kept.
- A command about one row of an entity (a dent of a bike) is compared row by row, and an event of a row that was there is told from that of another one.
- Recorded tests: a plan, a place and the row a command is about can't be given in a test yet. Such a step is a comment, and the rest goes on.
- Recorded browser tests: a click on a plan is a click at the same spot, keys are pressed again, and dragging is said. A section that somebody opened
  (*Not placed yet*) is found again; the recorded step could not run.
- *Changes* shows when a plan, a place or a text may hold something else, and the fields of entities; such a version was left out as if nothing had changed.
- *Play* offers every command somebody may run: after the ninth they were left out without a word.
- A command that isn't given what it needs is refused with `Required`, in *Play* and in the comparison; the model allowed it, or took a thing off its plan. What a single
  value may be (`length`, `range`) is among what isn't compared, and what the product refused has no effect on what is compared after it.
- A row that is gone doesn't leave its number to the next one: the comparison mixed up two rows, and *Play* could not open a form for them.
- *As if …* and *Deliver again* say that a product has no reactions, instead of a `NullReferenceException`.

### In 0.8.0-beta.17: formatted texts, and who did what at the same moment

Built with Tarol `0.8.0-beta.17`.

- Reads and plays models with `FormattedText`, `mark(…)` and `reads … at` a stored field. A model with `mark` stopped the lens.
- A formatted text is shown as its words, on the timeline, in the picture and in *Play*. In *Play* and *As if …* it is written line by line, a paragraph
  each, and `startedFrom` is filled with the mark of the text that is there.
- What plain paragraphs must keep to (length, hidden characters) is checked as the product does. Whether a new heading, list, link or picture is allowed
  only the product says; the lens says that, with the reason, and doesn't count it as agreed.
- `tarol-lens test` gives a text as its words, as the generated .NET tests do.
- A refusal says which input and which part of a text it is about (*refused: Text.NotAllowed in text, at “Too deep”*).
- The inspector says what a text may hold, what of it is looked up in C# (`KnownTargets`), what a command reads through its aggregate, and that its
  pictures are kept.
- Recorded tests: what was typed into an editor of formatted text is there as words. A chosen file is a comment now; it was a step that could not run. What a
  test can't name (the mark of a stored text, looks) is a comment too. What follows from such a step is left out as well, and said: the test used to go on
  as if it had happened, and then failed on a correct product.
- Two changes at the same moment keep their own events, also when both are about one thing and only one of them is saved. They could be swapped, which
  showed as a difference between product and model. They stand in the order in which they saw each other. On PostgreSQL a change could also be shown
  before its events were readable, and looked as if it had recorded nothing.

### In 0.8.0-beta.16: the new words of the language

Built with Tarol `0.8.0-beta.16`.

- Reads and plays models of Tarol-Language `0.8.0-beta.16`: `isRole(…)` in a guard, an event that reads what an older event of another name stored,
  and fields that are copied or get an enum's member. A model with `isRole` stopped the lens. How an event reads that is written in C# is said, not
  guessed.
- The inspector says what a command's form says, which columns of a list are searched, which one the page's list doesn't show, and what an event was
  called before.
- On npmjs.org a beta is now `latest`, so `npm install` without a version gets the newest one; it got `0.8.0-beta.12` until now.

### In 0.8.0-beta.15: a lockstep release

The same lens as `0.8.0-beta.13`, built with Tarol `0.8.0-beta.15`, whose lists show a change within milliseconds also while another transaction
is open. `0.8.0-beta.14` was prepared, but never published: this release takes its place.

### In 0.8.0-beta.13: commands that ask for a fresh sign-in

- Reads models of Tarol-Language `0.8.0-beta.13`: a command with `signIn within 5 min …` says so in the picture.
- The people of the lens signed in just now, at the host's time and with every second factor, so such a command runs on the stage and in tests. It
  answered 403 (`Auth.NoSignInTime`) for everybody the lens named. A product whose own sign-in says when it was (`auth_time`) is believed.
- `Tarol.Lens` is on nuget.org and `@clorat/tarol-lens` on npmjs.org, from 0.8.0-beta.12 on; GitHub Packages keeps both.
- The packages name their repository as GitHub does, `CLorat/Tarol-Lens`.

### In 0.8.0-beta.12: large models start at once

- How the model changed in git is read when somebody opens *Changes*, no longer before the product starts: every version has to be loaded and
  checked, which took a large model with a long past minutes. A process of its own does it, and shows each version as soon as it is read.
- Stopped while the product still starts, `tarol-lens live` ends the product too. It went on alone until now.
- The open view's name stays readable while the mouse is on it.
- `tarol-lens show` says which errors a model has without a stack trace.

### In 0.8.0-beta.11: windows of their own, and dividers

- Every person, every system outside, the picture, the waiting work and the timeline can stand in a browser window of its own (*Own window*), so
  several people and the whole picture are in sight at once, on one screen or more. A person's window goes on where the pane was, and back.
- The lines between the parts can be moved, with the mouse or the arrow keys, and are remembered.
- *Reload* reads a person's page again where it is, instead of at its start. It is in reach beside every person now.
- The waiting work stands in columns when it has the room.
- The product's page reaches the browser without `Cross-Origin-Opener-Policy`: with it, a window would lose the lens that opened it.
- `@clorat/tarol-design` is part of the viewer. `THIRD-PARTY-NOTICES.txt` now lists what the build put into the viewer; `clsx` was missing.

### In 0.8.0-beta.10: people without a sign-in, and calls that wait

- Several people on the stage also work with a product whose development host takes every request for one person: without `page.as` the lens tells
  the host who sits in each pane, with the roles of `people`, in the tenant the product gives. Everybody was that one person before. Who signed in by
  hand in a pane stays who they are.
- While a call to a system outside waits for its answer, everything else goes on, and *Run all that is due* no longer stops at it. Four calls of the
  same effect run at once, a fifth says that it waits for room.
- *Product and model agree* no longer reports a difference for what was there before the page was opened, for what follows from it, or for what C#
  decides: the page names what it did not compare, and why. A refusal such as `InvoiceState.NotAllowed` counts as agreement, and a refused
  second click is no longer held against the first. A reaction whose cause the page didn't see is shown once.
- What the product sends to a system outside scrolls in itself when it is long, such as a prompt: the answers stay in sight.

### In 0.8.0-beta.9

#### Added

- `tarol-lens test`: plays the tests of a model on the running product, over its own API, in a tenant and at a time of their own. It says
  why a test can't be played instead of skipping it. Exit code 1 when one fails.
- `tarol-lens live`: the running product beside its model, with time standing still and workers waiting for a click. A test can be
  watched step by step, and all of them played. It opens at `http://lens.localhost:4800`; with `127.0.0.1` a browser may keep a product's cookies back.
- `tarol-lens live` puts several people on one stage: each has the product's page at an address of their own (`ada.lens.localhost`) and stays signed in
  there, one at a time or side by side. The timeline has a line for each. `people` in `tarol-lens.json` says who, else the model.
- Systems outside the product, such as a payment service, played by the lens: `systems` in `tarol-lens.json`. A call of the product waits for the answer
  you choose; what the system sends goes through the product's own webhook, signed. The lens gives the host the address and a secret made for the run.
- The picture and the timeline show changes that are written by hand and that the model doesn't name.
- A recording can be corrected and saved as a test of the model, `model/scenarios/<name>.tarol`, and played at once: write what should have
  happened, and the test fails until the product does it. The model's checks read along while you type.
- After a test played, go on by hand: the recording starts `from` that test.
- The tests play the new words of the language: `person rita: Rider` (people have the roles the model declares), `then waits`, `then runs`,
  `then emits Issued { … } -> bill` and `from OtherTest`. The recorded test uses them.
- `tarol-lens show`: one or more models as maps, flows, lifecycles, traces, access, changes and code.
- `tarol-lens.json` in the product's repository says how it starts.
- `Tarol.Lens` on NuGet: the probe for a host the lens doesn't start (Aspire, the IDE). It attaches only in Development, to a lens on the
  same machine.
- The skill `tarol-lens` for coding agents, in both packages.
