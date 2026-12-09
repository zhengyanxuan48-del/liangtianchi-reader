// API 通信层 + 零后端纯静态模式无缝适配 + 本地阅读状态/偏好持久化

export const IS_STATIC_MODE = Boolean(window.__STATIC_MODE__);

const KEYS = {
  SETTINGS: 'xc_reader_settings_v1',
  SHELF: 'xc_reader_shelf_v1',
  PROGRESS: 'xc_reader_progress_v1',
  CHAPTER_POS: 'xc_reader_ch_pos_v1',
  LAST_READ: 'xc_reader_last_read_v1',
  BOOKMARKS: 'xc_reader_bookmarks_v1',
  TOKEN: 'xc_author_token_v1',
  NICKNAME: 'xc_reader_nick_v1',
  STATIC_EXTRAS: 'xc_static_extras_v1',
};

export const DEFAULT_READER_SETTINGS = {
  theme: 'parchment',     // parchment | eyecare | warm | ivory | night
  fontFamily: 'serif',    // serif | sans | kaiti | system
  fontSize: 19,           // 15 - 30
  lineHeight: 1.92,       // 1.6 - 2.4
  paraSpacing: 18,        // 10 - 28
  indent: true,           // 首行缩进两字
  pageMode: 'scroll',     // scroll | flip
  showComments: true,     // 显示“本章说”段评气泡
  autoResume: true,       // 下次打开网页自动回到上次阅读章节与位置
  colWidth: 800,          // 680 | 800 | 960
  brightness: 100,        // 50 - 100
};

export const COVER_STYLES = [
  { id: 'sky-bronze', label: '云海晴空' },
  { id: 'crimson-ink', label: '朱砂古卷' },
  { id: 'celadon-jade', label: '青瓷剑影' },
  { id: 'starlight-navy', label: '星穹深蓝' },
  { id: 'warm-amber', label: '琥珀金辉' },
  { id: 'obsidian-gold', label: '玄墨烫金' },
];

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatWordCount(n = 0) {
  const num = Number(n) || 0;
  if (num >= 10000) return `${(num / 10000).toFixed(2)}万字`;
  return `${num.toLocaleString()}字`;
}

export function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function showToast(msg, duration = 2200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

export function renderCoverHtml(book, extraClass = '') {
  const styleClass = `cover-${book.coverStyle || 'sky-bronze'}`;
  const hasImg = Boolean(book.coverImage);
  const bgStyle = hasImg ? `style="background-image:url('${escapeHtml(book.coverImage)}')"` : '';
  return `
    <div class="book-cover ${styleClass} ${hasImg ? 'has-img' : ''} ${extraClass}" ${bgStyle}>
      ${
        hasImg
          ? ''
          : `
            <span class="cover-badge">${escapeHtml(book.category || '原创')}</span>
            <div class="cover-title">${escapeHtml(book.title || '未命名')}</div>
            <div class="cover-author">${escapeHtml(book.author || '连载作品')}</div>
          `
      }
    </div>
  `;
}

// Local storage helpers
export function getReaderSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYS.SETTINGS) || '{}');
    return { ...DEFAULT_READER_SETTINGS, ...saved };
  } catch {
    return { ...DEFAULT_READER_SETTINGS };
  }
}

export function saveReaderSettings(next) {
  const merged = { ...getReaderSettings(), ...next };
  localStorage.setItem(KEYS.SETTINGS, JSON.stringify(merged));
  return merged;
}

export function getShelf() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEYS.SHELF) || 'null');
    if (Array.isArray(arr)) return arr;
    const defaults = ['book-liangtianchi'];
    localStorage.setItem(KEYS.SHELF, JSON.stringify(defaults));
    return defaults;
  } catch {
    return ['book-liangtianchi'];
  }
}

export function toggleShelf(bookId) {
  const shelf = getShelf();
  const exists = shelf.includes(bookId);
  const next = exists ? shelf.filter((id) => id !== bookId) : [bookId, ...shelf];
  localStorage.setItem(KEYS.SHELF, JSON.stringify(next));
  return !exists;
}

export function isInShelf(bookId) {
  return getShelf().includes(bookId);
}

