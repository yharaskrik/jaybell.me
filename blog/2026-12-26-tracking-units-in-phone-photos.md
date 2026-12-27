---
layout: post.njk
title: Building a computer vision system to detect, track and replay unit movements in Warhammer 40k
description: The first time my unit tracking ran on real models. A friend staged a small game and photographed each turn, and an agent found 14 of the 20 moves with OpenCV, then replayed the game in Blender with the outlines the assembly would project.
date: 2026-12-26T16:00:00-08:00
series: warhammer-projector
tags:
    - warhammer
    - opencv
    - blender
    - ai
---

The [last post](/blog/2026-12-19-projector-unit-tracking-followup/) ended with "I need my own dataset". My detector was
perfect on simulated boards and fell apart on real photos.

So a friend set up a small staged game with models from both armies and photographed it on his phone. He moved units
across turns 2 to 5 and took models off as if they had died. It isn't a real game, and the photos aren't from the
camera that will be on the assembly. But it's a real table with real models, and it's the first time any of my tracking
has run on one.

These are the units on the table:

| Army         | Unit                                      | Code |
| ------------ | ----------------------------------------- | ---- |
| Necrons      | C'tan Shard of the Void Dragon            | VD   |
| Necrons      | The Silent King                           | SK   |
| Necrons      | 10 Necron Warriors and a Plasmancer       | WAR  |
| Necrons      | Illuminor Szeras                          | SZ   |
| Necrons      | 3 Canoptek Scarab Swarms                  | SC   |
| Necrons      | 6 Canoptek Wraiths and a Technomancer     | WR   |
| Space Wolves | Logan Grimnar with Wolf Guard Terminators | LG   |
| Space Wolves | Wolf Scouts                               | WS   |
| Space Wolves | Jump Pack Intercessors with a Captain     | JI   |
| Space Wolves | Dreadnought                               | DR   |

The codes are the labels in the images further down.

<figure>
    <img src="/assets/images/blog/projector-photos/photo-1951.jpg" alt="A phone photo of a Warhammer 40k table: grey and orange ruins on a snowy mat, Necron Canoptek Wraiths at the bottom, left of centre, and Space Wolves units on the right" loading="lazy" />
    <figcaption>The middle of the first photo. The Canoptek Wraiths are at the bottom, left of centre, and the Space Wolves are on the right.</figcaption>
</figure>

