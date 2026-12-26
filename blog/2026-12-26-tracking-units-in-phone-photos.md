---
layout: post.njk
title: Finding what moved in eight phone photos of a real Warhammer game
description: The first time my unit tracking ran on a real game. Hand-held photos with no fixed camera and no empty board, a player who caught the worst mistake, and a 3D replay in Blender with the outlines the projector would draw.
date: 2026-12-26T16:00:00-08:00
series: warhammer-projector
draft: true
tags:
    - warhammer
    - opencv
    - blender
    - ai
---

The [last post](/blog/2026-12-19-projector-unit-tracking-followup/) ended with "I need my own dataset". My detector was
perfect on simulated boards and fell apart on real photos. Then a friend played a game of Necrons against Space Wolves
and sent me photos of it as it went. They aren't from the camera the projector will have. They're hand-held phone
photos, taken from wherever they were standing. But it's a real table with real models, and it's the first time any of my
tracking has run on one.

<!-- TODO(author): confirm I can describe the game this way (my friend played and photographed it) and whether to name them. -->
<!-- TODO(author): confirm I can publish the photos. Every photo in this post is cropped to the battlefield. -->

<figure>
    <img src="/assets/images/blog/projector-photos/photo-1951.jpg" alt="A phone photo of a Warhammer 40k table mid-game: grey and orange ruins on a snowy mat, Necron Canoptek Wraiths in the foreground and Space Wolves units further back" loading="lazy" />
    <figcaption>The middle of the first photo, cropped to the battlefield. The Canoptek Wraiths are at the front.</figcaption>
</figure>