function writeBackupCookie(name, value) {
  try {
    const encoded = encodeURIComponent(JSON.stringify(value));
    if (encoded.length < 3600) {
      document.cookie = `${name}=${encoded}; max-age=31536000; path=/; SameSite=Lax`;
    }
  } catch {}
}

function readBackupCookie(name) {
  try {
    const prefix = `${name}=`;
    const part = document.cookie.split('; ').find((c) => c.startsWith(prefix));
    if (!part) return null;
    return JSON.parse(decodeURIComponent(part.slice(prefix.length)));
  } catch {
    return null;
  }
}

export function getAllProgress() {
  try {
    const raw = localStorage.getItem(KEYS.PROGRESS);
    if (raw) return JSON.parse(raw);
  } catch {}
  const last = readBackupCookie(KEYS.LAST_READ);
  return last?.bookId ? { [last.bookId]: last } : {};
}

export function getBookProgress(bookId) {
  return getAllProgress()[bookId] || null;
}

export function getLastReadRecord() {
  try {
    const raw = localStorage.getItem(KEYS.LAST_READ);
    if (raw) return JSON.parse(raw);
  } catch {}
  return readBackupCookie(KEYS.LAST_READ);
}

export function getChapterPosition(chapterId) {
  try {
    const map = JSON.parse(localStorage.getItem(KEYS.CHAPTER_POS) || '{}');
    return map[chapterId] || null;
  } catch {
    return null;
  }
}

export function saveChapterPosition(chapterId, pos) {
  try {
    const map = JSON.parse(localStorage.getItem(KEYS.CHAPTER_POS) || '{}');
    map[chapterId] = {
      ...(map[chapterId] || {}),
      ...pos,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(KEYS.CHAPTER_POS, JSON.stringify(map));
  } catch {}
}

export function saveBookProgress(bookId, data, { force = false } = {}) {
  const all = getAllProgress();
  const prev = all[bookId] || null;
  // 防误回退重置：如果已有更靠后章节的进度，除非主动阅读推进或显式 force，否则不因误进靠前章节而覆盖
  if (!force && prev && prev.chapterId !== data.chapterId && Number(prev.order || 0) > Number(data.order || 0)) {
    return prev;
  }
  const merged = {
    ...(prev || {}),
    ...data,
    bookId,
    updatedAt: new Date().toISOString(),
  };
  all[bookId] = merged;
  try {
    localStorage.setItem(KEYS.PROGRESS, JSON.stringify(all));
    localStorage.setItem(KEYS.LAST_READ, JSON.stringify(merged));
  } catch {}
  writeBackupCookie(KEYS.LAST_READ, {
    bookId: merged.bookId,
    chapterId: merged.chapterId,
    chapterTitle: merged.chapterTitle,
    order: merged.order,
    paraIndex: merged.paraIndex ?? 0,
    pageIndex: merged.pageIndex ?? 0,
    scrollRatio: merged.scrollRatio ?? 0,
    updatedAt: merged.updatedAt,
  });
  return merged;
}

export function getBookmarks(bookId) {
  try {
    const all = JSON.parse(localStorage.getItem(KEYS.BOOKMARKS) || '[]');
    return bookId ? all.filter((b) => b.bookId === bookId) : all;
  } catch {
    return [];
  }
}

export function addBookmark(bm) {
  const all = getBookmarks();
  const item = {
    id: `bm-${Date.now()}`,
    ...bm,
    createdAt: new Date().toISOString(),
  };
  const filtered = all.filter((x) => !(x.bookId === bm.bookId && x.chapterId === bm.chapterId));
  filtered.unshift(item);
  localStorage.setItem(KEYS.BOOKMARKS, JSON.stringify(filtered.slice(0, 100)));
  return item;
}

export function removeBookmark(id) {
  const all = getBookmarks().filter((x) => x.id !== id);
  localStorage.setItem(KEYS.BOOKMARKS, JSON.stringify(all));
}

export function getNickname() {
  return localStorage.getItem(KEYS.NICKNAME) || '云海书友';
}

export function setNickname(name) {
  localStorage.setItem(KEYS.NICKNAME, (name || '云海书友').trim().slice(0, 20));
}

export function getAuthorToken() {
  return localStorage.getItem(KEYS.TOKEN) || '';
}

export function setAuthorToken(token) {
  if (token) localStorage.setItem(KEYS.TOKEN, token);
  else localStorage.removeItem(KEYS.TOKEN);
}

// ============================================================================
// Pure Static Mode Engine (零后端运行：从 ./static-data.json 加载全站数据，互动存本地)
// ============================================================================
let staticDataPromise = null;

function getStaticExtras() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.STATIC_EXTRAS) || '{"votes":{},"likes":{},"comments":[],"reviews":[]}');
  } catch {
    return { votes: {}, likes: {}, comments: [], reviews: [] };
  }
}

