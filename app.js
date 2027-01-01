const get = (id) => document.getElementById(id);
const main = get('main');
const hero = get('hero');
const filters = get('filters');
const types = get('types');
const genres = get('genres');
const myaFilter = get('mya-filter');
const content = get('content');
const liveView = get('live');
const search = get('search');
const dialog = get('detail');
const detailBody = get('detail-body');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const progressKey = 'mini-midflix.progress.v1';
const myListKey = 'mini-midflix.my-list.v1';
const archive = 'https://www.loc.gov/free-to-use/public-domain-films-from-the-national-film-registry/';

const demo = [];

const telegram = window.Telegram?.WebApp;
const launch = new URLSearchParams(location.hash.slice(1));
const telegramParent = document.referrer ? new URL(document.referrer).origin : 'https://web.telegram.org';
const telegramFrame = window.parent !== window && launch.has('tgWebAppVersion')
  && /^https:\/\/(?:[^.]+\.)*telegram\.org$/.test(telegramParent);
const rootStyle = document.documentElement.style;
let titles = [];
let picks = [];
let genreData = [];
let selectedGenre = '';
let selectedType = '';
let myaOnly = false;
let slideIndex = 0;
let paused = false;
let heroOnscreen = true;
let timer;
let opener;
let railsChanged = false;
let usingDemo = false;
let ready = false;

function readProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    return new Map(Object.entries(saved ?? {}).filter(([, entry]) => Number.isInteger(entry?.percent)
      && entry.percent > 0 && entry.percent < 100 && Number.isFinite(entry.updated)));
  } catch {
    return new Map();
  }
}

const progress = readProgress();

