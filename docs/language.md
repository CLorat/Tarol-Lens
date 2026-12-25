# Scenarios in the language

The owner's idea, decided on 25 Dec 2026: put most of it in the language, and **a scenario is a `test`**. The first three words are in Tarol-Language
(D-81 to D-83 there) and come with the version after 0.8.0-beta.8: `person`, `then waits` and `then runs`. The rest is a **proposal**.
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

* **None of the words below was needed to play the tests there were.** They are needed to write down what the lens can do and a test can't.
* **The roles were missing most.** The player had to work out who may do what, and gave everybody enough. So no test could say "a rider may not do
  this", and nobody noticed when they may. That is why `person ada: Rider` came first.
* **Fifteen tests need code of the product**, such as a synchronisation that runs an internal command. They stay .NET tests.

## What the language would gain

Each addition is small, useful without the lens, and can come alone. ✓ = in the language after 0.8.0-beta.8. **[verified]**: the lens plays them on the
product, and each kind was seen to fail (`tests/wrong-people.tarol`).

| | Before | New | Also good for |
|---|---|---|---|
| 1 ✓ | `then reactions` runs all | `then runs IssueInvoice`: that one alone | tests of an order: what if the return comes before the timer has run? |
| 2 ✓ | – | `then waits IssueInvoice` | saying that something was set off without running it |
| 3 | – | `again Returned [on ride]`: delivered a second time | every reaction, proven safe against a second delivery |
| 4 | each test repeats its beginning | `from ThreeBikes`: starts where another test ended | shorter tests; the database state a scenario starts from |
| 5 ✓ | `by ada`, without a role | `person ada: Rider` in the context | tests that check access; the lens' panes |
| 6 | what a reaction created has no name | `then emits Issued { … } -> bill` | every test in which somebody goes on with it. Recording with the payment service showed it: Sam can't settle that invoice in a test |
| 7 | – | `system Payments { may SettleInvoice }`, then `by Payments` | outside systems as somebody with rights of their own; a mock's buttons |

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
  then runs IssueInvoice
  then emits Issued { amount <- 94 } -> bill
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
2. **`person`, `then waits`, `then runs`.** ✓ 25 Dec 2026: grammar, checks, the generated .NET test, `docs/language.md`, the skill. Tarol-Net's
   `ReactionTest` runs one reaction by name for it (N-52 there). The lens reads both languages, with these words and without them.
3. **`system`, a name for what a reaction created, and `again`** next. The lens produces all three already, and the recorder has to leave a comment
   where they are missing. The .NET test needs a change by a service in `ReactionTest`, and an event delivered twice. **[by reading]**
4. `from` with step C of the [plan](plan.md).
