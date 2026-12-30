(function () {
    var username = 'yharaskrik';
    var perPage = 10;
    var maxSearchResults = 1000;
    var api = 'https://api.github.com';
    var tabs = Array.from(document.querySelectorAll('.github-tab'));
    var panel = document.getElementById('github-panel');
    var status = document.getElementById('github-feed-status');
    var list = document.getElementById('github-feed-list');
    var pagination = document.getElementById('github-pagination');
    var previous = document.getElementById('github-previous');
    var next = document.getElementById('github-next');
    var pageLabel = document.getElementById('github-page-label');
    var note = document.getElementById('github-feed-note');
    var repoStatus = document.getElementById('github-repo-status');
    var repoList = document.getElementById('github-repo-list');
    var repoPanel = document.getElementById('github-repo-panel');
    if (!tabs.length || !panel || !status || !list) return;
    var markdown = window.markdownit ? window.markdownit({ html: false, linkify: true }) : null;
    var inlineMarkdown = window.markdownit
        ? window.markdownit({ html: false }).disable(['link', 'image', 'autolink'])
        : null;

    var feeds = {
        repos: { page: 1, total: 0 },
        pulls: { page: 1, total: 0 },
        issues: { page: 1, total: 0 },
        comments: { page: 1, total: 0 },
    };
    var activeFeed = 'repos';
    var commentItems = null;
    var loadingTimers = new WeakMap();
    var apiHeaders = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
    };

    function cached(key) {
        try {
            var entry = JSON.parse(sessionStorage.getItem('gh-activity:' + key) || 'null');
            if (entry && Date.now() - entry.savedAt < 5 * 60 * 1000) return entry.value;
        } catch (error) {}
        return null;
    }

    function saveCache(key, value) {
        try {
            sessionStorage.setItem('gh-activity:' + key, JSON.stringify({ savedAt: Date.now(), value: value }));
        } catch (error) {}
    }

    function setLoadingText(target, message, busy) {
        var previousTimer = loadingTimers.get(target);
        if (previousTimer) clearInterval(previousTimer);
        loadingTimers.delete(target);
        target.replaceChildren();
        target.setAttribute('aria-busy', busy ? 'true' : 'false');
        if (!busy) {
            target.textContent = message;
            return;
        }
        target.appendChild(document.createTextNode(message.replace(/\.{1,3}$/, '')));
        var dots = element('span', '', '.');
        dots.setAttribute('aria-hidden', 'true');
        target.appendChild(dots);
        var count = 1;
        loadingTimers.set(
            target,
            setInterval(function () {
                count = (count % 3) + 1;
                dots.textContent = '.'.repeat(count);
            }, 400)
        );
    }

    function request(url, key) {
        var saved = key && cached(key);
        if (saved) return Promise.resolve(saved);
        return fetch(url, { headers: apiHeaders })
            .then(function (response) {
                if (!response.ok) {
                    return response
                        .json()
                        .catch(function () {
                            return {};
                        })
                        .then(function (body) {
                            var error = new Error(body.message || 'GitHub returned ' + response.status);
                            error.status = response.status;
                            error.reset = response.headers.get('X-RateLimit-Reset');
                            throw error;
                        });
                }
                return response.json();
            })
            .then(function (value) {
                if (key) saveCache(key, value);
                return value;
            });
    }

    function setStatus(message, busy) {
        setLoadingText(status, message, busy);
        status.hidden = !message;
    }

    function element(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function link(href, text, className) {
        var anchor = element('a', className, text);
        anchor.href = href;
        anchor.target = '_blank';
        anchor.rel = 'noreferrer noopener';
        return anchor;
    }

    function date(value, withTime) {
        if (!value) return '';
        var dateValue = new Date(value);
        if (Number.isNaN(dateValue.getTime())) return '';
        return new Intl.DateTimeFormat(
            undefined,
            withTime
                ? { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
                : { year: 'numeric', month: 'short', day: 'numeric' }
        ).format(dateValue);
    }

    function repoName(item) {
        if (item.repository_url) return item.repository_url.replace('https://api.github.com/repos/', '');
        if (item.repo && item.repo.name) return item.repo.name;
        return '';
    }

    function badge(text, tone) {
        return element(
            'span',
            'inline-flex border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.04em] ' +
                (tone || 'border-line text-ink3'),
            text
        );
    }

    function appendBody(parent, body, label) {
        if (!body || !body.trim()) return;
        var details = element('details', 'mt-3 border-t border-line px-4 pt-3');
        var summary = element(
            'summary',
            'cursor-pointer font-mono text-[10px] text-accent',
            label || 'Description'
        );
        var content = element('div', 'prose-jay mt-3 max-w-none break-words text-[12px]');
        renderMarkdown(content, body);
        details.append(summary, content);
        parent.appendChild(details);
    }

    function decorateMarkdownLinks(container) {
        container.querySelectorAll('a').forEach(function (anchor) {
            anchor.target = '_blank';
            anchor.rel = 'nofollow noopener noreferrer';
        });
        container.querySelectorAll('img').forEach(function (image) {
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
        });
        // Wide tables from issue and PR bodies scroll sideways instead of widening the page
        container.querySelectorAll('table').forEach(function (table) {
            var wrapper = document.createElement('div');
            wrapper.className = 'my-4 overflow-x-auto';
            table.parentNode.insertBefore(wrapper, table);
            wrapper.appendChild(table);
            table.classList.add('my-0');
        });
    }

    function renderMarkdown(target, source) {
        if (!markdown) {
            target.textContent = source || '';
            return;
        }
        target.innerHTML = markdown.render(source || '');
        decorateMarkdownLinks(target);
    }

    function renderInlineMarkdown(target, source) {
        if (!inlineMarkdown) {
            target.textContent = source || '';
            return;
        }
        target.innerHTML = inlineMarkdown.renderInline(source || '');
    }

    function cardShell(item, kind, stateText, stateTone) {
        var row = element(
            'article',
            'border-b border-line py-5 pr-4 transition-[background,border-color] duration-150 hover:bg-surface2 hover:border-ink3'
        );
        var header = element('div', 'flex flex-wrap items-center gap-2 pl-4');
        header.appendChild(badge(kind, 'border-accent/40 text-accent'));
        if (stateText) header.appendChild(badge(stateText, stateTone));
        var repository = repoName(item);
        if (repository) {
            var repoUrl = item.repository_url || 'https://api.github.com/repos/' + repository;
            row.appendChild(
                link(
                    repoUrl.replace('https://api.github.com/repos/', 'https://github.com/'),
                    repository,
                    'mb-2 inline-block pl-4 font-mono text-[10px] text-accent hover:text-ink'
                )
            );
        }
        row.appendChild(header);
        return { row: row, header: header };
    }

    function renderIssue(item, kind) {
        var card = cardShell(
            item,
            kind,
            item.state === 'open' ? 'Open' : 'Closed',
            item.state === 'open' ? 'border-accent/40 text-accent' : 'border-line text-ink3'
        );
        var heading = element('h2', 'mt-2 pl-4 font-display text-lg leading-[1.3] text-ink');
        var titleLink = link(item.html_url, '', 'github-title text-inherit no-underline hover:text-accent');
        renderInlineMarkdown(titleLink, item.title || '(untitled)');
        heading.appendChild(titleLink);
        card.row.appendChild(heading);

        var meta = [];
        if (item.created_at) meta.push('Opened ' + date(item.created_at));
        if (item.updated_at) meta.push('Updated ' + date(item.updated_at));
        if (item.closed_at) meta.push('Closed ' + date(item.closed_at));
        if (typeof item.comments === 'number')
            meta.push(item.comments + (item.comments === 1 ? ' comment' : ' comments'));
        if (item.author_association)
            meta.push('Author: ' + item.author_association.toLowerCase().replaceAll('_', ' '));
        card.row.appendChild(
            element('p', 'mt-2 pl-4 font-mono text-[10px] leading-[1.7] text-ink3', meta.join(' · '))
        );

        if (item.labels && item.labels.length) {
            var labels = element('div', 'mt-3 flex flex-wrap gap-1.5 pl-4');
            item.labels.forEach(function (labelItem) {
                labels.appendChild(badge(labelItem.name, 'border-line text-ink3'));
            });
            card.row.appendChild(labels);
        }
        if (item.milestone && item.milestone.title)
            card.row.appendChild(
                element('p', 'mt-2 pl-4 font-mono text-[10px] text-ink3', 'Milestone: ' + item.milestone.title)
            );
        if (item.assignees && item.assignees.length)
            card.row.appendChild(
                element(
                    'p',
                    'mt-2 pl-4 font-mono text-[10px] text-ink3',
                    'Assignees: ' +
                        item.assignees
                            .map(function (assignee) {
                                return assignee.login;
                            })
                            .join(', ')
                )
            );
        appendBody(card.row, item.body);
        list.appendChild(card.row);
    }

    function prState(item, detail) {
        if (item.state === 'open')
            return { text: detail && detail.draft ? 'Draft' : 'Open', tone: 'border-accent/40 text-accent' };
        if (detail && detail.merged_at)
            return { text: 'Merged ' + date(detail.merged_at), tone: 'border-accent/40 text-accent' };
        return { text: 'Closed', tone: 'border-line text-ink3' };
    }

    function loadPrDetails(items) {
        var pullRequests = items.filter(function (item) {
            return item.pull_request && item.pull_request.url;
        });
        var cursor = 0;
        var workers = Array.from({ length: Math.min(3, pullRequests.length) }, function () {
            return (function run() {
                if (cursor >= pullRequests.length) return Promise.resolve();
                var item = pullRequests[cursor++];
                var key = 'pr-detail:' + item.pull_request.url;
                return request(item.pull_request.url, key)
                    .catch(function () {
                        return null;
                    })
                    .then(function (detail) {
                        item._pullRequestDetail = detail;
                        return run();
                    });
            })();
        });
        return Promise.all(workers);
    }

    function renderPull(item) {
        var detail = item._pullRequestDetail;
        var state = prState(item, detail);
        var card = cardShell(item, 'Pull request', state.text, state.tone);
        var heading = element('h2', 'mt-2 pl-4 font-display text-lg leading-[1.3] text-ink');
        var titleLink = link(item.html_url, '', 'github-title text-inherit no-underline hover:text-accent');
        renderInlineMarkdown(titleLink, item.title || '(untitled)');
        heading.appendChild(titleLink);
        card.row.appendChild(heading);
        var meta = [];
        if (item.created_at) meta.push('Opened ' + date(item.created_at));
        if (item.updated_at) meta.push('Updated ' + date(item.updated_at));
        if (item.closed_at) meta.push('Closed ' + date(item.closed_at));
        if (typeof item.comments === 'number')
            meta.push(item.comments + (item.comments === 1 ? ' comment' : ' comments'));
        if (detail) {
            if (detail.merged_at) meta.push('Merged ' + date(detail.merged_at));
            if (detail.head && detail.base) meta.push(detail.head.ref + ' → ' + detail.base.ref);
            if (typeof detail.commits === 'number')
                meta.push(detail.commits + (detail.commits === 1 ? ' commit' : ' commits'));
            if (typeof detail.changed_files === 'number')
                meta.push(
                    detail.changed_files + (detail.changed_files === 1 ? ' file changed' : ' files changed')
                );
            if (typeof detail.additions === 'number' && typeof detail.deletions === 'number')
                meta.push('+' + detail.additions + ' / −' + detail.deletions);
            if (detail.merged_by && detail.merged_by.login) meta.push('Merged by ' + detail.merged_by.login);
        }
        card.row.appendChild(
            element('p', 'mt-2 pl-4 font-mono text-[10px] leading-[1.7] text-ink3', meta.join(' · '))
        );
        if (item.labels && item.labels.length) {
            var labels = element('div', 'mt-3 flex flex-wrap gap-1.5 pl-4');
            item.labels.forEach(function (labelItem) {
                labels.appendChild(badge(labelItem.name, 'border-line text-ink3'));
            });
            card.row.appendChild(labels);
        }
        appendBody(card.row, item.body);
        list.appendChild(card.row);
    }

    function searchUrl(feed, page) {
        var type = feed === 'pulls' ? 'is:pr' : 'is:issue';
        var query = encodeURIComponent('author:' + username + ' ' + type);
        return (
            api + '/search/issues?q=' + query + '&sort=created&order=desc&per_page=' + perPage + '&page=' + page
        );
    }

    function renderPagination(totalPages, page) {
        pagination.hidden = totalPages <= 1;
        previous.disabled = page <= 1;
        next.disabled = page >= totalPages;
        pageLabel.textContent = 'Page ' + page + ' of ' + totalPages;
    }

    function showFailure(error) {
        setStatus('GitHub activity is temporarily unavailable. Please try again in a moment.', false);
        var retry = element(
            'button',
            'mt-3 border border-line px-3 py-2 font-mono text-[10px] text-accent hover:border-accent',
            'Try again'
        );
        retry.type = 'button';
        retry.addEventListener('click', loadActiveFeed);
        status.appendChild(document.createElement('br'));
        status.appendChild(retry);
    }

    function loadSearchFeed(feed) {
        var state = feeds[feed];
        list.replaceChildren();
        pagination.hidden = true;
        setStatus('Loading ' + (feed === 'pulls' ? 'pull requests' : 'issues') + ' from GitHub...', true);
        var key = feed + ':' + state.page;
        return request(searchUrl(feed, state.page), key)
            .then(function (data) {
                var items = Array.isArray(data.items) ? data.items : [];
                state.total = data.total_count || 0;
                if (feed === 'pulls')
                    return loadPrDetails(items).then(function () {
                        return items;
                    });
                return items;
            })
            .then(function (items) {
                if (!items.length) {
                    setStatus(
                        state.total
                            ? 'No results on this page.'
                            : 'No public ' + (feed === 'pulls' ? 'pull requests' : 'issues') + ' found.',
                        false
                    );
                } else {
                    setStatus(
                        'Showing ' +
                            ((state.page - 1) * perPage + 1) +
                            '–' +
                            Math.min(state.page * perPage, state.total) +
                            ' of ' +
                            state.total.toLocaleString() +
                            ' public ' +
                            (feed === 'pulls' ? 'pull requests' : 'issues') +
                            '.',
                        false
                    );
                    items.forEach(function (item) {
                        feed === 'pulls' ? renderPull(item) : renderIssue(item, 'Issue');
                    });
                }
                var maxPages = Math.ceil(Math.min(state.total, maxSearchResults) / perPage);
                renderPagination(maxPages, state.page);
                note.textContent =
                    feed === 'pulls'
                        ? 'Pull requests are ordered by opened date, newest first.'
                        : 'Issues are ordered by opened date, newest first.';
            })
            .catch(showFailure);
    }

    function collectComments() {
        if (commentItems) return Promise.resolve(commentItems);
        var pages = [];
        var page = 1;
        function loadNext() {
            if (page > 3) return Promise.resolve();
            var currentPage = page++;
            var key = 'comments-events:' + currentPage;
            return request(
                api + '/users/' + username + '/events/public?per_page=100&page=' + currentPage,
                key
            ).then(function (events) {
                pages = pages.concat(events);
                if (events.length === 100 && currentPage < 3) return loadNext();
            });
        }
        return loadNext().then(function () {
            commentItems = pages
                .filter(function (event) {
                    if (!event.public || !event.repo || !event.payload) return false;
                    if (event.type === 'IssueCommentEvent') return !!event.payload.comment;
                    if (event.type === 'PullRequestReviewCommentEvent') return !!event.payload.comment;
                    if (event.type === 'PullRequestReviewEvent')
                        return !!(event.payload.review && event.payload.review.body);
                    return false;
                })
                .map(function (event) {
                    var payload = event.payload;
                    var comment = payload.comment || payload.review;
                    var target = payload.issue || payload.pull_request;
                    var kind =
                        event.type === 'IssueCommentEvent'
                            ? target && target.pull_request
                                ? 'PR comment'
                                : 'Issue comment'
                            : event.type === 'PullRequestReviewEvent'
                              ? 'PR review'
                              : 'Review comment';
                    return {
                        id: event.id,
                        repo: event.repo.name,
                        created_at: (comment && comment.created_at) || event.created_at,
                        body: (comment && comment.body) || '',
                        url:
                            (comment && (comment.html_url || comment.url)) ||
                            (target && target.html_url) ||
                            'https://github.com/' + event.repo.name,
                        target_url: (target && target.html_url) || '',
                        title: (target && target.title) || '',
                        kind: kind,
                    };
                })
                .sort(function (a, b) {
                    return new Date(b.created_at) - new Date(a.created_at);
                });
            return commentItems;
        });
    }

    function renderComment(item) {
        var row = element(
            'article',
            'border-b border-line py-5 pr-4 transition-[background,border-color] duration-150 hover:bg-surface2 hover:border-ink3'
        );
        row.appendChild(
            link(
                'https://github.com/' + item.repo,
                item.repo,
                'mb-2 inline-block pl-4 font-mono text-[10px] text-accent hover:text-ink'
            )
        );
        var labelLine = element('div', 'flex flex-wrap items-center gap-2 pl-4');
        labelLine.appendChild(badge(item.kind, 'border-accent/40 text-accent'));
        labelLine.appendChild(element('time', 'font-mono text-[10px] text-ink3', date(item.created_at, true)));
        row.appendChild(labelLine);
        if (item.title) {
            var title = element('h2', 'mt-2 pl-4 font-display text-base leading-[1.35] text-ink');
            var titleLink = link(
                item.target_url || item.url,
                '',
                'github-title text-inherit no-underline hover:text-accent'
            );
            renderInlineMarkdown(titleLink, item.title);
            title.appendChild(titleLink);
            row.appendChild(title);
        }
        var body = element('div', 'prose-jay mt-2 max-w-none break-words pl-4 text-[12px]');
        renderMarkdown(body, item.body.length > 900 ? item.body.slice(0, 900) + '…' : item.body);
        row.appendChild(body);
        row.appendChild(
            link(
                item.url,
                'View comment →',
                'ml-4 mt-3 inline-block font-mono text-[10px] text-ink3 hover:text-accent'
            )
        );
        list.appendChild(row);
    }

    function loadComments() {
        var state = feeds.comments;
        list.replaceChildren();
        pagination.hidden = true;
        setStatus('Loading recent public comments from GitHub...', true);
        collectComments()
            .then(function (items) {
                state.total = items.length;
                var totalPages = Math.max(1, Math.ceil(items.length / perPage));
                var start = (state.page - 1) * perPage;
                var visibleItems = items.slice(start, start + perPage);
                if (!visibleItems.length)
                    setStatus('No recent public comments found in GitHub’s event history.', false);
                else {
                    setStatus(
                        'Showing ' +
                            (start + 1) +
                            '–' +
                            Math.min(start + perPage, items.length) +
                            ' of ' +
                            items.length +
                            ' recent public comments and reviews.',
                        false
                    );
                    visibleItems.forEach(renderComment);
                }
                renderPagination(totalPages, state.page);
                note.textContent = 'Recent public comments and reviews, newest first.';
            })
            .catch(showFailure);
    }

    function loadActiveRepos() {
        if (!repoStatus || !repoList) return;
        pagination.hidden = true;
        setLoadingText(repoStatus, 'Finding recent repositories...', true);
        var cutoff = new Date();
        cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
        var since = cutoff.toISOString().slice(0, 10);
        var query = encodeURIComponent('author:' + username + ' is:pr created:>=' + since);
        var url = api + '/search/issues?q=' + query + '&sort=created&order=desc&per_page=100&page=1';
        request(url, 'active-repositories:' + since)
            .then(function (data) {
                var owners = new Map();
                (data.items || []).forEach(function (pull) {
                    var name = repoName(pull);
                    if (!name) return;
                    var parts = name.split('/');
                    var owner = parts[0];
                    var group = owners.get(owner) || { name: owner, repos: new Map() };
                    var entry = group.repos.get(name) || {
                        name: name,
                        shortName: parts.slice(1).join('/'),
                        count: 0,
                        latest: pull,
                    };
                    entry.count += 1;
                    if (new Date(pull.created_at) > new Date(entry.latest.created_at)) entry.latest = pull;
                    group.repos.set(name, entry);
                    owners.set(owner, group);
                });
                var groups = Array.from(owners.values())
                    .map(function (group) {
                        group.repositories = Array.from(group.repos.values()).sort(function (a, b) {
                            return new Date(b.latest.created_at) - new Date(a.latest.created_at);
                        });
                        group.latest = group.repositories[0].latest;
                        return group;
                    })
                    .sort(function (a, b) {
                        return new Date(b.latest.created_at) - new Date(a.latest.created_at);
                    });
                repoList.replaceChildren();
                var repositoryCount = groups.reduce(function (total, group) {
                    return total + group.repositories.length;
                }, 0);
                if (!repositoryCount) {
                    setLoadingText(repoStatus, 'No public pull requests found from the past 12 months.', false);
                    return;
                }
                var activeRepositories = groups.reduce(function (all, group) {
                    return all.concat(group.repositories);
                }, []);
                var personalForkCandidates = activeRepositories.filter(function (repo) {
                    return repo.name.split('/')[0].toLowerCase() === username.toLowerCase();
                });
                Promise.all(
                    personalForkCandidates.map(function (repo) {
                        return request(api + '/repos/' + repo.name, 'repo-metadata:' + repo.name)
                            .then(function (metadata) {
                                if (metadata.fork) {
                                    var upstream = metadata.source || metadata.parent;
                                    if (upstream && upstream.full_name) repo.graphName = upstream.full_name;
                                }
                            })
                            .catch(function () {});
                    })
                ).then(function () {
                    var normalizedOwners = new Map();
                    activeRepositories.forEach(function (repo) {
                        var name = repo.graphName || repo.name;
                        var parts = name.split('/');
                        var owner = parts[0];
                        var group = normalizedOwners.get(owner) || { name: owner, repos: new Map() };
                        var entry = group.repos.get(name) || {
                            name: name,
                            shortName: parts.slice(1).join('/'),
                            count: 0,
                            latest: repo.latest,
                            graphName: name,
                        };
                        entry.count += repo.count;
                        if (new Date(repo.latest.created_at) > new Date(entry.latest.created_at))
                            entry.latest = repo.latest;
                        group.repos.set(name, entry);
                        normalizedOwners.set(owner, group);
                    });
                    var normalizedGroups = Array.from(normalizedOwners.values())
                        .map(function (group) {
                            group.repositories = Array.from(group.repos.values()).sort(function (a, b) {
                                return new Date(b.latest.created_at) - new Date(a.latest.created_at);
                            });
                            group.latest = group.repositories[0].latest;
                            return group;
                        })
                        .sort(function (a, b) {
                            return new Date(b.latest.created_at) - new Date(a.latest.created_at);
                        });
                    var normalizedRepositoryCount = normalizedGroups.reduce(function (total, group) {
                        return total + group.repositories.length;
                    }, 0);
                    setLoadingText(
                        repoStatus,
                        'Showing ' +
                            normalizedRepositoryCount +
                            ' repositories across ' +
                            normalizedGroups.length +
                            (normalizedGroups.length === 1 ? ' GitHub owner.' : ' GitHub owners.'),
                        false
                    );
                    normalizedGroups.forEach(function (group) {
                        var card = element(
                            'article',
                            'border border-line p-4 transition-[background,border-color] duration-150 hover:bg-surface2 hover:border-ink3'
                        );
                        var heading = element('h2', 'mb-2 font-mono text-[12px] text-ink');
                        heading.appendChild(
                            link(
                                'https://github.com/' + group.name,
                                group.name,
                                'text-inherit no-underline hover:text-accent'
                            )
                        );
                        card.appendChild(heading);
                        group.repositories.forEach(function (repo) {
                            var repoRow = element('div', 'border-t border-line py-3');
                            var repoHeading = element('h3', 'font-mono text-[11px] text-ink');
                            repoHeading.appendChild(
                                link(
                                    'https://github.com/' + repo.name,
                                    repo.shortName,
                                    'text-inherit no-underline hover:text-accent'
                                )
                            );
                            repoRow.appendChild(repoHeading);
                            repoRow.appendChild(
                                element(
                                    'p',
                                    'mt-1 font-mono text-[10px] text-ink3',
                                    repo.count +
                                        (repo.count === 1 ? ' pull request' : ' pull requests') +
                                        ' in the past 12 months · latest ' +
                                        date(repo.latest.created_at)
                                )
                            );
                            var latest = element('p', 'mt-1 text-[12px] leading-[1.55] text-ink2');
                            latest.appendChild(element('span', 'text-ink3', 'Latest: '));
                            var latestLink = link(
                                repo.latest.html_url,
                                '',
                                'github-title text-inherit no-underline hover:text-accent'
                            );
                            renderInlineMarkdown(latestLink, repo.latest.title || 'View pull request');
                            latest.appendChild(latestLink);
                            repoRow.appendChild(latest);
                            var repoLinks = element('div', 'mt-2 flex flex-wrap gap-x-4 gap-y-1');
                            var linkClass =
                                'inline-block font-mono text-[10px] text-accent transition-[transform,color] duration-150 hover:translate-x-0.5 hover:text-ink';
                            repoLinks.appendChild(
                                link('https://github.com/' + repo.graphName, 'Repository →', linkClass)
                            );
                            repoLinks.appendChild(
                                link(
                                    'https://github.com/' + repo.graphName + '/graphs/contributors',
                                    'Contribution graph →',
                                    linkClass
                                )
                            );
                            repoRow.appendChild(repoLinks);
                            card.appendChild(repoRow);
                        });
                        repoList.appendChild(card);
                    });
                });
            })
            .catch(function (error) {
                setLoadingText(
                    repoStatus,
                    'Recent repositories are temporarily unavailable. See my GitHub profile.',
                    false
                );
                repoStatus.appendChild(document.createTextNode(' '));
                repoStatus.appendChild(
                    link('https://github.com/' + username, 'GitHub profile →', 'text-accent hover:text-ink')
                );
            });
    }

    function loadActiveFeed() {
        if (activeFeed === 'repos') return loadActiveRepos();
        if (activeFeed === 'comments') return loadComments();
        return loadSearchFeed(activeFeed);
    }

    function activateTab(feed, focus) {
        activeFeed = feed;
        tabs.forEach(function (tab) {
            var selected = tab.dataset.feed === feed;
            tab.setAttribute('aria-selected', selected ? 'true' : 'false');
            tab.tabIndex = selected ? 0 : -1;
            tab.classList.toggle('border-accent', selected);
            tab.classList.toggle('text-accent', selected);
            tab.classList.toggle('border-transparent', !selected);
            tab.classList.toggle('text-ink3', !selected);
            if (focus && selected) tab.focus();
        });
        repoPanel.hidden = feed !== 'repos';
        panel.hidden = feed === 'repos';
        repoPanel.setAttribute('aria-labelledby', 'tab-repos');
        panel.setAttribute('aria-labelledby', 'tab-' + feed);
        if (feeds[feed]) feeds[feed].page = 1;
        loadActiveFeed();
    }

    tabs.forEach(function (tab, index) {
        tab.addEventListener('click', function () {
            activateTab(tab.dataset.feed, false);
        });
        tab.addEventListener('keydown', function (event) {
            var targetIndex = index;
            if (event.key === 'ArrowRight') targetIndex = (index + 1) % tabs.length;
            else if (event.key === 'ArrowLeft') targetIndex = (index - 1 + tabs.length) % tabs.length;
            else if (event.key === 'Home') targetIndex = 0;
            else if (event.key === 'End') targetIndex = tabs.length - 1;
            else return;
            event.preventDefault();
            activateTab(tabs[targetIndex].dataset.feed, true);
        });
    });
    previous.addEventListener('click', function () {
        if (feeds[activeFeed].page > 1) {
            feeds[activeFeed].page -= 1;
            loadActiveFeed();
        }
    });
    next.addEventListener('click', function () {
        var state = feeds[activeFeed];
        var pageCount =
            activeFeed === 'comments'
                ? Math.ceil(state.total / perPage)
                : Math.ceil(Math.min(state.total, maxSearchResults) / perPage);
        if (state.page < pageCount) {
            state.page += 1;
            loadActiveFeed();
        }
    });

    loadActiveFeed();
})();