I gave the photos to an agent and asked it to start testing object detection with [OpenCV](https://opencv.org/). By the
end of the day it was finding 15 of the 20 moves in the game, the player had caught its worst mistake, and it had
rendered the whole game in [Blender](https://www.blender.org/) with the outlines the projector would draw around each
unit.

## Two photos and no metadata

The first two photos were taken one after the other, with some Necron units moved in between. I hoped the files would
tell me the camera, the lens and the time. They didn't. The attachments arrived resized to 2000 x 1500 with all the
EXIF data stripped, so the order had to come from the file numbers.

The tracker from the earlier posts didn't apply either. It assumes a camera fixed above the table and a photo of the
empty board to compare against. Here every photo is from a slightly different spot, there is no empty board, and the
terrain is tall enough to look different from every angle.

## How it finds what moved

It all relies on the mat being flat. As in the [projector post](/blog/2026-12-19-warhammer-map-projector/), a
homography maps one flat plane onto another, so two photos of the same mat can be lined up exactly, even when they were
taken from different spots. Anything that stands above the mat won't line up, and most of the work is telling a model
that moved apart from a ruin that only looks different because the camera moved.

On the first pair it went like this:

1. **Line the photos up on the mat.** [SIFT](https://docs.opencv.org/4.x/da/df5/tutorial_py_sift_intro.html) finds up
   to 8,000 distinctive points in each photo, a [ratio test](https://docs.opencv.org/4.x/dc/dc3/tutorial_py_matcher.html)
   drops the ambiguous matches, and [MAGSAC](https://docs.opencv.org/4.x/de/d3e/tutorial_usac.html) fits a homography
   to the rest. 1,806 of the 2,522 matches agreed with it.
2. **Warp to a top-down board.** Four board corners picked by eye in the first photo map both photos onto a 60" x 44"
   board.
3. **Compare colours.** The difference in [Lab](https://en.wikipedia.org/wiki/CIELAB_color_space) colour finds the
   models that moved, and every terrain edge just as strongly.
4. **Throw away thin edges.** Parallax along a wall shows up as a thin sliver, and a unit seen from above is a compact
   patch. A [morphological opening](https://docs.opencv.org/4.x/d9/d61/tutorial_py_morphological_ops.html) with a
   disc a fraction of an inch wide removes the slivers and keeps the patches.
5. **Decide which photo each patch is in.** A unit that moved shows up twice: a patch where it was, only in the first
   photo, and a patch where it is now, only in the second. The models are darker than this mat, so the patch belongs
   to whichever photo is darker there.
6. **Pair them.** Each patch a unit left is paired with the arrived patch that looks most like it, by its colour and
   size.

<figure>
    <img src="/assets/images/blog/projector-photos/registration-blend.jpg" alt="The second photo warped onto the first and blended. The mat and terrain bases line up, while the tops of the ruins and the moved models appear doubled" loading="lazy" />
    <figcaption>The second photo lined up on the first and blended. The mat matches. The tops of the ruins and anything that moved are doubled.</figcaption>
</figure>

<figure>
    <img src="/assets/images/blog/projector-photos/raw-difference.jpg" alt="A black and white top-down difference image where moved models are solid white blobs, and the edges of every ruin are outlined in white too" loading="lazy" />
    <figcaption>The raw colour difference between the two top-down views. The solid blobs are models that moved. Everything else is terrain seen from a different angle.</figcaption>
</figure>

On that first pair it found all six units that moved and paired each one correctly. Three were the Necron units I knew
about. The other three were Space Wolves units nobody had mentioned, and checking by eye confirmed they had moved too.
The three Necron units that stayed put didn't show up at all. The one false change was a dark crate that the Wraiths
had been standing in front of. When they moved the crate came into view, and the darker-wins rule gave it to the wrong
photo.

<figure>
    <img src="/assets/images/blog/projector-photos/first-pair-moves.jpg" alt="Two top-down board views side by side. On the left, red boxes mark where six units were. On the right, blue boxes mark where they arrived, joined by yellow arrows labelled with each move's length, from 5.4 to 14.9 inches" loading="lazy" />
    <figcaption>The first pair. Red boxes are where a unit was, blue boxes where it arrived, and the yellow arrows are the moves in inches. The small blue box on the crate near the bottom is the false change.</figcaption>
</figure>

The positions were rough. It used the edge of each patch nearest the camera, which is the base for a short model, but
1 to 2 inches off for a tall one, because the top-down warp makes tall models lean away from the camera.

## Eight photos and a scorer

Then I got all eight photos, turns 2 to 5 with models removed as they died, along with the Space Wolves list. Every
photo was registered onto the first. The later photos were harder to line up (as few as 489 matches agreed, against
1,806 for the first pair), but it was enough every time.

To tune anything I needed labels, and there is no measured ground truth here. The agent read every unit's position in
every photo by eye from the top-down views and checked it against the original photos. Its own estimate is that they're
good to about 2 inches. Then it wrote a scorer: a labelled move counts as found when the detector has a move that starts
and ends within 4 inches of it.

How each change scored, as moves found out of the labelled moves, and false moves:

| Change                                                  |         Found |  False moves |
| ------------------------------------------------------- | ------------: | -----------: |
| Darker photo wins, try every possible pairing           |       12 / 21 |           24 |
| Median of all eight photos as the background            |        8 / 21 | not recorded |
| Optical flow one way, up to 2"                          |        9 / 21 |            9 |
| Optical flow both ways, up to 3"                        |       15 / 21 | not recorded |
| Group models that move together, distance cost, relabel |       15 / 20 |            3 |
| Grid search over the settings                           | 13 to 15 / 20 |       2 to 3 |
| Cap a single move at 24"                                |   **15 / 20** |        **2** |

The first version found just over half the moves, with 24 false ones. Most of those were parallax. Between two photos
from different spots, every ruin edge shifts a little, and the darker-wins rule turned those edges into units.

The median of all eight photos sounded like a way to get the empty board I didn't have, and it made things worse. A
unit that only moves once or twice spends most of the game in one spot, so it becomes part of the background.

Parallax is a short shift, so [optical flow](https://en.wikipedia.org/wiki/Optical_flow) limited to a couple of inches
can explain it. [DIS optical flow](https://docs.opencv.org/4.x/de/d4f/classcv_1_1DISOpticalFlow.html) in one direction
cut the false moves from 24 to 9, but it also erased small arrivals like the Scarab swarms, because warping one view to
look like the other borrows the mat around a small model. Running it both ways fixed that. A patch is a "before" patch
if the flow from the second photo can't explain it, and an "after" patch if the flow from the first one can't. That
also decides which photo a patch belongs to, so the darker-wins rule went away.

Other things changed along the way:

- **Pairing:** trying every possible pairing hung once a step had more than 20 patches. The
  [Hungarian algorithm](https://en.wikipedia.org/wiki/Hungarian_algorithm) replaced it, with dummy rows added so a
  patch can stay unpaired.
- **Cost:** a pair costs the [Bhattacharyya distance](https://en.wikipedia.org/wiki/Bhattacharyya_distance) between
  the two patches' colour histograms, plus a penalty for different sizes and a little for each inch between them. Pairs
  that cost too much are rejected, and pairs less than 3" apart are the same model seen from a different angle.
- **Units:** moves that start together and move alike are merged into one unit move, and moves are linked across the
  whole game into units by position. It ended up with 10 units, mostly matching the labels.
- **Position:** a patch's position became the average of the 2" band nearest the camera instead of the very edge.
- **Labels:** the agent re-read the photos and corrected some of its own labels, which is why the total drops from 21
  to 20.

A grid search over the flow distance, the sliver width, clustering, the distance caps, the minimum move and the
distance cost never got past 15. Clustering nearby patches, re-linking tracks by colour (worse at every threshold) and
SIFT matching between patches didn't help either.

## "It didn't get Logan's move right"

The player who took the photos looked at the annotated results and replied:

> It didn't get Logan's move right. In 1955 Logan "charged" the king and wrapped around. It's showing he moved across
> the map.

They were right about the arrow. Between photos 1954 and 1955 there was a 25.4" arrow that looked like Logan Grimnar
crossing the board. It was a false pairing: the Jump Pack Intercessors arriving, paired with a leftover parallax patch.
Logan's real move wasn't found at all, because he was hidden behind the Void Dragon in 1954.

<figure>
    <img src="/assets/images/blog/projector-photos/logan-hidden.jpg" alt="Two crops of the same corner of the table. In the top one, from photo 1954, the tall Void Dragon model blocks the view behind it. In the bottom one, from photo 1955, Logan Grimnar and his Terminators stand around the Void Dragon's base" loading="lazy" style="max-width: 560px; margin-inline: auto; display: block" />
    <figcaption>The same corner in 1954 (top) and 1955 (bottom). In 1954 Logan and his Terminators are behind the Void Dragon.</figcaption>
</figure>

There's one thing I still don't know. In the labels, Logan's unit ends up around the Void Dragon's base, on the other
side of a ruin from the Silent King. I've asked whether they wrapped around the Void Dragon or the King, and I don't
have an answer yet.

<!-- TODO(author): update once we know whether Logan's unit wrapped around the Void Dragon or the Silent King in 1955. -->

The fix came from the game itself. Every real move in the game was 15" or less, which fits a move plus a charge in one
turn. Both false long moves had a pairing cost of about 1.0, under the 1.2 limit for a pair, so the cost couldn't
reject them. A hard cap of 24" on a single move kept 15 of 20 found and cut the false moves from 3 to 2. I tried
tighter caps too, and at 20" and 18" the crowded last step paired differently and lost two real moves.

<figure>
    <img src="/assets/images/blog/projector-photos/step-4-logan.jpg" alt="Two top-down crops of the same area, before and after. On the left a red box with a magenta ring marks where Logan's unit was. On the right a blue box with a magenta ring marks where the Jump Pack Intercessors arrived. No arrow joins them" loading="lazy" />
    <figcaption>1954 to 1955 with the cap. Logan's start (red, left) and the Intercessors' arrival (blue, right) are both left unpaired, which the magenta rings mark. No more arrow across the board.</figcaption>
</figure>

The scorer had that arrow down as one false move out of three. The player knew it was impossible as soon as they saw it.

## Five misses, and why

The final result is 15 of 20 moves found with 2 false ones. It's one game, one table and eight photos, so that's a small
sample. These are the five it misses:

- **The Silent King, twice:** a tall model standing against the tall orange ruin, in similar colours.
- **Logan, 1954 to 1955:** hidden behind the Void Dragon.
- **The Warriors, 1955 to 1956:** they started behind a ruin.
- **Illuminor Szeras, 1955 to 1956:** he ended up in base contact with the Jump Pack Intercessors, and the two merged
  into one patch.

The two false moves are a short one at 1955 to 1956, and a 22.6" one in the last step, where a Scarab base was paired
with a patch next to Logan (just under the cap). It also noticed units being removed. Four of the six units that died
show up as patches that are left unpaired.

None of the misses look like something more tuning would fix, which matches where the grid search stopped. They're
about what a phone held at the side of the table can see.

## Replaying the game in Blender

Reading seven pairs of side-by-side images is a slow way to review a game, so I asked for a 3D replay in Blender.

<figure>
    <video controls playsinline preload="metadata" poster="/assets/images/blog/projector-photos/replay-poster.jpg">
        <source src="/assets/video/game-replay.mp4" type="video/mp4" />
        Your browser can't play this video.
    </video>
    <figcaption>The game replayed from the labels. The green and blue outlines are what the projector would draw around each unit, and the yellow arrows are the moves the detector found.</figcaption>
</figure>

The board, terrain and models are stand-ins. The agent added terrain footprints (floor plates, blocks and ruin walls
with heights) and each unit's model count and base size to the dataset by eye, for display only. Each model is a base,
a body and a glowing head, grouped in a cluster with a floating unit code. Only the unit positions and the detector's
arrows come from the data. The units move through the labelled positions (a 1 second hold per photo and 1.5 seconds per
move) and shrink away when they're removed. The detector's moves are drawn as yellow arrows during the step they were
found in, so its hits and misses show up next to the labels.

It runs in stock headless Blender 5.1 with
[EEVEE](https://docs.blender.org/manual/en/latest/render/eevee/index.html): 631 frames at 1280 x 720 in about 4 minutes
on my laptop's CPU. OpenCV adds the captions and [ffmpeg](https://ffmpeg.org/) encodes the video.

The first try at the mat was clever and didn't work. It took the per-pixel median of the eight registered photos and
filled in the spots under the units. The tall ruins lean differently in every photo, so they stayed in the median as
dark smears, and the filled-in spots came out as starburst blotches.

<figure>
    <img src="/assets/images/blog/projector-photos/median-mat.jpg" alt="A top-down median of the eight photos with a grid in inches. The mat is clear, but every ruin is a dark, smeared shape leaning in several directions" loading="lazy" />
    <figcaption>The median of the eight photos. The mat comes through, and every ruin is a smear.</figcaption>
</figure>

It was replaced with a clean mat in the photos' colours: the median colour of the bright mat pixels in each 4" square,
smoothed, with a little noise and a faint 1" grid. The first renders were also nearly white, from light terrain, strong
glow and Blender's [AgX](https://docs.blender.org/manual/en/latest/render/color_management/index.html) view transform.
Darker terrain, weaker lights, the AgX Medium High Contrast look and -0.6 exposure fixed that.

### The outlines the projector would draw

Then I asked for the outlines the projector would draw, green for Necrons and blue for Space Wolves. The shape comes
from the same code the projector uses, from the [first post](/blog/2026-12-19-warhammer-map-projector/): every base
gets a 0.6" buffer and the models are joined along a
[minimum spanning tree](https://en.wikipedia.org/wiki/Minimum_spanning_tree), so the outline follows the formation. In
the render each outline is a glowing ribbon on the mat with a faint wash inside, and it moves with its unit.

At a glow strength of 3, AgX washed the colours out toward white, and 1.1 keeps them saturated. The ribbons also
disappeared under the 0.12" floor plates, so the Warriors and Szeras lost theirs. They now sit at 0.16", where projected
light would land on top of the plates. Light landing on taller terrain, like ruin floors and crate tops, isn't modelled.

## A camera above the table

The misses that are left come down to three things: a model hidden behind a taller one, a tall model against terrain of
the same colour, and two units in base contact. All three come from looking at the table from the side. From above, the
Void Dragon doesn't hide anything behind it, the Silent King is a base on the mat instead of a silhouette against a
ruin, and there's a gap between two bases. That's where the projector's camera will be, on a rig I still haven't built.

Hand-held photos were never the plan, but they answered something the simulator couldn't. Two photos from different
spots are enough to find what moved, with no fixed camera and no empty board. The next photos need to come from above
the table, which means it's time to build the rig.

Related posts:

- [Projecting Warhammer maps onto the table with a $22 computer](/blog/2026-12-19-warhammer-map-projector/)
- [My model detector scored a perfect 1.0, then I showed it a photo](/blog/2026-12-19-projector-unit-tracking-followup/)
