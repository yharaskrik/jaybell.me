---
layout: post.njk
title: Recording a full game of Warhammer 40k to test and fix unit tracking
description: The first full game in front of the camera, and everything I tried afterwards to make unit tracking work on it. Classical OpenCV, SAM 2.1 with Cutie, CoTracker3, DINOv2 and four other image encoders, local vision language models, learned borders and a miniature detector. Most of it was replayed against the recorded game, and some against earlier photo games and public battle reports, with what each one fixed, what it broke and what I kept.
date: 2026-12-28T12:00:00-08:00
draft: false
series: warhammer-projector
tags:
    - warhammer
    - opencv
    - ai
---

Fifteen minutes into the recording, there were models on the table and none of them had an outline. The terrain
layout lined up with the mat. The camera was running. Deployment had started. So I asked the agent running the
session the obvious question: "there are models out but they are not being detected?"

<figure>
    <img src="/assets/images/blog/projector-game/deployment-1055.jpg" alt="A top-down view of a snowy Warhammer 40k board with grey ruins and crates. A hand and forearm reach in from the top left to place a model, a few dark models sit near the centre, and red vehicles and models line the right edge" loading="lazy" />
    <figcaption>The board 15 minutes into the recording, straightened to a top-down view. Deployment has started (a hand is placing a model at the top left), and the live tracker had processed zero frames.</figcaption>
</figure>

The tracker hadn't processed a single frame. It had the four board corners, which say where each point on the mat is in
the camera's picture. What it didn't have was the other input it needs: a photo of this table with the terrain in
place and no armies on it, to compare every later photo against. The dashboard had never asked me to pick one.

I didn't want to clear the table in the middle of deployment, and I didn't have to. The recorder had been saving
pictures since before anyone put a model down, and one from seven and a half minutes in showed only terrain. The agent
set that one as the reference and restarted just the tracker, while the recording kept going. Its first test on
a deployment frame found 105 candidates. That is not 105 miniatures. It is 105 things that differed from the empty
board, false ones included. But it was more than zero, and the outlines started showing up.

That was the start of the first full game I've recorded for this project.

This is a long post. The first half is the game itself: the recorder, what the tracker drew and what I fixed while the
game was still going. The second half is everything I tried on the recording afterwards, and there was a lot of it:
classical OpenCV, published segmentation and point tracking models, five image encoders, small local vision language
models, networks I trained on this game, and a few ideas from papers. For each one I've tried to say what problem on
the board it was for, what it was compared against, what happened and whether I kept it. There's a full log near the
end.

The second half follows the tracker from the camera to the projected outline. To jump straight to a part of it:

