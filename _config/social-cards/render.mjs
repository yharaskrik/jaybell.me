/**
 * Renders one 1200x630 share card to PNG.
 *
 * The card is an SVG built here and rasterised with sharp. sharp's SVG renderer (librsvg)
 * ignores @font-face and only sees fonts installed on the machine, so every piece of text
 * is converted to outlined <path> data with fontkit first, using the site's own fonts
 * vendored in ./fonts (Audiowide, Chakra Petch and Geist, all SIL OFL). The result looks the
 * same on a laptop and in CI.
 *
 * The design follows the site in dark mode: the near-black surface, the lavender accent,
 * Audiowide headings, Chakra Petch mono labels and Geist body text, with the accent bar the
 * site puts on the left of its series cards.
 */

import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import sharp from 'sharp';

export const CARD = { width: 1200, height: 630 };

const COLORS = {
    surface: '#121116',
    surface2: '#1a1920',
    ink: '#e8e6ee',
    ink2: '#b8b5c4',
    ink3: '#85828f',
    accent: '#b3aae2',
    line: 'rgba(232, 230, 238, 0.14)',
    pillFill: '#29263a', // the site's pill: accent at 12% over the surface
    pillLine: 'rgba(179, 170, 226, 0.32)',
};

const fontPath = (file) => fileURLToPath(new URL(`./fonts/${file}`, import.meta.url));
const FONTS = {
    display: fontkit.openSync(fontPath('Audiowide-Regular.ttf')),
    mono: fontkit.openSync(fontPath('ChakraPetch-Medium.ttf')),
    sans: fontkit.openSync(fontPath('Geist-Variable.ttf')).getVariation({ wght: 400 }),
    sansMedium: fontkit.openSync(fontPath('Geist-Variable.ttf')).getVariation({ wght: 500 }),
};

const PAD_X = 80;
const MEASURE = CARD.width - PAD_X * 2;
const TOP_LABEL_Y = 104;
const TITLE_TOP = 150;
const FOOTER_RULE_Y = 486;

const round = (n) => Math.round(n * 100) / 100;

function textWidth(font, text, size, tracking = 0) {
    if (!text) return 0;
    const run = font.layout(text);
    const advance = run.positions.reduce((sum, p) => sum + p.xAdvance, 0);
    return (advance / font.unitsPerEm) * size + tracking * run.glyphs.length;
}

/** Outline `text` as one SVG path, with its baseline starting at (x, y). */
function outline(font, text, { x, y, size, fill, tracking = 0 }) {
    const run = font.layout(text);
    const scale = size / font.unitsPerEm;
    let pen = x;
    let d = '';
    run.glyphs.forEach((glyph, i) => {
        const pos = run.positions[i];
        const path = glyph.path.scale(scale, -scale).translate(pen + pos.xOffset * scale, y - pos.yOffset * scale);
        d += path.toSVG();
        pen += pos.xAdvance * scale + tracking;
    });
    return d ? `<path fill="${fill}" d="${d}"/>` : '';
}

/** Greedy word wrap. Returns lines as arrays of words. */
function wrap(font, text, size, measure) {
    const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const lines = [];
    let line = [];
    for (const word of words) {
        const candidate = [...line, word].join(' ');
        if (line.length && textWidth(font, candidate, size) > measure) {
            lines.push(line);
            line = [word];
        } else line.push(word);
    }
    if (line.length) lines.push(line);
    return lines;
}

/** Wrap to at most `maxLines`, ending the last line with an ellipsis if text was cut. */
function wrapClamped(font, text, size, measure, maxLines) {
    const lines = wrap(font, text, size, measure);
    if (lines.length <= maxLines) return { lines: lines.map((l) => l.join(' ')), clipped: false };
    const kept = lines.slice(0, maxLines).map((l) => [...l]);
    const last = kept[maxLines - 1];
    const ellipsised = () => `${last.join(' ').replace(/[\s,;:.\-]+$/, '')}…`;
    while (last.length > 1 && textWidth(font, ellipsised(), size) > measure) last.pop();
    kept[maxLines - 1] = [ellipsised()];
    return { lines: kept.map((l) => l.join(' ')), clipped: true };
}

const titleBottom = (size, lineCount) => TITLE_TOP + size + (lineCount - 1) * Math.round(size * 1.18);