function readMyList() {
  try {
    const saved = JSON.parse(localStorage.getItem(myListKey));
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

const myList = readMyList();

function useTelegram(method, ...args) {
  try { telegram?.[method]?.(...args); } catch { /* Optional host feature. */ }
}

function postTelegram(eventType, eventData = {}) {
  const proxy = window.TelegramWebviewProxy;
  try {
    if (typeof proxy?.postEvent === 'function') {
      proxy.postEvent(eventType, JSON.stringify(eventData));
      return true;
    }
    if (typeof window.external?.notify === 'function' && launch.has('tgWebAppVersion')) {
      window.external.notify(JSON.stringify({ eventType, eventData }));
      return true;
    }
    if (telegramFrame) {
      window.parent.postMessage(JSON.stringify({ eventType, eventData }), telegramParent);
      return true;
    }
  } catch { /* Fall back to normal browser behavior. */ }
  return false;
}

function bridgeVersionAtLeast(major, minor) {
  const [hostMajor, hostMinor = 0] = (launch.get('tgWebAppVersion') ?? '').split('.').map(Number);
  return hostMajor > major || (hostMajor === major && hostMinor >= minor);
}

function telegramHaptic(method, style) {
  try {
    if (telegram) {
      if (telegram.isVersionAtLeast?.('6.1')) telegram.HapticFeedback?.[method]?.(...(style ? [style] : []));
    } else if (bridgeVersionAtLeast(6, 1)) {
      postTelegram('web_app_trigger_haptic_feedback', method === 'selectionChanged'
        ? { type: 'selection_change' } : { type: 'impact', impact_style: style });
    }
  } catch { /* Haptics must never interrupt navigation. */ }
}

function applyTelegramTheme(params, colorScheme) {
  if (params && typeof params === 'object') {
    for (const name of ['bg_color', 'secondary_bg_color', 'text_color', 'hint_color', 'link_color',
      'button_color', 'button_text_color', 'section_separator_color']) {
      const key = `--tg-theme-${name.replaceAll('_', '-')}`;
      const value = params[name];
      if (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) rootStyle.setProperty(key, value);
      else rootStyle.removeProperty(key);
    }
  }
  const background = getComputedStyle(document.documentElement).getPropertyValue('--base').trim();
  if (!/^#[\da-f]{6}$/i.test(background)) return;
  const [r, g, b] = background.slice(1).match(/../g).map((hex) => parseInt(hex, 16));
  rootStyle.colorScheme = colorScheme === 'light' || colorScheme === 'dark' ? colorScheme
    : 0.299 * r + 0.587 * g + 0.114 * b >= 128 ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]').content = background;
  if (telegram) {
    useTelegram('setHeaderColor', 'bg_color');
    useTelegram('setBackgroundColor', background);
  } else if (bridgeVersionAtLeast(6, 1)) {
    postTelegram('web_app_set_header_color', { color_key: 'bg_color' });
    postTelegram('web_app_set_background_color', { color: background });
  }
}

function setTelegramStableHeight(height) {
  if (Number.isFinite(height) && height > 0) rootStyle.setProperty('--tg-viewport-stable-height', `${height}px`);
}

function setTelegramInsets(prefix, insets) {
  if (!insets) return;
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    const value = insets[edge];
    if (Number.isFinite(value) && value >= 0) rootStyle.setProperty(`--tg-${prefix}-inset-${edge}`, `${value}px`);
  }
}

function showTelegramBack(visible) {
  try {
    if (telegram?.BackButton) telegram.BackButton[visible ? 'show' : 'hide']();
    else postTelegram('web_app_setup_back_button', { is_visible: visible });
  } catch { /* Optional host feature. */ }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(text, className, action) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function artwork(title, className = '') {
  const index = [...title.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  const art = el('div', `art art-${index % 6} ${className}`);
  art.setAttribute('aria-hidden', 'true');
  art.style.setProperty('--ink', title.poster[0]);
  art.style.setProperty('--glow', title.poster[1]);
  art.append(el('span', 'art-land'), el('span', 'art-light'));
  if (typeof title.posterUrl === 'string' && title.posterUrl.startsWith('https://')) {
    const img = el('img', 'art-img');
    img.src = title.posterUrl; img.alt = ''; img.loading = 'lazy';
    img.addEventListener('error', () => img.remove());
    art.append(img);
  }
  return art;
}

const typeName = (title) => title.type === 'movie' ? 'Movie' : title.type === 'live' ? 'Live' : title.type === 'platform' ? 'Free Platform' : 'Series';
const runtime = (title) => {
  if (title.type === 'movie') return title.duration == null ? null : `${title.duration} min`;
  return title.seasons == null ? null : `${title.seasons} ${title.seasons === 1 ? 'season' : 'seasons'}`;
};
const metadata = (title) => [title.year, runtime(title)].filter((value) => value != null).join(' · ');
const score = (title) => el('span', 'score', title.rating == null ? '' : `★ ${title.rating.toFixed(1)}`);
const myaTracks = (item) => Array.isArray(item.subtitles) ? item.subtitles.filter((track) =>
  track?.lang === 'mya' && typeof track.checkedAt === 'string' && Number.isFinite(Date.parse(track.checkedAt))) : [];
const hasMyaCC = (item) => myaTracks(item).length > 0;
const myaBadge = () => el('span', 'cc-badge', 'mmsub');

function renderHero() {
  hero.hidden = !picks.length;
  if (!picks.length) return;

  const featured = document.createDocumentFragment();
  for (const [index, title] of picks.entries()) {
    const panel = el('article', 'hero-panel');
    panel.hidden = index !== slideIndex;
    const copy = el('div', 'hero-copy');
    const info = el('p', 'hero-meta', `${[typeName(title), metadata(title)].filter(Boolean).join(' · ')} · `);
    info.append(score(title));
    if (hasMyaCC(title)) info.append(myaBadge());
    const details = button('View details ↗', 'primary', (event) => showDetail(title, event.currentTarget));
    copy.append(el('p', 'eyebrow hero-label', '✦  FEATURED PREMIERE'), el('h2', '', title.title),
      info, el('p', 'hero-description', title.synopsis), details);
    panel.append(artwork(title, 'hero-art'), copy);
    featured.append(panel);
  }

  const controls = el('div', 'hero-controls');
  if (picks.length > 1) {
    const dots = el('div', 'dots');
    picks.forEach((title, index) => {
      const dot = button('', 'dot', () => selectSlide(index));
      dot.setAttribute('aria-label', `Show ${title.title}`);
      dots.append(dot);
    });
    const previous = button('‹', 'icon-button', () => selectSlide(slideIndex - 1));
    previous.setAttribute('aria-label', 'Previous featured title');
    const next = button('›', 'icon-button', () => selectSlide(slideIndex + 1));
    next.setAttribute('aria-label', 'Next featured title');
    paused = reducedMotion.matches;
    const toggle = button('', 'icon-button playback', () => {
      paused = !paused;
      updatePlaybackButton(toggle);
      resetRotation();
    });
    updatePlaybackButton(toggle);
    controls.append(dots, previous, next, toggle);
  }

  hero.replaceChildren(featured, controls);
  selectSlide(slideIndex);
}

function updatePlaybackButton(toggle) {
  toggle.textContent = paused ? '▶' : 'Ⅱ';
  toggle.setAttribute('aria-label', paused ? 'Play featured rotation' : 'Pause featured rotation');
}

function selectSlide(index) {
  slideIndex = (index + picks.length) % picks.length;
  hero.querySelectorAll('.hero-panel').forEach((panel, i) => { panel.hidden = i !== slideIndex; });
  hero.querySelectorAll('.dot').forEach((dot, i) => dot.setAttribute('aria-current', String(i === slideIndex)));
  resetRotation();
}

function resetRotation() {
  clearTimeout(timer);
  if (paused || hero.hidden || !heroOnscreen || picks.length < 2 || document.hidden || dialog.open
    || hero.matches(':hover, :focus-within')) return;
  timer = setTimeout(() => selectSlide(slideIndex + 1), 6500);
}

function selectGenre(genre) {
  if (selectedGenre !== genre) telegramHaptic('selectionChanged');
  selectedGenre = genre;
  updateView();
}

const curatedGenres = ['Asia','SEA','Korean','Myanmar','Anime','Classics','Ongoing','International','Drama','Action','Comedy','Crime','Romance','Thriller','Science-Fiction','Mystery','Fantasy','Horror'];
function renderFilters() {
  const options = [{ genre: '', count: titles.length }, ...curatedGenres.map((genre) => genreData.find((g) => g.genre === genre)).filter(Boolean)];
  genres.replaceChildren(...options.map(({ genre, count }) => {
    const chip = button(genre || 'All genres', 'chip', () => selectGenre(genre));
    chip.dataset.genre = genre;
    chip.append(el('span', 'chip-count', count));
    return chip;
  }));
}

function renderCard(title, showProgress, rank) {
  const card = button('', 'card', (event) => {
    telegramHaptic('impactOccurred', 'light');
    showDetail(title, event.currentTarget);
  });
  card.dataset.titleId = title.id;
  const poster = artwork(title, 'poster');
  poster.append(el('span', 'poster-format', typeName(title)), el('span', 'poster-title', title.title));
  const caption = el('span', 'card-caption');
  caption.append(el('span', 'card-title', title.title), el('span', 'card-meta', metadata(title)));
  if (rank) caption.prepend(el('span', 'card-rank', `#${rank}`));
  if (hasMyaCC(title)) caption.append(myaBadge());
  card.append(poster, caption, score(title));
  if (showProgress) {
    const percent = progress.get(title.id).percent;
    const meter = el('progress', 'card-progress');
    meter.max = 100;
    meter.value = percent;
    meter.setAttribute('aria-label', `Progress: ${percent}%`);
    card.append(meter, el('span', 'card-meta', `${percent}% watched`));
  }
  return card;
}

function collection(label, kicker, list, { grid = false, showProgress = false, ranked = false } = {}) {
  const section = el('section', 'collection');
  const heading = el('div', 'collection-heading');
  const title = el('h2', '', label);
  const cards = el('div', `cards ${grid ? 'grid' : 'rail'}`);
  heading.append(el('p', 'eyebrow', kicker), title);
  cards.append(...list.map((item, index) => renderCard(item, showProgress, ranked ? index + 1 : null)));
  section.append(heading, cards);
  return section;
}

function discoveryRails() {
  const now = Date.now();
  const cutoff = now - 14 * 24 * 60 * 60 * 1000;
  const byNumber = (list, key) => [...list].sort((a, b) => b[key] - a[key]);
  const trending = titles.filter(({ trend, trendCheckedAt }) => {
    const checked = Date.parse(trendCheckedAt);
    return Number.isFinite(trend) && checked >= cutoff && checked <= now;
  });
  const popular = titles.filter(({ popularity }) => Number.isInteger(popularity) && popularity > 0);
  const rated = titles.filter(({ rating }) => Number.isFinite(rating));
  const rails = [
    collection('Trending', trending.length ? 'ONGOING · BY CATALOG WEIGHT' : 'NEWEST RELEASES',
      (trending.length ? byNumber(trending, 'trend') : [...titles].sort((a, b) => (b.year ?? 0) - (a.year ?? 0))).slice(0, 24)),
    collection('Popular', 'CATALOG PICKS', (picks.length ? picks : titles.slice(0, 6)).slice(0, 24)),
  ];
  if (rated.length) rails.push(collection('Top Rated', 'HIGHEST CATALOG RATINGS', byNumber(rated, 'rating').slice(0, 24), { ranked: true }));
  return rails;
}

function genreRails() {
  return curatedGenres.flatMap((genre) => {
    const matches = titles.filter((title) => title.genres.includes(genre) && (title.type === 'movie' || title.type === 'series'));
    if (!matches.length) return [];
    matches.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    const section = collection(genre, 'BY GENRE', matches.slice(0, 24));
    section.dataset.genre = genre;
    const seeAll = button('See all', 'secondary', () => {
      selectGenre(genre);
      genres.querySelector('[aria-pressed="true"]')?.focus();
    });
    seeAll.setAttribute('aria-label', `See all ${genre} titles`);
    section.querySelector('.collection-heading').append(seeAll);
    return [section];
  });
}

function clearFilters() {
  search.value = '';
  selectedGenre = '';
  selectedType = '';
  myaOnly = false;
  updateView();
  search.focus();
}

function updateView() {
  if (!ready) return;
  const live = selectedType === 'live';
  get('view-title').textContent = live ? 'Live' : selectedType === 'library' ? 'My Library' : 'Discover';
  genres.hidden = selectedType === 'library';
  liveView.hidden = true;
  get('library-panel').hidden = selectedType !== 'library';
  content.hidden = false;
  myaFilter.hidden = live || !titles.some(hasMyaCC);
  get('demo-note').hidden = !usingDemo;
  const query = search.value.trim().toLowerCase();
  const filtering = Boolean(query || selectedGenre || selectedType || myaOnly);
  hero.hidden = filtering || !picks.length;
  resetRotation();
  types.querySelectorAll('button').forEach((node) => node.setAttribute('aria-pressed', String(node.dataset.type === selectedType)));
  genres.querySelectorAll('button').forEach((node) => node.setAttribute('aria-pressed', String(node.dataset.genre === selectedGenre)));
  myaFilter.setAttribute('aria-pressed', String(myaOnly));

  if (filtering) {
    const results = titles.filter((title) => (!selectedType || (selectedType === 'library' ? title.id.startsWith('jellyfin-') : title.type === selectedType))
      && (!selectedGenre || title.genres.includes(selectedGenre))
      && (!myaOnly || hasMyaCC(title))
      && (!query || `${title.title} ${title.synopsis} ${title.genres.join(' ')} ${title.year ?? ''}`.toLowerCase().includes(query)));
    const count = `${results.length} ${results.length === 1 ? 'TITLE' : 'TITLES'}`;
    get('result-status').textContent = `${count.toLowerCase()} found`;
    if (results.length) {
      const label = query ? 'Search results' : selectedGenre || ({ movie: 'Movies', series: 'Series', live: 'Live', platform: 'Free Platforms', library: 'My Library' }[selectedType] ?? 'mmsub titles');
      content.replaceChildren(collection(label, count, results, { grid: true }));
    } else {
      const empty = el('section', 'empty');
      empty.append(el('div', 'empty-icon', '⌕'), el('h2', '', 'Nothing on this screen'),
        el('p', '', 'Try a different search or clear your filters.'), button('Clear filters', 'secondary', clearFilters));
      content.replaceChildren(empty);
    }
    return;
  }

  get('result-status').textContent = '';
  if (!titles.length) {
    const empty = el('section', 'empty');
    empty.append(el('div', 'empty-icon', '⌕'), el('h2', '', 'The catalog is empty'),
      el('p', '', 'Check back later for new films and series.'));
    content.replaceChildren(empty);
    return;
  }
  const continuing = titles.filter(({ id }) => progress.has(id))
    .sort((a, b) => progress.get(b.id).updated - progress.get(a.id).updated);
  const saved = titles.filter(({ id }) => myList.has(id));
  const sections = [];
  if (continuing.length) sections.push(collection('Continue Watching', 'PICK UP WHERE YOU LEFT OFF', continuing, { showProgress: true }));
  if (saved.length) sections.push(collection('My List', 'SAVED TITLES', saved));
  sections.push(...discoveryRails());
  const movies = titles.filter(({ type }) => type === 'movie');
  const series = titles.filter(({ type }) => type === 'series');
  if (movies.length) sections.push(collection('Movies', '01 / THE BIG SCREEN', movies.slice(0, 24)));
  if (series.length) sections.push(collection('Series', '02 / EPISODIC', series.slice(0, 24)));
  sections.push(...genreRails());
  content.replaceChildren(...sections);
}

function externalLink(label, value, className, allowHttp = false) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
      return el('span', 'unavailable', 'Link unavailable');
    }
    const link = el('a', className, label);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.addEventListener('click', (event) => {
      if (url.protocol !== 'https:') return;
      try {
        if (typeof telegram?.openLink === 'function') {
          telegram.openLink(url.href);
          event.preventDefault();
        } else if (postTelegram('web_app_open_link', { url: url.href })) {
          event.preventDefault();
        }
      } catch { /* Let the normal link open in the browser. */ }
    });
    return link;
  } catch {
    return el('span', 'unavailable', 'Link unavailable');
  }
}

