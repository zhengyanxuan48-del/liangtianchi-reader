// 主应用路由与页面调度：书城首页 / 我的书架 / 作品详情页 / 沉浸阅读器 / 作家专区
import {
  IS_STATIC_MODE,
  apiFetch,
  checkForLiveUpdates,
  escapeHtml,
  formatWordCount,
  formatTime,
  renderCoverHtml,
  getReaderSettings,
  getShelf,
  isInShelf,
  toggleShelf,
  getBookProgress,
  getLastReadRecord,
  getNickname,
  setNickname,
  showToast,
  openShareModal,
} from './api.js';
import { mountReader } from './reader.js';

const appRoot = document.getElementById('app');
let siteInfo = { siteName: '星尺阅文', siteSubtitle: '原创连载 · 沉浸阅读空间' };
let activeCleanup = null;

if ('serviceWorker' in navigator && !IS_STATIC_MODE) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

export function navigate(path, { replace = false } = {}) {
  const clean = path.startsWith('/') ? path : `/${path}`;
  if (location.hash === `#${clean}`) {
    renderRoute();
  } else if (replace) {
    location.replace(`#${clean}`);
  } else {
    location.hash = `#${clean}`;
  }
}

async function refreshSiteMeta() {
  try {
    siteInfo = await apiFetch('/api/info');
  } catch {}
}

function renderTopHeader(activeTab) {
  return `
    <header class="site-header">
      <div class="header-inner">
        <div class="brand" id="nav-brand">
          <div class="brand-mark">尺</div>
          <div>
            <span class="brand-title">${escapeHtml(siteInfo.siteName || '星尺阅文')}</span>
            <span class="brand-sub">${escapeHtml(siteInfo.siteSubtitle || '原创连载阅读空间')}</span>
          </div>
        </div>
        <nav class="nav-tabs">
          <button class="nav-tab ${activeTab === 'home' ? 'active' : ''}" data-nav="/">书城精选</button>
          <button class="nav-tab ${activeTab === 'shelf' ? 'active' : ''}" data-nav="/shelf">我的书架</button>
          ${IS_STATIC_MODE ? '' : `<button class="nav-tab ${activeTab === 'studio' ? 'active' : ''}" data-nav="/studio">作家专区</button>`}
        </nav>
        <div class="header-actions">
          <button class="btn btn-secondary btn-sm" id="nav-share-btn">分享阅读</button>
        </div>
      </div>
    </header>
  `;
}

function bindHeaderEvents(root) {
  root.querySelector('#nav-brand')?.addEventListener('click', () => navigate('/'));
  root.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.onclick = () => navigate(btn.dataset.nav);
  });
  root.querySelector('#nav-share-btn')?.addEventListener('click', () => openShareModal(siteInfo.siteName || '星尺阅文'));
}