I gave the photos to an agent and asked it to start testing object detection with [OpenCV](https://opencv.org/). The
session ran from 1:47 pm to about 3:00 pm. In that time it got to 14 of the 20 moves in the game, my friend caught its
worst mistake, and it rendered the game in [Blender](https://www.blender.org/) with the outlines the assembly would
project around each unit.

## The photos

The photos are 5712 x 4284 from an iPhone 17e (a 4.2 mm f/1.64 lens, 26 mm equivalent, 1/60 s at ISO 250). The EXIF
capture times put them in order, from 1:38:50 pm to 1:58:10 pm: 141 seconds between the first two, 12 minutes before
the third, and about a minute between each of the rest.

The tracker from the earlier posts doesn't apply here. It assumes a camera fixed above the table and a photo of the
empty board to compare against. Every photo is from a slightly different spot, there is no empty board, and the
terrain is tall enough to look different from every angle.

That's a problem with hand-held photos, not with the plan. The camera on the assembly will be mounted and won't move,
and part of calibrating it will be taking a snapshot of the empty board. With that,
[background subtraction](https://docs.opencv.org/4.x/d1/dc5/tutorial_background_subtraction.html) removes everything
that's the same as the empty board (the mat and the terrain), so what's left is the models.

## How it finds what moved

It relies on the mat being flat. As in the [first post in this series](/blog/2026-12-19-warhammer-map-projector/), a
homography maps one flat plane onto another, so two photos of the same mat line up exactly, even from different spots.
Anything standing above the mat doesn't line up. With hand-held photos, most of the work is telling a model that moved
apart from a ruin that only looks different because the camera moved. A fixed camera on the assembly won't have that
problem.

On the first pair it went like this:

1. **Line the photos up on the mat.** [SIFT](https://docs.opencv.org/4.x/da/df5/tutorial_py_sift_intro.html) finds up
   to 8,000 distinctive points in each photo, a
   [ratio test](https://docs.opencv.org/4.x/dc/dc3/tutorial_py_matcher.html) drops the ambiguous matches, and
   [MAGSAC](https://docs.opencv.org/4.x/de/d3e/tutorial_usac.html) fits a homography to the rest. Matching runs on a
   2400 px copy of each photo, and the result is scaled back up. On the first pair, 1,611 of the 2,499 matches agreed
   with it.
2. **Warp to a top-down board.** The agent picked the four board corners by eye in the first photo, and they map both
   photos onto a 60" x 44" board at 20 pixels to the inch. On the assembly this will be the printed corner markers from
   the first post, found with plain computer vision. I'm only using an LLM's vision to help prototype and check the
   results. Each 24 MP photo is area-averaged before the warp. Warping it straight down turns the mat's texture into
   noise that differs between photos, and the score drops to 11 of 20 with 5 false.
3. **Compare colours.** The difference in [Lab](https://en.wikipedia.org/wiki/CIELAB_color_space) colour finds the
   models that moved, and every terrain edge just as strongly.
4. **Throw away thin edges.** Parallax along a wall shows up as a thin sliver, and a unit seen from above is a compact
   patch. A [morphological opening](https://docs.opencv.org/4.x/d9/d61/tutorial_py_morphological_ops.html) removes the
   slivers and keeps the patches.
5. **Decide which photo each patch is in.** A unit that moved shows up twice: a patch where it was, only in the first
   photo, and a patch where it is now, only in the second. The models are darker than this mat, so the patch belongs
   to whichever photo is darker there. That's only true for this table. Other mats, models and lighting will need a lot
   more data.
6. **Pair them.** Each patch a unit left is paired with the arrived patch that looks most like it, by colour and size.
   Eventually the datasheets and army lists will help here, because they say how many models a unit has and what
   size their bases are.

<figure>
    <img src="/assets/images/blog/projector-photos/registration-blend.jpg" alt="The second photo warped onto the first and blended. The mat and terrain bases line up, while the tops of the ruins and the moved models appear doubled" loading="lazy" />
    <figcaption>The second photo lined up on the first and blended. The mat matches. The tops of the ruins and anything that moved are doubled.</figcaption>
</figure>

<figure>
    <img src="/assets/images/blog/projector-photos/raw-difference.jpg" alt="A black and white top-down difference image where moved models are solid white blobs, and the edges of every ruin are outlined in white too" loading="lazy" />
    <figcaption>The raw colour difference between the two top-down views. The solid blobs are models that moved. Everything else is terrain seen from a different angle.</figcaption>
</figure>

I had only given the agent the Necron units to start with, as a first test. On the first pair it found six units that
moved and paired each one correctly. Three were Necrons. The other three were Space Wolves, which it identified by
looking at the photos. The three Necron units that stayed put didn't show up at all. The one false change was a dark
crate the Wraiths had been standing in front of. When they moved the crate came into view, and the darker-wins rule gave
it to the wrong photo.

<figure>
    <img src="/assets/images/blog/projector-photos/first-pair-moves.jpg" alt="Two top-down board views side by side. On the left, red boxes mark where six units were. On the right, blue boxes mark where they arrived, joined by yellow arrows labelled with each move's length, from 5.4 to 14.9 inches" loading="lazy" />
    <figcaption>The first pair. Red boxes are where a unit was, blue boxes where it arrived, and the yellow arrows are the moves in inches. The small blue box on the crate near the bottom is the false change.</figcaption>
</figure>

The positions were rough at this point. It used the edge of each patch nearest the camera, which is the base for a
short model but 1 to 2 inches off for a tall one, because the top-down warp makes tall models lean away from the camera.

## Eight photos and a scorer

Next I sent all eight photos, turns 2 to 5, along with the Space Wolves list. Every photo was registered onto the first.
The later photos were harder to line up (as few as 466 of 874 matches agreed, against 1,611 for the first pair), but it
was enough every time.

To tune anything I needed labels, and there is no measured ground truth here. The agent read every unit's position in
every photo by eye from the top-down views and checked it against the full photos, to about half an inch for a single
model and 1 to 2 inches for a spread-out unit. Then it wrote a scorer: a labelled move counts as found when the detector
has a move that starts and ends within 4 inches of it.

How each change scored, as moves found out of the labelled moves, and false moves:

| Change                                         |       Found | False moves |
| ---------------------------------------------- | ----------: | ----------: |
| Darker photo wins                              |     13 / 20 |          17 |
| Median of all eight photos as the background   |     12 / 20 |          20 |
| Optical flow one way, up to 2"                 |     13 / 20 |           9 |
| Optical flow both ways, up to 3"               |     13 / 20 |           7 |
| Group models that move together, distance cost |     14 / 20 |           3 |
| Cap a single move at 24"                       | **14 / 20** |       **2** |

The first version found 13 of the 20 moves, with 17 false ones. Most of those were parallax. Between two photos from
different spots every ruin edge shifts a little, and the darker-wins rule turned those edges into units.

A median of all eight photos sounded like a way to get the empty board I didn't have, and it made things worse. A unit
that only moves once or twice spends most of the game in one spot, so it becomes part of the background.

Parallax is a short shift, so [optical flow](https://en.wikipedia.org/wiki/Optical_flow) limited to a couple of inches
can explain it. [DIS optical flow](https://docs.opencv.org/4.x/de/d4f/classcv_1_1DISOpticalFlow.html) in one direction
cut the false moves from 17 to 9, and running it both ways cut them to 7. A patch is a "before" patch if the flow from
the second photo can't explain it, and an "after" patch if the flow from the first one can't. That also decides which
photo a patch belongs to, so the darker-wins rule went away.

Other things changed along the way:

- **Pairing:** trying every possible pairing hung once a step had more than 20 patches. The
  [Hungarian algorithm](https://en.wikipedia.org/wiki/Hungarian_algorithm) replaced it, with dummy rows added so a
  patch can stay unpaired.
- **Cost:** a pair costs the [Bhattacharyya distance](https://en.wikipedia.org/wiki/Bhattacharyya_distance) between
  the two patches' colour histograms, plus a penalty for different sizes and a little for each inch between them. Pairs
  that cost more than 1.2 are rejected, and pairs less than 3" apart are the same model seen from a different angle.
- **Units:** moves that start together and move alike are merged into one unit move, and moves are linked across the
  whole game into units by position. It ended up with 9 units, and 8 of them match a labelled unit at most of their
  points.
- **Position:** a patch's position became the average of the 2" band nearest the camera, where the base meets the mat,
  instead of the very edge.

A grid search over 108 combinations of the flow distance, the sliver width, the cap, the minimum move and the distance
cost found between 10 and 15. The best found 15, but with 3 false moves, so I kept the setting with 14 and 2. Clustering
nearby patches, re-linking tracks by colour (worse at every threshold) and SIFT matching between patches didn't help
either.

## Where the camera was

The EXIF also gives the focal length, so the agent could work out where the phone was for every photo. The 26 mm
equivalent works out to 4,291 px for this sensor. Solving the camera position from the four board corners with that
focal length left 40 to 55 px of error at the corners. Letting the focal length float, so the board comes out at exactly
60" x 44", gives 3,968 px (about 24 mm equivalent; the phone rounds the figure and corrects its lens distortion), with 0
to 12 px of error. With only four corners, the focal length and the board depth trade off against each other. Keep the
EXIF focal length and the board comes out 45 to 46 inches deep, and I haven't measured the mat.

Positions are in board inches, with y = 44 at the near edge, so a camera at y = 70 is 26" back from the table:

| Photo | Seconds in | Camera x, y | Height above the battlefield | Corner error |
| ----- | ---------: | ----------: | ---------------------------: | -----------: |
| 1951  |          0 |  28.5, 77.7 |                        37.9" |       7.6 px |
| 1952  |        141 |  28.5, 72.6 |                        33.9" |       7.2 px |
| 1953  |        870 |  28.7, 70.6 |                        34.4" |       5.4 px |
| 1954  |        929 |  29.1, 70.1 |                        34.3" |       9.3 px |
| 1955  |      1,006 |  31.0, 62.1 |                        34.3" |       0.3 px |
| 1956  |      1,069 |  30.0, 63.0 |                        34.4" |       9.2 px |
| 1957  |      1,117 |  28.5, 69.0 |                        34.9" |      11.5 px |
| 1958  |      1,159 |  31.2, 61.4 |                        34.8" |       6.9 px |

My friend stood near the middle of the long edge every time, 17 to 34 inches back and 34 to 38 inches above the
battlefield. A tall model leans away from wherever the camera is, so a patch's position now comes from its side nearest
the camera's spot instead of the bottom of the view. That cut the median error at the ends of a move from 0.96" to
0.86", with the same score.

## Every move in the game

Every distance comes from the board size. The four corners map the photos onto a 60" x 44" board (assumed, I didn't
measure the mat), and at 20 pixels to the inch one pixel is 0.05". A move is the straight line between two positions in
board inches. Here is every labelled move with what the detector made of it. "Off by" is the further of its two ends
from the label.

| Step        | Unit | Labelled | Detected | Off by |
| ----------- | ---- | -------: | -------: | -----: |
| 1951 → 1952 | DR   |     7.2" |     8.8" |   1.9" |
| 1951 → 1952 | LG   |    13.5" |    14.0" |   1.3" |
| 1951 → 1952 | SK   |     7.8" |     8.1" |   0.6" |
| 1951 → 1952 | VD   |     5.4" |     6.0" |   1.9" |
| 1951 → 1952 | WR   |    10.1" |     9.3" |   2.8" |
| 1951 → 1952 | WS   |     5.4" |     5.7" |   0.3" |
| 1952 → 1953 | SK   |     9.3" |     9.9" |   0.7" |
| 1952 → 1953 | VD   |    11.1" |    11.0" |   0.9" |
| 1952 → 1953 | WR   |     6.3" |     6.2" |   3.4" |
| 1953 → 1954 | SZ   |    10.3" |    10.5" |   1.0" |
| 1953 → 1954 | SK   |     7.1" |   missed |        |
| 1954 → 1955 | LG   |    10.3" |   missed |        |
| 1955 → 1956 | SZ   |     6.1" |   missed |        |
| 1955 → 1956 | WAR  |     7.0" |   missed |        |
| 1956 → 1957 | LG   |     7.2" |     5.7" |   1.4" |
| 1956 → 1957 | SC   |    13.5" |    13.3" |   0.8" |
| 1956 → 1957 | SK   |     7.6" |   missed |        |
| 1957 → 1958 | JI   |     6.1" |     9.0" |   3.1" |
| 1957 → 1958 | LG   |     5.6" |     4.5" |   2.1" |
| 1957 → 1958 | SC   |     3.0" |   missed |        |

Units coming off and going on the table count too. The Wolf Scouts and the Jump Pack Intercessors came off at 1953, the
Intercessors came back down at 1955, the Void Dragon and the Dreadnought came off at 1956, and Szeras at 1957. Four of
those six show up as a patch left unpaired; the Dreadnought and Szeras don't.

Nothing uses base sizes or model counts yet. The datasheets have every model's base size, and the army list says how
many models are in each unit, so the area a unit should cover is known before the game starts. A patch twice that size
is two units in base contact, and a position can be the centre of the bases instead of a guess from the edge nearest
the camera.

<figure>
    <img src="/assets/images/blog/projector-photos/move-map.jpg" alt="A faded top-down view of the board with every labelled move drawn as arrows, green for Necron units and blue for Space Wolves units, each labelled with its unit code at its starting point. Red crosses mark units removed from the board, a ring marks the Jump Pack Intercessors arriving, and thinner yellow arrows show the moves the detector found, mostly running alongside the labelled ones" loading="lazy" />
    <figcaption>Every move in the game on one board. Green arrows are Necron moves and blue arrows Space Wolves moves, from the labels. Yellow arrows are what the detector found. Red crosses are units coming off the table, and the ring is the Intercessors arriving.</figcaption>
</figure>

## "It didn't get Logan's move right"

My friend looked at the annotated results and replied:

> It didn't get Logan's move right. In 1955 Logan "charged" the king and wrapped around. It's showing he moved across
> the map.

He was right about the arrow. Between photos 1954 and 1955 there was a 25.4" arrow that looked like Logan Grimnar
crossing the board. It was a false pairing: the Jump Pack Intercessors arriving, paired with a leftover parallax patch.
Logan's real move wasn't found at all, because he was hidden behind the Void Dragon in 1954.

<figure>
    <img src="/assets/images/blog/projector-photos/logan-hidden.jpg" alt="Two crops of the same corner of the table. In the top one, from photo 1954, the tall Void Dragon model blocks the view behind it. In the bottom one, from photo 1955, Logan Grimnar and his Terminators are in view next to the Void Dragon" loading="lazy" style="max-width: 560px; margin-inline: auto; display: block" />
    <figcaption>The same corner in 1954 (top) and 1955 (bottom). In 1954 Logan and his Terminators are behind the Void Dragon.</figcaption>
</figure>

The fix came from the game itself. Every labelled move was 13.5" or less, which fits a move plus a charge in one turn.
The false pairing cost 1.12, just under the 1.2 limit for a pair, so the cost couldn't reject it. A hard cap of 24" on a
single move kept 14 of 20 found and cut the false moves from 3 to 2. A 20" cap does the same, and at 18" it starts
cutting real moves, so 24" leaves room over the longest legal move.

<figure>
    <img src="/assets/images/blog/projector-photos/step-4-logan.jpg" alt="Two top-down crops of the same area, before and after. On the left a red box with a magenta ring marks where Logan's unit was. On the right a blue box with a magenta ring marks where the Jump Pack Intercessors arrived. No arrow joins them" loading="lazy" />
    <figcaption>1954 to 1955 with the cap. Logan's start (red, left) and the Intercessors' arrival (blue, right) are both left unpaired, which the magenta rings mark.</figcaption>
</figure>

The scorer had that arrow down as one false move out of three. My friend knew it was wrong as soon as he saw it.

## Six misses, and why

The final result is 14 of 20 moves found with 2 false ones, from one staged game, one table and eight photos. These are
the six it misses:

- **The Silent King, twice:** a tall model standing against the tall orange ruin, in similar colours.
- **Logan, 1954 to 1955:** hidden behind the Void Dragon.
- **The Warriors, 1955 to 1956:** they started behind a ruin.
- **Illuminor Szeras, 1955 to 1956:** he ended up in base contact with the Jump Pack Intercessors, and the two merged
  into one patch.
- **The Scarabs, 1957 to 1958:** a 3" move, just over the 2" that counts as a move.

The two false moves are both short: 4.3" at 1955 to 1956, and 8.5" in the last step, where a Scarab was paired with the
Intercessors' arrival.

More tuning of these settings won't fix the misses. The grid search topped out at 15, and detecting at a higher
resolution was worse (10 found at 30 pixels to the inch, 9 at 40), because the blur, the flow and the thresholds are
tuned in pixels at 20. The things I'm planning for the assembly should help with most of them:

- **A fixed camera above the table:** a model behind the Void Dragon isn't hidden from above, and a camera that doesn't
  move has no parallax for the tracker to explain away.
- **An empty-board snapshot:** background subtraction against the empty board removes the orange ruin, so the Silent
  King doesn't have to stand out against it.
- **Datasheets and army lists:** base sizes say when one patch is really two units in base contact, like Szeras and the
  Intercessors.

## Replaying the game in Blender

I wanted to see the game play out, so I asked for a 3D replay in Blender.

<figure>
    <video controls playsinline preload="metadata" poster="/assets/images/blog/projector-photos/replay-poster.jpg">
        <source src="/assets/video/game-replay.mp4" type="video/mp4" />
        Your browser can't play this video.
    </video>
    <figcaption>The game replayed from the labels. The green and blue outlines are what the assembly would project around each unit, and the yellow arrows are the moves the detector found.</figcaption>
</figure>

The board, terrain and models are stand-ins. The agent added terrain footprints (floor plates, blocks and ruin walls
with heights) and each unit's model count and base size to the dataset by eye, for display only. Each model is a base,
a body and a glowing head, grouped in a cluster with a floating unit code. Only the unit positions and the detector's
arrows come from the data. The units move through the labelled positions (a 1 second hold per photo and 1.5 seconds per
move) and shrink away when they're removed.

It runs in stock headless Blender 5.1 with
[EEVEE](https://docs.blender.org/manual/en/latest/render/eevee/index.html): 631 frames at 1280 x 720 in about 4 minutes
on my laptop's CPU. OpenCV adds the captions and [ffmpeg](https://ffmpeg.org/) encodes the video.

I never had a photo of the empty mat, so the agent tried to build one from the eight photos. It took the per-pixel
median of the registered photos and filled in the spots under the units. The tall ruins lean differently in every
photo, so they stayed in the median as dark smears, and the filled-in spots came out as starburst blotches.

<figure>
    <img src="/assets/images/blog/projector-photos/median-mat.jpg" alt="A top-down median of the eight photos with a grid in inches. The mat is clear, but every ruin is a dark, smeared shape leaning in several directions" loading="lazy" />
    <figcaption>The median of the eight photos. The mat comes through, and every ruin is a smear.</figcaption>
</figure>

The mat in the video is a plain stand-in made with OpenCV from the photos' colours. It takes the median colour of the
bright mat pixels in each 4" square, blurs it, and adds a little noise and a faint 1" grid. The first renders were also
nearly white, from light terrain, strong glow and Blender's
[AgX](https://docs.blender.org/manual/en/latest/render/color_management/index.html) view transform. Darker terrain,
weaker lights, the AgX Medium High Contrast look and -0.6 exposure fixed that.

### The outlines the assembly would project

Then I asked for the outlines the assembly would project, green for Necrons and blue for Space Wolves. The shape comes
from the same code the assembly uses, from the [first post](/blog/2026-12-19-warhammer-map-projector/): every base gets
a 0.6" buffer and the models are joined along a
[minimum spanning tree](https://en.wikipedia.org/wiki/Minimum_spanning_tree), so the outline follows the formation. In
the render each outline is a glowing ribbon on the mat with a faint wash inside, and it moves with its unit.

At a glow strength of 3, AgX washed the colours out toward white, and 1.1 keeps them saturated. The ribbons also
disappeared under the 0.12" floor plates, so the Warriors and Szeras lost theirs. They now sit at 0.16", where projected
light would land on top of the plates. Light landing on taller terrain, like ruin floors and crate tops, isn't modelled.

## Collecting real data

I don't have the hardware yet, so until I do, the next data will come from my own Logitech webcam (the one I stream
with) and more phone photos, this time of a real game:

- **Webcam snapshots:** the webcam takes a picture every few seconds through a whole game, starting with the empty
  board.
- **Audio transcripts:** the players describe what's happening ("Logan charges the Silent King"), which gives each
  snapshot context that the labels can come from.
- **Army lists:** both lists loaded before the game, so every unit's model count and base sizes are known.
- **A real game:** full 2,000 point armies played start to finish, instead of a few units moved by hand.

This test was ten units, eight photos and a phone. The next one is a full game.

Related posts:

- [Can a Raspberry Pi and a projector set up my 40k terrain?](/blog/2026-12-19-warhammer-map-projector/)
- [My detector aced the test on simulated 40k tables. Then I showed it real miniatures.](/blog/2026-12-19-projector-unit-tracking-followup/)
