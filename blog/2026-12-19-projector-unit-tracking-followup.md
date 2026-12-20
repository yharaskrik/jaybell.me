---
layout: post.njk
title: My model detector scored a perfect 1.0, then I showed it a photo
description: A follow-up on unit tracking for the Warhammer projector. A detector trained on simulated boards was perfect on simulated boards and fell apart on real photos, so we need our own dataset.
date: 2026-12-19T21:00:00-08:00
series: warhammer-projector
tags:
    - warhammer
    - opencv
    - raspberry-pi
    - ai
---

In the [projector post](/blog/2026-12-19-warhammer-map-projector/) I ended with unit tracking working in the simulator
and no idea whether it would work on a real table. Since then we have spent some time on it, still without the hardware.
Some of it went well, and one number made it clear what we need to do next.

There are three separate problems hiding in "track my units":

1. **Finding the models.** Where is every model on the table?
2. **Grouping them into units.** Which models belong together?
3. **Naming the unit.** Is that group my Necron Warriors or my Immortals?

Each one can fail on its own, so we tested them separately.

<figure>
    <img src="/assets/images/blog/projector-followup/overview.png" alt="Flowchart: the Pi release finds models in snapshots, optionally with an ONNX detector, tracks movement and groups using the army list, ranks identities and shows suggestions on the phone. Player corrections feed back in, and recorded examples train a candidate ranker that is only displayed for comparison" loading="lazy" />
    <figcaption>How the pieces fit together. The dashed box at the bottom is a ranker that only gets shown next to the normal suggestions, it never replaces them.</figcaption>
</figure>

## Finding the models

The first version found models with background subtraction: take a picture of the empty board, and anything that shows
up later is probably a model. That works until the lighting changes or someone's arm is in the shot.