async function renderHome() {
  document.title = `${siteInfo.siteName || '星尺阅文'} · 原创连载阅读空间`;
  const { books = [] } = await apiFetch('/api/books');
  const featured = books.find((b) => b.featured) || books[0] || null;
  let searchTerm = '';

  appRoot.innerHTML = `
    ${renderTopHeader('home')}
    <main class="page-container" id="home-main"></main>
  `;
  bindHeaderEvents(appRoot);

  function renderBody() {
    const main = appRoot.querySelector('#home-main');
    const filtered = books.filter((b) => {
      if (!searchTerm) return true;
      const q = searchTerm.toLowerCase();
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        (b.synopsis || '').toLowerCase().includes(q) ||
        (b.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });

    const featuredProg = featured ? getBookProgress(featured.id) : null;
    const lastRead = getLastReadRecord();
    const lastBook = lastRead ? books.find((b) => b.id === lastRead.bookId) : null;

    main.innerHTML = `
      ${
        lastBook && lastRead?.chapterId && !searchTerm
          ? `
          <div class="resume-banner">
            <div class="resume-info">
              <span style="color:var(--text-muted);">上次读至</span>
              <strong>《${escapeHtml(lastBook.title)}》</strong>
              <span style="color:var(--primary);">${escapeHtml(lastRead.chapterTitle || '')}</span>
            </div>
            <button class="btn btn-primary btn-sm" id="quick-resume-btn" style="flex-shrink:0;">继续阅读</button>
          </div>
        `
          : ''
      }
      ${
        featured && !searchTerm
          ? `
          <section class="hero-card">
            <div class="hero-top">
              <div style="cursor:pointer;flex-shrink:0;" data-open-book="${escapeHtml(featured.id)}">
                ${renderCoverHtml(featured, 'hero-cover')}
              </div>
              <div class="hero-info">
                <div class="hero-eyebrow">重磅连载 · 本站力荐</div>
                <h1 class="hero-title" style="cursor:pointer;" data-open-book="${escapeHtml(featured.id)}">${escapeHtml(featured.title)}</h1>
                <div class="hero-meta">
                  <span><strong>${escapeHtml(featured.author)}</strong></span>
                  <span class="pill pill-red">${escapeHtml(featured.status)}</span>
                  <span class="pill pill-gold">${escapeHtml(featured.category)}</span>
                </div>
                <div class="hero-meta" style="margin-bottom:0;">
                  <span>${formatWordCount(featured.wordCount)}</span>
                  <span>★ ${featured.votes || 0} 推荐票</span>
                </div>
              </div>
            </div>
            <p class="hero-synopsis">${escapeHtml(featured.synopsis)}</p>
            <div class="hero-actions">
              <button class="btn btn-primary" id="hero-read-btn">
                ${featuredProg ? `继续阅读 · ${escapeHtml(featuredProg.chapterTitle || '')}` : '立即开始阅读'}
              </button>
              <button class="btn btn-secondary" data-open-book="${escapeHtml(featured.id)}">查看目录</button>
              <button class="btn btn-secondary" id="hero-shelf-btn">${isInShelf(featured.id) ? '✓ 已在书架' : '+ 加入书架'}</button>
            </div>
          </section>
        `
          : ''
      }

      <div class="section-bar">
        <h2 class="section-title">全部连载书库 (${filtered.length})</h2>
        <div class="search-box">
          <input id="book-search" value="${escapeHtml(searchTerm)}" placeholder="搜索书名、标签、简介..." />
        </div>
      </div>

      ${
        filtered.length
          ? `
          <div class="book-grid">
            ${filtered
              .map((b) => {
                const prog = getBookProgress(b.id);
                return `
                  <article class="book-card" data-open-book="${escapeHtml(b.id)}">
                    ${renderCoverHtml(b, 'card-cover')}
                    <div class="card-body">
                      <div class="card-title-row">
                        <h3 class="card-title">${escapeHtml(b.title)}</h3>
                        <span class="pill ${b.status === '连载中' ? 'pill-red' : 'pill-gray'}">${escapeHtml(b.status)}</span>
                      </div>
                      <div style="font-size:12px;color:var(--text-muted);display:flex;gap:8px;flex-wrap:wrap;">
                        <span>${escapeHtml(b.author)}</span>
                        <span>·</span>
                        <span>${escapeHtml(b.category)}</span>
                        <span>·</span>
                        <span>${formatWordCount(b.wordCount)}</span>
                      </div>
                      <p class="card-desc">${escapeHtml(b.synopsis)}</p>
                      <div class="card-footer">
                        <span>${
                          prog
                            ? `已读：${escapeHtml(prog.chapterTitle || '')}`
                            : b.latestChapter
                              ? `最新：${escapeHtml(b.latestChapter.title)}`
                              : '暂无章节'
                        }</span>
                        <span>★ ${b.votes || 0}</span>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
          : `<div class="empty-state">没有找到匹配的作品</div>`
      }
    `;

    main.querySelector('#quick-resume-btn')?.addEventListener('click', () => {
      if (lastBook && lastRead?.chapterId) {
        navigate(`/read/${lastBook.id}/${lastRead.chapterId}`);
      }
    });

    main.querySelector('#book-search')?.addEventListener('input', (e) => {
      searchTerm = e.target.value;
      renderBody();
      const input = main.querySelector('#book-search');
      input.focus();
      input.setSelectionRange(searchTerm.length, searchTerm.length);
    });

    main.querySelectorAll('[data-open-book]').forEach((el) => {
      el.onclick = () => navigate(`/book/${el.dataset.openBook}`);
    });

    main.querySelector('#hero-read-btn')?.addEventListener('click', async () => {
      if (!featured) return;
      if (featuredProg?.chapterId) {
        navigate(`/read/${featured.id}/${featuredProg.chapterId}`);
        return;
      }
      const detail = await apiFetch(`/api/books/${encodeURIComponent(featured.id)}`);
      if (detail.chapters?.[0]) navigate(`/read/${featured.id}/${detail.chapters[0].id}`);
      else showToast('该作品暂未发布章节');
    });

    main.querySelector('#hero-shelf-btn')?.addEventListener('click', (e) => {
      if (!featured) return;
      const added = toggleShelf(featured.id);
      e.currentTarget.textContent = added ? '✓ 已在书架' : '+ 加入书架';
      showToast(added ? '已加入书架' : '已移出书架');
    });
  }

  renderBody();
}

async function renderShelf() {
  document.title = `我的书架 - ${siteInfo.siteName || '星尺阅文'}`;
  const { books = [] } = await apiFetch('/api/books');
  const shelfIds = getShelf();
  const shelfBooks = shelfIds.map((id) => books.find((b) => b.id === id)).filter(Boolean);

  appRoot.innerHTML = `
    ${renderTopHeader('shelf')}
    <main class="page-container">
      <div class="section-bar" style="margin-top:0;">
        <h2 class="section-title">我的书架 (${shelfBooks.length})</h2>
        <button class="btn btn-secondary btn-sm" id="goto-discover">去书城发现更多</button>
      </div>
      ${
        shelfBooks.length
          ? `
          <div class="book-grid">
            ${shelfBooks
              .map((b) => {
                const prog = getBookProgress(b.id);
                const pct = prog?.scrollRatio ? Math.round(prog.scrollRatio * 100) : 0;
                return `
                  <article class="book-card" data-continue-book="${escapeHtml(b.id)}">
                    ${renderCoverHtml(b, 'card-cover')}
                    <div class="card-body">
                      <div class="card-title-row">
                        <h3 class="card-title">${escapeHtml(b.title)}</h3>
                        <button class="btn btn-ghost btn-sm" data-rm-shelf="${escapeHtml(b.id)}" style="padding:2px 8px;font-size:12px;">移出</button>
                      </div>
                      <div style="font-size:12.5px;color:var(--text-secondary);margin:4px 0;">
                        ${prog ? `上次读至：<strong>${escapeHtml(prog.chapterTitle)}</strong> (${pct}%)` : '尚未开始阅读'}
                      </div>
                      <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
                        最新更新：${escapeHtml(b.latestChapter?.title || '暂无章节')}
                      </div>
                      <div class="card-footer">
                        <span class="pill pill-red">点击直接续读</span>
                        <span>共 ${b.chapterCount} 章</span>
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
          : `
          <div class="panel-card empty-state">
            <h3>书架空空如也</h3>
            <p>去书城挑选喜欢的作品加入书架，支持自动记忆阅读进度。</p>
            <button class="btn btn-primary" id="empty-discover">浏览书城</button>
          </div>
        `
      }
    </main>
  `;
  bindHeaderEvents(appRoot);

  appRoot.querySelector('#goto-discover')?.addEventListener('click', () => navigate('/'));
  appRoot.querySelector('#empty-discover')?.addEventListener('click', () => navigate('/'));

  appRoot.querySelectorAll('[data-rm-shelf]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      toggleShelf(btn.dataset.rmShelf);
      showToast('已移出书架');
      renderShelf();
    };
  });

  appRoot.querySelectorAll('[data-continue-book]').forEach((card) => {
    card.onclick = async () => {
      const bookId = card.dataset.continueBook;
      const prog = getBookProgress(bookId);
      if (prog?.chapterId) {
        navigate(`/read/${bookId}/${prog.chapterId}`);
        return;
      }
      const detail = await apiFetch(`/api/books/${encodeURIComponent(bookId)}`);
      if (detail.chapters?.[0]) navigate(`/read/${bookId}/${detail.chapters[0].id}`);
      else navigate(`/book/${bookId}`);
    };
  });
}

async function renderBookDetail(bookId) {
  let data;
  try {
    data = await apiFetch(`/api/books/${encodeURIComponent(bookId)}`);
  } catch (err) {
    appRoot.innerHTML = `${renderTopHeader('')}<div class="page-container empty-state"><h3>${escapeHtml(err.message)}</h3><button class="btn btn-primary" id="go-home">返回书城</button></div>`;
    bindHeaderEvents(appRoot);
    appRoot.querySelector('#go-home').onclick = () => navigate('/');
    return;
  }

  const { book, chapters, reviews } = data;
  const prog = getBookProgress(book.id);
  const inShelf = isInShelf(book.id);
  let tocReverse = false;
  document.title = `《${book.title}》 - ${siteInfo.siteName || '星尺阅文'}`;

  appRoot.innerHTML = `
    ${renderTopHeader('')}
    <main class="page-container">
      <section class="detail-header-card">
        <div class="detail-top">
          <div style="flex-shrink:0;">${renderCoverHtml(book, 'detail-cover')}</div>
          <div class="detail-info">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <h1 style="margin:0;font-family:var(--font-serif);font-size:24px;line-height:1.25;">${escapeHtml(book.title)}</h1>
              <span class="pill pill-red">${escapeHtml(book.status)}</span>
              <span class="pill pill-gold">${escapeHtml(book.category)}</span>
            </div>
            <div style="font-size:13px;color:var(--text-secondary);margin-bottom:8px;line-height:1.5;">
              作者：<strong>${escapeHtml(book.author)}</strong><br/>
              <span style="font-size:12px;color:var(--text-muted);">更新于 ${formatTime(book.updatedAt)}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${(book.tags || []).map((t) => `<span class="pill pill-gray"># ${escapeHtml(t)}</span>`).join('')}
            </div>
          </div>
        </div>

        <div class="stat-strip">
          <div class="stat-item"><strong>${formatWordCount(book.wordCount)}</strong><span>总字数</span></div>
          <div class="stat-item"><strong>${chapters.length}</strong><span>已更章节</span></div>
          <div class="stat-item"><strong>${(book.views || 0).toLocaleString()}</strong><span>阅读人气</span></div>
          <div class="stat-item"><strong id="detail-votes">${book.votes || 0}</strong><span>推荐票</span></div>
        </div>

        <div class="hero-actions">
          <button class="btn btn-primary" id="detail-read-btn" ${!chapters.length ? 'disabled' : ''}>
            ${prog?.chapterId ? `继续阅读 · ${escapeHtml(prog.chapterTitle || '')}` : '免费开始阅读'}
          </button>
          <button class="btn btn-secondary" id="detail-shelf-btn">${inShelf ? '✓ 已在书架' : '+ 加入书架'}</button>
          <button class="btn btn-secondary" id="detail-vote-btn">★ 投推荐票</button>
          <button class="btn btn-secondary" id="detail-share-btn" style="grid-column:1 / -1;">分享此书给朋友</button>
        </div>
      </section>

      <section class="panel-card">
        <h2 class="section-title" style="margin-bottom:12px;">作品简介</h2>
        <div style="font-size:15px;line-height:1.85;color:var(--text-secondary);white-space:pre-line;">${escapeHtml(book.synopsis || '暂无简介')}</div>
      </section>

      <section class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h2 class="section-title">作品目录 (共 ${chapters.length} 章)</h2>
          <button class="btn btn-ghost btn-sm" id="detail-toc-sort">倒序排列</button>
        </div>
        <div id="detail-toc-container"></div>
      </section>

      <section class="panel-card">
        <h2 class="section-title" style="margin-bottom:14px;">书友圈书评 (${reviews.length})</h2>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">
          <div style="display:flex;gap:8px;align-items:center;">
            <input id="bk-rv-nick" value="${escapeHtml(getNickname())}" placeholder="你的昵称" style="flex:1;padding:9px 12px;border:1px solid var(--border);border-radius:8px;font-size:13.5px;" />
            <button class="btn btn-primary btn-sm" id="bk-rv-submit" style="min-height:38px;padding:0 16px;">发表书评</button>
          </div>
          <input id="bk-rv-input" placeholder="聊聊对本书的看法、角色评价或剧情推测..." style="width:100%;padding:10px 12px;border:1px solid var(--border);border-radius:8px;font-size:13.5px;" />
        </div>
        <div id="detail-reviews">
          ${
            reviews.length
              ? reviews
                  .map(
                    (r) => `
                  <div class="comment-item">
                    <div class="comment-head">
                      <span class="comment-author">${escapeHtml(r.author)}</span>
                      <span>${formatTime(r.createdAt)}</span>
                    </div>
                    <p class="comment-text">${escapeHtml(r.content)}</p>
                  </div>
                `
                  )
                  .join('')
              : `<div style="font-size:13.5px;color:var(--text-muted);">暂无书评，欢迎发表第一条书评。</div>`
          }
        </div>
      </section>
    </main>
  `;
  bindHeaderEvents(appRoot);

  function renderToc() {
    const holder = appRoot.querySelector('#detail-toc-container');
    if (!chapters.length) {
      holder.innerHTML = `<div class="empty-state" style="padding:24px;">作者正在码字中，暂无已发布章节。</div>`;
      return;
    }
    const list = tocReverse ? [...chapters].reverse() : chapters;
    // Group by volume preserving order
    const groups = [];
    for (const ch of list) {
      const vol = ch.volume || '正文卷';
      let g = groups[groups.length - 1];
      if (!g || g.vol !== vol) {
        g = { vol, items: [] };
        groups.push(g);
      }
      g.items.push(ch);
    }
    holder.innerHTML = groups
      .map(
        (g) => `
        <div class="volume-heading">
          <span>${escapeHtml(g.vol)}</span>
          <span style="font-size:12px;font-weight:400;color:var(--text-muted);">${g.items.length} 章</span>
        </div>
        <div class="toc-grid">
          ${g.items
            .map(
              (c) => `
              <div class="toc-link" data-open-ch="${escapeHtml(c.id)}" style="${prog?.chapterId === c.id ? 'color:var(--primary);font-weight:600;' : ''}">
                <span>${escapeHtml(c.title)}</span>
                <span class="wc">${formatWordCount(c.wordCount)}</span>
              </div>
            `
            )
            .join('')}
        </div>
      `
      )
      .join('');
    holder.querySelectorAll('[data-open-ch]').forEach((el) => {
      el.onclick = () => {
        sessionStorage.setItem('xc_start_chapter_top', el.dataset.openCh);
        navigate(`/read/${book.id}/${el.dataset.openCh}`);
      };
    });
  }

  renderToc();

  appRoot.querySelector('#detail-toc-sort').onclick = (e) => {
    tocReverse = !tocReverse;
    e.currentTarget.textContent = tocReverse ? '正序排列' : '倒序排列';
    renderToc();
  };

  appRoot.querySelector('#detail-read-btn').onclick = () => {
    const targetCh = prog?.chapterId && chapters.some((c) => c.id === prog.chapterId) ? prog.chapterId : chapters[0]?.id;
    if (targetCh) navigate(`/read/${book.id}/${targetCh}`);
  };

  appRoot.querySelector('#detail-shelf-btn').onclick = (e) => {
    const added = toggleShelf(book.id);
    e.currentTarget.textContent = added ? '✓ 已加入书架' : '+ 加入书架';
    showToast(added ? '已加入我的书架' : '已移出书架');
  };

  appRoot.querySelector('#detail-vote-btn').onclick = async () => {
    try {
      const res = await apiFetch(`/api/books/${encodeURIComponent(book.id)}/vote`, { method: 'POST' });
      appRoot.querySelector('#detail-votes').textContent = res.votes;
      showToast('推荐票投出成功！');
    } catch (err) {
      showToast(err.message);
    }
  };

  appRoot.querySelector('#detail-share-btn').onclick = () => openShareModal(`《${book.title}》`, `/book/${book.id}`);

  appRoot.querySelector('#bk-rv-submit').onclick = async () => {
    const nick = appRoot.querySelector('#bk-rv-nick').value.trim() || '书友';
    const content = appRoot.querySelector('#bk-rv-input').value.trim();
    if (!content) return showToast('请输入书评内容');
    setNickname(nick);
    try {
      await apiFetch('/api/reviews', { method: 'POST', body: { bookId: book.id, author: nick, content } });
      showToast('书评已发布');
      renderBookDetail(bookId);
    } catch (err) {
      showToast(err.message);
    }
  };
}

async function renderStudioPage() {
  if (IS_STATIC_MODE) {
    navigate('/');
    return;
  }
  const { mountStudio } = await import('./studio.js');
  document.title = `作家专区 - ${siteInfo.siteName || '星尺阅文'}`;
  appRoot.innerHTML = `
    ${renderTopHeader('studio')}
    <div id="studio-root"></div>
  `;
  bindHeaderEvents(appRoot);
  await mountStudio(appRoot.querySelector('#studio-root'), navigate, refreshSiteMeta);
}

async function renderRoute() {
  if (typeof activeCleanup === 'function') {
    activeCleanup();
    activeCleanup = null;
  }

  const hash = (location.hash || '#/').replace(/^#/, '') || '/';
  const readMatch = hash.match(/^\/read\/([^/]+)\/([^/]+)$/);
  if (readMatch) {
    activeCleanup = await mountReader(
      appRoot,
      decodeURIComponent(readMatch[1]),
      decodeURIComponent(readMatch[2]),
      navigate
    );
    return;
  }

  const bookMatch = hash.match(/^\/book\/([^/]+)$/);
  if (bookMatch) {
    window.scrollTo(0, 0);
    await renderBookDetail(decodeURIComponent(bookMatch[1]));
    return;
  }

  if (hash === '/shelf') {
    window.scrollTo(0, 0);
    await renderShelf();
    return;
  }

  if (hash === '/studio') {
    window.scrollTo(0, 0);
    await renderStudioPage();
    return;
  }

  window.scrollTo(0, 0);
  await renderHome();
}

window.addEventListener('hashchange', renderRoute);

// 国产手机浏览器/微信切回前台时自动检测最新章节更新，实现准实时追更
let lastCheckAt = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (Date.now() - lastCheckAt < 15000) return;
  lastCheckAt = Date.now();
  const res = await checkForLiveUpdates();
  if (res.updated) {
    showToast('作者刚刚更新了新章节，已自动刷新最新内容！', 3200);
    renderRoute();
  }
});

(async () => {
  await refreshSiteMeta();
  // 首次打开根网址且本机存在上次阅读记录时，自动无缝续读（点击站内返回首页后不再重复跳转）
  const rawHash = (location.hash || '').replace(/^#/, '');
  const settings = getReaderSettings();
  const lastRead = getLastReadRecord();
  const hasSessionStarted = sessionStorage.getItem('xc_session_started') === '1';
  sessionStorage.setItem('xc_session_started', '1');

  if (!hasSessionStarted && (!rawHash || rawHash === '/') && settings.autoResume !== false && lastRead?.bookId && lastRead?.chapterId) {
    try {
      await apiFetch(`/api/chapters/${encodeURIComponent(lastRead.chapterId)}?noview=1`);
      location.replace(`#/read/${encodeURIComponent(lastRead.bookId)}/${encodeURIComponent(lastRead.chapterId)}`);
      showToast(`已恢复上次阅读：${lastRead.chapterTitle || ''}`, 2400);
      return;
    } catch {}
  }

  await renderRoute();
})();
