// Search page (/search/?s=…), on top of Hugo's built-in search client.
// Every match is fetched (the site has a few hundred pages), then filtered by
// type and provider here, because the provider is worked out at build time and
// Hugo can only filter on front matter.
const $ = (id) => document.getElementById(id);
const root = $('siteSearch');
const input = $('siteSearchInput');
const PAGE_SIZE = 10;
const TYPES = ['Certifications', 'Tutorials', 'Tools'];

let client;
let matches = [];
let words = [];
let type = '';
let provider = '';
let shown = PAGE_SIZE;
let latest = 0;

const el = (tag, className, text) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text) node.textContent = text;
	return node;
};

// Regular expression for a query word. "junit5" also matches "JUnit 5", and
// "az104" also matches "AZ-104".
const pattern = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/(\p{L})(?=\d)/gu, '$1[\\s-]?');

// Words that say nothing about a title when they match it.
const COMMON = new Set(['a', 'an', 'and', 'are', 'for', 'how', 'in', 'is', 'of', 'on', 'or', 'the', 'to', 'what', 'with']);

// The title counts more than the text: results are sorted by how much of the
// query is in their title, then by Hugo's score (title, tags, headings, text).
// A word found in few of the titles counts more than one found in most
// ("kafka" more than "exam"), and a whole word more than the start of one
// ("java" in "Java" more than in "JavaScript").
const byTitle = (results) => {
	const share = new Map(results.map((r) => [r, 0]));
	for (const word of new Set(words)) {
		if (COMMON.has(word) && words.length > 1) continue;
		const start = `(?<![\\p{L}\\p{N}])${pattern(word)}`;
		const whole = new RegExp(`${start}(?![\\p{L}\\p{N}])`, 'iu');
		const begins = new RegExp(start, 'iu');
		const found = results.filter((r) => begins.test(r.title));
		const weight = Math.log(1 + results.length / found.length);
		found.forEach((r) => share.set(r, share.get(r) + weight * (whole.test(r.title) ? 1 : 0.7)));
	}
	return results.sort((a, b) => share.get(b) - share.get(a) || b.score - a.score);
};

// Adds text to a node with the query's words in <mark>.
const highlight = (node, text) => {
	const parts = words.map(pattern);
	if (!parts.length) { node.append(text); return node; }
	text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${parts.join('|')})`, 'giu')).forEach((piece, i) => {
		if (piece) node.append(i % 2 ? el('mark', '', piece) : piece);
	});
	return node;
};

const find = async (query) => {
	const { results } = await client.search(query, { limit: 1000 });
	// "junit5" is one word to the index, but posts say "JUnit 5": also try the
	// query with letters and digits split, and add what that finds.
	const split = query.replace(/(\p{L})(\d)/gu, '$1 $2');
	if (split !== query && results.length < 5) {
		const seen = new Set(results.map((r) => r.url));
		const extra = await client.search(split, { limit: 1000 });
		results.push(...extra.results.filter((r) => !seen.has(r.url)));
	}
	return byTitle(results);
};

const render = () => {
	const byProvider = matches.filter((r) => !provider || r.meta?.provider === provider);
	const byType = matches.filter((r) => !type || r.meta?.type === type);
	const visible = byProvider.filter((r) => !type || r.meta?.type === type);

	$('siteSearchFilters').hidden = !matches.length;
	$('siteSearchTypes').replaceChildren(...['', ...TYPES].map((name) => {
		const count = byProvider.filter((r) => !name || r.meta?.type === name).length;
		const button = el('button', 'site-search__type', `${name || 'All'} (${count})`);
		button.type = 'button';
		button.setAttribute('aria-pressed', String(type === name));
		button.dataset.type = name;
		return button;
	}));

	const counts = new Map();
	byType.forEach((r) => {
		if (r.meta?.provider) counts.set(r.meta.provider, (counts.get(r.meta.provider) || 0) + 1);
	});
	if (provider && !counts.has(provider)) counts.set(provider, 0);
	$('siteSearchProvider').replaceChildren(
		new Option('All providers', ''),
		...[...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([name, n]) => new Option(`${name} (${n})`, name)),
	);
	$('siteSearchProvider').value = provider;

	const query = input.value.trim();
	$('siteSearchStatus').textContent = !query ? ''
		: visible.length ? `${visible.length} result${visible.length === 1 ? '' : 's'} for “${query}”`
			: `No results for “${query}”. Try fewer words or an exam code such as AZ-104.`;

	$('siteSearchResults').replaceChildren(...visible.slice(0, shown).map((r) => {
		const item = el('li', 'site-search__result');
		if (r.meta?.image) {
			const img = el('img', 'site-search__logo');
			img.src = r.meta.image;
			img.alt = '';
			img.loading = 'lazy';
			item.append(img);
		}
		const body = el('div', 'site-search__body');
		const link = highlight(el('a', 'site-search__link'), r.title);
		link.href = r.url;
		body.append(link);
		if (r.snippet) body.append(highlight(el('p', 'site-search__snippet'), r.snippet));
		const tag = r.meta?.provider || r.meta?.type;
		if (tag) body.append(el('span', 'site-search__tag', tag));
		item.append(body);
		return item;
	}));
	$('siteSearchMore').hidden = visible.length <= shown;
};

const run = async () => {
	const current = ++latest;
	const query = input.value.trim();
	const url = new URL(location.href);
	if (query) url.searchParams.set('s', query); else url.searchParams.delete('s');
	history.replaceState(null, '', url);
	shown = PAGE_SIZE;
	try {
		client ??= (await import(root.dataset.client)).createSearch();
		words = query.toLowerCase().split(/\s+/).filter(Boolean);
		const found = query.length > 1 ? await find(query) : [];
		if (current !== latest) return;
		matches = found;
		render();
	} catch (error) {
		console.error(error);
		if (current === latest) $('siteSearchStatus').textContent = 'Search isn’t available right now. Please reload the page.';
	}
};

let timer;
input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 150); });
root.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); run(); });
$('siteSearchTypes').addEventListener('click', (e) => {
	const button = e.target.closest('button');
	if (!button) return;
	type = button.dataset.type;
	shown = PAGE_SIZE;
	render();
	root.querySelector('.site-search__type[aria-pressed="true"]').focus();
});
$('siteSearchProvider').addEventListener('change', (e) => { provider = e.target.value; shown = PAGE_SIZE; render(); });
$('siteSearchMore').addEventListener('click', () => { shown += PAGE_SIZE; render(); });

input.value = new URLSearchParams(location.search).get('s') || '';
input.focus();
if (input.value) run();