function myListToggle(title, status) {
  const label = () => myList.has(title.id) ? 'Remove from My List' : 'Add to My List';
  return button(label(), 'secondary', (event) => {
    const added = !myList.delete(title.id);
    if (added) myList.add(title.id);
    railsChanged = true;
    telegramHaptic('selectionChanged');
    event.currentTarget.textContent = label();
    const message = added ? 'Added to My List' : 'Removed from My List';
    try {
      localStorage.setItem(myListKey, JSON.stringify([...myList]));
      status.textContent = message;
    } catch {
      status.textContent = `${message} for this session only`;
    }
  });
}

function progressEditor(title) {
  const editor = el('section', 'progress-editor');
  const percent = progress.get(title.id)?.percent ?? 0;
  const label = el('label', '', 'Simulated watching progress');
  const range = el('input');
  range.id = 'watch-progress';
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.value = percent;
  label.htmlFor = range.id;
  const output = el('output', '', `${percent}%`);
  output.htmlFor = range.id;
  const row = el('div', 'progress-label');
  row.append(label, output);
  const note = el('p', 'progress-note', 'Set manually, or play in-app to track automatically.');
  const status = el('p', 'progress-note');
  status.setAttribute('role', 'status');
  range.addEventListener('input', () => { output.value = `${range.value}%`; });
  range.addEventListener('change', () => {
    railsChanged = true;
    const value = Number(range.value);
    if (value > 0 && value < 100) progress.set(title.id, { percent: value, updated: Date.now() });
    else progress.delete(title.id);
    try {
      localStorage.setItem(progressKey, JSON.stringify(Object.fromEntries(progress)));
      status.textContent = value === 100 ? 'Removed from Continue Watching'
        : value === 0 ? 'Progress cleared' : 'Progress saved on this device';
    } catch {
      status.textContent = 'Progress saved for this session';
    }
  });
  editor.append(row, range, note, status);
  return editor;
}