function saveStaticExtras(extras) {
  localStorage.setItem(KEYS.STATIC_EXTRAS, JSON.stringify(extras));
}

async function loadStaticStore(forceRefresh = false) {
  if (!staticDataPromise || forceRefresh) {
    staticDataPromise = fetch(`./static-data.json?t=${Date.now()}`, { cache: 'no-store' }).then((res) => {
      if (!res.ok) throw new Error('静态书库数据加载失败');
      return res.json();
    });
  }
  return staticDataPromise;
}

// 供手机浏览器切回前台时自动检测作者是否发布了新章节
export async function checkForLiveUpdates() {
  try {
    if (IS_STATIC_MODE) {
      const prev = staticDataPromise ? await staticDataPromise : null;
      const fresh = await fetch(`./static-data.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json());
      if (prev && fresh.exportedAt && prev.exportedAt && fresh.exportedAt !== prev.exportedAt) {
        staticDataPromise = Promise.resolve(fresh);
        return { updated: true, chapterCount: (fresh.chapters || []).length };
      }
      return { updated: false };
    } else {
      const info = await fetch(`/api/info?t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json());
      return { updated: false, chapterCount: info.chapterCount };
    }
  } catch {
    return { updated: false };
  }
}

async function handleStaticApi(rawPath, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const urlObj = new URL(rawPath, 'http://static.local');
  const pathname = urlObj.pathname;
  const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : options.body || {};

  const data = await loadStaticStore();
  const extras = getStaticExtras();

  const getBookVotes = (book) => (book.votes || 0) + (extras.votes[book.id] || 0);
  const getBookChapters = (bookId) =>
    (data.chapters || [])
      .filter((c) => c.bookId === bookId && c.status !== 'draft')
      .sort((a, b) => a.order - b.order);

  if (method === 'GET' && pathname === '/api/info') {
    return {
      siteName: data.settings?.siteName || '星尺阅文',
      siteSubtitle: data.settings?.siteSubtitle || '原创连载 · 沉浸阅读空间',
      localUrl: location.origin + location.pathname,
      lanUrls: [],
      isAuthor: false,
      staticMode: true,
      exportedAt: data.exportedAt || null,
      bookCount: (data.books || []).length,
      chapterCount: (data.chapters || []).length,
    };
  }

  if (method === 'GET' && pathname === '/api/books') {
    const books = (data.books || []).map((book) => {
      const chs = getBookChapters(book.id);
      const latest = chs[chs.length - 1] || null;
      return {
        ...book,
        votes: getBookVotes(book),
        chapterCount: chs.length,
        draftCount: 0,
        latestChapter: latest
          ? { id: latest.id, title: latest.title, order: latest.order, updatedAt: latest.updatedAt }
          : null,
      };
    });
    return { books };
  }

  const bookMatch = pathname.match(/^\/api\/books\/([^/]+)$/);
  if (bookMatch && method === 'GET') {
    const bookId = decodeURIComponent(bookMatch[1]);
    const book = (data.books || []).find((b) => b.id === bookId);
    if (!book) throw new Error('未找到该作品');
    const chapters = getBookChapters(bookId).map((c) => ({
      id: c.id,
      bookId: c.bookId,
      volume: c.volume,
      order: c.order,
      title: c.title,
      wordCount: c.wordCount,
      status: c.status,
      updatedAt: c.updatedAt,
    }));
    const reviews = [...(extras.reviews || []), ...(data.chapterReviews || [])]
      .filter((r) => r.bookId === bookId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return { book: { ...book, votes: getBookVotes(book) }, chapters, reviews };
  }

  const voteMatch = pathname.match(/^\/api\/books\/([^/]+)\/vote$/);
  if (voteMatch && method === 'POST') {
    const bookId = decodeURIComponent(voteMatch[1]);
    const book = (data.books || []).find((b) => b.id === bookId);
    if (!book) throw new Error('未找到该作品');
    extras.votes[bookId] = (extras.votes[bookId] || 0) + 1;
    saveStaticExtras(extras);
    return { votes: getBookVotes(book) };
  }

  const chMatch = pathname.match(/^\/api\/chapters\/([^/]+)$/);
  if (chMatch && method === 'GET') {
    const chapterId = decodeURIComponent(chMatch[1]);
    const chapter = (data.chapters || []).find((c) => c.id === chapterId);
    if (!chapter) throw new Error('未找到该章节');
    const book = (data.books || []).find((b) => b.id === chapter.bookId);
    const allChs = getBookChapters(chapter.bookId);
    const idx = allChs.findIndex((c) => c.id === chapterId);
    const prevChapter = idx > 0 ? { id: allChs[idx - 1].id, title: allChs[idx - 1].title } : null;
    const nextChapter = idx >= 0 && idx < allChs.length - 1 ? { id: allChs[idx + 1].id, title: allChs[idx + 1].title } : null;

    const comments = [...(extras.comments || []), ...(data.paragraphComments || [])]
      .filter((pc) => pc.chapterId === chapterId)
      .map((pc) => ({ ...pc, likes: (pc.likes || 0) + (extras.likes[pc.id] || 0) }))
      .sort((a, b) => (b.likes || 0) - (a.likes || 0) || new Date(b.createdAt) - new Date(a.createdAt));

    const reviews = [...(extras.reviews || []), ...(data.chapterReviews || [])]
      .filter((r) => r.chapterId === chapterId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return {
      chapter,
      book: book ? { id: book.id, title: book.title, author: book.author, votes: getBookVotes(book) } : null,
      prevChapter,
      nextChapter,
      totalChapters: allChs.length,
      chapterIndex: idx + 1,
      paragraphComments: comments,
      reviews,
    };
  }

  if (method === 'POST' && pathname === '/api/paragraph-comments') {
    const comment = {
      id: `pc-local-${Date.now()}`,
      chapterId: String(body.chapterId || ''),
      paragraphIndex: Number(body.paragraphIndex),
      author: String(body.author || '书友').trim().slice(0, 20) || '书友',
      content: String(body.content || '').trim().slice(0, 300),
      likes: 0,
      createdAt: new Date().toISOString(),
    };
    extras.comments.unshift(comment);
    saveStaticExtras(extras);
    return { comment };
  }

  const pcLikeMatch = pathname.match(/^\/api\/paragraph-comments\/([^/]+)\/like$/);
  if (pcLikeMatch && method === 'POST') {
    const id = decodeURIComponent(pcLikeMatch[1]);
    extras.likes[id] = (extras.likes[id] || 0) + 1;
    saveStaticExtras(extras);
    const base = [...(extras.comments || []), ...(data.paragraphComments || [])].find((x) => x.id === id);
    return { likes: (base?.likes || 0) + extras.likes[id] };
  }

  if (method === 'POST' && pathname === '/api/reviews') {
    const review = {
      id: `cr-local-${Date.now()}`,
      bookId: String(body.bookId || ''),
      chapterId: body.chapterId ? String(body.chapterId) : null,
      author: String(body.author || '书友').trim().slice(0, 20) || '书友',
      content: String(body.content || '').trim().slice(0, 500),
      likes: 0,
      createdAt: new Date().toISOString(),
    };
    extras.reviews.unshift(review);
    saveStaticExtras(extras);
    return { review };
  }

  throw new Error('纯静态分享版不支持此管理操作');
}

// Unified Fetch wrapper
export async function apiFetch(path, options = {}) {
  if (IS_STATIC_MODE) {
    return handleStaticApi(path, options);
  }

  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getAuthorToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, {
    ...options,
    headers,
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') {
      setAuthorToken('');
    }
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

export async function openShareModal(title, hashPath = '') {
  const modalRoot = document.getElementById('modal-root');
  const baseHref = `${location.origin}${location.pathname}`;
  const hashPart = hashPath ? `#${hashPath}` : location.hash || '#/';
  const currentUrl = `${baseHref}${hashPart}`;

  if (IS_STATIC_MODE) {
    modalRoot.innerHTML = `
      <div class="modal-overlay" id="share-overlay">
        <div class="modal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="margin:0;font-size:18px;">分享阅读 · ${escapeHtml(title)}</h3>
            <button class="btn btn-ghost btn-sm" id="close-share">✕</button>
          </div>
          <p style="font-size:13.5px;color:var(--text-secondary);margin:0 0 12px;">
            复制下方链接发给微信、QQ 或异地朋友，手机与电脑浏览器打开即可直接沉浸阅读。
          </p>
          <div class="form-field">
            <label>阅读直达链接</label>
            <div style="display:flex;gap:8px;">
              <input type="text" readonly value="${escapeHtml(currentUrl)}" style="flex:1;font-family:monospace;font-size:13px;" />
              <button class="btn btn-primary btn-sm" data-copy="${escapeHtml(currentUrl)}">复制链接</button>
            </div>
          </div>
        </div>
      </div>
    `;
  } else {
    let info = { localUrl: location.origin, publicUrl: '', lanUrls: [] };
    try {
      info = await apiFetch('/api/info');
    } catch {}
    const lanLinks = (info.lanUrls || []).map((u) => `${u}/${hashPart}`);
    const publicLink = info.publicUrl ? `${info.publicUrl}${hashPart}` : '';

    modalRoot.innerHTML = `
      <div class="modal-overlay" id="share-overlay">
        <div class="modal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="margin:0;font-size:18px;">分享阅读 · ${escapeHtml(title)}</h3>
            <button class="btn btn-ghost btn-sm" id="close-share">✕</button>
          </div>
          <p style="font-size:13.5px;color:var(--text-secondary);margin:0 0 12px;">
            异地朋友直接发下方的<strong>永久公网链接</strong>即可在手机上阅读；你在「作家专区」点「一键实时推送到线上」即可同步最新章节。
          </p>
          ${
            publicLink
              ? `
              <div class="form-field">
                <label>异地朋友永久公网阅读链接（推荐直接发这个！）</label>
                <div style="display:flex;gap:8px;">
                  <input type="text" readonly value="${escapeHtml(publicLink)}" style="flex:1;font-family:monospace;font-size:13px;" />
                  <button class="btn btn-primary btn-sm" data-copy="${escapeHtml(publicLink)}">复制</button>
                </div>
              </div>
            `
              : ''
          }
          <div class="form-field">
            <label>当前本机链接</label>
            <div style="display:flex;gap:8px;">
              <input type="text" readonly value="${escapeHtml(currentUrl)}" style="flex:1;font-family:monospace;font-size:13px;" />
              <button class="btn btn-secondary btn-sm" data-copy="${escapeHtml(currentUrl)}">复制</button>
            </div>
          </div>
          ${
            lanLinks.length
              ? `
              <div class="form-field">
                <label>同 Wi-Fi 手机 / 朋友直连地址</label>
                ${lanLinks
                  .map(
                    (u) => `
                    <div style="display:flex;gap:8px;margin-bottom:6px;">
                      <input type="text" readonly value="${escapeHtml(u)}" style="flex:1;font-family:monospace;font-size:13px;" />
                      <button class="btn btn-secondary btn-sm" data-copy="${escapeHtml(u)}">复制</button>
                    </div>
                  `
                  )
                  .join('')}
              </div>
            `
              : ''
          }
        </div>
      </div>
    `;
  }

  const close = () => {
    modalRoot.innerHTML = '';
  };
  document.getElementById('close-share').onclick = close;
  document.getElementById('share-overlay').onclick = (e) => {
    if (e.target.id === 'share-overlay') close();
  };
  modalRoot.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        showToast('链接已复制到剪贴板');
      } catch {
        showToast('请手动选中上方链接复制');
      }
    };
  });
}