So we trained a small detector. It's [CenterNet](https://arxiv.org/abs/1904.07850) style, which means it predicts the
centre of each model and how big it looks instead of drawing boxes around everything. It has about 60k weights and the
exported model is 685 kB. We picked that over [YOLO](https://github.com/ultralytics/ultralytics) because YOLO is AGPL.
It's trained in [PyTorch](https://pytorch.org/), exported to [ONNX](https://onnx.ai/) and run with
[OpenCV](https://opencv.org/)'s DNN module, which the projector already uses. The export only passes if OpenCV gives the
same output as PyTorch to within 0.001.

We don't have labelled photos of Warhammer games, so it was trained on 150 simulated boards with 1,904 models on them,
with 25 more held back for testing. On my laptop it takes about half a second per frame on one thread. I haven't
measured it on a Pi.

<figure>
    <img src="/assets/images/blog/projector-followup/detector.png" alt="Flowchart: gameplay photos and simulated boards are labelled, split by image, used to fit the detector in PyTorch, exported to ONNX, checked against OpenCV, scored on precision, recall and F1, and only then installed manually on the Pi" loading="lazy" />
    <figcaption>The detector pipeline. Right now only the simulated side has any data in it.</figcaption>
</figure>

The scores are [F1](https://en.wikipedia.org/wiki/F-score), which combines how many of the detections were real models
(precision) and how many of the real models it found (recall). 1.0 is perfect.

| Test                         | Method                  | Precision | Recall |    F1 |
| ---------------------------- | ----------------------- | --------: | -----: | ----: |
| 25 held-out simulated boards | Background subtraction  |           |        | 0.938 |
| 25 held-out simulated boards | Detector (40 epochs)    |           |        | 1.000 |
| 40 new simulated boards      | Background subtraction  |           |        | 0.953 |
| 40 new simulated boards      | Detector                |     0.996 |  0.991 | 0.993 |
| 4 real photo crops           | Detector, threshold 0.3 |      0.15 |   0.30 |  0.20 |
| 4 real photo crops           | Detector, threshold 0.1 |      0.08 |   0.89 |  0.15 |

A perfect score after about 18 minutes of training sounds great, and it held up on 40 boards it had never seen. Then we
tried it on four crops of real photos from [Wikimedia Commons](https://commons.wikimedia.org/) and it dropped to 0.20.
Lowering the threshold found most of the models but buried them in false detections.

That real test is tiny. It's four crops with 71 models, the labels were drawn by an LLM and nobody checked them, and one
of the photos is Age of Sigmar, not 40k. I wouldn't trust the exact number. I do trust the gap. The simulated boards are
easy: clean bases on a flat mat with simple lighting. The detector learned what our simulator draws, not what a
Warhammer table looks like.

## Using the army list

The other thing we have that a generic tracker doesn't is the army list. If I know I brought 20 Necron Warriors on 32mm
bases, a group of 20 small bases that move together is probably them.

[Wahapedia](https://wahapedia.ru/) has a [data export](https://wahapedia.ru/wh40k11ed/the-rules/data-export) for 11th
edition. We load seven of its CSVs into [SQLite](https://sqlite.org/): 1,488 datasheets, 1,657 model rows and 311
datasheets with the FRAME keyword. Then the projector reads an army list exported as text.

My test list is a Necron Strike Force that came out at 2,085 points (yes, it's over, the importer flags that along with
four other problems). That turns into 17 units and 59 models. The first one is an Overlord and Orikan the Diviner, both
on 40mm bases, attached to 20 Necron Warriors on 32mm. The Doomsday Ark is the awkward one. Wahapedia lists it on a 60mm
flying base, but it has the FRAME keyword, so our importer doesn't give it a base size and measures to the model
instead.

## Grouping the models

This was the second surprise. The original tracker grouped models only by how they moved. It seemed obvious that adding
more information would help: check that a group's base sizes make sense, that the models are close enough together,
and that it matches something on the army list.

| Grouping method                       | Pair precision | Pair recall | Games exactly right |
| ------------------------------------- | -------------: | ----------: | ------------------: |
| Movement only                         |          1.000 |       0.960 |             17 / 20 |
| Every check on every link             |          0.983 |       0.867 |              7 / 20 |
| Movement first, then the other checks |          1.000 |       0.960 |             17 / 20 |

These are 20 simulated games, a different set from the 12 in the first post. Running every check on every link made it
much worse. One wrong check split a unit apart, and it went from 17 games exactly right to 7. Letting movement decide
the groups first and only using the other checks after that got us back to 17. So all that work got us back to where
we started, but now the base sizes and the army list are there for naming the units.

There was also a bug I liked. Two models moved 4" together, and the tracker reported a 6" move. With two identical
bases, it had matched each model to the other one's old spot, which looks like a slightly bigger move with a little
spin. When a few matches are equally good it now picks the one with the least rotation, and the move comes out right.

<figure>
    <img src="/assets/images/blog/projector-followup/units-sim.png" alt="A simulated board seen from the camera with three groups of models circled and labelled U1, U2 and U3, and one model on its own" loading="lazy" />
    <figcaption>Three groups in the simulator. Grouping is the easy part, deciding which unit each one is comes after.</figcaption>
</figure>

## Naming the units

Once there is a group, the projector scores it against the units on the army list. In one simulated case two units on
the list looked exactly the same from above, so it gave each 46% and kept 8% for "neither". I'd much rather it says it
isn't sure than guess. In a live simulator run, a squad moved 6" and it reported 6.14".

The phone shows those suggestions and you can correct them. A correction is remembered for the rest of that session. If you
turn recording on, it also saves the numbers behind each suggestion (no photos) so a better ranker can be trained later.

<figure>
    <img src="/assets/images/blog/projector-followup/learning.png" alt="Flowchart: the evidence is frozen before the player responds, a confirmation is remembered for the next suggestion, and when recording is on answers are saved locally, deduplicated, split by session, used to fit a ranker, compared with the current one, and only displayed for comparison after a manual install" loading="lazy" />
    <figcaption>How corrections could train a better ranker later, without it ever taking over on its own.</figcaption>
</figure>

We were careful about how that works:

- The eight numbers it uses are saved before you answer, so your answer can't leak into them.
- There's always an "unknown" option.
- Answers to out of date suggestions are ignored, and if you change your mind and go back to automatic, the earlier
  answer is taken back.
- It won't train on fewer than three recorded games, and games are kept whole on either side of the train/test split.
- A trained ranker is only displayed next to the normal one for comparison. It's never switched on automatically.

We ran all of that end to end on four simulated sessions, and it found two bugs in the plumbing (one assumption about
how many choices there would be, and a report that didn't match what the loader expected). Those are fixed. It doesn't
make the tracker any better yet, the grouping score stayed at 17 of 20. It just means the pieces connect.

## Running it all end to end

We also wired everything into one [Nx](https://nx.dev/) pipeline. It builds the controller and an offline ARM64 kit,
trains a small detector and a ranker on fresh simulated data, then runs the detector's output through tracking and the
ranker. These are two small experiments, separate from the 150-board detector above.

The first run is my favourite result. A short 40-step training run gave us a detector that loaded fine on my laptop and
in the ARM64 kit, passed every compatibility check, and found zero of the 113 models on the eight test images.
Everything said it worked. A model can load, run and pass its checks while missing every single miniature. The pipeline
now fails if the detector doesn't find any models correctly.

With longer training (240 steps on 32 images split between training and validation) it found all 113, plus 20 false
alarms: precision 0.85, recall 1.0, F1 0.919. Background subtraction still beat it at 0.964 on the same images.

The ranker was trained on five simulated games (40 examples) and tested on a sixth it hadn't seen. It got 11 of 11
decisions right, against 7 of 11 for the current hand-tuned scoring. That's 11 decisions from one game, and the
simulator only labels groups it can match cleanly (it also leaves one model off the army list on purpose to test
"unknown"). It doesn't tell us anything about a real table yet.

The ARM64 kit ran the detector, tracking and ranker offline with 384 MiB of memory and two CPUs, and peaked at about
290 MB. On a board with 17 models it returned 19 detections, and we haven't worked out the extra two yet. The phone
tests went through all 45 layouts, with three of them compared pixel for pixel against the framebuffer. None of this
ran on a real Pi, and the experimental weights aren't in the controller or the SD card image.

## What we need now

The detector going from 1.0 to 0.20 is the most useful number we have, and the run that found zero models while
passing every check is a close second. More simulated boards won't close that gap, and
neither will more clever grouping. We need to build our own dataset of real miniatures deployed on actual Warhammer
battlefields, photographed from the camera position we intend to use.

That collection is still ahead of us. The plan is:

- Photograph empty boards first, then the same game after each move
- Cover different armies, paint schemes, mats, terrain, lighting and models hiding behind terrain
- Include mixed base sizes, FRAME vehicles and hands reaching into the shot
- Check every model's location by hand, and check which unit it belongs to against the army list
- Keep whole games aside for testing, so nearly identical frames from the same game never end up on both sides

Until that exists, every accuracy number in this post is from the simulator, except the one that says the simulator
isn't enough.

Related posts:

- [Projecting Warhammer maps onto the table with a $22 computer](/blog/2026-12-19-warhammer-map-projector/)
- [Can you formally verify Warhammer 40k? I am trying with Lean](/blog/2026-12-19-verifying-warhammer-in-lean/)
