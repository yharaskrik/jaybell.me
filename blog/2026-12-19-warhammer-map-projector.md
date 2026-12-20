---
layout: post.njk
title: Projecting Warhammer maps onto the table with a $22 computer
description: Setting up Warhammer terrain from a layout on your phone takes forever, so I started building a small projector that draws the layout right onto the table. I don't have the hardware yet, so we simulated all of it.
date: 2026-12-19T11:00:00-08:00
series: warhammer-projector
tags:
    - warhammer
    - opencv
    - raspberry-pi
    - hardware
    - ai
---

If you have ever set up a game of [Warhammer 40k](https://warhammer40000.com/) you know how it goes. Sometimes we use a layout from the [Event
Companion](https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/) PDF and sometimes we use the [War Journal](https://www.warhammer-community.com/en-gb/articles/dv1aslrr/new40k-new-app-for-a-new-edition/) setup in the 40k app, but either way it's the same thing. Pinch to
zoom in on someone's phone to find the layout, measure 12" from this edge and 6" from that one, place a ruin, talk about
whether that's the right ruin and if it's rotated the right way, then measure again. It takes a while and everyone at
the table ends up holding a tape measure.

So this morning I asked an agent this:

> If I want to build a little mini projector with an arduino or some other tiny computer that I could clip to a light
> hanging above a table that we could then anchor the rectangle to on the table, then from our phones send the
> warhammer map to it to project the outlines of the buildings/terrain, etc onto the table (by calculating based on
> the 4 anchors), how would I do that, what hardware would I need, what software would we write?

A few hours later I had a simulated prototype that works end to end, 3D printable housing files and a demo video. I
don't have the hardware yet, so everything here runs against a simulator. This is the demo:

<figure>
    <video controls playsinline preload="metadata" poster="/assets/images/blog/projector/demo-poster.jpg">
        <source src="/assets/video/projector-demo.mp4" type="video/mp4" />
        Your browser can't play this video.
    </video>
    <figcaption>Simulated camera capture → <a href="https://opencv.org/">OpenCV</a> finds the anchors → perspective correction → terrain projected onto the mat.</figcaption>
</figure>

## How it works

The table is a flat plane and the projector image is a flat plane. You can map any point on one plane to the other
with a 3x3 matrix called a homography, and it only takes four matching points to work it out.

So if you know:

1. Four points on the table in inches (for example the corners of a 60" x 44" Strike Force board)
2. Which projector pixels land on those four points

then you can draw any map onto the table, even if the projector is hanging off to the side at an angle. Straight lines
stay straight lines, so you don't even need to warp an image. You just transform the corners of each piece of terrain
and draw lines between them.

My first thought was that we would need AI to find the corners of the table. We don't. You print four [ArUco markers](https://docs.opencv.org/4.x/d5/dae/tutorial_aruco_detection.html)
(they look like little QR codes), tape them to the corners and [OpenCV](https://opencv.org/) finds them in milliseconds, even in a dim room.

The calibration goes like this:

1. The camera finds the four printed markers, which gives camera pixels to table inches
2. The projector shows its own markers and the camera finds those too, which gives camera pixels to projector pixels
3. Put those together and you get table inches to projector pixels
4. Draw the map

<figure>
    <img src="/assets/images/blog/projector/homography-steps.png" alt="Four panels: the camera capture, the detected ArUco markers, the board grid warped into the camera, and the layout mapped to projector pixels" loading="lazy" />
    <figcaption>From the camera's view of the four markers to the layout in projector pixels. All simulated.</figcaption>
</figure>

## The hardware

I started with a [Raspberry Pi Pico 2](https://www.raspberrypi.com/products/raspberry-pi-pico-2/) because it is tiny
and cheap. It's also a microcontroller with 520 KB of RAM and no video output, so the best it could do is a blocky
640x480 signal. That wasn't going to work.

I also looked at laser galvo projectors for a bit (two small mirrors that steer a laser to draw lines, which is pretty
much exactly what I was picturing). The problem is they are Class 3B or 4 lasers, and I'm not hanging one of those
over a table of people leaning in to measure things.

So this is where we landed (it all had to be available in Canada):

| Part      | What                                                                                                                          |   ~CAD |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- | -----: |
| Computer  | [Raspberry Pi Zero 2 W](https://www.raspberrypi.com/products/raspberry-pi-zero-2-w/)                                          |    $22 |
| Projector | [Magcubic HY300](https://www.magcubic.com/products/miniprojector-hy300pro) mini projector (native 720p, short throw, HDMI in) | $55-80 |
| Camera    | 160° OV5647 fisheye camera with the Pi Zero ribbon cable                                                                      |    $30 |
| Extras    | Power supply, mini HDMI cable, heatsink, microSD                                                                              |   ~$35 |

That's about $140-170 CAD in total, and the Pi is the cheapest part.

I asked about using a cheap projector tripod too, and the agent worked out that it wouldn't work. At its max height of
45 cm the image would only be about 22" x 12.5", and to cover a 60" x 44" board the lens needs to be around 62.6" above
the table. So I'll probably need a photography boom stand.

## The software

It lives in an [Nx](https://nx.dev/) workspace next to my
[Warhammer Update Log](/blog/2026-12-19-warhammer-update-log/) site. The server started out in [Go](https://go.dev/) (a nice 6.1 MB ARM64
binary), but we ended up moving it to [Python](https://www.python.org/) so the device is just one language plus the web app. The pieces are:

- [Python](https://www.python.org/) and [OpenCV](https://opencv.org/) on the Pi for the vision side (ArUco and [ChArUco](https://docs.opencv.org/4.x/df/d4a/tutorial_charuco_detection.html) detection, lens calibration, homographies) and a
  small Python server that serves the web app
- A phone controller built with [SolidJS](https://www.solidjs.com/) 2 and a lot of [TanStack](https://tanstack.com/) (Start, Router, Query, Store,
  Form, Table, Pacer and Hotkeys), with [Kobalte](https://kobalte.dev/) for the UI components
- A shared design system in Nx libraries, so the controller and the Update Log look like they belong together
- The Python side uses the [Astral](https://astral.sh/) tools: [uv](https://docs.astral.sh/uv/) for dependencies,
  [ruff](https://docs.astral.sh/ruff/) for linting and formatting and [ty](https://docs.astral.sh/ty/) for type
  checking. ty found two real bugs on its first run (an unchecked empty camera frame and a missing PDF page)

Your phone connects straight to the Pi over its own Wi-Fi hotspot. I originally wanted to host the controller on
[Cloudflare](https://pages.cloudflare.com/), but an HTTPS page can't talk to `http://192.168.x.x` (mixed content), and a game table shouldn't depend on
the store's internet anyway. To pair, the plan is for the projector to draw a QR code on the table when it boots, so you
scan the one that is physically in front of you and always connect to the right box.

<figure>
    <img src="/assets/images/blog/projector/controller.png" alt="The phone controller with layer toggles for footprints, buildings, objectives and deployment zones" loading="lazy" style="max-width: 320px; margin-inline: auto; display: block" />
    <figcaption>The phone controller. Layers, guide labels, calibration and the device settings are in side panels.</figcaption>
</figure>

Right now the maps come out of the [Event Companion](https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/) PDF. The importer found all 45 layouts, finds the board border on each
one, rotates it to landscape and keeps the colours, icons, objectives and measurements. There is also a guide layer you
can turn on with labels and arrows ("dense terrain", "this is component GH", "home objective") to help newer players
see what goes where.

<figure>
    <img src="/assets/images/blog/projector/projected-layout.jpg" alt="A terrain layout warped into projector space, ready to be projected onto the table at an angle" loading="lazy" />
    <figcaption>A layout warped into projector pixels for a projector mounted at an angle. Layout from the <a href="https://www.games-workshop.com/">Games Workshop</a> Event Companion.</figcaption>
</figure>

## Testing without the hardware

Since I don't have any of the parts yet, the agent built a simulator. It's a virtual table where it can move the
projector and camera around and add fisheye distortion, blur, JPEG compression, bad lighting, and someone's arm
covering a marker.

The first run did not go well, it only accepted 2 of 20 scenes. When the projector was higher up, its calibration
markers landed on top of the printed ones and confused everything. Moving the projected markers inward and refining
the corners got the next run to 26 of 30.

Then it ran 1,000 scenes:

| Metric                                  |      Result |
| --------------------------------------- | ----------: |
| Accepted calibrations                   | 824 / 1,000 |
| Covered anchors correctly rejected      |   100 / 100 |
| Mean error (accepted scenes)            |     0.98 mm |
| Worst error (accepted scenes)           |     3.00 mm |
| Accepted scenes outside the error limit |           0 |

<figure>
    <img src="/assets/images/blog/projector/calibration-sweep.png" alt="A histogram of the worst error per accepted scene, all under 3 mm, next to bars for accepted and rejected scenes" loading="lazy" />
    <figcaption>Every accepted scene was well under the 6 mm limit. The 76 other rejections were scenes where a marker wasn't found.</figcaption>
</figure>

The last row matters more to me than the first. Rejecting a calibration is fine, you just move your arm and try again.
Accepting a bad one means your ruins are in the wrong spot.

I also wanted to know if a Pi Zero could actually keep up, so it ran everything in an ARM64 [Docker](https://www.docker.com/) container limited to
roughly what a Pi has:

|                      | 384 MB, 1 core | 256 MB, 0.5 core |
| -------------------- | -------------: | ---------------: |
| Initial calibration  |         254 ms |           938 ms |
| Median map switch    |          77 ms |           116 ms |
| Maps rendered        |        45 / 45 |          45 / 45 |
| Out of memory errors |              0 |                0 |

These numbers are from a run on 19 December while my machine was busy with other things, so they are a bit noisy.
Docker also can't fake the Pi's real CPU, heat or camera overhead, so this is more "probably fine" than "definitely
fine", but it's a good sign.

We also ran this before and after moving the server from Go to Python. I assumed one Python process would use less
memory than two, and it didn't. Peak memory went up a bit (366 to 374 MiB against 353 MiB for Go at 384 MiB), and most
of that came from other engine changes, not the server. Map switching was about the same, 76 to 95 ms against 80 ms
for Go at 384 MiB and 122 ms against 193 ms at 256 MiB. So it was a wash, and I'm fine with that for one less language
on the device.

## Some things that went wrong

Not everything was smooth:

1. On phones the whole page scrolled even though the side panel was the only thing that should. Kobalte hides the real
   radio and checkbox inputs behind the styled ones, and those hidden inputs were absolutely positioned, so they
   escaped the scrolling panel and stretched the page. Giving the segmented control items and checkboxes
   `position: relative` fixed it.
2. After moving to Python, the release bundle still had the old Go binary in it, because the bundle script never
   cleaned out its folder.
3. The bundle also failed every so often with a PNG read error. The simulator was rewriting frame images while the
   tests were reading them, so now the tests wait for the simulator to finish.

## The housing

The camera and projector need to stay in the same spot relative to each other (that is what lets the calibration be
automatic), so it needs a housing. I pointed the agent at [Bob](https://github.com/Bndrwe/bob), a small 3D modelling
engine made for AI agents, and it wrote the parts as scripts like this:

```text
# One numeric unit = one STL millimetre.
radius = 47.4 + 1
depth = 11
body = box(48,130,18,at=(0,-15,-9)) | bevel(vertical,3,3)
 | cut(cyl(radius,140,axis=y,segs=192,at=(0,-15,-depth-radius)))
# Strap tunnels 12 x 3 through both sides
 | cut(box(54,12,3,at=(0,-41,-5)))
 | cut(box(54,12,3,at=(0,41,-5)))
```

Bob returns checks the agent can read (is it a closed solid, do the bolt holes line up, do any parts overlap), so it
fixed its own mistakes before giving me the STL files. At one point I asked "can you not find the schematics for the Pi
and camera online?" and it went and found the official Pi Zero 2 W mechanical drawing and checked the mounting holes
against it.

![A 3D render of the printed saddle strapped to the cylindrical projector, holding the Pi Zero and the camera bracket](/assets/images/blog/projector/assembly.png)

What it came up with is a saddle that straps around the projector with Velcro (so I don't have to take the projector
apart), a platform for the Pi with a vented cover, an adjustable camera bracket and a small test print to check the
curve before printing the whole thing.

## Can it track units?

Since there is a camera there anyway, I had to ask if it could track where my units are during the game. It's hard to
find labelled photos of Warhammer games, so for the prototype we went with a simpler idea: models that move together
are probably a unit. It takes a picture every couple of seconds, finds the bases, matches them between pictures and
groups the ones that moved the same way (including a unit that pivots).

Each unit gets outlined in the shape it forms. Every base gets a 0.6" buffer around it, and the models are joined to
their neighbours so a spread out unit is still one shape. A line of five models ends up as a long thin outline (about
12" x 2.4") and a unit in a crescent keeps its hollow, which I like a lot more than a circle. A model that hasn't moved
with anything else yet is treated as a unit of one and gets its own plain ring.

<figure>
    <video controls playsinline preload="metadata" poster="/assets/images/blog/projector/units-tracking-poster.jpg">
        <source src="/assets/video/units-tracking.mp4" type="video/mp4" />
        Your browser can't play this video.
    </video>
    <figcaption>Unit tracking in the simulator: 17 models start as 17 units of one, then merge into 3 units (plus one model on its own) as they move together.</figcaption>
</figure>

![The Units panel in the controller showing 17 models in 4 units, each outlined in the shape it forms with a buffer around the bases, and a model on its own with its own ring](/assets/images/blog/projector/controller-units.png)

The camera isn't in the same spot as the projector, but that mostly takes care of itself. The calibration already maps
camera pixels onto the table, so the offset and tilt between the two are handled for anything sitting on the table.
Models aren't flat though, and the camera sees the top of a model shifted away from its base. So it now works out where
the camera is from the calibration and pulls each model back toward its base. In the simulator that took the average
position error from 0.23" down to 0.08".

With flat bases in the simulator it gets the unit sizes exactly right in 10 of 12 games. With models that have some
height it drops to 7 of 12, and the misses are all in the tight cluster of eight models where it merges or splits one.
The height it assumes for a model (0.8") is a guess that I'll need to measure on the real thing. It's hooked up all the way through to a Units
panel on the phone. Whether it works on a real table with real lighting and people reaching over it, I have no idea yet.

## What's next

Pretty much everything that needs actual hardware:

- Get the parts and print the housing
- Calibrate the real fisheye camera (it has only been tested in the simulator so far)
- See if a couple hundred lumens is bright enough on a real mat
- Try unit tracking with real models (and real people leaning over the table)

What I enjoyed most about this one was how far you can get before you even have the hardware. Between the simulator,
the limited Docker container and the checks on the 3D models, there's a test waiting for every assumption. Part two
will be finding out which ones were wrong.

Related posts:

- [I built a changelog for Warhammer 40k balance updates](/blog/2026-12-19-warhammer-update-log/)
- [Can you formally verify Warhammer 40k? I am trying with Lean](/blog/2026-12-19-verifying-warhammer-in-lean/)