function mediaUrl(value) {
  if (typeof value !== 'string' || !value.trim() || /^[?#]/.test(value.trim())) return null;
  try {
    const url = new URL(value, document.baseURI);
    if (url.username || url.password) return null;
    if (url.protocol === 'https:' || (url.protocol === 'http:' && location.protocol === 'http:')) return url;
  } catch { /* Invalid media URL. */ }
  return null;
}

let currentHls = null;
function stopPlayer(container) {
  if (currentHls) { currentHls.destroy(); currentHls = null; }
  container.querySelectorAll('iframe').forEach((frame) => frame.removeAttribute('src'));
  const video = container.querySelector('video');
  if (!video) return;
  video.pause();
  video.removeAttribute('src');
  video.replaceChildren();
  video.load();
}

function showPlayer(container, item, url, label, streamError) {
  stopPlayer(container);
  const video = el('video', 'detail-video');
  video.controls = true;
  video.playsInline = true;
  video.preload = 'none';
  video.setAttribute('aria-label', `Player for ${label}`);
  const status = el('p', 'detail-note');
  status.setAttribute('role', 'status');
  video.addEventListener('error', () => { status.textContent = streamError; });
  video.addEventListener('timeupdate', () => {
    if (!item.id || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const percent = Math.floor((video.currentTime / video.duration) * 100);
    if (percent > 0 && percent < 100) {
      progress.set(item.id, { percent, updated: Date.now() });
      try { localStorage.setItem(progressKey, JSON.stringify(Object.fromEntries(progress))); } catch { /* session only */ }
    }
  });
  const subtitles = myaTracks(item)
    .filter(({ format }) => format == null || ['vtt', 'webvtt'].includes(String(format).toLowerCase()))
    .map(({ url }) => mediaUrl(url)).find(Boolean);
  if (subtitles) {
    if (subtitles.origin !== location.origin) video.crossOrigin = 'anonymous';
    const track = el('track');
    track.kind = 'subtitles';
    track.srclang = 'my';
    track.label = 'mmsub';
    track.default = true;
    track.addEventListener('error', () => {
      if (!video.error) status.textContent = 'mmsub subtitles could not be loaded.';
    });
    track.src = subtitles.href;
    video.append(track);
  }
  container.replaceChildren(el('h3', '', label), video, status);
  container.hidden = false;
  if (/\.m3u8($|\?)/.test(url.href) && !video.canPlayType('application/vnd.apple.mpegurl') && window.Hls?.isSupported()) {
    const hls = new window.Hls(); currentHls = hls;
    hls.loadSource(url.href);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.ERROR, (_e, data) => { if (data?.fatal) status.textContent = streamError; });
  } else {
    video.src = url.href;
  }
  return video;
}

function renderEpisodes(title, player, streamError) {
  const section = el('section', 'detail-section');
  section.append(el('h3', '', 'Episodes'));
  const episodes = Array.isArray(title.episodes) ? title.episodes.filter((entry) =>
    Number.isInteger(entry?.season) && entry.season >= 0 && Number.isInteger(entry.episode) && entry.episode > 0) : [];
  if (!episodes.length) {
    section.append(el('p', 'detail-note', title.id.startsWith('jellyfin-') ? 'No episodes found in your library for this series.' : 'Discovery entry — watch on the platform listed below.'));
    return section;
  }

  episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  const list = el('ul', 'episode-list');
  for (const episode of episodes) {
    const number = `Season ${episode.season}, Episode ${episode.episode}`;
    const label = episode.title ? `${number}: ${episode.title}` : number;
    const row = el('li', 'episode');
    const copy = el('div');
    copy.append(el('p', '', label));
    if (Number.isFinite(episode.duration) && episode.duration > 0) {
      copy.append(el('p', 'detail-note', `${episode.duration} min`));
    }
    row.append(copy);
    const url = mediaUrl(episode.streamUrl);
    if (url) {
      const open = button('Open player', 'secondary', () => {
        showPlayer(player, episode, url, label, streamError).focus();
      });
      open.setAttribute('aria-label', `Open player for ${label}`);
      row.append(open);
    } else {
      row.append(el('p', 'unavailable', 'No in-page stream available.'));
    }
    list.append(row);
  }
  section.append(list);
  return section;
}

function showDetail(title, trigger) {
  opener = trigger;
  railsChanged = false;
  const heading = el('h2', '', title.title);
  heading.id = 'detail-title';
  const body = el('div', 'detail-copy');
  const details = metadata(title);
  const meta = el('p', 'hero-meta', details ? `${details} · ` : '');
  meta.append(score(title));
  if (hasMyaCC(title)) meta.append(myaBadge());
  const actions = el('div', 'detail-actions');
  const isJellyfin = title.id.startsWith('jellyfin-');
  const watchLink = externalLink(isJellyfin ? 'Open in Jellyfin ↗' : 'Source page ↗',
    title.watchUrl, 'primary', isJellyfin);
  const canOpenWatchLink = watchLink.tagName === 'A';
  if (canOpenWatchLink) actions.append(watchLink);
  const publicArchive = title.downloadUrl === archive;
  if (title.downloadUrl) actions.append(externalLink(publicArchive ? 'Browse public-domain downloads ↗' : 'Download ↗',
    title.downloadUrl, 'secondary'));
  const listStatus = el('p', 'detail-note');
  listStatus.setAttribute('role', 'status');
  actions.append(myListToggle(title, listStatus));
  body.append(el('p', 'eyebrow', `${typeName(title)} / ${title.genres.join(' · ')}`), heading, meta,
    el('p', 'detail-synopsis', title.synopsis),
    ...(title.synopsisMy ? [el('p', 'detail-synopsis', `mmsub: ${title.synopsisMy}`)] : []),
    actions, listStatus);
  if (isJellyfin) body.append(el('p', 'detail-note', 'Jellyfin playback may require signing in.'));
  if (title.source) body.append(el('p', 'detail-note', title.source));
  const streamError = `This stream could not be played.${canOpenWatchLink ? ' Try the external watch link above.' : ''}`;
  const player = el('section', 'detail-section');
  player.hidden = true;
  body.append(player);
  const embed = mediaUrl(title.embedUrl);
  const url = mediaUrl(title.streamUrl);
  if (embed) {
    const frame = el('iframe', 'detail-video');
    frame.src = embed.href;
    frame.title = `Player for ${title.title}`;
    frame.allow = 'accelerometer; autoplay; encrypted-media; picture-in-picture';
    frame.allowFullscreen = true;
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    player.replaceChildren(el('h3', '', title.title), frame);
    player.hidden = false;
  } else if (url) showPlayer(player, title, url, title.title, streamError);
  else if (title.type === 'movie') body.append(el('p', 'detail-note', 'No in-page stream available.'));
  else if (title.type === 'platform') body.append(el('p', 'detail-note', 'Free on the platform — tap Source page to watch there.'));
  if (title.type === 'series') body.append(renderEpisodes(title, player, streamError));
  body.append(progressEditor(title));
  detailBody.replaceChildren(artwork(title, 'detail-art'), body);
  dialog.showModal();
  dialog.scrollTop = 0;
  resetRotation();
  showTelegramBack(true);
}

function closeDetail() {
  if (dialog.open) dialog.close();
}

get('close-detail').addEventListener('click', closeDetail);
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) closeDetail();
});
dialog.addEventListener('close', () => {
  stopPlayer(detailBody);
  showTelegramBack(false);
  if (railsChanged && content.querySelector('.rail')) {
    const railKey = (section) => section.dataset.genre ? `genre:${section.dataset.genre}` : `rail:${section.querySelector('h2').textContent}`;
    const positions = new Map([...content.querySelectorAll('.collection')].map((section) => [
      railKey(section), section.querySelector('.rail').scrollLeft,
    ]));
    const originalSection = opener?.closest('.collection');
    const key = originalSection && railKey(originalSection);
    const id = opener?.dataset.titleId;
    updateView();
    let originalRail;
    for (const section of content.querySelectorAll('.collection')) {
      const name = railKey(section);
      const rail = section.querySelector('.rail');
      rail.scrollLeft = positions.get(name) ?? 0;
      if (key === name) originalRail = rail;
    }
    if (id) {
      const matches = [...content.querySelectorAll('.card')].filter((card) => card.dataset.titleId === id);
      opener = matches.find((card) => originalRail?.contains(card)) ?? matches[0];
    }
  }
  (opener ?? search).focus({ preventScroll: true });
  opener = null;
  resetRotation();
});