- [Step 1: lining up the camera](#step-1)
- [Step 2: finding what's new on the mat](#step-2)
- [Step 3: turning patches into units](#step-3)
- [Step 4: following units through hands and moves](#step-4)
- [Step 5: which army, and which unit?](#step-5)
- [Step 6: reconciling the whole game and drawing it](#step-6)
- [The full experiment log](#experiment-log)

## From eight photos to a whole game

The [last post](/blog/2026-12-26-tracking-units-in-phone-photos/) was ten units, eight phone photos and a staged game.
It ended with a list of what I expected a fixed camera to fix: no parallax from a moving phone, a real photo of the
empty board for background subtraction, and army lists to say how many models each unit has and what bases they're on.

This time it was a real 2,000 point game, Space Wolves against T'au, on December 27. The camera was my webcam, and the
recording ran for 4 hours, 18 minutes and 47 seconds, not counting a few short pauses. There is still no projector over
the table. Everything in this post is the camera, the software and what it drew on a screen.

## Why build a recorder at all?

A real game produces a lot more than eight photos, and the point of recording it is to have something the detectors
can be replayed and tuned against. So the agent built a game capture app: a browser dashboard
([SolidJS](https://www.solidjs.com/) and [TanStack Start](https://tanstack.com/start)) and a local Python service that
owns the webcam, the microphone and [OpenCV](https://opencv.org/). The service records, and the dashboard starts and
stops sessions, shows the live view and lets me review snapshots.

Everything for a game goes into one session folder on disk:

- **Setup:** the four board corners, the empty-board reference and the terrain layout.
- **Both army lists:** with the edge of the table each player sits at, so the tracker knows which side is whose.
- **Frames:** the camera is checked five times a second. A frame is saved when the board inside the corners has
  changed and settled, plus one every five minutes during long, still turns. Every frame gets a timestamped row in a
  log, saved or not.
- **Audio:** 15-second WAV chunks, transcribed locally with NVIDIA's
  [Parakeet](https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf) model, with
  [Silero VAD](https://github.com/snakers4/silero-vad) finding the pauses.
- **Bundles:** each saved frame is paired with whatever was said from 40 seconds before it to 15 seconds after.
- **Reviews:** my corrections, saved with the session.

Unit names from both lists are fed to the speech model as vocabulary, and it still sometimes gets them wrong. Around the
deployment frame 15 minutes in, the bundle has a player saying their Pathfinders are going in a building and pointing
out where the Bladeguard Veterans are, and the transcript spelled it "Blaveguard". A separate model, Sortformer, guesses
who spoke when. Those speaker labels are estimates, and nothing in the tracker relies on them.

I'd treat the transcript as general context for the game, not a timeline. Its timestamps are unreliable: lines jump
backwards, and dozens of them claim the same moment. The last timestamp in it is about 1 hour 20 minutes in, and the
recording, audio included, carried on for hours after that.

The part I care about most is that a session survives a restart. On game day I asked the agent whether refreshing the
dashboard would bring back the same session. Because everything is on disk, it mostly does, and **Resume recording**
carries on in the same session with the same game, board setup and reviews. That mattered, because during the game the
agent restarted the tracker many times and the recorder a few times, and the recording never had to start over.

It also kept too much at first. The recorder compared the whole camera picture, so people moving beside the mat counted
as a change, and it could save up to five motion frames a second. Partway through the game the agent changed it to only
look inside the board corners, to require a small change to last across two samples, and to save motion once a second.
On 488 frames it had already saved, the new rule kept 43. By the end, 77,634 frames had been checked and 8,828 were
kept, after a cleanup pass archived 4,289 near-duplicates from the first 8,000.

## What the projection preview shows

The webcam picture is 1920 x 1080. For this game it was turned 180 degrees, so each player's edge of the table is where
their list says it is, and the service turns every frame before anything uses it. Then the four corners map the picture
onto a 60" x 44" board, the same [homography](https://docs.opencv.org/4.x/d9/dab/tutorial_homography.html) as in the
[first post](/blog/2026-12-19-warhammer-map-projector/).

On that straightened board the dashboard has a projection preview. It draws what the assembly would project: terrain
footprints, the walls on each piece, objectives, deployment zones, a one-inch grid and the unit outlines. The background
is black, because black is where a projector puts no light. The camera picture can be turned on behind the lines to see
whether they land where they should.

The mat is flat, so it lines up almost perfectly. Anything tall doesn't. The camera sees a roof or a long gun barrel
from an angle, so after straightening it lands a little away from the footprint underneath it, and an outline drawn
from the camera picture is off by the same amount. I measured 63 inches from the near edge of the mat to the glass over
the webcam lens. That's a slant distance, not the camera's height, and only a fitted estimate gives a height (about 61.6
inches).

None of this was a physical projection. It's the 60" x 44" board before any projector calibration or keystone
correction, on a screen.

## A vehicle and its passengers are two units

In 40k a model is one miniature. A unit is one or more models that act together: they move together, shoot together and
have to stay within a couple of inches of each other. A single outline per unit is the whole point of the assembly. If I
want to know whether something is in range of a unit, I need to see the unit, not ten small circles.

That makes grouping the hard part, and the game had plenty of cases where looking at models isn't enough. Before
reading on, find the red vehicle just below the centre of this picture and the small figures right below it.

<figure>
    <img src="/assets/images/blog/projector-game/board-1156.jpg" alt="A top-down view of the board mid-game with no outlines. A red T'au vehicle sits just below the centre with a cluster of small dark-red infantry directly below it. A black, star-shaped Drop Pod sits to its left, and more red models fill the right side of the table" loading="lazy" />
    <figcaption>About 1 hour 16 minutes in, on a still board. The red vehicle below the centre is a T'au transport, and the infantry right below it have just got out. The black star to its left is a Space Wolves Drop Pod.</figcaption>
</figure>

The vehicle is a transport, and the infantry below it got out of it. They're touching, and they're two units. Around
the same point in the game I told the agent the tracker was drawing one border around both. Looking back through the
saved frames, there was a clear picture of the transport on its own just before the infantry appeared along its edge.
The tracker samples its history, and its sample skipped that short window, so it treated the transport and passengers
as one arrival. One clear earlier picture carries information a single later outline has already lost.

The Drop Pod has the same problem from the start. When it lands, the unit inside gets out straight away and is set up
around it, so the pod and its unit arrive at the same moment and end up touching. In the replay the Drop Pod and the models around it still merge into one outline
on some frames.

It goes the other way too. A unit can look like several things. Logan Grimnar, an Ancient in Terminator Armour and his
Wolf Guard Terminators are three entries on the list and one unit on the table, because the two characters are attached
to the squad. A T'au drone sitting next to a battlesuit has its own round base, but in this list it's equipment that
belongs to the unit, not a separate character.

Colour helped, for these two armies. The Space Wolves were dark miniatures (Deathwatch models, played as Space Wolves)
plus some off-white and grey ones. The T'au were red with olive bases. That's a fact about these painted armies, not
about Space Wolves or T'au, and the next game won't share it.

Here's the same corner of the board with two of the offline displays I'll get to below. Cyan is the Space Wolves, orange
is T'au, and dashed white means the tracker couldn't decide whose it is.

<figure>
    <img src="/assets/images/blog/projector-game/transport-before.jpg" alt="A close-up of the red transport, its passengers and the black Drop Pod. Every one of them is surrounded by dashed white outlines, several overlapping each other, so none is assigned to an army. Solid orange outlines on the right overlap one another" loading="lazy" />
    <figcaption>The earlier display. The transport, its passengers and the Drop Pod are all dashed white (no army), and the outlines on the passengers overlap.</figcaption>
</figure>
<figure>
    <img src="/assets/images/blog/projector-game/transport-after.jpg" alt="The same close-up. The red transport has one solid orange outline and its passengers have a separate solid orange outline below it. The Drop Pod has one solid cyan outline. A few short dashed white fragments remain at the edges" loading="lazy" />
    <figcaption>After resolving overlaps and rechecking the paint. The transport and its passengers get separate orange outlines, and the Drop Pod gets one cyan outline. A few dashed fragments are still left.</figcaption>
</figure>

## Fixing it during the game

The tracker works in steps. It straightens each frame, lines it up with the empty-board reference and compares the two.
Whatever wasn't there before, once hands and other obstructions are masked out, is a patch of foreground. The army list
says how many models a unit might have and the datasheets say what size their bases are, so a patch can be fitted with
estimated bases (the dashboard can draw them as dashed circles). Those circles are for checking distances, not for
drawing. Patches that arrived together during deployment and stay together become one group, and its outline follows
the actual shapes the camera sees: it fills them in, pads them out, closes small gaps and splits the space where two
padded units meet.

Most of those steps broke at least once on game day. For the first hour and a half it went like this: I'd notice
something wrong on the screen, tell the agent with the time on the recording, and it would find the frame, reproduce the
problem on the saved copy, fix it and restart the tracker while the recorder kept going.

Right after the empty-board fix, most models had a perfect circle around them instead of a unit outline. The tracker
draws a circle when it thinks a detection is a unit of one, and neither army list had reached it, so it had almost
nothing to group by. The agent loaded both lists, rebuilding the squad sizes from the saved lists because the form had
dropped repeated lines, and the tracker started drawing multi-model outlines. The leftover guesses went behind a toggle.
Once corrected, the lists had seven Space Wolves units with 41 models and 17 T'au units with 52. Twenty-nine drones
across ten of the T'au units are counted as optional equipment, and the four units with attached characters start at
12, 8, 6 and 7 models.

About 40 minutes into the recording, I noticed it was finding models in a hand. It had put 16 detections on one hand
reaching over the board and labelled ten of them as a T'au Breacher Team. The check that paused tracking when someone
leaned over the table looked at the whole board, and most of the board was still visible. The fix masks hands and arms
coming in from the edges and keeps tracking everything else. Replayed on ten snapshots with hands in them, the false
detections in those areas went from 178 to zero.

The camera also shifted by a few pixels during deployment, and that was enough for building edges and shadows to show up
as models on bare mat until the agent added a small alignment correction. Then a tape measure, a dice tray and a
building were outlined as units. Then the outlines started flipping between unit borders and raw circles from one frame
to the next. That one was a plain bug: when merging fragments of a unit, the tracker sometimes tried to read a fragment
it had already merged, the calculation failed, and the preview fell back to raw detections.

One addition went the other way. The tracker has a shape matching setting that compares crops of units with an image
encoder, and it had been switched on all game, but no model was installed, so it did nothing. About 1 hour 40 minutes
in, the agent installed the small [DINOv2](https://huggingface.co/facebook/dinov2-small) model into the live tracker.
From then on it embedded unit crops at about 40 to 65 ms each and added a small shape term when matching outlines to
roster names, which only matters near a tie. I never scored it on its own, so I can't say how much it helped.

Some of what I pointed out was about the rules, not the pixels. Models in a unit have to stay in
[coherency](https://wahapedia.ru/wh40k11ed/the-rules/core-rules/), and part of that is distance: in a unit of more than
one model, each model needs another model from its unit within 2" horizontally and every other model within 9". One
unit can sit beside another or wrap around it, but it's very unlikely to be fully inside it. The camera can't see the
vertical part of the rule, so coherency is only a plausibility check here, never proof that a unit is legal.

Each of these fixes was checked on the frames I'd flagged, like the hand replay. What I didn't have was a fixed
comparison across the whole game. For that I needed the replay.

## The replay is the experiment

After the game stopped, I had a fixed recording to test against. The replay freezes the saved frames and the setup, and
feeds every frame after the empty-board reference through the tracker in order: 8,049 of them. They're webcam frames
degraded to look like the 1280 x 720 stream the assembly's camera would produce, so it's an approximation, not footage
from the real camera. At that size a 32 mm infantry base is only about 9 pixels across.

The replay is strictly in order. A frame can only use what came before it, the way the assembly would during a game.
There are two versions of every run. The **free** run gets nothing from me. The **assisted** run also gets the
corrections I made during the game, but only from frames earlier than the one being processed. Both use the army lists
and the table edges, and both reproduce byte for byte: replaying the free run twice gave the same 8,049 predictions and
the same 5,561 memory updates. A repeatable answer can still be wrong, but at least a change in a score comes from a
change in the code.

### The yardsticks

The scoring is a set of points marked by eye on the straightened rig copies. I need to be upfront about who marked them:
the earliest ones were shaped by corrections I made during the game, and most of the rest were marked by the agent. A
point check passes only if exactly one outline covers the point and it's the right colour. An overlap or an undecided
outline scores zero. A grouping check takes two points and asks whether they're correctly in the same outline or
correctly apart.

The check sets grew as the work went on, so a number is only comparable with numbers on the same set:

| Check set                                  | Frames                  | What's in it                                                                                      |
| ------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------- |
| The first set                              | 34                      | 166 army points, 95 grouping pairs and 74 points that should stay clear, plus 24 reviewed moves   |
| The wider set                              | more frames of the game | 233 army points, 122 grouping pairs, 97 clear points, 65 move endpoints, the same 24 moves        |
| The locked late-game set                   | 12 late-game boards     | 106 army points, 59 pairs and 77 clear points on 7 boards, and every visible miniature (142) on 5 |
| The photo games from before this recording | 8 to 10 photos each     | 42 and 80 units that moved, with their correct names                                              |

The list of late-game boards was locked with a hash before any score on them was looked at, though earlier work had
seen some late frames. Everything else was chosen while I was working on the same game.

All of this is sparse point accuracy. It is not individual model recognition: a passing check doesn't say which
miniature it is, which datasheet it is, or whether it's the same physical model after someone picks it up. And every
number from the recorded game comes from one table, two painted armies and one lighting setup.

### What actually ran, and when

Some of what follows ran live during the game, some ran on frozen copies while the game was still going, and most of it
ran on the replay afterwards. Apart from the DINOv2 shape matching above, none of the experiments below was switched on
in the live tracker during the game, and none of it has driven a projector.

I've also tried to be precise about where each piece came from, because "I tried SAM" can mean a lot of things:

- **Open-source code I ran:** someone else's repository or library, run as published. OpenCV, Cutie, CoTracker3,
  OpenCLIP, llama.cpp and GeCo2 are in this group.
- **Published weights I ran:** a pretrained model downloaded and run on the Mac, like DINOv2, SAM 2.1 Tiny, Qwen3-VL 4B
  and SmolVLM. The model trials named in this post all ran locally.
- **Built for this project:** code the agent wrote, sometimes with the above as parts. Most networks I trained here
  learned from frames of this game. A few matchers learned from the earlier photo games, and the tests on public
  photos fitted small decision heads on those photos.
- **An idea from a paper:** a paper suggested a control, but I didn't run its code or its network.
- **Not run:** something I wanted to try and couldn't yet.

Coding agents ran almost all of it, during the game and through the night after it. This diagram is the tracker from camera to projected outline, with each thing I tried placed at the step it
was trying to fix.

<figure>
    <a href="/assets/images/blog/projector-game/pipeline-attempts.svg"><img src="/assets/images/blog/projector-game/pipeline-attempts.svg" alt="A diagram of the tracking pipeline as six numbered steps from top to bottom: line up the camera, find what's new on the mat, turn patches into units, follow units through hands and moves, decide which army and which unit, and reconcile the whole game and draw it. Beside each step is a list of the methods tried at that step, each marked by where it came from: open-source code, published weights, built for this project, an idea from a paper, or not run. Methods kept are marked with a tick" loading="lazy" /></a>
    <figcaption>The tracker's steps from top to bottom, with what I tried at each one. The italic line under each step is what ran live on game day. A tick means it's kept, in the live tracker or as the offline version for the next game. Select the diagram to open it full size.</figcaption>
</figure>

### How the displays did on the first set

With all of that said, this is the result I was most interested in, because it's what the assembly would draw. Each
row builds on the ones above it, and every row runs over the same tracker output, so a difference in the scores comes
from how the outlines are drawn and named, not from a different detector. I left out two steps that only removed
objective markers and equipment, which didn't change these scores.

| Display                                                    | Army checks | Grouping checks |
| ---------------------------------------------------------- | ----------: | --------------: |
| Masks and memory (the earlier display)                     |   122 / 166 |         72 / 95 |
| Use the paint where two units touch                        |   136 / 166 |         72 / 95 |
| Join overlapping claims from the same army                 |   141 / 166 |         77 / 95 |
| Resolve overlaps and recheck the paint inside each outline |   161 / 166 |         84 / 95 |
| Add a half-inch margin around each outline                 |   163 / 166 |         84 / 95 |

Resolving overlaps was the big one. Two outlines can claim the same pixels, and an overlap scores as a miss. Each
contested pixel now goes to one unit, and then the paint inside each surviving outline is checked again, because an
outline's colour could come entirely from the unit next to it. The share of the mat claimed by more than one outline
went from 7.24% to 0.17%.

#### The two points that came from wider lines

The last row is my favourite result, because it's not really a detection result. Adding half an inch around each outline
took the army checks from 161 to 163, and the grouping checks didn't move. On 42 checked boards, the share of the mat
inside an outline went from 11.46% to 15.68%. A fatter line covers more points. It doesn't find anything new.

<figure>
    <img src="/assets/images/blog/projector-game/margin-tight.jpg" alt="A crowded stretch of the board with many red T'au units in orange outlines and several dark Space Wolves units in cyan outlines. The outlines hug the models closely, with gaps of bare mat between neighbouring units" loading="lazy" />
    <figcaption>No margin. The outlines hug the models, with bare mat between most neighbouring units.</figcaption>
</figure>
<figure>
    <img src="/assets/images/blog/projector-game/margin-wider.jpg" alt="The same stretch with every outline grown by half an inch. Neighbouring orange and cyan outlines now meet along shared edges and most gaps between units are gone" loading="lazy" />
    <figcaption>With the half-inch margin. Same units, bigger shapes that now meet their neighbours.</figcaption>
</figure>

The half inch was picked on these same points, and I haven't decided what margin the assembly should actually project.
So I score the detector on the tight outlines, and the padded display separately.

The rest of this post is how I got to that table, and everything that didn't make it into it. It follows the
diagram from top to bottom.

<a id="step-1"></a>

## Step 1: lining up the camera

**The problem on the board.** If the camera moves by a few pixels, every edge of every building looks like something new
on the mat. That happened during deployment, and the live fix was a small alignment correction against the empty board.
Afterwards I wanted to know how good that correction actually was, and whether a better camera model would help.

**A better camera model didn't help grouping.** The 63-inch slant measurement made it possible to fit a pinhole camera.
The fit put the camera at about 61.6 inches and moved the horizontal field of view from the assumed 70 degrees to 66.7.
The error on the four corners fell from 14.35 to 9.33 pixels, but those are the same four corners it was fitted on, so
that isn't independent evidence. On a 44-point test, slant distances from 62.75 to 63.5 inches all gave 26 correct army
points, with misses up from 5 to 7 and grouping down from 23/32 to 22/32. I didn't change the defaults. A better camera
estimate also can't tell which floor of a ruin a model is standing on.

**Tracking points on the terrain did help.** The alignment that ran live uses one estimate for the whole picture. The
replacement tracks textured corners in a grid of cells with OpenCV's
[Lucas–Kanade optical flow](https://docs.opencv.org/4.x/d4/dee/tutorial_optical_flow.html), keeps only the ones that
agree going forwards and backwards, and refits the camera only when the agreeing points are spread across the board.
An independent check tracked 25 textured patches on all 8,048 frame pairs:

| Camera alignment           | Median error | 95th percentile | Frames over 4 px |
| -------------------------- | -----------: | --------------: | ---------------: |
| The live version           |      1.47 px |         5.54 px |              462 |
| Distributed terrain points |      0.62 px |         1.80 px |                0 |

At 10 pixels per inch, 0.62 pixels is about six hundredths of an inch. On the wider set it raised correct army points
from 80 to 107 in the free run and 125 to 148 in the assisted run, but wrong army calls rose too, from 12 to 16 and from
0 to 1. A better-aligned picture shows the tracker more, mistakes included.

A stress test moved six copies of the camera on purpose. [SIFT](https://docs.opencv.org/4.x/da/df5/tutorial_py_sift_intro.html)
features recovered 86 of 90 shifts with a median error of 0.024 inches, at 74 ms a frame. The optical flow version
recovered 188 of 192 at 3.74 ms, and rejected all ten negative controls, including a frame from a different game. SIFT as
a fallback added nothing. This is still offline. It's photo alignment, and it needs a real bump of the real mount before
I trust it with the projector.

<a id="step-2"></a>

## Step 2: finding what's new on the mat

**The problem on the board.** The live detector compares each pixel with the darkest nearby pixel of the empty board
after adjusting for exposure, and calls a drop of more than 45 grey levels foreground. It finds the models. It also finds
shadows, tape, dice trays, objective markers and hands.

**Thirteen classical variants.** While the game was still recording, the agent froze six frames with 34 unit points, 14
background points and 4 markers, and tried patch averages, local contrast, Sobel edges, texture, stricter darkness and
combinations. A couple took ideas from [ViBe](https://orbi.uliege.be/bitstream/2268/145853/1/Barnich2011ViBe.pdf) and
[SuBSENSE](https://doi.org/10.1109/TIP.2014.2378053), as simplified probes without either paper's adaptive model.
Requiring a darker drop got rid of a simulated shadow and also lost 6 of the 34 real units. Shrinking the mask cut
background hits from 10 to 8 and lost two units at the half-inch radius. None of them consistently rejected accessories.
I kept the live version.

**Four standard OpenCV methods.** On 44 unit points, every method found every unit. The difference was entirely in the
18 background points:

<div style="overflow-x: auto">

| Foreground method                                                                                             | Units found | Background hit | Markers hit | Time per board |
| ------------------------------------------------------------------------------------------------------------- | ----------: | -------------: | ----------: | -------------: |
| The live comparison                                                                                           |     44 / 44 |         4 / 18 |       4 / 4 |         2.2 ms |
| [MOG2](https://docs.opencv.org/4.x/d1/dc5/tutorial_background_subtraction.html), frozen after the empty board |     44 / 44 |        14 / 18 |       4 / 4 |         5.7 ms |
| Colour change in Lab space                                                                                    |     44 / 44 |        12 / 18 |       4 / 4 |        13.5 ms |
| Seeded watershed                                                                                              |     44 / 44 |        12 / 18 |       4 / 4 |         9.1 ms |
| One GrabCut iteration                                                                                         |     44 / 44 |        12 / 18 |       4 / 4 |       107.8 ms |

</div>

All of them still lit up all four objective markers, which aren't units. I kept the live version.

**A cleaner mask made the app worse.** [DINOv2](https://github.com/facebookresearch/dinov2) (the small model from
[Hugging Face](https://huggingface.co/facebook/dinov2-small)) turns each patch of an image into a vector, so I compared
the empty board and the current frame patch by patch, over 80 variants plus a control. The best one cut background hits
from 14 to 8 and kept all 34 units. Then I put it in front of the grouping step, and it fixed none of the five missing
outlines and doubled the covered markers from one to two. The mask got better and the projection got worse.

That led to the most useful finding of the side tests. All five of the unit points that had no outline did have
foreground under them. Four were lost between detection and grouping, and the fifth missed a tank's outline by 0.04
inches. A missing outline tells me almost nothing about which step to change, and a more sensitive detector would have
fixed none of them.

**Hands.** The live hand fix masks arms coming in from the edges. Afterwards I built a set of 24 points under hands and
188 clear points, and tried four separate cues:

| Hand cue                          | Hands caught (of 24) | Clear points wrongly blocked (of 188) |
| --------------------------------- | -------------------: | ------------------------------------: |
| Changed skin-coloured region      |                   11 |                                     0 |
| Low texture                       |                   12 |                                    74 |
| Something crossing the board edge |                    7 |                                    15 |
| Dense difference                  |                    1 |                                     0 |
| The live gate                     |                   10 |                                     1 |
| Any of the first four             |                   21 |                                    85 |

Combining everything catches nearly every hand and throws away almost half the clear board. Skin colour also shows up on
the mat, and dark sleeves need some other signal. The cues are useful for flagging a frame for review, not for vetoing it.

**The dice tray.** For eight frames in a row a tray filled more than 92% of an eight-inch square. Ignoring edges inside
a masked region took seven sampled views from 1 of 18 correct army points to 13 of 18. That's an opt-in setting for the
replay, not the live tracker.

<a id="step-3"></a>

## Step 3: turning patches into units

**The problem on the board.** The transport and its passengers, the Drop Pod and its unit, and Logan's squad are all
about drawing the right boundary between patches that touch.

**The transport was thrown away, not merged.** The first diagnosis was the sampled history skipping the moment the
transport arrived alone. Looking closer at frames 022747 and 025918, there was a second problem. Both the hull and the
infantry had clear peaks. The deployment step joins new regions within two inches of each other, and then throws the
whole chain away if its box is bigger than 14 inches. The transport, the infantry and their neighbours made a chain
longer than 14 inches, so nothing reached the later step that could have told the hull from the squad. Retrying a
rejected chain with its original, unpadded pieces let it see them separately. A first retry accepted pieces down to 0.45
square inches and covered a drone. Both 3 and 12 square inches fixed that, and the retry uses 12. Together with a
fallback for Logan's squad, army points on six boards went from 9 of 34 to 13 of 34 with no help, and from 21 to 25 with
my earlier corrections, with grouping from 14 of 22 to 18 of 22. That fix is in the tracker.

**Splitting at contacts.** OpenCV's [watershed](https://docs.opencv.org/4.x/d3/db4/tutorial_py_watershed.html) and
[GrabCut](https://docs.opencv.org/4.x/d8/d83/tutorial_py_grabcut.html) can split one blob into two where units touch.
Across 484 groups on 7 frames, watershed changed 10 of the 14 it examined and split 5, in about 3 ms. GrabCut split 2 in
about 5 ms. Neither changed a single point check. Splitting overlapping outlines as a separate step did help on the
first set, from 118 to 120 army points and 69 to 72 grouping pairs, with overlaps down from 31 to 24.

**The Drop Pod.** When the outline step got more precise, a side effect showed up: the arrival detector had proposed 953
splits before and 0 after, because the refit outlines no longer kept the shape change it was looking for. Keeping the
arrival evidence separate from the outline, with three gates, brought it back. A rule that a patch can't belong to two
owners removed 73 proposals, including a hand. Requiring a dark interior at least 0.6 inches across removed 463 thin
ones, and I chose that number after looking at this pod. Requiring a second sighting within 45 seconds and an inch left
414 frames. The pod separated correctly at both check frames (012492 and 013871), and on the wider set grouping went
from 119 to 121 of 122 with nothing else changing. It's a candidate, not adopted.

**Learning the edge.** I trained a small network from scratch to fix outlines where a strip of one unit was lost to its
neighbour, after the ideas in [RITM](https://arxiv.org/abs/2102.06583),
[RefineMask](https://arxiv.org/abs/2104.08569) and [PointRend](https://arxiv.org/abs/1912.08193). It learned from 161
crops of 60 outlines on four frames. On the full replay it ran on 85,687 tiles, and on 99 hand-traced outlines it
improved the overlap with the true shape from 0.638 to 0.693 and the boundary score from 0.674 to 0.765. It also lowered
correct army points from 171 to 161 of 171 and changed twice as many outlines on frames where nothing had moved (47,544
against 22,007). A guarded version that only lets an outline grow where the neighbour agrees kept all 171 and cut the
moved pixels from 22.24% to 7.50%, at an overlap of 0.6845. The 99 outlines include the frames it trained on, so none of
this predicts another game.

**Finding every miniature.** A good unit outline can still leave a model out. So I trained a small dense detector that
predicts the centre of each miniature, one heatmap per army and base size, with a competing class for tokens. It ran 24
training setups. The labels were centres clicked on the rig copies, mostly by the agent. Selection used four boards with
171 visible models: the starting point found 103 of them with 163 false extras and 25 marker hits. The final version
found 170 with 18 extras and no wrong army. Running both trained banks over all 8,049 frames took 4,022 and 671 seconds
on the Mac.

On the five locked late-game boards, the full tracked replay matched 113 of 142 miniatures within an inch (112 with the
right army), with 17 extras.

Two experiments tried to improve the detector itself. Both were first scored with a simpler readout: each board on its
own, straight from the two networks, with no tracking and no memory. On that readout the original pair found 100 of the
142 late miniatures with 16 extras, so its numbers aren't comparable with the 113 above.

- **Pasting models into contact.** [Copy-paste augmentation](https://arxiv.org/abs/2012.07177) pastes models next to
  each other in training images, to teach the detector what touching units look like. I tried 49 recipes. On the
  single-board readout the selected version found 105 with 31 extras, against 100 with 16 for the original pair.
  Pasting can't reproduce the shadow of a battlesuit, a gun crossing a ruin or a hand lifting a model. Rejected.
- **Training on corrections during a game.** Fine-tuning both networks on the boards I reviewed took the single-board
  readout from 100 matches, 16 extras and 2 wrong armies to 109, 14 and 0 after four reviews. After only one review it
  got worse (97 and 20). Changing the random seed moved the four-review result between 106 and 111 matches.

Then I ran the retrained networks through the whole tracked replay. This is an offline simulation, not a live update:
the replay keeps the first 6,452 frames exactly as they were, swaps in the networks retrained after the fourth review
(frame 052798) as if training took no time, and recomputes the last 1,597. Matches went from 113 to 118 of 142, extras
from 17 to 14 and wrong armies from 1 to 0. On the same ten lifts, the number with a same-army detection at both ends
rose from four to six. The right identity survived three times both before and after. At one pickup, a nearby dark base
won the match by .007 in the matching cost. Better detections didn't add up to better identities. Experimental.

<a id="step-4"></a>

## Step 4: following units through hands and moves

**The problem on the board.** A player picks up a squad, moves it, and puts it down. In between, the camera sees a hand.
The camera can't follow a model through a hand, so this is really three questions: where did a unit land, when did
something move, and which miniature is which after the move.

**Where did it land?** For 24 reviewed moves, I gave each method the time window and a point on the unit before it moved,
with up to eight frames across the move. Then I measured how far its answer was from where the unit landed:

| Method, from the same starting point                                                                                                                   | Within 1" | Within 2" | No answer |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------: | --------: | --------: |
| Leave the point where it was                                                                                                                           |         0 |         1 |         0 |
| [CoTracker3](https://github.com/facebookresearch/co-tracker) point tracking                                                                            |         0 |         2 |        16 |
| [SAM 2.1 Tiny](https://huggingface.co/facebook/sam2.1-hiera-tiny) for the first mask, [Cutie](https://github.com/hkchengrex/Cutie) to carry it forward |         8 |        15 |         6 |
| Nearest newly occupied patch                                                                                                                           |         5 |        12 |         0 |
| What disappeared and what appeared, by colour, size and distance                                                                                       |        11 |        23 |         0 |
| The same, and Cutie breaks a close tie                                                                                                                 |        12 |        24 |         0 |

CoTracker3 follows points through video, and a hand covering a squad for most of the clip leaves it nothing to follow.
SAM 2.1 and Cutie follow a whole mask, which carries more information, and did much better. The best answer was the
plainest one: subtract the empty board from the frames before and after, separate what vanished from what appeared,
and match them by colour, size and travel. Cutie's mask only got a say when two landing spots were close, and that
happened once. In move 25 several battlesuits moved together and the change-only answer was 11 inches off. That one
override is the whole difference between 23 and 24.

That's a development result on the same 24 moves, with tracks computed ahead of time, so it says nothing yet about the
cost of doing this live. Shifting the starting click by half an inch gave 83 of 96 within two inches, and by an inch 78.
Asking the tracker to pick its own starting point from a projected outline dropped it to 18 of 24.

The models in this table ran only offline, on the Mac, from published code and weights, and nothing from them is
vendored into the project. I wanted to try [SAM 3](https://huggingface.co/facebook/sam3) and
[INSID3](https://github.com/visinf/INSID3) with [DINOv3](https://huggingface.co/facebook/dinov3-vitl16-pretrain-lvd1689m)
as well, but access to those weights is still pending, so they're not run.

**When did something move?** The next version got no timetable. It read all 8,049 tracker decisions, kept 1,081 clear
views at least four seconds apart, and compared them at twelve intervals from 4 to 180 seconds, which gave 1,535 raw
move proposals. A shortlist of 56, with refined timing and the geometric median at each end, found 20 of the 24 moves
within two inches and 9 within an inch. The other 36 suggestions still need review, and only 24 of the 41 reviewed steps
have both ends marked, so a missed label and a false move look the same here. The median delay before there was enough
evidence was about 79 seconds. That's useful for a replay, and too slow to drive a live overlay.

**Which miniature is which?** This is where the most optimistic number in the project lives. Handing a new fragment back
to the miniature it came from scored 31 of 33 on the development checks, after a sweep where 100 of 3,600 settings
reached that. On the locked late-game boards, the same approach kept the right identity and army for 3 of 10 lifts and 7
of 12 longer gaps. The development number substantially overstates it.

**What gets remembered.** That hand-back has to keep something about every miniature that leaves the view. It stores a
DINOv2 vector from a four-inch crop plus the paint and shape features, from only three views per miniature: the first
one, and the best and last ones when the track ends. Those are released after six minutes, and a waiting track can never
see its own future. Packed without losing any precision, the stored features shrank from about 37.4 MB to 11.1 MB, and
the replay gave the same identities and all 8,049 position rows byte for byte. Compressing the paint numbers further did
cost something: half precision changed 17 decisions, and 8-bit changed between 25 and 124 depending on the history. So
the lossy versions stay out.

Matching a single miniature to its landing spot did better on fewer checks. For 28 endpoints I marked by eye on the rig
copies, the best approach used an encoder trained without labels on 32 images from minutes 20 to 37, before the first lift
at 39:45. It put the top choice within two inches for 9 of the 10 later endpoints. Ten checks is too few to read a rate
from. A version with [distractor](https://arxiv.org/abs/1808.06048) context reached 18 of 18 early and then 7 of 10
later, which is what tuning on the early set looks like.

**One recovery that did work.** About three and a half hours in, a hand passed over Logan's squad and the squad moved off the
central ruin. Matching the whole patch no longer worked. Following eight or more spread-out corners with optical flow,
checked forwards and backwards (the same idea as [CMT](https://github.com/gnebehay/CMT)), kept one cyan owner on both Logan points over nine sampled
frames in a row. Nine frames of one event are one recovery, not nine.

**Things I rejected here.** Joining track segments end to end raised shared identities from two to three moves of 24
while making 741 links, and without a mutual check it made 10,389 links for five. Keep proposed links out of memory.

<a id="step-5"></a>

## Step 5: which army, and which unit?

**The problem on the board.** An outline needs a side and a name. The side should be easy, because the armies are
painted differently. The name is hard, because two squads of the same datasheet look identical, and a character standing
with a squad is part of it.

### Paint against image encoders

The cheapest thing to compare is colour. The expensive things are image encoders, which turn a crop into a vector so two
crops can be compared. I tested five of them on the photo games from before this one, first in a quick probe early on
game day before the recording started, and then in a cleaner comparison just after the game ended. The table is the
second one. The question was: given a crop of a unit that moved at least two inches, which earlier crop is the same
unit? I ran [MobileCLIP2-S0, CLIP ViT-B/32 and SigLIP 2](https://github.com/mlfoundations/open_clip) through OpenCLIP,
[DINOv2 Small](https://github.com/facebookresearch/dinov2) and [I-JEPA H/14](https://github.com/facebookresearch/ijepa),
all on the Mac:

| Evidence alone | First choice right (42 moves) | First choice right (80 moves) | Right, wrong, skipped on the 80 when it's allowed to skip |
| -------------- | ----------------------------: | ----------------------------: | --------------------------------------------------------- |
| Distance       |                            14 |                            17 | 16, 38, 26                                                |
| Colour         |                             9 |                            21 | 0, 0, 80                                                  |
| MobileCLIP2    |                            11 |                            31 | 10, 1, 69                                                 |
| CLIP           |                             8 |                            25 | 1, 1, 78                                                  |
| SigLIP 2       |                            14 |                            18 | 2, 0, 78                                                  |
| DINOv2         |                            16 |                            24 | 13, 13, 54                                                |
| I-JEPA         |                            15 |                            26 | 5, 3, 72                                                  |

The best first choice was under 40%. When a method was allowed to skip, it mostly skipped: MobileCLIP2 was right on 10
of the 11 it answered and skipped the other 69. I-JEPA took about 330 to 450 ms per crop on the CPU, against 14 to 50 ms
for the rest. In the earlier probe, when I recoloured the crops on purpose, colour matching fell to 12% and DINOv2 kept 40%, so DINOv2 is
matching shape and texture. Asking CLIP-style models about armies in words was at chance.

None of them is ready to name a unit by itself. At most, an encoder can break a tie, which is the job DINOv2 had in the
live tracker from about 1 hour 40 minutes in.

### Paint first, then the encoder

On this game, paint does most of the work for the side. On an 86-frame subset with 44 army points, comparing reviewed
paint patches in Lab colour space took the narrow tracker from 26 to 30 correct. Letting DINOv2 decide only when paint
abstained took it to 36. Over the whole game, the same idea took correct army points on the first set from 85 to 118 of
166, and wrong army calls from 7 (with my corrections) to 0. That's the "earlier display" at the top of the display table.
Both the threshold and the order were chosen on this game.

Not every paint idea helped. A version that kept a colour histogram for every unit and updated it as the game went on
made 7,815 changes and gained zero correct points, and filled the last few unknowns with the wrong army. Rejected.

### Asking a local vision model

The obvious modern answer is to show a vision language model a crop and ask it. I ran
[Qwen3-VL 4B Instruct](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF), quantised, through
[llama.cpp](https://github.com/ggml-org/llama.cpp) on the Mac, with several prompts. One gave it the paint: "Only return
side "B" if the miniatures have red armour or green bases. White or grey armour and black infantry with black bases
indicate side "A"". On 46 labelled crops:

| What the model saw                    | Space Wolves right (14) | T'au right (16) | Background rejected (16) | Real units given the wrong army |
| ------------------------------------- | ----------------------: | --------------: | -----------------------: | ------------------------------: |
| The empty board and the current crop  |                       0 |              16 |                       16 |                              13 |
| The current crop only                 |                      10 |               7 |                        8 |                               7 |
| The current crop and the paint prompt |                       1 |               0 |                       15 |                               0 |

Given both the empty and current views, it called every crop T'au. Given the paint description, it called 29 real units
background. A bigger test asked it to pick between three labelled options for 141 later crops. Shown a plain photo it
got 92. Just changing the order of the options changed 49 of the 141 answers. Adding the empty board and a difference
image got it to zero wrong armies by missing 65 real units.

A plain classifier on the same crops did far better. Colour and texture features scored 132 of 141, DINOv2 features 134,
and both together 137. Three of the four misses were the same dice tray. Adding examples of the tracker's own false
detections helped more than any prompt change.

I also tried small models that could run on the assembly itself:

- **[SmolVLM-256M](https://huggingface.co/HuggingFaceTB/SmolVLM-256M-Instruct) with [LoRA](https://arxiv.org/abs/2106.09685)
  adapters** scored between 82 and 89 of 141 depending on the random seed. Rejected as the authority.
- **LiquidAI's d1 decision models** (600M and 2B, through llama.cpp) could tell figures from terrain (AUC 0.87 for the
  2B), but matched a moved unit to one of seven photos 7% of the time, which is worse than chance. The 600M model was
  killed while loading in the 512 MB test container that stands in for the Pi. Asked whether two pieces belong to the same
  unit, it decided 1 of 5 real pairs. Training an adapter for it is on hold.
- **A Qwen majority vote on 89 first sightings** kept 33 of 36 real units, and also passed 9 of 16 hands and 5 of 7
  views of the tray.

A vision vote is a lead for a person to review, not an answer.

### Names: one-to-one assignment

Every roster slot should be used at most once, so matching outlines to names is an assignment problem. I tested three
ways on the two photo games, with every visible centre given and the neighbours' names confirmed at each step:
independent nearest matches, greedy, and one global assignment for the whole board (the
[SORT](https://arxiv.org/abs/1602.00763) and [Deep SORT](https://arxiv.org/abs/1703.07402) papers suggested this pairing).
On the first game, global assignment named 17 of 20 moved units against 15 for greedy and 9 for independent matches. On
the second game greedy won, 12 to 10 of 32. Adding colour added no correct global names. Every method got almost all the
stationary units right, which is why counting them would hide the problem.

Then I simulated a person answering a few questions per photo. With no answers, 44 of 80 moved units in the second
game were named correctly. Two answers per photo gave 58 and eight gave 70. Making candidate names compete for slots,
after [QDTrack](https://openaccess.thecvf.com/content_CVPR_2021/papers/Pang_Quasi-Dense_Similarity_Learning_for_Multiple_Object_Tracking_CVPR_2021_paper.pdf)
and [SuperGlue](https://openaccess.thecvf.com/content_CVPR_2020/papers/Sarlin_SuperGlue_Learning_Feature_Matching_With_Graph_Neural_Networks_CVPR_2020_paper.pdf)
without training either network, reached 72 of 80 when every answer was available. A confidence gap tuned on the first
game kept 67 decisions on the second and got 55 right, short of the 90% I wanted before it could name anything by itself.

**Looking ahead didn't help either.** An offline version was allowed to use later photos to settle earlier names, which
the assembly couldn't do during a game. On the second photo game it got 19 right and 55 wrong, against 31 and 43 for the
version that only looked backwards.

<a id="step-6"></a>

## Step 6: reconciling the whole game and drawing it

**The problem on the board.** Each frame's answer has to agree with the last one. If a squad's outline flickers between
cyan and dashed white while nobody touches it, the display is useless even if every single frame is defensible.

**The global solver that repeated names.** One run chained everything together: overlap separation, a competing memory,
local recovery with the SAM and Cutie proposals, global assignment and a regional refresh that updated only the parts of
the board that changed. Each stage had its own score on the first set:

| Stage, added in order                  | Army (166) | Wrong army | Overlaps | Grouping (95) |
| -------------------------------------- | ---------: | ---------: | -------: | ------------: |
| Paint then DINOv2 (the earlier pass)   |        118 |          0 |       31 |            69 |
| Separate overlapping outlines          |        120 |          0 |       24 |            72 |
| Competing memory                       |        121 |          0 |       24 |            72 |
| Local recovery and the model proposals |        121 |          0 |       24 |            72 |
| Global assignment                      |        120 |          2 |       24 |            72 |
| Regional refresh                       |         95 |          0 |       40 |            41 |

The solver never used a roster slot twice in one solution. The regional refresh then stitched parts of the last
solution into the new one, and after that 5,452 of the 8,049 frames showed the same roster name on more than one outline.
That means a name like Logan's squad could show up twice on screen at once, though I didn't count which names were
repeated. Without its gate, the solver also named unknown Space
Wolves as Stealth Battlesuits at frame 013871 and as Pathfinders at 034590. Rejected for live use.

**Update the whole display at once.** The fix was to replace the whole display at once, or not at all. On 193 pairs of
frames where nothing physically moved, the set of visible labels changed 161 times before and once after. The same change
detector that chose those quiet pairs also holds the display, so real small moves need their own test.

**Independent experts.** Another run split the tracker into five separate histories (appearance, vehicle hulls, squad
repair, recurrence and outline stability) and combined them 22 ways. On the wider set the parent tracker got 227 of 233
army points. Appearance alone got 228, and the number of frames where an outline switched straight from one army to the
other went from 49 to 362. Combining all five got 219. None was adopted.

**Smoothing that rewards turning off.** A decision experiment tried 55 memory settings and 648 combinations of actions.
The winner on 45 of 46 middle-hour examples kept 41 mistakes on a separate set. A later rule reached 230 of 233 and cut
switches from 49 to 18, partly by hiding 18,737 outline appearances. A flicker count alone rewards drawing nothing.
Smoothing only the drawing, by moving an outline halfway back toward its last centre with a one-eighth inch cap, cut
jumps of more than a quarter inch from 9,313 to 4,723 with no change to the army score. That needs a real recording of
slow half-inch moves before I trust the lag.

**Voting across frames didn't help.** Voting across nearby frames sounds like an easy way to steady a flickering call.
I tried 30 settings of how much two outlines have to overlap and how many frames have to agree, after the idea in
[DEVA](https://arxiv.org/abs/2309.03903), looking only backwards and also in both directions. None recovered a single
army check. A version that also looks at later frames can explain a mistake after the fact, but it can't count as a live
result, because the assembly won't have the future.

**The locked late-game check.** This is the closest thing I have to a held-out test. The 12 late boards were locked
before scoring, though earlier work had seen some late frames. Comparing the old and new displays:

| Late-game measure                      | Free, old | Free, new | Assisted, old | Assisted, new |
| -------------------------------------- | --------: | --------: | ------------: | ------------: |
| Army points (106)                      |        93 |       100 |            99 |            99 |
| Grouping pairs (59)                    |        38 |        43 |            49 |            49 |
| Clear points (77)                      |        66 |        70 |            65 |            68 |
| Boundary score                         |     0.304 |     0.710 |         0.319 |         0.615 |
| Miniatures with the right army (142)   |        83 |       134 |           120 |           130 |
| Readable unit on one clean outline (7) |         0 |         3 |             5 |             6 |

The outlines are much better. The names are not: on the free run the new display still missed Logan's squad on four of
the five fully marked boards.

**Reviewing mistakes.** The last piece is a review page with 67 straightened boards, chosen to contain errors on
purpose, where I can flip between the photo, the old display and the new one, and box or trace a correction. Every note
starts as pending, and nothing from it is fed back into the scored replay or used for training yet.

## Trying it on other people's tables

Everything above is this game and the two earlier photo games. A camera that moves, or a table I've never seen, is a
different problem, so I tried small versions of it on photos from public battle reports. In every one of these tests
each photo was converted to look like the rig camera, the models ran locally, the marks were made by the agent on those
copies, and the repository keeps only links, digests and marks, not the photos.

**Finding the same kind of model on someone else's table.** The cleanest example is tanks. Five Astra Militarum battle
reports from [Cadian Shock](https://cadianshock.com/) and one from [Tale of Painters](https://taleofpainters.com/),
another painter, gave 33 photographed turns. Two reports were for development and four were for the test, and the
detector, verifier and linking settings were locked with hashes before any test prediction was opened. The task was to
find the reporting player's tanks, given a few clicked examples from the opening photo of each new game, and to keep
following them through the later photos. On the 64 later tank centres:

| Detector                                                  | Found within about an inch | Extras |   F1 |
| --------------------------------------------------------- | -------------------------: | -----: | ---: |
| The miniature detector from this game, unchanged          |                    21 / 64 |     70 | 0.27 |
| DINOv2 patches matched to the opening clicks              |                    50 / 64 |     13 | 0.79 |
| The locked choice: both detectors, adapted, with recovery |                    54 / 64 |     25 | 0.76 |
| A simpler base, with Qwen3-VL 4B checking each crop       |                    47 / 64 |      9 | 0.78 |

The detector trained on this game barely transfers. A handful of clicks on the opening photo of the new game does most
of the work. Qwen cut extras and threw away real tanks. Following the found tanks from photo to photo by appearance
linked 44 of 55 judgeable steps with no switches between tanks. Distance alone and the recovery version each swapped two tanks, on the other painter's table.

**Lining up a camera that moves.** For camera alignment I used 95 overhead photos from three tournament reports by
[Line of Sight Wargaming](https://lineofsightwargaming.com/), with 715 points clicked on the mat and low terrain. The
settings were picked on the first 24 photos and tested on the other 71. On 236 pairs of neighbouring photos, the existing
photo pair estimator lined up 207 within five pixels, [LightGlue with SuperPoint](https://huggingface.co/ETH-CVG/lightglue_superpoint)
207, and the locked combination of LightGlue and RootSIFT features 210. Those differences are smaller than the
uncertainty in the hand-clicked points, and LightGlue took 54 seconds over 39 pairs on one CPU thread against 6 for
RootSIFT. I didn't change the live camera limits.

**Finding a unit from one marked example.** The task was to find a target unit in a photo given one marked example, with
no board corners, no army lists and no past answers. 84 photos from five public battle reports were the development
set, and 68 from five more were a challenge set. A DINOv2 field with Qwen3-VL as a verifier scored an F1 of 0.741 on
development and 0.552 on the first transfer, where all nine rejections of real targets were a small Ork vehicle that was
tiny in some views and overturned in others. On the challenge set the learned decision head I'd chosen in advance scored
0.508 with 48 extra calls, worse than a plain sum of the scores (0.552). One report supplied 43 of the 90 targets. The
learned head stays offline.

One run looked better than all of these, with a development F1 of 0.786 from three voters. It was invalid: the voters
were ranking different crops of the same photo, and none of the 167 entries agreed on the centre and radius. I left it
out of every table.

The task was to find a target unit in a photo given one marked example, with no board corners, no army lists and no past
answers. A DINOv2 field with Qwen3-VL as a verifier scored an F1 of 0.741 on development and 0.552 on the first transfer,
where all nine rejections of real targets were a small Ork vehicle that was tiny in some views and overturned in
others. On the challenge set the learned decision head I'd chosen in advance scored 0.508 with 48 extra calls, worse
than a plain sum of the scores (0.552). One report supplied 43 of the 90 targets. The learned head stays offline.

I also ran [GeCo2](https://github.com/jerpelhan/GECO2), a published few-shot counting model, with its own checkpoint
and some changes to run on the CPU, as a separate control on two development rounds. Its best F1 was 0.593. Separately,
my hypothesis that a fitted contrast verifier would beat a plain photo prompt on those reports failed, at 0.591 against
0.618.

<a id="experiment-log"></a>

## The full experiment log

Here's everything in one place. "Kind" is where it came from, as above. "Kept" means it's in the live tracker, or it's
the offline version I'd freeze before the next game. Results are on each experiment's own check set.

<div style="overflow-x: auto">

| When            | What I tried                                                  | Kind                                | Result                                                                 | Kept?                 |
| --------------- | ------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------- | --------------------- |
| Game day, live  | Pick an earlier frame as the empty board                      | Built here                          | 0 frames processed, then 105 candidates                                | Yes, live             |
| Game day, live  | Load both army lists into the tracker                         | Built here                          | Circles became unit outlines                                           | Yes, live             |
| Game day, live  | Mask hands coming in from the edges                           | Built here                          | Hand false detections 178 → 0 on 10 snapshots                          | Yes, live             |
| Game day, live  | Small camera alignment correction                             | Built here                          | Fewer building edges as models                                         | Yes, live             |
| Game day, live  | Recorder saves only changes inside the board                  | Built here                          | 488 saved frames → 43                                                  | Yes, live             |
| Game day, live  | DINOv2 shape matching as a tie-break                          | Published weights                   | Loaded about 1 h 40 min in, not scored on its own                      | Yes, live             |
| Game day, side  | 13 classical foreground variants (ViBe, SuBSENSE ideas)       | Built here, paper idea              | Fewer background hits, lost units                                      | No                    |
| Game day, side  | DINOv2 patch gate on foreground                               | Published weights                   | Background 14 → 8, markers covered 1 → 2                               | No                    |
| Game day, side  | Retry rejected arrival chains (transport)                     | Built here                          | Army 9 → 13 of 34 unaided                                              | Yes                   |
| Game day, side  | Forward-backward optical flow for one squad                   | Built here (OpenCV)                 | One recovery over 9 frames                                             | Yes                   |
| Game day, side  | Lab paint patches, DINOv2 when paint abstains                 | Built here, published weights       | 26 → 36 of 44                                                          | Yes, offline          |
| After the game  | Five image encoders on the photo games                        | Open-source code, published weights | Best first choice under 40%                                            | Tie-break at most     |
| Before the game | LiquidAI d1 decision models                                   | Published weights                   | Same-unit match 7%                                                     | No                    |
| Postgame        | MOG2, Lab change, watershed, GrabCut                          | Open-source code                    | All 44 units, 12 to 14 of 18 background hit                            | No                    |
| Postgame        | Pinhole camera fit from the 63" slant distance                | Built here                          | Corner error down, grouping 23 → 22 of 32                              | No                    |
| Postgame        | Distributed terrain points for alignment                      | Built here (OpenCV)                 | Median error 1.47 → 0.62 px                                            | Selectable            |
| Postgame        | SIFT camera anchors                                           | Open-source code                    | 86 of 90 shifts, 74 ms                                                 | No                    |
| Postgame        | Four hand cues and their union                                | Built here                          | 21 of 24 hands, 85 of 188 clear points blocked                         | For review only       |
| Postgame        | Ignore edges inside the dice tray                             | Built here                          | 1 → 13 of 18                                                           | Opt-in, offline       |
| Postgame        | Watershed and GrabCut splits at contacts                      | Open-source code                    | 5 and 2 splits, no point changed                                       | No                    |
| Postgame        | Separate overlapping outlines                                 | Built here                          | Army 118 → 120 of 166                                                  | Yes, offline          |
| Postgame        | Drop Pod arrival partition                                    | Built here                          | Grouping 119 → 121 of 122                                              | Candidate             |
| Postgame        | Learned edge refinement (RITM, RefineMask, PointRend ideas)   | Built here, paper idea              | Better shapes, army 171 → 161                                          | Guarded version only  |
| Postgame        | Dense miniature centres                                       | Built here                          | 170 of 171 on development, 113 of 142 late                             | Experimental          |
| Postgame        | Copy-paste contact augmentation                               | Built here, paper idea              | 105 of 142 with 31 extras                                              | No                    |
| Postgame        | Fine-tune the detector on reviewed boards                     | Built here                          | Single-board readout 100 → 109 of 142 after four reviews               | Experimental          |
| Postgame        | Replay the whole game with the retrained detector (simulated) | Built here                          | 113 → 118 of 142, identity still 3 of 10 lifts                         | Experimental          |
| Postgame        | Pack the stored features for hand-back                        | Built here                          | 37.4 MB → 11.1 MB, identical replay; lower precision changed decisions | Full precision only   |
| Postgame        | CoTracker3 through moves                                      | Open-source code, published weights | 2 of 24 within 2"                                                      | No                    |
| Postgame        | SAM 2.1 Tiny and Cutie through moves                          | Open-source code, published weights | 15 of 24 within 2"                                                     | As a tie-break        |
| Postgame        | Change first, Cutie breaks close ties                         | Built here                          | 24 of 24 within 2" (development)                                       | Not yet, offline only |
| Postgame        | Find moves without a timetable                                | Built here                          | 20 of 24 within 2", about 79 s delay                                   | Replay only           |
| Postgame        | Hand a fragment back to its miniature                         | Built here                          | 31 of 33 early, 3 of 10 lifts late                                     | No                    |
| Postgame        | Landing spot with an unlabelled encoder                       | Built here                          | 9 of 10 later within 2"                                                | Too few checks        |
| Postgame        | Join track segments end to end                                | Built here                          | Shared IDs 2 → 3 with 741 links                                        | No                    |
| Postgame        | Per-unit colour histograms over time                          | Built here                          | 7,815 changes, 0 points gained                                         | No                    |
| Postgame        | Qwen3-VL 4B as a judge, several prompts                       | Published weights                   | Answer order changed 49 of 141                                         | Triage only           |
| Postgame        | Fitted classifier on colour and DINOv2 features               | Built here, published weights       | 137 of 141                                                             | Experimental          |
| Postgame        | SmolVLM-256M with LoRA                                        | Published weights                   | 82 to 89 of 141 by seed                                                | No                    |
| Postgame        | Global vs greedy name assignment (SORT ideas)                 | Built here, paper idea              | 17 vs 15 of 20, then 10 vs 12 of 32                                    | No                    |
| Postgame        | Simulated questions to a person                               | Built here                          | 44 → 70 of 80 with eight per photo                                     | Future workflow       |
| Postgame        | Competing assignment (QDTrack, SuperGlue ideas)               | Built here, paper idea              | 72 of 80 with every answer                                             | No                    |
| Postgame        | Use later photos to settle names                              | Built here                          | 19 right, 55 wrong                                                     | No                    |
| Postgame        | Global assignment and regional refresh                        | Built here                          | Same name on two outlines in 5,452 frames                              | No                    |
| Postgame        | Replace the whole display at once                             | Built here                          | Label changes 161 → 1 on quiet frames                                  | Yes, offline          |
| Postgame        | Resolve overlaps, recheck paint, half-inch margin             | Built here                          | Army 122 → 163 of 166                                                  | Yes, offline          |
| Postgame        | Five independent experts                                      | Built here                          | 219 to 228 of 233, switches up to 362                                  | No                    |
| Postgame        | Smoothing the drawing only                                    | Built here                          | Jumps over ¼" 9,313 → 4,723                                            | Needs a real test     |
| Postgame        | Voting across frames (DEVA idea)                              | Built here, paper idea              | 0 army checks gained in 30 settings                                    | No                    |
| Postgame        | Remember each unit's last view across restarts                | Built here                          | Agreement 178 → 717 of 786                                             | Yes, offline          |
| Postgame        | DINOv2 field and Qwen verifier on public photos               | Published weights                   | F1 0.741 development, 0.508 to 0.552 on new photos                     | No                    |
| Postgame        | GeCo2 few-shot counting                                       | Open-source code, published weights | Best F1 0.593                                                          | No                    |
| Postgame        | Tank detection on public battle reports                       | Built here, published weights       | 54 of 64 tanks, F1 0.76, locked before testing                         | Needs a new painter   |
| Postgame        | LightGlue and RootSIFT on tournament photos                   | Open-source code, published weights | 210 of 236 pairs within 5 px vs 207                                    | No change             |
| Postgame        | Three-voter ensemble on public photos                         | Built here                          | 0.786, invalid (crops mismatched)                                      | Excluded              |
| Not run         | SAM 3, INSID3 with DINOv3                                     | Not run                             | Access pending                                                         | Not yet               |

</div>

## What's still wrong

These are the ones I can point at.

<figure>
    <img src="/assets/images/blog/projector-game/hands-and-tape.jpg" alt="A top-down view of the board with cyan and orange outlines. Hands reach in from the right edge holding a yellow tape measure across the board. In the bottom right corner a red T'au battlesuit stands next to a larger model with no outline of its own" loading="lazy" />
    <figcaption>About 2 hours 16 minutes in. A tape measure and hands come in from the right. At the bottom right, the red battlesuit beside the larger T'au model has no outline in any of the displays.</figcaption>
</figure>

The red battlesuit at the bottom right is missed by every display, even though it's clearly visible next to the larger
T'au model. The tape and the hands are elsewhere on the board, so I can't blame them for this one.

<figure>
    <img src="/assets/images/blog/projector-game/wrong-army.jpg" alt="A close-up near the bottom of the board. A large group of red T'au battlesuits has an orange outline. To its lower left, a small T'au figure on an olive base next to a drone has a cyan outline, the Space Wolves colour. To the right, dark Space Wolves models have a cyan outline" loading="lazy" />
    <figcaption>About 4 hours 3 minutes in. The small figure on an olive base at the lower left is T'au, with a drone beside it, but its outline is cyan, the Space Wolves colour. All three displays get it wrong.</figcaption>
</figure>

This one is the wrong army outright. The small T'au figure next to its drone is outlined in cyan in every version. Of
eight extra views taken every half hour through the game, it's the one with an army call that's still wrong.

Restarts are better but not solved. Restarting the tracker used to rebuild the table from up to 64 old pictures and
forget whatever it couldn't match immediately, so a squad could survive in the recording and still lose its identity. I
tested 34 restarts at points through the game against a run that never stopped. A restart that only used its first
observation agreed with the uninterrupted run on 178 of 786 identity matches. Saving the last view of each unit and
retrying for a few updates got that to 717. That's agreement with the uninterrupted tracker, mistakes included, not
correctness.

Names are the biggest gap. The outlines on the late boards are far better than they were, but on the free run a
readable unit on one clean outline went from 0 to only 3 of 7, and a lifted miniature kept its identity 3 times in 10.
Every encoder, vision model and assignment method I tried can break a tie. None of them can name a squad on its own.

There's also a Blender replay of this game, like the one in the
[last post](/blog/2026-12-26-tracking-units-in-phone-photos/). It's a reviewed cut of 41 steps: 24 moves, 13 units
appearing and 4 leaving the camera's view. Of its 65 unit positions, 35 snapped to a tracker outline within an inch and
30 are estimates from looking at the frames. A unit leaving the view isn't counted as a casualty, because the camera
can't tell a dead unit from one picked up for a moment. It's built on the board photos, so I haven't included the video
here.

And the numbers from the recorded game say nothing about a different game. They're all from the same table, the same
two painted armies and the same lighting, and a lot of the settings were picked while looking at the same frames they
were scored on. The tests on other people's photos are small, and they mostly say the same thing: what was tuned here
doesn't carry over without a few examples from the new table.

## The next game

The useful thing about this game is that it's now a fixed recording. Every idea can be replayed against the same 8,049
frames, and I can see exactly what each one draws.

The next game is where I find out what transfers. Before it starts, the candidates get frozen: the distributed
alignment, the display that resolves overlaps, rechecks the paint and updates all at once, and the restart memory. It needs a different paint scheme and none of the settings touched after the game starts. And
when a hand covers a squad and moves away, I want to see the same outline, with the same unit inside it, come back.

Related posts:

- [Can a Raspberry Pi and a projector set up my 40k terrain?](/blog/2026-12-19-warhammer-map-projector/)
- [My detector aced the test on simulated 40k tables. Then I showed it real miniatures.](/blog/2026-12-19-projector-unit-tracking-followup/)
- [Building a computer vision system to detect, track and replay unit movements in Warhammer 40k](/blog/2026-12-26-tracking-units-in-phone-photos/)
