import eleventyNavigationPlugin from '@11ty/eleventy-navigation';
import { feedPlugin } from '@11ty/eleventy-plugin-rss';
import { DateTime } from 'luxon';
import sitemapPlugin from '@quasibit/eleventy-plugin-sitemap';
import { readFileSync } from 'node:fs';
import { createHighlighter } from 'shiki';
import socialCards from './_config/social-cards.js';

export default async function (eleventyConfig) {
    // Plugins
    // Code blocks are highlighted at build time with Shiki (it knows Lean, Prism doesn't).
    // Code blocks sit on the dark code background in both themes, so one dark theme is enough.
    const codeTheme = 'catppuccin-mocha';
    const codeLanguages = [
        'lean4',
        'typescript',
        'javascript',
        'tsx',
        'json',
        'bash',
        'shellscript',
        'html',
        'css',
        'python',
        'go',
        'yaml',
        'markdown',
        'sql',
    ];
    const highlighter = await createHighlighter({ themes: [codeTheme], langs: codeLanguages });
    const loadedLanguages = new Set(highlighter.getLoadedLanguages());
    eleventyConfig.amendLibrary('md', (md) => {
        md.set({
            highlight: (code, lang) => {
                const language = loadedLanguages.has(lang) ? lang : 'text';
                return highlighter.codeToHtml(code, {
                    lang: language,
                    theme: codeTheme,
                    transformers: [
                        {
                            // Keep the site's own code background instead of the theme's
                            pre(node) {
                                delete node.properties.style;
                                node.properties['data-language'] = language;
                            },
                        },
                    ],
                });
            },
        });
    });
    eleventyConfig.addPlugin(eleventyNavigationPlugin);

    // Share cards for link previews (og:image), rendered at build time
    eleventyConfig.addPlugin(socialCards);

    const feedOptions = {
        collection: {
            name: 'posts',
            sort: 'descending',
            limit: 10,
        },
        metadata: {
            language: 'en',
            title: 'Jay Bell',
            subtitle: 'Angular, Nx, open source, startups, and more from Jay Bell.',
            base: 'https://jaybell.me/',
            author: {
                name: 'Jay Bell',
                email: 'jay@jaybell.me',
            },
        },
    };
    eleventyConfig.addPlugin(feedPlugin, { ...feedOptions, type: 'rss', outputPath: '/rss.xml' });
    // Keep the original Atom URL for existing subscribers.
    eleventyConfig.addPlugin(feedPlugin, { ...feedOptions, type: 'atom', outputPath: '/feed.xml' });

    // Sitemap
    eleventyConfig.addPlugin(sitemapPlugin, {
        sitemap: {
            hostname: 'https://jaybell.me',
        },
    });

    // Static files
    eleventyConfig.addPassthroughCopy('assets');
    eleventyConfig.addPassthroughCopy('favicon.ico');
    eleventyConfig.addPassthroughCopy('robots.txt');
    eleventyConfig.addPassthroughCopy('CNAME');

    // Compiled CSS (gitignored intermediate output from the `css` script)
    eleventyConfig.addPassthroughCopy({ gen: 'css' });

    // Drafts (`draft: true`) are skipped entirely unless BUILD_DRAFTS=true, so they never deploy.
    eleventyConfig.addPreprocessor('drafts', '*', (data) => {
        if (data.draft && process.env.BUILD_DRAFTS !== 'true') return false;
    });

    // Collections
    eleventyConfig.addCollection('posts', function (collectionApi) {
        return collectionApi
            .getFilteredByGlob('blog/*.md')
            .filter((item) => !item.data.draft)
            .reverse();
    });

    // Series: posts that share a `series` slug in their front matter, oldest first.
    // The series title and description live in _data/blog_series.json. A series only shows
    // up once it has two published parts (drafts count only when BUILD_DRAFTS=true).
    const seriesMeta = (slug) => {
        const all = JSON.parse(readFileSync('_data/blog_series.json', 'utf8'));
        return { slug, title: slug, description: '', ...all[slug] };
    };
    const seriesGroups = (posts) => {
        const bySlug = new Map();
        for (const post of posts) {
            if (!post.data.series) continue;
            if (!bySlug.has(post.data.series)) bySlug.set(post.data.series, []);
            bySlug.get(post.data.series).push(post);
        }
        return [...bySlug]
            .map(([slug, parts]) => ({
                ...seriesMeta(slug),
                url: `/blog/series/${slug}/`,
                parts: parts.sort((a, b) => a.date - b.date),
            }))
            .filter((group) => group.parts.length > 1)
            .sort((a, b) => b.parts.at(-1).date - a.parts.at(-1).date);
    };
    eleventyConfig.addCollection('series', (collectionApi) =>
        seriesGroups(collectionApi.getFilteredByGlob('blog/*.md'))
    );
    // Where a post sits in its series: { series, parts, index, previous, next }, or null.
    eleventyConfig.addFilter('seriesFor', (groups, slug, url) => {
        const group = (groups || []).find((g) => g.slug === slug);
        if (!group) return null;
        const index = group.parts.findIndex((part) => part.url === url);
        if (index === -1) return null;
        return {
            series: group,
            parts: group.parts,
            index,
            previous: group.parts[index - 1],
            next: group.parts[index + 1],
        };
    });

    // Date filters (accept JS Date or ISO string)
    eleventyConfig.addFilter('readableDate', (dateObj) => {
        if (!dateObj) return '';
        const dt = DateTime.isDateTime(dateObj)
            ? dateObj
            : dateObj instanceof Date
              ? DateTime.fromJSDate(dateObj, { zone: 'utc' })
              : DateTime.fromISO(dateObj, { zone: 'utc' });
        return dt.isValid ? dt.toFormat('dd LLL yyyy') : '';
    });

    eleventyConfig.addFilter('htmlDateString', (dateObj) => {
        if (!dateObj) return '';
        const dt = DateTime.isDateTime(dateObj)
            ? dateObj
            : dateObj instanceof Date
              ? DateTime.fromJSDate(dateObj, { zone: 'utc' })
              : DateTime.fromISO(dateObj, { zone: 'utc' });
        return dt.isValid ? dt.toFormat('yyyy-LL-dd') : '';
    });

    // Full ISO 8601 timestamp, for article:published_time and JSON-LD
    eleventyConfig.addFilter('isoDate', (dateObj) => new Date(dateObj).toISOString());

    // JSON for a <script type="application/ld+json"> block. Empty values are dropped and `<`
    // is escaped so no string in the data can close the script element.
    eleventyConfig.addFilter('jsonLd', (data) =>
        JSON.stringify(data, (key, value) => (value === '' || value === null ? undefined : value)).replace(
            /</g,
            '\\u003c'
        )
    );

    // Whole minutes to read rendered HTML at 230 words a minute, never less than 1
    eleventyConfig.addFilter('readingMinutes', (html) => {
        const words = String(html ?? '')
            .replace(/<(script|style|pre)[\s\S]*?<\/\1>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .split(/\s+/)
            .filter(Boolean).length;
        return Math.max(1, Math.round(words / 230));
    });

    // Format an ISO date string from JSON data (episodes) without JS Date parsing quirks
    eleventyConfig.addFilter('formatDate', (isoString, fmt = 'dd LLL yyyy') => {
        if (!isoString) return '';
        const dt = DateTime.fromISO(isoString, { zone: 'utc' });
        return dt.isValid ? dt.toFormat(fmt) : isoString;
    });

    // Excerpt filter (reads up to the <!--more--> marker, falls back to a length cap)
    eleventyConfig.addFilter('excerpt', (content) => {
        const markerIndex = content.indexOf('<!--more-->');
        const excerpt = markerIndex >= 0 ? content.slice(0, markerIndex) : content;
        return excerpt.length > 200 ? excerpt.substring(0, 200) + '...' : excerpt;
    });

    // Utility filters
    eleventyConfig.addFilter('head', (array, n) => {
        if (!Array.isArray(array) || array.length === 0) return [];
        if (n < 0) return array.slice(n);
        return array.slice(0, n);
    });

    // True for external URLs (used to decide target/rel on links)
    eleventyConfig.addFilter('isExternal', (href) => {
        return typeof href === 'string' && href.startsWith('http');
    });

    // Merge internal posts and external posts into a single date-sorted stream.
    // Each internal item is normalized to { date, title, url, description, type, site, isExternal }.
    eleventyConfig.addFilter('mergeStream', (internalPosts, externalPosts) => {
        const internal = (internalPosts || []).map((post) => ({
            date: DateTime.isDateTime(post.date)
                ? post.date
                : post.date instanceof Date
                  ? DateTime.fromJSDate(post.date, { zone: 'utc' })
                  : DateTime.fromISO(post.date, { zone: 'utc' }),
            title: post.data.title,
            url: post.url,
            description: post.data.description || '',
            type: 'post',
            site: 'jaybell.me',
            series: post.data.series || '',
            isExternal: false,
        }));

        const external = (externalPosts || []).map((post) => ({
            date: DateTime.fromISO(post.publishDate || post.date || post.submittedDate, { zone: 'utc' }),
            title: post.title,
            url: post.link || post.url,
            description: post.description || '',
            type: 'post',
            site: post.platform || post.site || 'External',
            siteUrl: post.siteUrl || '',
            isExternal: true,
        }));

        return internal
            .concat(external)
            .filter((item) => item.date.isValid)
            .sort((a, b) => b.date - a.date);
    });

    // Posts from the GDE (Advocu) scraped data: items of type "Articles"
    eleventyConfig.addFilter('gdePosts', (activities) => {
        return (activities || [])
            .filter((a) => a.type === 'Articles')
            .map((a) => ({
                title: a.title,
                url: a.link,
                date: a.publishDate || a.submittedDate,
                description: a.description || '',
                tags: a.tags || [],
                platform: a.platform || 'Trellis Tech Blog',
                viewers: a.viewers,
                isExternal: true,
            }));
    });

    // Videos from the GDE (Advocu) scraped data: Podcasts, Videos, Public speaking
    eleventyConfig.addFilter('gdeVideos', (activities) => {
        return (activities || [])
            .filter((a) => ['Podcasts', 'Videos', 'Public speaking'].includes(a.type))
            .map((a) => ({
                title: a.title,
                url: a.link,
                date: a.publishDate || a.submittedDate,
                description: a.description || '',
                tags: a.tags || [],
                platform: a.platform || '',
                viewers: a.viewers,
                type: a.type,
                isExternal: true,
            }));
    });

    // Static X (Twitter) conversations from _data/tweets.json, rendered at build time so
    // there is no third-party embed script. Usage in a post: {% tweetThread "lean_richardson" %}
    const escapeHtml = (value) =>
        String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const tweetText = (text) =>
        escapeHtml(text)
            .replace(/https?:\/\/[^\s<]+/g, (url) => {
                const display = url.replace(/^https?:\/\/(www\.)?/, '');
                const short = display.length > 32 ? `${display.slice(0, 32)}…` : display;
                return `<a href="${url}" target="_blank" rel="noreferrer noopener">${short}</a>`;
            })
            .replace(/(^|[^\w/])@(\w{1,15})/g, (_, lead, handle) => {
                return `${lead}<a href="https://x.com/${handle}" target="_blank" rel="noreferrer noopener">@${handle}</a>`;
            })
            .split(/\n{2,}/)
            .map((paragraph) => `<p>${paragraph.trim().replace(/\n/g, '<br>')}</p>`)
            .join('');

    const tweetDate = (timestamp) =>
        DateTime.fromSeconds(timestamp, { zone: 'America/Vancouver' }).toFormat("d LLL yyyy',' h:mm a");

    const renderTweet = (tweet, quoted = false) => {
        const { author } = tweet;
        const label = `${author.name} (@${author.handle}) on X, ${tweetDate(tweet.timestamp)}`;
        return [
            `<article class="tweet${quoted ? ' tweet-quote' : ''}">`,
            `<a class="tweet-overlay" href="${tweet.url}" target="_blank" rel="noreferrer noopener" aria-label="${escapeHtml(label)}"></a>`,
            `<img class="tweet-avatar" src="${author.avatar}" alt="" width="40" height="40" loading="lazy">`,
            '<div class="tweet-body">',
            '<header class="tweet-head">',
            `<span class="tweet-name">${escapeHtml(author.name)}</span>`,
            `<span class="tweet-meta">@${author.handle} · <time datetime="${new Date(tweet.timestamp * 1000).toISOString()}">${tweetDate(tweet.timestamp)}</time></span>`,
            '</header>',
            tweet.replyingTo && !quoted
                ? `<div class="tweet-reply">Replying to ${tweet.replyingTo.map((handle) => `@${handle}`).join(' ')}</div>`
                : '',
            `<div class="tweet-text">${tweetText(tweet.text)}</div>`,
            tweet.quote ? renderTweet(tweet.quote, true) : '',
            '</div>',
            '</article>',
        ].join('');
    };

    eleventyConfig.addShortcode('tweetThread', (key) => {
        const threads = JSON.parse(readFileSync('_data/tweets.json', 'utf8'));
        const thread = threads[key];
        if (!thread) throw new Error(`tweetThread: no conversation called "${key}" in _data/tweets.json`);
        return [
            '<figure class="tweet-thread">',
            thread.tweets.map((tweet) => renderTweet(tweet)).join(''),
            `<figcaption><a href="${thread.url}" target="_blank" rel="noreferrer noopener">View the conversation on X →</a></figcaption>`,
            '</figure>',
        ].join('');
    });

    // Dependencies page filters: one key per type (plural types fold into the singular)
    const dependencyType = (type) => ({ Libraries: 'Library', Articles: 'Article' })[type] || type;
    eleventyConfig.addFilter('dependencyType', dependencyType);

    // [name, count] pairs, most used first, then alphabetical
    const facetCounts = (values) =>
        [...values.reduce((counts, value) => counts.set(value, (counts.get(value) || 0) + 1), new Map())].sort(
            (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
        );
    eleventyConfig.addFilter('dependencyTypes', (items) =>
        facetCounts((items || []).map((item) => dependencyType(item.type)))
    );
    eleventyConfig.addFilter('dependencyTags', (items) =>
        facetCounts((items || []).flatMap((item) => item.tags || []))
    );

    eleventyConfig.addFilter('filterTagList', function filterTagList(tags) {
        return (tags || []).filter((tag) => ['all', 'nav', 'post', 'posts'].indexOf(tag) === -1);
    });

    return {
        dir: {
            input: '.',
            includes: '_includes',
            data: '_data',
            layouts: '_layouts',
            output: '_site',
        },
        templateFormats: ['md', 'njk', 'html'],
        markdownTemplateEngine: 'njk',
        htmlTemplateEngine: 'njk',
    };
}