if (telegram) {
  const themeChanged = () => applyTelegramTheme(telegram.themeParams, telegram.colorScheme);
  const viewportChanged = () => setTelegramStableHeight(telegram.viewportStableHeight);
  const safeAreaChanged = () => setTelegramInsets('safe-area', telegram.safeAreaInset);
  const contentSafeAreaChanged = () => setTelegramInsets('content-safe-area', telegram.contentSafeAreaInset);
  useTelegram('onEvent', 'themeChanged', themeChanged);
  useTelegram('onEvent', 'viewportChanged', viewportChanged);
  useTelegram('onEvent', 'safeAreaChanged', safeAreaChanged);
  useTelegram('onEvent', 'contentSafeAreaChanged', contentSafeAreaChanged);
  themeChanged();
  viewportChanged();
  safeAreaChanged();
  contentSafeAreaChanged();
  useTelegram('ready');
  useTelegram('expand');
  try { telegram.BackButton?.onClick?.(closeDetail); } catch { /* Optional host feature. */ }
} else {
  const receiveEvent = (eventType, data) => {
    if (eventType === 'back_button_pressed') closeDetail();
    if (eventType === 'theme_changed') applyTelegramTheme(data?.theme_params);
    if (eventType === 'viewport_changed' && data?.is_state_stable) setTelegramStableHeight(data.height);
    if (eventType === 'safe_area_changed') setTelegramInsets('safe-area', data);
    if (eventType === 'content_safe_area_changed') setTelegramInsets('content-safe-area', data);
  };
  if (typeof window.TelegramWebviewProxy?.postEvent === 'function' || typeof window.external?.notify === 'function') {
    const host = window.Telegram ??= {};
    host.WebView ??= { receiveEvent };
    window.TelegramGameProxy ??= { receiveEvent };
    window.TelegramGameProxy_receiveEvent ??= receiveEvent;
  }
  window.addEventListener('message', (event) => {
    if (!telegramFrame || event.source !== window.parent || event.origin !== telegramParent) return;
    try {
      const message = JSON.parse(event.data);
      receiveEvent(message?.eventType, message?.eventData);
    } catch { /* Ignore other messages. */ }
  });
  if (telegramFrame) postTelegram('iframe_ready', { reload_supported: false });
  if (postTelegram('web_app_ready')) {
    try { applyTelegramTheme(JSON.parse(launch.get('tgWebAppThemeParams'))); } catch { /* Host can send its theme later. */ }
    postTelegram('web_app_expand');
    postTelegram('web_app_request_theme');
    postTelegram('web_app_request_viewport');
    if (bridgeVersionAtLeast(8, 0)) {
      postTelegram('web_app_request_safe_area');
      postTelegram('web_app_request_content_safe_area');
    }
  }
}

