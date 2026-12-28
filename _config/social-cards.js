/**
 * Share cards: one 1200x630 PNG per post, for the `og:image` / `twitter:image` that link
 * previews on LinkedIn, X, Facebook, Slack, Discord, iMessage and others show. Pages that
 * are not posts share one site-wide card.
 *
 * `{{ page | socialImage(card) }}` returns the card's URL and records what it should show.
 * Once Eleventy has written the pages, every recorded card is rendered into the output
 * folder by `_config/social-cards/render.mjs`.
 *
 * A card takes a few hundred milliseconds to render, so finished PNGs are cached in
 * `.cache/social-cards/`, keyed by a hash of the card's fields, the renderer, its fonts
 * and the photo.
 *
 * Rendering happens in this process. That is safe while sharp is the only libvips user in
 * the build; if @11ty/eleventy-img (which brings its own sharp) is ever added, move the
 * render into a child process so two libvips builds never load into one process.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, '.cache', 'social-cards');
const OUTPUT_PREFIX = '/assets/social/';
const PHOTO = 'assets/images/jay.jpg';

/** Files whose contents change how any card renders. */
const RENDERER_FILES = [
    '_config/social-cards/render.mjs',
    '_config/social-cards/fonts/Audiowide-Regular.ttf',
    '_config/social-cards/fonts/ChakraPetch-Medium.ttf',
    '_config/social-cards/fonts/Geist-Variable.ttf',
    PHOTO,
];

const isPost = (inputPath) => /^\.?\/?blog\/[^/]+\.md$/.test(inputPath || '');

export default function socialCards(eleventyConfig) {
    /** Cards the current build needs, by output URL. */
    const jobs = new Map();

    eleventyConfig.on('eleventy.before', () => jobs.clear());

    eleventyConfig.addFilter('socialImage', (page, card) => {
        const name = isPost(page.inputPath) ? page.fileSlug : 'site';
        const url = `${OUTPUT_PREFIX}${name}.png`;
        jobs.set(url, { ...card, photo: PHOTO });
        return url;
    });

    eleventyConfig.on('eleventy.after', async ({ dir }) => {
        if (!jobs.size) return;
        const rendererHash = createHash('sha256');
        for (const file of RENDERER_FILES) rendererHash.update(await fs.readFile(path.join(ROOT, file)));
        const rendererKey = rendererHash.digest('hex');

        let rendered = 0;
        let renderCard;
        await fs.mkdir(CACHE_DIR, { recursive: true });
        for (const [url, card] of jobs) {
            const key = createHash('sha256').update(rendererKey).update(JSON.stringify(card)).digest('hex');
            const cachePath = path.join(CACHE_DIR, `${key}.png`);
            if (!existsSync(cachePath)) {
                renderCard ??= (await import('./social-cards/render.mjs')).renderCard;
                const { png, warnings } = await renderCard({ ...card, photo: path.join(ROOT, card.photo) });
                for (const warning of warnings) console.warn(`[social-cards] ${url}: ${warning}`);
                await fs.writeFile(cachePath, png);
                rendered++;
            }
            const outPath = path.join(dir.output, url);
            await fs.mkdir(path.dirname(outPath), { recursive: true });
            await fs.copyFile(cachePath, outPath);
        }
        console.log(
            `[social-cards] Wrote ${jobs.size} share cards (${rendered} rendered, ${jobs.size - rendered} cached)`
        );
    });
}