/**
 * The headline at the largest size, from 64px down to 44px, that fits in three lines and
 * ends above `maxBottom` (so a description below it keeps two lines).
 */
function layoutTitle(title, maxBottom) {
    let fallback = null;
    for (let size = 64; size >= 44; size -= 2) {
        const lines = wrap(FONTS.display, title, size, MEASURE);
        if (lines.length > 3) continue;
        const layout = { size, lines: lines.map((l) => l.join(' ')), clipped: false };
        fallback ??= layout;
        if (titleBottom(size, lines.length) <= maxBottom) return layout;
    }
    if (fallback) return fallback;
    return { size: 44, ...wrapClamped(FONTS.display, title, 44, MEASURE, 3) };
}

/** Draw headline lines, colouring the characters that fall inside `accent`. */
function drawTitle({ size, lines }, accent, top) {
    const lineHeight = Math.round(size * 1.18);
    const full = lines.join(' ');
    const accentStart = accent ? full.indexOf(accent) : -1;
    const accentEnd = accentStart >= 0 ? accentStart + accent.length : -1;
    let offset = 0;
    let svg = '';
    lines.forEach((line, i) => {
        const y = top + size + i * lineHeight;
        // Split the line into runs inside and outside the accent phrase.
        const runs = [];
        for (let c = 0; c < line.length; c++) {
            const inAccent = offset + c >= accentStart && offset + c < accentEnd;
            const last = runs.at(-1);
            if (last && last.accent === inAccent) last.text += line[c];
            else runs.push({ text: line[c], accent: inAccent });
        }
        let x = PAD_X;
        for (const run of runs) {
            svg += outline(FONTS.display, run.text, {
                x,
                y,
                size,
                fill: run.accent ? COLORS.accent : COLORS.ink,
            });
            x += textWidth(FONTS.display, run.text, size);
        }
        offset += line.length + 1;
    });
    return { svg, bottom: titleBottom(size, lines.length) };
}

function escapeXml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

/**
 * @param {object} card
 * @param {string} card.label     small accent label, top left (e.g. "JAYBELL.ME / BLOG")
 * @param {string} [card.meta]    small label, top right (e.g. "26 DEC 2026 · 9 MIN READ")
 * @param {string} card.title     headline
 * @param {string} [card.accent]  phrase inside the headline drawn in the accent color
 * @param {string} [card.description]
 * @param {string[]} [card.tags]
 * @param {string} card.authorName
 * @param {string} card.authorRole
 * @param {string} card.photo     absolute path to a square photo
 * @returns {Promise<{ png: Buffer, warnings: string[] }>}
 */
