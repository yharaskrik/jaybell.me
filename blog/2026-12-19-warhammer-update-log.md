---
layout: post.njk
title: I built a changelog for Warhammer 40k balance updates
description: Every quarter I dig through PDFs trying to figure out what changed. So I built a site that shows the before and after for every rules and points change.
date: 2026-12-19T09:00:00-08:00
tags:
    - warhammer
    - eleventy
    - cloudflare
    - ai
---

Every quarter [Games Workshop](https://www.games-workshop.com/) releases a balance update for [Warhammer 40k](https://warhammer40000.com/), and every quarter I end up opening a bunch of
PDFs trying to figure out what actually changed for my armies. The official update log is good, but it only gives you
the new wording. If an errata says "change the third bullet point to read...", you have to go find the old PDF to see
what the third bullet point used to say.

So I built the [Warhammer 40,000 Update Log](https://warhammer.evermind.sh/) (unofficial and fan made, not affiliated
with Games Workshop).

![The Update Log homepage for the December 2026 balance update](/assets/images/blog/update-log/home.png)

Every change shows what it was before, what it is now, and a link to the official PDF it came from. You can browse by
group (Core Rules, Faction Packs, Event Companions, Legends, Terrain) or go straight to your faction, and there is a
release picker so you can switch between the December 2026 update (v1.7) and the October update (v1.6).

For the December update that ended up being:

- 31 factions changed
- 279 rules changes
- 415 units repriced (512 price rows)
- 36 official documents, 21 of which changed on release day

This is what a single change looks like, which was the main thing I wanted:

<figure>
    <img src="/assets/images/blog/update-log/change-card.png" alt="A rules change card showing the Necrons Reanimation Protocols rule before and after the update" loading="lazy" />
    <figcaption>Reanimation Protocols moved from the end of the Command phase to the Command phase.</figcaption>
</figure>

Each faction page also has the pack version, the date it is legal for matched play, the "What's new" list from the
pack, FAQs and a table of points changes.

![The Necrons faction page on the Update Log](/assets/images/blog/update-log/faction.png)

## The site is simple, the data is not

The site itself is [Eleventy](https://www.11ty.dev/) 3 with [Nunjucks](https://mozilla.github.io/nunjucks/) and plain CSS/JS, deployed to [Cloudflare Pages](https://pages.cloudflare.com/)
with [`wrangler`](https://developers.cloudflare.com/workers/wrangler/). No framework, no Games Workshop artwork, nothing fancy.

Getting the data is the hard part. It is a 12 stage pipeline of plain [Node](https://nodejs.org/) scripts, each one writes its output to disk
so I can re-run or debug any single step without running the whole thing.

```text
warhammer-community downloads API ─┐
                                   ├─> downloads.json ─> PDFs ─> Fire-PDF markdown ─┐
warhammer-community articles ──────┤                                               ├─> changes.json ─> 11ty
40k-rules update log / points ─────┴─> HTML ─> structured changelog + points ──────┘
```

The [Warhammer Community downloads page](https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/) renders in the browser, so I was expecting to need a headless browser to get
the list of PDFs. It turns out the page calls its own `/api/search/downloads/` endpoint with a fixed POST body, so if
you send the same body you get the whole library back as JSON. One request and you have all 36 documents.

For parsing the PDFs I used [Firecrawl](https://www.firecrawl.dev/)'s [Fire-PDF](https://docs.firecrawl.dev/features/document-parsing) parser because it keeps the reading
order and tables intact, which matters a lot for points tables and the two column faction packs. It costs a credit
per page though, so the pipeline only sends the 21 documents that changed on release day (about 1,000 pages) and
caches the results. Everything else falls back to `pdftotext -layout` from [Poppler](https://poppler.freedesktop.org/). The "What's new" box in the faction
packs is in the left column of page 1, so the fallback crops that column out first, otherwise it gets mixed in with the
right column.

The errata are written as instructions rather than diffs, so the pipeline has to work out the before and after from
the wording:

1. "Add the following..." becomes nothing → the new text
2. "Change X to Y" becomes X → Y
3. "Replace with the following:" looks for the most recent earlier entry for the same rule (exact title match first,
   then a fuzzy match across versions)
4. Points rows marked `▲ (+5)` or `▼ (-10)` give you `before = after - delta`

A lot of the time there is no published "before" though, because the official changelog is cumulative and a rule
changing for the first time doesn't come with its old wording. In those cases the site just says that the official
update replaced the wording without the previous text, rather than making something up. I would rather it be honest
about a gap than be confidently wrong.

There is also a coverage check near the end of the pipeline that fails if a release has a faction, category, document
or change type that the site can't render yet. It caught something right away, two `Codex Supplement: Ultramarines`
entries were being dropped because Ultramarines wasn't in my list of factions. One line later, Ultramarines had a
page.

The last couple of steps generate the social cards from the release data (SVG converted to PNG with `rsvg-convert` from [librsvg](https://gitlab.gnome.org/GNOME/librsvg)) and
run a check on the built site (every route, the 404, sitemap, `robots.txt`, `llms.txt`, OG tags) before it deploys.

![The generated social card for the December 2026 update](/assets/images/blog/update-log/social-card.png)

## Some weird things in the data

- The downloads API uses the slug `faction-pack-drukhari` for the Leagues of Votann pack, so you can't match packs to
  factions by slug. I match on the PDF filename instead.
- Points deltas aren't in the PDFs at all. The only place the ▲/▼ changes are published is the official rules site,
  so points come from there.
- Only 21 of the 36 documents changed on 9 December (20 faction packs and the [Event Companion](https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/)), which made only
  parsing the changed documents a bigger saving than I expected.

## How it was built

I built this almost entirely with coding agents, with [MCP](https://modelcontextprotocol.io/) servers for Firecrawl, Cloudflare and [Playwright](https://playwright.dev/). The agents
did most of the grind on the pipeline and I spent my time on the decisions, like what counts as a change, what to show
when the old wording is missing, and how the pages should read. Linting and formatting is [oxlint](https://oxc.rs/docs/guide/usage/linter.html) and
[oxfmt](https://oxc.rs/docs/guide/usage/formatter.html).

## What's next

Right now there are only two releases. v1.6 only has the rules changes because I didn't save the points and pack PDFs
at the time (lesson learned). The repo has also turned into an [Nx](https://nx.dev/) monorepo with a shared design system since then,
because I started building a [tabletop projector](/blog/2026-12-19-warhammer-map-projector/) in it and wanted both apps
to look the same.

When the next balance update comes out the plan is to update four values in a config file and re-run the pipeline. I'm
sure Games Workshop will find a new way to format a PDF and break something, but I'll find out.

If you play 40k, check it out at [warhammer.evermind.sh](https://warhammer.evermind.sh/) and let me know if anything is
broken or missing.

Related posts:

- [Can you formally verify Warhammer 40k? I am trying with Lean](/blog/2026-12-19-verifying-warhammer-in-lean/)
- [Projecting Warhammer maps onto the table with a $22 computer](/blog/2026-12-19-warhammer-map-projector/)