let searchTimer = null;
search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(updateView, 150); });
types.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-type]');
  if (!tab) return;
  if (selectedType !== tab.dataset.type) telegramHaptic('selectionChanged');
  selectedType = tab.dataset.type;
  if (!selectedType) selectedGenre = '';
  updateView();
});
myaFilter.addEventListener('click', () => {
  myaOnly = !myaOnly;
  telegramHaptic('selectionChanged');
  updateView();
});
for (const event of ['mouseenter', 'mouseleave', 'focusin']) hero.addEventListener(event, resetRotation);
hero.addEventListener('focusout', () => queueMicrotask(resetRotation));
document.addEventListener('visibilitychange', resetRotation);
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    heroOnscreen = entry.isIntersecting;
    resetRotation();
  }).observe(hero);
}
reducedMotion.addEventListener('change', ({ matches }) => {
  paused = matches;
  const toggle = hero.querySelector('.playback');
  if (toggle) updatePlaybackButton(toggle);
  resetRotation();
});

function validTitle(t) {
  return t && typeof t.id === 'string' && typeof t.title === 'string'
    && ['movie','series','live','platform'].includes(t.type)
    && Array.isArray(t.genres) && Array.isArray(t.poster) && t.poster.length >= 2
    && (t.rating == null || Number.isFinite(t.rating));
}
async function loadCatalog() {
  const retry = get('retry');
  retry.disabled = true;
  retry.textContent = 'Retrying…';
  main.setAttribute('aria-busy', 'true');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const remote = new URLSearchParams(location.search).get('catalog');
    const source = remote && /^https:\/\//.test(remote) ? remote : './catalog.json';
    const response = await fetch(source, { signal: controller.signal });
    if (!response.ok) throw new Error('Catalog unavailable');
    const data = await response.json();
    if (!Array.isArray(data) || !data.length) throw new Error('Invalid catalog');
    const cleanData = data.filter(validTitle);
    if (!cleanData.length) throw new Error('Invalid catalog');
    titles = [...cleanData, ...titles.filter((t) => t.id.startsWith('jellyfin-'))];
    picks = cleanData.filter((title) => title.featured && title.posterUrl); if (!picks.length) picks = cleanData.filter((title) => title.posterUrl && title.rating >= 8.5).slice(0, 5);
    if (!picks.length) picks = data.slice(0, 3);
    const names = [...new Set(cleanData.flatMap((title) => title.genres ?? []))].sort();
    genreData = names.map((genre) => ({ genre, count: cleanData.filter((title) => title.genres?.includes(genre)).length }));
    usingDemo = false;
  } catch {
    controller.abort();
    titles = []; picks = []; genreData = [];
    usingDemo = true;
  } finally {
    clearTimeout(timeout);
    retry.disabled = false;
    retry.textContent = 'Retry';
  }

  ready = true;
  filters.hidden = false;
  if (!titles.some(hasMyaCC)) myaOnly = false;
  renderFilters();
  renderHero();
  updateView();
  main.setAttribute('aria-busy', 'false');
}

