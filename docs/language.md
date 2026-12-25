# Scenarios in the language

The owner's idea (25 Dec 2026): put most of it in the language. This is a **proposal**; nothing in Tarol-Language is changed yet.
Labels: **[verified]** seen running, **[by reading]** read in the code, **[open]** not tried.

## The finding: a `test` is already most of a scenario

The first plan had a file format of its own for scenarios (JSON). It isn't needed. This is valid Tarol today, written by the lens from
a run with everything held (`tests/recorded.tarol`) **[verified]**:

```tarol
test Recorded {
  given StartRental { bike <- "B-12" } by ada at 2026-12-25T16:55 -> rental
  then emits Started { rider <- "ada"  bike <- "B-12" }
  later 1 d
  then emits MarkedOverdue { fee <- 50 }
  given ReturnBike on rental by ada at 2026-12-26T16:55
  then emits Returned { amountDue <- 94 }
  then reactions
  then emits Issued { rental <- rental  amount <- 94 }
}
```

People (`by ada`), a clock that only moves when told (`later`), reactions that wait (`given` leaves them, `then reactions` lets them run)
and what should have happened (`then …`): the same things the lens holds.

**So a scenario is a `test`.** One text in the product's `model/` folder, four ways to run it:

| | Runs on | Finds |
|---|---|---|
| the generated .NET test | the change pipeline, in memory | a broken rule. Exists **[verified]** |
| Play | the interpreter in the browser | what the model means. Exists **[verified]** |
| **on the host** | the running product through its API, held by the lens | storage, sign-in, lists, wiring, C# code. Exists: `tarol-lens test` **[verified]** |
| **through the page** | the same, with clicks | the page. The recorder writes this as a browser test today **[verified]** |

Without a change to the language, 407 of the 445 tests of three products pass on the running product, none fails, and 38 can't be played
([live.md](live.md)). **[verified]**

## What playing them showed

* **None of the words below is needed to play the tests there are.** They are needed to write down what the lens can do and a test can't.
* **The roles are missing most.** The player has to work out who may do what, and gives everybody enough. So no test can say "a rider may not do
  this", and nobody notices when they may. That speaks for `person ada: Rider` first (5 in the table).
* **Fifteen tests need code of the product**, such as a synchronisation that runs an internal command. They stay .NET tests.

## What the language would gain

Each addition is small, useful without the lens, and can come alone. In the order I would add them:

| | Today | Proposed | Also good for |
|---|---|---|---|
| 1 | `then reactions` runs all | `then runs IssueInvoice [on ride]`: one of them | tests of an order: what if the return comes before the timer has run? |
| 2 | – | `then waits IssueInvoice` | saying that something was set off without running it |
| 3 | – | `again Returned [on ride]`: delivered a second time | every reaction, proven safe against a second delivery |
| 4 | each test repeats its beginning | `from ThreeBikes`: starts where another test ended | shorter tests; the database state a scenario starts from |
| 5 | `by ada`, without a role | `person ada: Rider` in the context | tests that check access, which they don't today; the lens' tabs |
| 6 | – | `system Payments { may SettleInvoice }`, then `by Payments` | outside systems as somebody with rights of their own; a mock's buttons |

With all of them:

```tarol
person ada: Rider
person sam: Staff
system Payments { may SettleInvoice }

test ReturnedLate {
  from ThreeBikes
  given StartRental { bike <- "B-12" } by ada -> ride
  later 1 d
  then emits MarkedOverdue { fee <- 50 }
  given ReturnBike on ride by ada
  then waits IssueInvoice
  then runs IssueInvoice -> bill
  again Returned on ride
  then emits nothing
  when SettleInvoice on bill by Payments
  then state Paid of bill
}
```

A detail to settle on the way: `later 1 d` runs what is due at once. To see a moment in between, as the lens does, it needs a form that only
moves the clock.

## What stays out of the language

* **Clicks, pages, how the stage looks.** A scenario says what somebody does, not which button. That is why it survives a new page.
* **"As if" events.** A question asked while exploring, not something a test should rest on.
* **How a mock behaves badly** (late, twice, no answer) and mocks with a life of their own, like sensors. "Twice" is `again`; the rest is a
  small file or code beside the scenario.
* **How to start the product.** Aspire's job, or the script's.

## The way there

1. **Run today's tests on the real host.** ✓ 25 Dec 2026.
2. **Then the words**, one pull request each in Tarol-Language: grammar, checks, the generated .NET test, `docs/language.md`, the skill.
   `person` first, for the reason above, and because step B of the [plan](plan.md) needs it. Then `then runs` and `again`: the lens produces them
   already, and the recorder has to leave a comment where they are missing.
3. `system` when the lens has outside systems on the stage.

The generated .NET test runs on Tarol-Net's `ReactionTest`. It can move the clock without running anything (`Later`), but it only runs everything
that is due (`Drain`): running one reaction by name and delivering an event again are small additions there. **[by reading]**
