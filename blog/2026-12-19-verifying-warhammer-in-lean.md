---
layout: post.njk
title: Can you formally verify Warhammer 40k? I am trying with Lean
description: I have never written Lean before. I asked an agent to formally verify the Warhammer 40k 11th edition rules anyway, and it has already found a few real ambiguities.
date: 2026-12-19T10:00:00-08:00
tags:
    - warhammer
    - lean
    - formal-verification
    - ai
---

I have never written a line of [Lean](https://lean-lang.org/). I am a programmer though, and I play a lot of [Warhammer
40k](https://warhammer40000.com/), which has a LOT of rules. Just counting the regular game (no Legends or [Forge World](https://www.forgeworld.co.uk/)), there are:

- 280 numbered core rules
- 23 factions
- 1,087 datasheets (the rules card for each unit), with about 4,500 abilities between them
- 1,219 model stat lines, each with Move, Toughness, Save, Wounds, Leadership and Objective Control
- 5,341 weapon stat lines, each with Range, Attacks, Skill, Strength, AP and Damage (plus their own special rules)
- 825 different keywords, which a lot of other rules use to decide what they affect
- 256 detachments, with 269 detachment abilities
- 1,203 stratagems
- 817 enhancements
- 1,325 points entries
- 60 mission cards (6 deployments, 25 primary missions, 18 secondary missions, 5 dispositions and 6 twists)
- 45 terrain layouts in the [Event Companion](https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/)

And almost any of those can interact with any other one in a game. So on Thursday I asked an agent this:

> Start formulating and verifying with lean 11th edition rules.
>
> I am NOT an expert (or even familiar with Lean) so any questions you have for me need to be presented in a way I
> will understand, I am a programmer though.
>
> See if you can formally verify the warhammer rule set.

Then I gave it the goal `formally verify Warhammer 40k 11th edition` and let it run.

Part of what got me going was [Richardson Dackam](https://x.com/RichardsonDx) formalizing all of [Canadian federal law](https://github.com/richardsondx/lean-canadian-law)
in Lean, which found thousands of references in the law that point nowhere. If you can do that to the law, why not
Warhammer? So I asked him:

{% tweetThread "lean_richardson" %}

That second reply from him is pretty much the whole idea. Every time the agent has to guess what a rule means just to
write it down, it has found a problem with the rules.

## What is Lean?

[Lean 4](https://lean-lang.org/) is a programming language and a proof assistant. You write functional code, and you
can write theorems about that code that Lean checks for you. If a theorem compiles, it is true for every possible
input, not just the inputs you happened to write tests for.

The way I think about it as a programmer:

- A `def` is a function
- A `structure` is a record
- A `theorem` is like a test that covers every input at once

That last one is what makes it interesting for a rules system. A unit test tells you 20 dice rolls do what you expect.
A theorem tells you something is true for every Strength and Toughness value.

## The first thing it found

The first thing the agent modelled was the hit and wound rolls, and within a few minutes it had found something.

The wound table (rule 05.02) has rows that overlap. At Strength 4 against Toughness 8, both "Strength lower than
Toughness: 5+" and "Strength half or less of Toughness: 6+" apply. So which row wins? This is the actual Lean:

```lean
def woundTarget (reading : Reading) (s t : Nat) : Nat :=
  if 2 * t ≤ s then 2
  else if t < s then 3
  else if s = t then 4
  else if reading = .specificFirst ∧ 2 * s ≤ t then 6
  else 5

theorem disagreement_iff (s t : Nat) (hs : 0 < s) :
    woundTarget .specificFirst s t ≠ woundTarget .printedOrder s t ↔ 2 * s ≤ t := by
  simp [woundTarget]
  (repeat' split) <;> omega
```

That theorem says that for every positive Strength, the two readings give a different answer exactly when Toughness
is at least double the Strength. Not just for the cases we checked, for all of them, and the proof is three lines
([`omega`](https://lean-lang.org/doc/reference/latest/Tactic-Proofs/Tactic-Reference/#omega) is a built in decision procedure for integer arithmetic, I did not know that was a thing).

| Reading                    | Needed for S4 vs T8 | A roll of 5 |
| -------------------------- | ------------------- | ----------- |
| First matching row         | 5+                  | Wound       |
| Most specific matching row | 6+                  | Fail        |

Everyone plays it as the more specific row (6+), and that's the right call. But Lean doesn't know what is "obvious",
so every ambiguity has to be written down. The project keeps both readings and proves exactly where they differ, and
that ended up being the pattern for the whole thing.

It also has a little command line tool, so you can ask it directly:

```text
$ lake exe lean-40k wound 4 8 5
05.02  Strength 4, Toughness 8, die 5, net modifier 0
  Narrower row first  6+  failed wound roll
  First matching printed row  5+  wound
  The rows overlap here. This comparison does not settle the intended ruling.
```

If you lay out every Strength from 1 to 12 against every Toughness from 1 to 14, 49 of the 168 cells change depending on
which reading you pick, and they are exactly the ones the theorem says they should be.

<figure>
    <img src="/assets/images/blog/lean-40k/wound-disagreement.png" alt="A grid of Strength against Toughness showing the 49 cells where the two wound table readings disagree" loading="lazy" />
    <figcaption>Every highlighted cell is a spot where the two readings disagree. Each cell was checked against the Lean code.</figcaption>
</figure>

## It caught its own mistakes too

A few things were wrong early on, and the proofs are what caught them:

1. The first version used a number type for the die where a 6 could wrap around to 0. That got replaced with named
   faces (`.one` to `.six`) before anything else was built on it.
2. Snap Shooting was modelled wrong. It only checked which rolls hit, but under rule 15.09 a Snap Shooting 6 hits and
   is never a critical hit, so it can't trigger Lethal Hits. There is now a separate proof for that.
3. While checking that, it found that the June PDF is missing the Snap Shooting restriction that is in the official
   web rules. Both are recorded, and it uses the web wording by default.

## Some fun results

Once hits, wounds, saves and damage were in, it started working out real interactions. For example, one Necron gauss
scalpel shot into five T'au Stealth Battlesuits. Lean went through all 216 combinations of hit, wound and save dice:

- Normal shooting does damage in 27 of 216 cases (1 in 8)
- Snap Shooting does damage in 9 of 216 cases (1 in 24)

The difference is Lethal Hits. Normally a 6 to hit skips the wound roll, but with Snap Shooting that 6 still has to
roll to wound.

<figure>
    <img src="/assets/images/blog/lean-40k/gauss-216.png" alt="Two grids of 216 dots each, with 27 lit for normal shooting and 9 lit for Snap Shooting" loading="lazy" />
    <figcaption>Each dot is one combination of hit, wound and save dice. Lit dots cost the Stealth Battlesuits a wound.</figcaption>
</figure>

A few other things it has proved so far:

- The survivors' wounds plus all the recorded losses always add up to the starting total, for any sequence of damage
  (including ignored damage, overkill and wiping the unit)
- Four 25 mm bases can pass both of the printed coherency distance checks while actually being two separate pairs, and
  moving one pair 25 mm closer fixes it
- Each player gets exactly two core CP per battle round, before spending or bonus CP
- A unit can Deep Strike into the enemy deployment zone in round two, but a gap of exactly 8" from the enemy still
  fails

## Can you trust the proofs?

A build passing isn't the same as it being right, so the agent added a few more checks:

1. The build treats warnings as errors, so no `sorry` (Lean's "trust me, I'll prove it later") can get through.
2. It checks that every proof only depends on Lean's three standard axioms and nothing custom.
3. Every theorem gets exported and re-checked by [lean4lean](https://github.com/digama0/lean4lean), which is a
   separate implementation of the Lean kernel.
4. It uses [Semantica](https://github.com/richardsondx/semantica) (also from Richardson) to compare two written readings of the same rule
   and find the exact case where they disagree.

The big caveat (and the project is very clear about this) is that a passing proof only shows that the results follow
from how we encoded the rules. It doesn't show that the encoding matches what the book says. Turning English rules into
Lean is still the hard part, and that part needs a person reading the source.

## Where it is at

The agent has been running for about two days (with a few pauses). It uses smaller "Luna" subagents for the simple,
well defined stuff like looking up sources, parsing CSVs and writing focused test cases, while the main agent does the
thinking. I'm also tracking it for [SR&ED](https://www.canada.ca/en/revenue-agency/services/scientific-research-experimental-development-tax-incentive-program.html) since it really is experimental development.

<figure>
    <img src="/assets/images/blog/lean-40k/progress.png" alt="A progress snapshot showing proof counts and coverage of core rules, stratagems and enhancements" loading="lazy" style="max-width: 560px; margin-inline: auto; display: block" />
    <figcaption>Where things stood on 19 December. Proofs, data and source links are counted separately.</figcaption>
</figure>

As of today:

- About 67,000 lines of Lean across 325 files, with 3,270 named theorems
- The last full verification run checked 3,033 public theorems and 2,016 generated claims (from 109 programs). The
  newer theorems will get picked up in the next run
- About 1,700 [Python](https://www.python.org/) tests on the data side, plus a [SQLite](https://sqlite.org/) catalogue that traces every rule and price back to its source
- All 1,219 model stat lines and 5,341 weapon stat lines mapped
- All 280 core rules have direct source links, but only 262 of 1,203 stratagems and 72 of 817 enhancements do

That last line is the honest one. The core rules are covered and the long tail of faction rules is not. The current
open question is a good example of why. A Succubus has a 4+ invulnerable save and a stratagem can give her a 5+. On a
roll of 4, does she keep the better save or does the stratagem replace it? Lean checks both, but the rules don't say.

## A rules chatbot in the browser

There is also a proof of concept web app that runs entirely in the browser, which I think is the most interesting part:

1. A tiny 134k parameter model running in [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) works out what
   you are asking
2. The rules catalogue loads with SQLite compiled to WASM ([sql.js](https://github.com/sql-js/sql.js))
3. The verified Lean rules run in the browser too (Lean compiled to [WebAssembly](https://webassembly.org/))
4. A local [Qwen2.5](https://github.com/QwenLM/Qwen2.5)-3B model running on [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) through [WebLLM](https://github.com/mlc-ai/web-llm) explains the answer

The language model never decides the answer, it only explains what the verified rules returned. No API keys and no
server. It is very much a proof of concept, but I like where it is going.

## So can you?

Partially, yes, and the parts that are verified have already turned up real ambiguities in the rules. Fully, I don't
know yet. The project's own answer to "proofs needed for the whole game" is "Unknown", and I appreciate that it says
that instead of making up a number.

The repo isn't public yet, but I'll do a follow up when it is and when stratagem coverage is further along. If you know
Lean, or you are a judge who loves rules edge cases, I would love to hear from you.

Related posts:

- [I built a changelog for Warhammer 40k balance updates](/blog/2026-12-19-warhammer-update-log/)
- [Projecting Warhammer maps onto the table with a $22 computer](/blog/2026-12-19-warhammer-map-projector/)