get('retry').addEventListener('click', async () => {
  await loadCatalog();
  if (!usingDemo && selectedType !== 'live') search.focus({ preventScroll: true });
});
loadCatalog();

// --- My Library: direct play from the user's own Jellyfin server ---
const jfKey = 'mini-midflix.jellyfin.v1';
function jfStatus(text) { get('jf-status').textContent = text; }
async function jfLoad(server, token) {
  const res = await fetch(`${server}/Items?Recursive=true&IncludeItemTypes=Movie,Episode&Fields=Overview,Genres,ProductionYear,RunTimeTicks,SeriesName,ParentIndexNumber,IndexNumber&SortBy=SortName`,
    { headers: { 'X-Emby-Token': token } });
  if (!res.ok) throw new Error(`Jellyfin returned ${res.status}`);
  const items = (await res.json()).Items || [];
  const posters = [['#152e35','#d69e63'],['#3a2e22','#e0b36a'],['#25323e','#a55c50'],['#2e4423','#e8c96a']];
  const mine = [];
  const seriesMap = new Map();
  items.forEach((item, i) => {
    const streamUrl = `${server}/Videos/${item.Id}/stream?static=true&api_key=${encodeURIComponent(token)}`;
    if (item.Type === 'Movie') {
      mine.push({ id: `jellyfin-${item.Id}`, title: item.Name, type: 'movie', year: item.ProductionYear ?? null,
        rating: item.CommunityRating ?? null, duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600000000) : null,
        genres: ['My Library', ...(item.Genres || [])], synopsis: item.Overview || 'From your Jellyfin library.',
        poster: posters[i % posters.length], streamUrl, embedUrl: null, watchUrl: null, downloadUrl: null,
        featured: false, source: 'My Library · direct play' });
    } else if (item.Type === 'Episode' && item.SeriesName) {
      if (!seriesMap.has(item.SeriesName)) {
        const entry = { id: `jellyfin-series-${item.SeriesId || item.SeriesName}`, title: item.SeriesName, type: 'series',
          year: item.ProductionYear ?? null, rating: null, duration: null, genres: ['My Library'],
          synopsis: 'From your Jellyfin library.', poster: posters[i % posters.length], streamUrl: null,
          embedUrl: null, watchUrl: null, downloadUrl: null, featured: false, source: 'My Library · direct play', episodes: [] };
        seriesMap.set(item.SeriesName, entry); mine.push(entry);
      }
      seriesMap.get(item.SeriesName).episodes.push({ id: `jellyfin-${item.Id}`, season: item.ParentIndexNumber ?? 1,
        episode: item.IndexNumber ?? 1, title: item.Name, duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600000000) : null, streamUrl });
    }
  });
  titles = [...titles.filter((t) => !t.id.startsWith('jellyfin-')), ...mine];
  jfStatus(mine.length ? `${mine.length} titles loaded — tap one to play directly here.` : 'Connected, but no movies or episodes found in your library yet.');
  updateView();
}
get('jf-connect').addEventListener('click', async () => {
  const server = get('jf-server').value.trim().replace(/\/$/, '');
  const username = get('jf-user').value.trim();
  const password = get('jf-pass').value;
  if (!/^https:\/\//.test(server)) { jfStatus('Server URL must start with https:// (use Tailscale Serve on the Dell).'); return; }
  jfStatus('Connecting…');
  try {
    const res = await fetch(`${server}/Users/AuthenticateByName`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Emby-Authorization': 'MediaBrowser Client="Mini Midflix", Device="Web", DeviceId="mini-midflix-web", Version="1"' },
      body: JSON.stringify({ Username: username, Pw: password }) });
    get('jf-pass').value = '';
    if (!res.ok) throw new Error(`Sign-in failed (${res.status}). Check username and password.`);
    const auth = await res.json();
    localStorage.setItem(jfKey, JSON.stringify({ server, token: auth.AccessToken }));
    await jfLoad(server, auth.AccessToken);
  } catch (error) { get('jf-pass').value = ''; jfStatus(`Could not connect: ${error.message}`); }
});
get('jf-disconnect').addEventListener('click', () => {
  localStorage.removeItem(jfKey);
  titles = titles.filter((t) => !t.id.startsWith('jellyfin-'));
  jfStatus('Disconnected. Token removed from this device.');
  updateView();
});
try {
  const saved = JSON.parse(localStorage.getItem(jfKey));
  if (saved?.server && saved?.token) { get('jf-server').value = saved.server; jfLoad(saved.server, saved.token).catch(() => jfStatus('Saved Jellyfin session could not load — connect again.')); }
} catch { /* no saved session */ }