export async function renderCard(card) {
    const warnings = [];
    const parts = [];

    // Background and the accent bar down the left edge.
    parts.push(`<rect width="${CARD.width}" height="${CARD.height}" fill="${COLORS.surface}"/>`);
    parts.push(`<rect width="10" height="${CARD.height}" fill="${COLORS.accent}"/>`);

    // Top row: label left, meta right.
    const labelSize = 20;
    const labelTracking = labelSize * 0.1;
    parts.push(
        outline(FONTS.mono, card.label.toUpperCase(), {
            x: PAD_X,
            y: TOP_LABEL_Y,
            size: labelSize,
            fill: COLORS.accent,
            tracking: labelTracking,
        })
    );
    if (card.meta) {
        const meta = card.meta.toUpperCase();
        const width = textWidth(FONTS.mono, meta, labelSize, labelTracking) - labelTracking;
        parts.push(
            outline(FONTS.mono, meta, {
                x: CARD.width - PAD_X - width,
                y: TOP_LABEL_Y,
                size: labelSize,
                fill: COLORS.ink3,
                tracking: labelTracking,
            })
        );
    }

    // Headline.
    const descLineHeight = 38;
    const descGap = 28;
    const descRoomBottom = FOOTER_RULE_Y - 36;
    const title = layoutTitle(
        card.title,
        card.description ? descRoomBottom - descGap - 2 * descLineHeight : descRoomBottom
    );
    if (title.clipped) warnings.push(`title cut to three lines: "${card.title}"`);
    const drawn = drawTitle(title, card.accent, TITLE_TOP);
    parts.push(drawn.svg);

    // Description: as many lines (up to three) as fit above the footer rule.
    if (card.description) {
        const size = 26;
        const lineHeight = descLineHeight;
        const top = drawn.bottom + descGap;
        const room = Math.floor((descRoomBottom - top) / lineHeight);
        const maxLines = Math.min(3, room);
        if (maxLines >= 1) {
            const { lines } = wrapClamped(FONTS.sans, card.description, size, MEASURE - 40, maxLines);
            lines.forEach((line, i) => {
                parts.push(
                    outline(FONTS.sans, line, {
                        x: PAD_X,
                        y: top + size + i * lineHeight,
                        size,
                        fill: COLORS.ink2,
                    })
                );
            });
        }
    }

    // Footer: rule, photo, name and role, then tags on the right.
    parts.push(`<rect x="${PAD_X}" y="${FOOTER_RULE_Y}" width="${MEASURE}" height="1.5" fill="${COLORS.line}"/>`);
    const photoSize = 72;
    const photoY = FOOTER_RULE_Y + 36;
    const photo = await sharp(card.photo)
        .resize(photoSize * 2, photoSize * 2)
        .jpeg({ quality: 82 })
        .toBuffer();
    parts.push(
        `<image x="${PAD_X}" y="${photoY}" width="${photoSize}" height="${photoSize}" href="data:image/jpeg;base64,${photo.toString('base64')}"/>`
    );
    parts.push(
        `<rect x="${PAD_X + 0.75}" y="${photoY + 0.75}" width="${photoSize - 1.5}" height="${photoSize - 1.5}" fill="none" stroke="${COLORS.line}" stroke-width="1.5"/>`
    );
    const textX = PAD_X + photoSize + 22;
    parts.push(
        outline(FONTS.sansMedium, card.authorName, { x: textX, y: photoY + 32, size: 26, fill: COLORS.ink })
    );
    const roleSize = 16;
    const roleTracking = roleSize * 0.08;
    const role = card.authorRole.toUpperCase();
    parts.push(
        outline(FONTS.mono, role, {
            x: textX,
            y: photoY + 60,
            size: roleSize,
            fill: COLORS.ink3,
            tracking: roleTracking,
        })
    );
    const authorRight =
        textX +
        Math.max(
            textWidth(FONTS.sansMedium, card.authorName, 26),
            textWidth(FONTS.mono, role, roleSize, roleTracking)
        );

    // Tags as the site's pills, right aligned, dropping any that would crowd the author block.
    const pillSize = 17;
    const pillTracking = pillSize * 0.03;
    const pillPadX = 14;
    const pillH = 36;
    const pillGap = 10;
    const pillY = photoY + (photoSize - pillH) / 2;
    const pills = [];
    let used = 0;
    for (const tag of (card.tags || []).slice(0, 3)) {
        const text = `#${tag}`;
        const width = textWidth(FONTS.mono, text, pillSize, pillTracking) - pillTracking + pillPadX * 2;
        const total = used + (pills.length ? pillGap : 0) + width;
        if (CARD.width - PAD_X - total < authorRight + 40) break;
        pills.push({ text, width });
        used = total;
    }
    let x = CARD.width - PAD_X - used;
    for (const { text, width } of pills) {
        parts.push(
            `<rect x="${round(x + 0.75)}" y="${round(pillY + 0.75)}" width="${round(width - 1.5)}" height="${pillH - 1.5}" fill="${COLORS.pillFill}" stroke="${COLORS.pillLine}" stroke-width="1.5"/>`
        );
        parts.push(
            outline(FONTS.mono, text, {
                x: x + pillPadX,
                y: pillY + pillH / 2 + pillSize * 0.36,
                size: pillSize,
                fill: COLORS.accent,
                tracking: pillTracking,
            })
        );
        x += width + pillGap;
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}" viewBox="0 0 ${CARD.width} ${CARD.height}"><title>${escapeXml(card.title)}</title>${parts.join('')}</svg>`;

    const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
    const { width, height } = await sharp(png).metadata();
    if (width !== CARD.width || height !== CARD.height) {
        throw new Error(`Rendered a ${width}x${height} share card, expected ${CARD.width}x${CARD.height}.`);
    }
    return { png, warnings, svg };
}
