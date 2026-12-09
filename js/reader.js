// 起点级沉浸式阅读器核心引擎（上下滚动 + 左右精准分页翻页 + 本章说 + 听书 + 5套护眼主题 + 目录/书签）
import {
  IS_STATIC_MODE,
  apiFetch,
  escapeHtml,
  formatWordCount,
  formatTime,
  getReaderSettings,
  saveReaderSettings,
  saveBookProgress,
  getBookProgress,
  getChapterPosition,
  saveChapterPosition,
  getBookmarks,
  addBookmark,
  removeBookmark,
  isInShelf,
  toggleShelf,
  getNickname,
  setNickname,
  showToast,
  openShareModal,
} from './api.js';

const FONT_MAP = {
  serif: 'var(--font-serif)',
  sans: 'var(--font-sans)',
  kaiti: 'var(--font-kaiti)',
  system: 'system-ui, -apple-system, sans-serif',
};

const THEMES = [
  { id: 'parchment', label: '羊皮', color: '#F3EBD8' },
  { id: 'eyecare', label: '护眼', color: '#CCE8CF' },
  { id: 'warm', label: '暖米', color: '#FBF3E3' },
  { id: 'ivory', label: '纯白', color: '#FAFAFA' },
  { id: 'night', label: '夜间', color: '#1A1C21' },
];

export async function mountReader(root, bookId, chapterId, navigate) {
  let settings = getReaderSettings();
  let chromeVisible = false;
  let activeDrawer = null; // 'toc' | 'settings' | 'comments' | null
  let tocTab = 'toc'; // 'toc' | 'bookmarks'
  let tocReverse = false;
  let activeParaIndex = null;

  // Flip mode state
  let currentPage = 0;
  let totalPages = 1;
  let flipStride = 800;

  // TTS state
  let ttsPlaying = false;
  let ttsPaused = false;
  let ttsIndex = 0;
  let ttsRate = 1.1;

  // Cleanup registry
  const cleanups = [];
  function addCleanup(fn) {
    cleanups.push(fn);
  }

  function stopTts() {
    ttsPlaying = false;
    ttsPaused = false;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    root.querySelectorAll('.reader-para.tts-active').forEach((el) => el.classList.remove('tts-active'));
    const bar = root.querySelector('#tts-bar');
    if (bar) bar.remove();
  }

  // Load book TOC + chapter detail in parallel
  root.innerHTML = `<div class="reader-shell" data-theme="${settings.theme}" style="display:grid;place-items:center;min-height:100dvh;font-size:14px;color:var(--r-muted);">正在展开书卷...</div>`;

  let bookData;
  let chData;
  try {
    [bookData, chData] = await Promise.all([
      apiFetch(`/api/books/${encodeURIComponent(bookId)}`),
      apiFetch(`/api/chapters/${encodeURIComponent(chapterId)}`),
    ]);
  } catch (err) {
    root.innerHTML = `
      <div class="page-container empty-state">
        <h3>章节加载失败</h3>
        <p>${escapeHtml(err.message)}</p>
        <button class="btn btn-primary" id="back-home">返回书城</button>
      </div>
    `;
    root.querySelector('#back-home').onclick = () => navigate('/');
    return () => {};
  }

  const { book, chapters } = bookData;
  const { chapter, prevChapter, nextChapter, chapterIndex, totalChapters } = chData;
  let paragraphComments = chData.paragraphComments || [];
  let reviews = chData.reviews || [];
  let bookVotes = chData.book?.votes ?? book.votes ?? 0;

  // Split chapter text cleanly into paragraphs
  const paragraphs = (chapter.content || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  document.title = `${chapter.title} - ${book.title}`;

  // 跳章固定从章节第 1 页 / 顶部开始；只有「继续阅读 / 自动续读 / 刷新当前章」才恢复章内位置
  const savedProg = getBookProgress(bookId);
  const forceStartTop = sessionStorage.getItem('xc_start_chapter_top') === chapterId;
  sessionStorage.removeItem('xc_start_chapter_top');
  sessionStorage.removeItem('xc_flip_from_next');

  const savedChPos = forceStartTop
    ? null
    : getChapterPosition(chapterId) || (savedProg?.chapterId === chapterId ? savedProg : null);
  const isEarlierThanSaved = Boolean(savedProg && savedProg.chapterId !== chapterId && Number(savedProg.order || 0) > Number(chapter.order || 0));

  // Helper: 跳章时标记从第1页开始，并用 replace:true 防止按返回键倒退回旧章
  const goChapter = (targetChapterId) => {
    sessionStorage.setItem('xc_start_chapter_top', targetChapterId);
    navigate(`/read/${bookId}/${targetChapterId}`, { replace: true });
  };

  function getCommentCountByPara(idx) {
    let n = 0;
    for (const c of paragraphComments) {
      if (c.paragraphIndex === idx) n++;
    }
    return n;
  }

  function applySettingsToDom(shell) {
    if (!shell) return;
    shell.dataset.theme = settings.theme;
    shell.style.setProperty('--r-font-size', `${settings.fontSize}px`);
    shell.style.setProperty('--r-line-height', String(settings.lineHeight));
    shell.style.setProperty('--r-para-space', `${settings.paraSpacing}px`);
    shell.style.setProperty('--r-font-family', FONT_MAP[settings.fontFamily] || FONT_MAP.serif);
    shell.style.setProperty('--r-col-width', `${settings.colWidth}px`);
    shell.classList.toggle('hide-comments', !settings.showComments);

    const mask = shell.querySelector('.reader-brightness-mask');
    if (mask) {
      const darkness = Math.max(0, (100 - settings.brightness) / 100) * 0.65;
      mask.style.opacity = String(darkness);
    }
  }

  function renderParagraphsHtml() {
    return paragraphs
      .map((p, idx) => {
        const count = getCommentCountByPara(idx);
        const bubbleClass = count > 0 ? 'para-bubble' : 'para-bubble empty';
        const bubbleText = count > 0 ? `${count}` : '评';
        return `<p class="reader-para ${settings.indent ? 'indent' : ''}" data-para="${idx}">${escapeHtml(p)}<span class="${bubbleClass}" data-para-comment="${idx}" title="查看/发表本章说">${bubbleText}</span></p>`;
      })
      .join('');
  }

  function renderFullShell() {
    const inShelf = isInShelf(bookId);
    const isNight = settings.theme === 'night';
    const isFlip = settings.pageMode === 'flip';

    root.innerHTML = `
      <div class="reader-shell ${isFlip ? 'mode-flip' : 'mode-scroll'}" id="reader-shell" data-theme="${settings.theme}">
        <div class="reader-brightness-mask"></div>

        <!-- Top Floating Bar -->
        <header class="reader-topbar ${chromeVisible ? 'visible' : ''}" id="reader-topbar">
          <div class="reader-topbar-left">
            <button class="reader-icon-btn" id="r-back" title="返回详情">←</button>
            <span class="reader-topbar-title">${escapeHtml(chapter.title)}</span>
          </div>
          <div class="reader-topbar-actions">
            <button class="reader-icon-btn" id="r-shelf">${inShelf ? '已加架' : '+书架'}</button>
            <button class="reader-icon-btn" id="r-bookmark" title="添加书签">书签</button>
            <button class="reader-icon-btn" id="r-tts" title="语音听书">听书</button>
            <button class="reader-icon-btn" id="r-share" title="分享本章">分享</button>
          </div>
        </header>

        ${
          isFlip
            ? `
          <!-- Horizontal Paginated Flip Stage (起点仿真/平滑左右翻页模式) -->
          <div class="flip-container" id="flip-container">
            <div class="flip-status-top">
              <span>${escapeHtml(chapter.title)}</span>
              <span>${chapterIndex} / ${totalChapters} 章</span>
            </div>
            <div class="flip-viewport" id="flip-viewport">
              <div class="flip-columns chapter-article" id="flip-columns">
                <h1 class="chapter-heading">${escapeHtml(chapter.title)}</h1>
                <div class="chapter-submeta">
                  <span>${escapeHtml(chapter.volume || '正文卷')}</span>
                  <span>${formatWordCount(chapter.wordCount)}</span>
                </div>
                ${renderParagraphsHtml()}
                ${
                  chapter.authorNote
                    ? `<div class="author-note-box"><div class="author-note-label">作者的话</div><div>${escapeHtml(chapter.authorNote)}</div></div>`
                    : ''
                }
              </div>
              <div class="flip-hint-bar" id="flip-hint">左翻上页 · 中呼菜单 · 右翻下页</div>
            </div>
            <div class="flip-status-bottom">
              <span>${escapeHtml(book.title)}</span>
              <span id="flip-page-indicator">第 1 / 1 页</span>
            </div>
          </div>
        `
            : `
          <!-- Vertical Continuous Scroll Paper -->
          <main class="reader-scroll-wrap" id="reader-scroll-wrap">
            <div class="chapter-top-meta">
              <span>${escapeHtml(book.title)} · ${escapeHtml(chapter.volume || '正文卷')}</span>
              <span>第 ${chapterIndex} / ${totalChapters} 章</span>
            </div>
            <h1 class="chapter-heading">${escapeHtml(chapter.title)}</h1>
            <div class="chapter-submeta">
              <span>作者：${escapeHtml(book.author)}</span>
              <span>字数：${formatWordCount(chapter.wordCount)}</span>
              <span>更新：${formatTime(chapter.updatedAt)}</span>
            </div>
            <article class="chapter-article" id="chapter-article">
              ${renderParagraphsHtml()}
            </article>

            ${
              chapter.authorNote
                ? `
                <div class="author-note-box">
                  <div class="author-note-label">作者的话</div>
                  <div>${escapeHtml(chapter.authorNote)}</div>
                </div>
              `
                : ''
            }

            <div class="chapter-end-actions">
              <button class="vote-cta" id="btn-vote">
                <span>★ 投推荐票支持作者</span>
                <strong id="vote-count">${bookVotes}</strong>
              </button>

              <div class="chapter-nav-row">
                <button class="chapter-nav-btn" id="nav-prev" ${!prevChapter ? 'disabled' : ''}>
                  ${prevChapter ? `← 上一章` : '已是第一章'}
                </button>
                <button class="chapter-nav-btn" id="nav-toc-inline">目录</button>
                <button class="chapter-nav-btn" id="nav-next" ${!nextChapter ? 'disabled' : ''}>
                  ${nextChapter ? `下一章 →` : '已读至最新章'}
                </button>
              </div>
            </div>

            <!-- 本章书评区 -->
            <section style="margin-top:34px;padding-top:20px;border-top:1px solid var(--r-border);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                <h3 style="margin:0;font-size:16px;">本章章评 (${reviews.length})</h3>
                <span style="font-size:12px;color:var(--r-muted);">也可点击任意段落末尾气泡发表「本章说」</span>
              </div>
              <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
                <input id="review-nick" value="${escapeHtml(getNickname())}" placeholder="你的昵称" style="width:120px;padding:8px 10px;border-radius:8px;border:1px solid var(--r-border);background:var(--r-bg);color:var(--r-text);font-size:13px;" />
                <input id="review-input" placeholder="写下你对这一章的感受..." style="flex:1;min-width:180px;padding:8px 12px;border-radius:8px;border:1px solid var(--r-border);background:var(--r-bg);color:var(--r-text);font-size:13.5px;" />
                <button class="btn btn-primary btn-sm" id="review-submit">发布章评</button>
              </div>
              <div id="chapter-review-list">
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
                    : `<div style="font-size:13px;color:var(--r-muted);padding:12px 0;">暂无章评，来做第一个留言的书友吧。</div>`
                }
              </div>
            </section>
          </main>

          <!-- Desktop Qidian-Style Floating Quick Rail -->
          <aside class="reader-side-rail" aria-label="快捷工具栏">
            <button class="rail-btn" id="rail-toc"><span class="ico">☰</span><span>目录</span></button>
            <button class="rail-btn" id="rail-settings"><span class="ico">Aa</span><span>设置</span></button>
            <button class="rail-btn" id="rail-night"><span class="ico">${isNight ? '☀' : '☾'}</span><span>${isNight ? '日间' : '夜间'}</span></button>
            <button class="rail-btn" id="rail-flip"><span class="ico">⇄</span><span>${isFlip ? '滚动' : '翻页'}</span></button>
            <button class="rail-btn" id="rail-tts"><span class="ico">♪</span><span>听书</span></button>
            <button class="rail-btn" id="rail-back"><span class="ico">⌂</span><span>详情</span></button>
          </aside>
        `
        }

        <!-- Bottom Floating Control Dock -->
        <footer class="reader-bottombar ${chromeVisible ? 'visible' : ''}" id="reader-bottombar">
          <div class="reader-progress-row">
            <button class="reader-icon-btn" id="dock-prev" ${!prevChapter ? 'disabled' : ''}>上一章</button>
            <input type="range" id="chapter-slider" min="1" max="${Math.max(1, totalChapters)}" value="${chapterIndex}" />
            <button class="reader-icon-btn" id="dock-next" ${!nextChapter ? 'disabled' : ''}>下一章</button>
          </div>
          <div class="reader-actions-row">
            <button class="reader-dock-btn" id="dock-toc"><span class="ico">☰</span><span>目录</span></button>
            <button class="reader-dock-btn" id="dock-mode"><span class="ico">⇄</span><span>${isFlip ? '切滚动' : '切翻页'}</span></button>
            <button class="reader-dock-btn" id="dock-night"><span class="ico">${isNight ? '☀' : '☾'}</span><span>${isNight ? '日间' : '夜间'}</span></button>
            <button class="reader-dock-btn" id="dock-comments"><span class="ico">💬</span><span>${settings.showComments ? '隐藏段评' : '显示段评'}</span></button>
            <button class="reader-dock-btn" id="dock-settings"><span class="ico">Aa</span><span>排版设置</span></button>
          </div>
        </footer>

        <!-- Drawers & Sheets -->
        <div class="drawer-backdrop" id="drawer-backdrop"></div>

        <!-- Left TOC & Bookmarks Drawer -->
        <div class="side-drawer left" id="toc-drawer">
          <div class="drawer-head">
            <div style="display:flex;gap:6px;">
              <button class="seg-btn active" id="tab-toc-btn">目录 (${chapters.length})</button>
              <button class="seg-btn" id="tab-bm-btn">书签</button>
            </div>
            <div style="display:flex;gap:6px;align-items:center;">
              <button class="reader-icon-btn" id="toc-sort-btn">倒序</button>
              <button class="reader-icon-btn" data-close-drawer>✕</button>
            </div>
          </div>
          <div class="drawer-body" id="toc-drawer-body"></div>
        </div>

        <!-- Right 本章说 Paragraph Comment Drawer -->
        <div class="side-drawer right" id="comments-drawer">
          <div class="drawer-head">
            <strong style="font-size:15px;">本章说 · 段落评论</strong>
            <button class="reader-icon-btn" data-close-drawer>✕</button>
          </div>
          <div class="drawer-body" id="comments-drawer-body"></div>
          <div class="comment-compose">
            <div style="display:flex;gap:8px;">
              <input id="pc-nick" value="${escapeHtml(getNickname())}" placeholder="书友昵称" style="width:120px;" />
              <span style="font-size:12px;color:var(--r-muted);align-self:center;">${IS_STATIC_MODE ? '书友笔记 · 自动保存于本机' : '实时同步给所有读者'}</span>
            </div>
            <div style="display:flex;gap:8px;">
              <input id="pc-input" placeholder="吐槽、分析伏笔、赞叹这一句..." style="flex:1;" />
              <button class="btn btn-primary btn-sm" id="pc-submit">发送</button>
            </div>
          </div>
        </div>

        <!-- Bottom Typography & Theme Settings Sheet -->
        <div class="settings-sheet" id="settings-sheet">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:15px;">阅读排版设置</strong>
            <button class="reader-icon-btn" data-close-drawer>完成</button>
          </div>

          <div class="setting-row">
            <span class="setting-label">阅读主题</span>
            <div class="setting-controls" id="theme-picker">
              ${THEMES.map(
                (t) => `
                  <button class="theme-dot ${settings.theme === t.id ? 'active' : ''}" data-set-theme="${t.id}" style="background:${t.color};color:${t.id === 'night' ? '#ddd' : '#333'};" title="${t.label}">
                    ${settings.theme === t.id ? '✓' : ''}
                  </button>
                `
              ).join('')}
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">翻页方式</span>
            <div class="setting-controls">
              <button class="seg-btn ${settings.pageMode === 'scroll' ? 'active' : ''}" data-set-mode="scroll">上下无缝滚动</button>
              <button class="seg-btn ${settings.pageMode === 'flip' ? 'active' : ''}" data-set-mode="flip">左右分页翻页</button>
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">字号大小</span>
            <div class="setting-controls">
              <button class="seg-btn" id="font-dec">A-</button>
              <span id="font-size-val" style="min-width:44px;text-align:center;font-weight:600;">${settings.fontSize}px</span>
              <button class="seg-btn" id="font-inc">A+</button>
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">正文字体</span>
            <div class="setting-controls">
              ${[
                ['serif', '宋体'],
                ['sans', '黑体'],
                ['kaiti', '楷体'],
                ['system', '默认'],
              ]
                .map(
                  ([id, label]) =>
                    `<button class="seg-btn ${settings.fontFamily === id ? 'active' : ''}" data-set-font="${id}">${label}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">行距密度</span>
            <div class="setting-controls">
              ${[
                [1.68, '紧凑'],
                [1.92, '舒适'],
                [2.18, '疏朗'],
              ]
                .map(
                  ([val, label]) =>
                    `<button class="seg-btn ${Math.abs(settings.lineHeight - val) < 0.05 ? 'active' : ''}" data-set-lh="${val}">${label}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">版心宽度</span>
            <div class="setting-controls">
              ${[
                [680, '窄栏'],
                [800, '标准'],
                [960, '宽屏'],
              ]
                .map(
                  ([val, label]) =>
                    `<button class="seg-btn ${settings.colWidth === val ? 'active' : ''}" data-set-width="${val}">${label}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">阅读习惯</span>
            <div class="setting-controls">
              <button class="seg-btn ${settings.indent ? 'active' : ''}" id="toggle-indent">首行缩进</button>
              <button class="seg-btn ${settings.showComments ? 'active' : ''}" id="toggle-comments-btn">本章说气泡</button>
              <button class="seg-btn ${settings.autoResume !== false ? 'active' : ''}" id="toggle-autoresume-btn">自动续读</button>
            </div>
          </div>

          <div class="setting-row">
            <span class="setting-label">护眼亮度</span>
            <div class="setting-controls">
              <input type="range" id="brightness-range" min="50" max="100" value="${settings.brightness}" style="width:180px;accent-color:var(--r-accent);" />
              <span id="brightness-val" style="min-width:36px;text-align:right;font-size:12px;">${settings.brightness}%</span>
            </div>
          </div>
        </div>
      </div>
    `;

    const shell = root.querySelector('#reader-shell');
    applySettingsToDom(shell);
    bindEvents(shell);
    if (isFlip) {
      requestAnimationFrame(() => layoutFlipPages(forceStartTop));
    } else if (!forceStartTop && savedChPos) {
      requestAnimationFrame(() => {
        if (Number.isInteger(savedChPos.paraIndex) && savedChPos.paraIndex > 0) {
          const targetPara = root.querySelector(`.reader-para[data-para="${savedChPos.paraIndex}"]`);
          if (targetPara) {
            targetPara.scrollIntoView({ behavior: 'auto', block: 'start' });
            window.scrollBy(0, -18);
            return;
          }
        }
        if (savedChPos.scrollRatio > 0.02) {
          const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
          window.scrollTo(0, Math.floor(maxScroll * savedChPos.scrollRatio));
        }
      });
    } else {
      window.scrollTo(0, 0);
    }
  }

  function setChrome(visible) {
    chromeVisible = visible;
    root.querySelector('#reader-topbar')?.classList.toggle('visible', visible);
    root.querySelector('#reader-bottombar')?.classList.toggle('visible', visible);
  }

  function closeDrawers() {
    activeDrawer = null;
    root.querySelector('#drawer-backdrop')?.classList.remove('open');
    root.querySelector('#toc-drawer')?.classList.remove('open');
    root.querySelector('#comments-drawer')?.classList.remove('open');
    root.querySelector('#settings-sheet')?.classList.remove('open');
  }

  function openDrawer(name) {
    closeDrawers();
    activeDrawer = name;
    root.querySelector('#drawer-backdrop')?.classList.add('open');
    if (name === 'toc') {
      renderTocDrawer();
      root.querySelector('#toc-drawer')?.classList.add('open');
    } else if (name === 'settings') {
      root.querySelector('#settings-sheet')?.classList.add('open');
    } else if (name === 'comments') {
      renderCommentsDrawer();
      root.querySelector('#comments-drawer')?.classList.add('open');
    }
  }

  function renderTocDrawer() {
    const body = root.querySelector('#toc-drawer-body');
    const tabTocBtn = root.querySelector('#tab-toc-btn');
    const tabBmBtn = root.querySelector('#tab-bm-btn');
    const sortBtn = root.querySelector('#toc-sort-btn');
    if (!body) return;

    tabTocBtn.classList.toggle('active', tocTab === 'toc');
    tabBmBtn.classList.toggle('active', tocTab === 'bookmarks');
    sortBtn.style.display = tocTab === 'toc' ? '' : 'none';
    sortBtn.textContent = tocReverse ? '正序' : '倒序';

    if (tocTab === 'toc') {
      const list = tocReverse ? [...chapters].reverse() : chapters;
      let lastVol = '';
      body.innerHTML = list
        .map((c) => {
          let volHead = '';
          if (c.volume !== lastVol) {
            lastVol = c.volume;
            volHead = `<div style="font-size:12px;font-weight:700;color:var(--r-muted);padding:10px 4px 6px;">${escapeHtml(c.volume || '正文卷')}</div>`;
          }
          const isCur = c.id === chapterId;
          return `
            ${volHead}
            <div class="toc-link" data-jump-ch="${escapeHtml(c.id)}" style="${isCur ? 'color:var(--r-accent);font-weight:700;background:var(--r-bubble-bg);' : ''}">
              <span>${escapeHtml(c.title)}</span>
              <span class="wc">${formatWordCount(c.wordCount)}</span>
            </div>
          `;
        })
        .join('');
      body.querySelectorAll('[data-jump-ch]').forEach((el) => {
        el.onclick = () => {
          closeDrawers();
          goChapter(el.dataset.jumpCh);
        };
      });
    } else {
      const bms = getBookmarks(bookId);
      if (!bms.length) {
        body.innerHTML = `<div class="empty-state" style="padding:36px 10px;">暂无书签<br/><small>呼出顶部工具栏点击「书签」即可收藏当前章节</small></div>`;
        return;
      }
      body.innerHTML = bms
        .map(
          (bm) => `
          <div class="comment-item" style="cursor:pointer;" data-bm-ch="${escapeHtml(bm.chapterId)}">
            <div class="comment-head">
              <span class="comment-author">${escapeHtml(bm.chapterTitle)}</span>
              <button class="reader-icon-btn" data-del-bm="${escapeHtml(bm.id)}" style="padding:2px 6px;font-size:11px;">删除</button>
            </div>
            <p class="comment-text" style="font-size:12.5px;color:var(--r-muted);">${escapeHtml(bm.excerpt || '')}</p>
          </div>
        `
        )
        .join('');
      body.querySelectorAll('[data-del-bm]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          removeBookmark(btn.dataset.delBm);
          renderTocDrawer();
          showToast('已删除书签');
        };
      });
      body.querySelectorAll('[data-bm-ch]').forEach((row) => {
        row.onclick = () => {
          closeDrawers();
          goChapter(row.dataset.bmCh);
        };
      });
    }
  }

  function renderCommentsDrawer() {
    const body = root.querySelector('#comments-drawer-body');
    if (!body || activeParaIndex === null) return;
    const paraText = paragraphs[activeParaIndex] || '';
    const list = paragraphComments.filter((c) => c.paragraphIndex === activeParaIndex);

    body.innerHTML = `
      <div class="quote-box">${escapeHtml(paraText)}</div>
      <div style="font-size:12.5px;color:var(--r-muted);margin-bottom:8px;">共 ${list.length} 条本章说</div>
      ${
        list.length
          ? list
              .map(
                (c) => `
              <div class="comment-item">
                <div class="comment-head">
                  <span class="comment-author">${escapeHtml(c.author)}</span>
                  <button class="reader-icon-btn" data-like-pc="${escapeHtml(c.id)}" style="padding:2px 8px;font-size:12px;">
                    👍 <span>${c.likes || 0}</span>
                  </button>
                </div>
                <p class="comment-text">${escapeHtml(c.content)}</p>
              </div>
            `
              )
              .join('')
          : `<div class="empty-state" style="padding:28px 10px;">这段还没有段评，来发表第一条神评吧！</div>`
      }
    `;

    body.querySelectorAll('[data-like-pc]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await apiFetch(`/api/paragraph-comments/${encodeURIComponent(btn.dataset.likePc)}/like`, {
            method: 'POST',
          });
          const item = paragraphComments.find((x) => x.id === btn.dataset.likePc);
          if (item) item.likes = res.likes;
          btn.querySelector('span').textContent = res.likes;
        } catch (err) {
          showToast(err.message);
        }
      };
    });
  }

  // Horizontal Flip Pagination Math
  function layoutFlipPages(resetToFirst = false) {
    const viewport = root.querySelector('#flip-viewport');
    const cols = root.querySelector('#flip-columns');
    if (!viewport || !cols) return;

    const cs = getComputedStyle(viewport);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const viewW = Math.max(240, Math.floor(viewport.clientWidth - padX));
    const gap = 40;
    flipStride = viewW + gap;

    cols.style.transition = 'none';
    cols.style.columnWidth = `${viewW}px`;
    cols.style.columnGap = `${gap}px`;
    cols.style.width = `${viewW}px`;

    // Force reflow to measure real multi-column scrollWidth
    const scrollW = cols.scrollWidth;
    totalPages = Math.max(1, Math.ceil((scrollW + gap - 4) / flipStride));

    if (resetToFirst) {
      currentPage = 0;
    } else if (savedChPos && Number.isInteger(savedChPos.pageIndex)) {
      currentPage = Math.min(savedChPos.pageIndex, totalPages - 1);
    } else {
      currentPage = Math.min(currentPage, totalPages - 1);
    }
    updateFlipTransform(false);

    // Show subtle first-time hint
    if (!sessionStorage.getItem('xc_flip_hint_shown')) {
      sessionStorage.setItem('xc_flip_hint_shown', '1');
      const hint = root.querySelector('#flip-hint');
      if (hint) {
        hint.classList.add('show');
        setTimeout(() => hint.classList.remove('show'), 2800);
      }
    }
  }

  function updateFlipTransform(animate = true) {
    const cols = root.querySelector('#flip-columns');
    const ind = root.querySelector('#flip-page-indicator');
    if (!cols) return;
    cols.style.transition = animate ? 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    cols.style.transform = `translateX(${-currentPage * flipStride}px)`;
    if (ind) {
      const pct = Math.round(((currentPage + 1) / totalPages) * 100);
      ind.textContent = `第 ${currentPage + 1} / ${totalPages} 页 · ${pct}%`;
    }
    const posData = {
      chapterId,
      chapterTitle: chapter.title,
      order: chapter.order,
      pageIndex: currentPage,
      scrollRatio: (currentPage + 1) / totalPages,
    };
    saveChapterPosition(chapterId, posData);
    saveBookProgress(bookId, posData);
  }

  function flipNext() {
    if (currentPage < totalPages - 1) {
      currentPage++;
      updateFlipTransform(true);
    } else if (nextChapter) {
      goChapter(nextChapter.id);
    } else {
      showToast('已读至最新一章末尾');
      setChrome(true);
    }
  }

  function flipPrev() {
    if (currentPage > 0) {
      currentPage--;
      updateFlipTransform(true);
    } else if (prevChapter) {
      goChapter(prevChapter.id);
    } else {
      showToast('已经是第一章第一页');
    }
  }

  // TTS Engine (听书朗读)
  function startTts(fromIndex = 0) {
    if (!('speechSynthesis' in window)) {
      showToast('当前浏览器不支持语音听书');
      return;
    }
    stopTts();
    ttsPlaying = true;
    ttsPaused = false;
    ttsIndex = Math.max(0, Math.min(fromIndex, paragraphs.length - 1));
    renderTtsBar();
    speakCurrentPara();
  }

  function renderTtsBar() {
    let bar = root.querySelector('#tts-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'tts-bar';
      bar.className = 'tts-bar';
      root.querySelector('#reader-shell')?.appendChild(bar);
    }
    bar.innerHTML = `
      <span>♪ 听书中</span>
      <button class="reader-icon-btn" id="tts-toggle">${ttsPaused ? '继续' : '暂停'}</button>
      <button class="reader-icon-btn" id="tts-rate">${ttsRate.toFixed(1)}x</button>
      <button class="reader-icon-btn" id="tts-stop">✕</button>
    `;
    bar.querySelector('#tts-toggle').onclick = () => {
      if (ttsPaused) {
        window.speechSynthesis.resume();
        ttsPaused = false;
      } else {
        window.speechSynthesis.pause();
        ttsPaused = true;
      }
      renderTtsBar();
    };
    bar.querySelector('#tts-rate').onclick = () => {
      const rates = [0.9, 1.1, 1.3, 1.5, 1.8];
      ttsRate = rates[(rates.indexOf(ttsRate) + 1) % rates.length];
      window.speechSynthesis.cancel();
      renderTtsBar();
      speakCurrentPara();
    };
    bar.querySelector('#tts-stop').onclick = stopTts;
  }

  function speakCurrentPara() {
    if (!ttsPlaying) return;
    if (ttsIndex >= paragraphs.length) {
      stopTts();
      if (nextChapter) {
        showToast('本章朗读完毕，即将连播下一章');
        goChapter(nextChapter.id);
      }
      return;
    }
    root.querySelectorAll('.reader-para.tts-active').forEach((el) => el.classList.remove('tts-active'));
    const pEl = root.querySelector(`.reader-para[data-para="${ttsIndex}"]`);
    if (pEl) {
      pEl.classList.add('tts-active');
      if (settings.pageMode === 'scroll') {
        pEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    const utter = new SpeechSynthesisUtterance(paragraphs[ttsIndex]);
    utter.lang = 'zh-CN';
    utter.rate = ttsRate;
    utter.onend = () => {
      if (ttsPlaying && !ttsPaused) {
        ttsIndex++;
        speakCurrentPara();
      }
    };
    utter.onerror = () => {};
    window.speechSynthesis.speak(utter);
  }

  function updateSettings(patch, needFullRerender = false) {
    settings = saveReaderSettings(patch);
    const shell = root.querySelector('#reader-shell');
    if (needFullRerender) {
      renderFullShell();
      if (activeDrawer === 'settings') openDrawer('settings');
      return;
    }
    applySettingsToDom(shell);
    if (settings.pageMode === 'flip') {
      requestAnimationFrame(() => layoutFlipPages(false));
    }
  }

  function bindEvents(shell) {
    // Save initial reading progress (anti-overwrite guard preserves later chapter progress if user briefly views an earlier chapter!)
    if (!isEarlierThanSaved) {
      saveBookProgress(bookId, {
        chapterId,
        chapterTitle: chapter.title,
        order: chapter.order,
        paraIndex: savedChPos?.paraIndex ?? 0,
        pageIndex: savedChPos?.pageIndex ?? 0,
        scrollRatio: savedChPos?.scrollRatio ?? 0,
      });
    }

    // Topbar actions
    shell.querySelector('#r-back').onclick = () => navigate(`/book/${bookId}`);
    shell.querySelector('#r-shelf').onclick = (e) => {
      const added = toggleShelf(bookId);
      e.currentTarget.textContent = added ? '已加架' : '+书架';
      showToast(added ? '已加入我的书架' : '已移出书架');
    };
    shell.querySelector('#r-bookmark').onclick = () => {
      addBookmark({
        bookId,
        chapterId,
        chapterTitle: chapter.title,
        excerpt: (paragraphs[0] || '').slice(0, 60),
      });
      showToast('已添加本章书签');
    };
    shell.querySelector('#r-tts').onclick = () => {
      setChrome(false);
      if (ttsPlaying) stopTts();
      else startTts(0);
    };
    shell.querySelector('#r-share').onclick = () => openShareModal(`${book.title} · ${chapter.title}`, `/read/${bookId}/${chapterId}`);

    // Scroll mode interactions
    const scrollWrap = shell.querySelector('#reader-scroll-wrap');
    if (scrollWrap) {
      scrollWrap.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, textarea, .para-bubble, section')) return;
        setChrome(!chromeVisible);
      });

      shell.querySelector('#nav-prev')?.addEventListener('click', () => prevChapter && goChapter(prevChapter.id));
      shell.querySelector('#nav-next')?.addEventListener('click', () => nextChapter && goChapter(nextChapter.id));
      shell.querySelector('#nav-toc-inline')?.addEventListener('click', () => openDrawer('toc'));

      // Vote
      shell.querySelector('#btn-vote')?.addEventListener('click', async () => {
        try {
          const res = await apiFetch(`/api/books/${encodeURIComponent(bookId)}/vote`, { method: 'POST' });
          bookVotes = res.votes;
          const vc = shell.querySelector('#vote-count');
          if (vc) vc.textContent = bookVotes;
          showToast('感谢投出推荐票！');
        } catch (err) {
          showToast(err.message);
        }
      });

      // Chapter review submit
      shell.querySelector('#review-submit')?.addEventListener('click', async () => {
        const nick = shell.querySelector('#review-nick').value.trim() || '书友';
        const content = shell.querySelector('#review-input').value.trim();
        if (!content) return showToast('请输入章评内容');
        setNickname(nick);
        try {
          const res = await apiFetch('/api/reviews', {
            method: 'POST',
            body: { bookId, chapterId, author: nick, content },
          });
          reviews.unshift(res.review);
          showToast('章评发布成功');
          renderFullShell();
        } catch (err) {
          showToast(err.message);
        }
      });

      // Desktop side rail
      shell.querySelector('#rail-toc')?.addEventListener('click', () => openDrawer('toc'));
      shell.querySelector('#rail-settings')?.addEventListener('click', () => openDrawer('settings'));
      shell.querySelector('#rail-night')?.addEventListener('click', () => {
        const nextTheme = settings.theme === 'night' ? 'parchment' : 'night';
        updateSettings({ theme: nextTheme }, true);
      });
      shell.querySelector('#rail-flip')?.addEventListener('click', () => {
        updateSettings({ pageMode: 'flip' }, true);
      });
      shell.querySelector('#rail-tts')?.addEventListener('click', () => {
        if (ttsPlaying) stopTts();
        else startTts(0);
      });
      shell.querySelector('#rail-back')?.addEventListener('click', () => navigate(`/book/${bookId}`));
    }

    // Flip mode interactions (Tap Zones + Swipe)
    const flipVp = shell.querySelector('#flip-viewport');
    if (flipVp) {
      let touchStartX = 0;
      let touchStartY = 0;

      flipVp.addEventListener('click', (e) => {
        if (e.target.closest('.para-bubble, button, a, input')) return;
        const rect = flipVp.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        if (chromeVisible) {
          setChrome(false);
          return;
        }
        if (relX < 0.28) flipPrev();
        else if (relX > 0.72) flipNext();
        else setChrome(true);
      });

      flipVp.addEventListener(
        'touchstart',
        (e) => {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        },
        { passive: true }
      );

      flipVp.addEventListener(
        'touchend',
        (e) => {
          const dx = e.changedTouches[0].clientX - touchStartX;
          const dy = e.changedTouches[0].clientY - touchStartY;
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) flipNext();
            else flipPrev();
          }
        },
        { passive: true }
      );
    }

    // 本章说 Bubble Click
    shell.querySelectorAll('[data-para-comment]').forEach((bubble) => {
      bubble.addEventListener('click', (e) => {
        e.stopPropagation();
        activeParaIndex = Number(bubble.dataset.paraComment);
        setChrome(false);
        openDrawer('comments');
      });
    });

    // Submit 本章说
    const submitPc = async () => {
      if (activeParaIndex === null) return;
      const nick = shell.querySelector('#pc-nick').value.trim() || '书友';
      const input = shell.querySelector('#pc-input');
      const content = input.value.trim();
      if (!content) return showToast('请输入段评内容');
      setNickname(nick);
      try {
        const res = await apiFetch('/api/paragraph-comments', {
          method: 'POST',
          body: { chapterId, paragraphIndex: activeParaIndex, author: nick, content },
        });
        paragraphComments.unshift(res.comment);
        input.value = '';
        renderCommentsDrawer();
        // Update inline bubble count without resetting scroll
        const bubble = shell.querySelector(`[data-para-comment="${activeParaIndex}"]`);
        if (bubble) {
          const cnt = getCommentCountByPara(activeParaIndex);
          bubble.classList.remove('empty');
          bubble.textContent = String(cnt);
        }
        showToast('本章说已发表');
      } catch (err) {
        showToast(err.message);
      }
    };

    shell.querySelector('#pc-submit').onclick = submitPc;
    shell.querySelector('#pc-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitPc();
    });

    // Bottom Dock
    shell.querySelector('#dock-prev').onclick = () => prevChapter && goChapter(prevChapter.id);
    shell.querySelector('#dock-next').onclick = () => nextChapter && goChapter(nextChapter.id);
    shell.querySelector('#chapter-slider').onchange = (e) => {
      const idx = Number(e.target.value) - 1;
      if (chapters[idx] && chapters[idx].id !== chapterId) {
        goChapter(chapters[idx].id);
      }
    };
    shell.querySelector('#dock-toc').onclick = () => {
      setChrome(false);
      openDrawer('toc');
    };
    shell.querySelector('#dock-mode').onclick = () => {
      setChrome(false);
      updateSettings({ pageMode: settings.pageMode === 'flip' ? 'scroll' : 'flip' }, true);
    };
    shell.querySelector('#dock-night').onclick = () => {
      const nextTheme = settings.theme === 'night' ? 'parchment' : 'night';
      updateSettings({ theme: nextTheme }, true);
    };
    shell.querySelector('#dock-comments').onclick = () => {
      updateSettings({ showComments: !settings.showComments }, false);
      shell.querySelector('#dock-comments span:last-child').textContent = settings.showComments ? '隐藏段评' : '显示段评';
      showToast(settings.showComments ? '已开启本章说段评气泡' : '已隐藏本章说段评气泡');
    };
    shell.querySelector('#dock-settings').onclick = () => {
      setChrome(false);
      openDrawer('settings');
    };

    // Drawers close
    shell.querySelector('#drawer-backdrop').onclick = closeDrawers;
    shell.querySelectorAll('[data-close-drawer]').forEach((b) => (b.onclick = closeDrawers));
    shell.querySelector('#tab-toc-btn').onclick = () => {
      tocTab = 'toc';
      renderTocDrawer();
    };
    shell.querySelector('#tab-bm-btn').onclick = () => {
      tocTab = 'bookmarks';
      renderTocDrawer();
    };
    shell.querySelector('#toc-sort-btn').onclick = () => {
      tocReverse = !tocReverse;
      renderTocDrawer();
    };

    // Settings Sheet Controls
    shell.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.onclick = () => updateSettings({ theme: btn.dataset.setTheme }, true);
    });
    shell.querySelectorAll('[data-set-mode]').forEach((btn) => {
      btn.onclick = () => {
        if (settings.pageMode !== btn.dataset.setMode) {
          updateSettings({ pageMode: btn.dataset.setMode }, true);
        }
      };
    });
    shell.querySelector('#font-dec').onclick = () => {
      const next = Math.max(15, settings.fontSize - 1);
      shell.querySelector('#font-size-val').textContent = `${next}px`;
      updateSettings({ fontSize: next }, false);
    };
    shell.querySelector('#font-inc').onclick = () => {
      const next = Math.min(30, settings.fontSize + 1);
      shell.querySelector('#font-size-val').textContent = `${next}px`;
      updateSettings({ fontSize: next }, false);
    };
    shell.querySelectorAll('[data-set-font]').forEach((btn) => {
      btn.onclick = () => {
        shell.querySelectorAll('[data-set-font]').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active');
        updateSettings({ fontFamily: btn.dataset.setFont }, false);
      };
    });
    shell.querySelectorAll('[data-set-lh]').forEach((btn) => {
      btn.onclick = () => {
        shell.querySelectorAll('[data-set-lh]').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active');
        updateSettings({ lineHeight: Number(btn.dataset.setLh) }, false);
      };
    });
    shell.querySelectorAll('[data-set-width]').forEach((btn) => {
      btn.onclick = () => {
        shell.querySelectorAll('[data-set-width]').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active');
        updateSettings({ colWidth: Number(btn.dataset.setWidth) }, false);
      };
    });
    shell.querySelector('#toggle-indent').onclick = (e) => {
      const next = !settings.indent;
      e.currentTarget.classList.toggle('active', next);
      shell.querySelectorAll('.reader-para').forEach((p) => p.classList.toggle('indent', next));
      updateSettings({ indent: next }, false);
    };
    shell.querySelector('#toggle-comments-btn').onclick = (e) => {
      const next = !settings.showComments;
      e.currentTarget.classList.toggle('active', next);
      updateSettings({ showComments: next }, false);
    };
    shell.querySelector('#toggle-autoresume-btn').onclick = (e) => {
      const next = settings.autoResume === false;
      e.currentTarget.classList.toggle('active', next);
      updateSettings({ autoResume: next }, false);
      showToast(next ? '已开启：下次打开将自动回到上次阅读处' : '已关闭自动续读');
    };
    shell.querySelector('#brightness-range').oninput = (e) => {
      const val = Number(e.target.value);
      shell.querySelector('#brightness-val').textContent = `${val}%`;
      updateSettings({ brightness: val }, false);
    };
  }

  // Global Listeners (Exact Paragraph + Scroll Progress Save, Keyboard, Resize)
  function captureAndSaveScrollProgress() {
    if (settings.pageMode !== 'scroll') return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    let topParaIndex = 0;
    const paraEls = root.querySelectorAll('.reader-para[data-para]');
    for (const el of paraEls) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom >= 24) {
        topParaIndex = Number(el.dataset.para) || 0;
        break;
      }
    }
    const posData = {
      chapterId,
      chapterTitle: chapter.title,
      order: chapter.order,
      paraIndex: topParaIndex,
      scrollRatio: ratio,
    };
    saveChapterPosition(chapterId, posData);
    saveBookProgress(bookId, posData);
  }

  let scrollTimer = null;
  const onScroll = () => {
    if (settings.pageMode !== 'scroll') return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(captureAndSaveScrollProgress, 180);
  };
  const onPageLeave = () => captureAndSaveScrollProgress();

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('pagehide', onPageLeave);
  document.addEventListener('visibilitychange', onPageLeave);
  addCleanup(() => {
    captureAndSaveScrollProgress();
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('pagehide', onPageLeave);
    document.removeEventListener('visibilitychange', onPageLeave);
  });

  const onResize = () => {
    if (settings.pageMode === 'flip') layoutFlipPages(false);
  };
  window.addEventListener('resize', onResize);
  addCleanup(() => window.removeEventListener('resize', onResize));

  const onKeyDown = (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'Escape') {
      if (activeDrawer) closeDrawers();
      else setChrome(false);
    } else if (settings.pageMode === 'flip') {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        flipNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        flipPrev();
      }
    } else {
      if (e.key === 'ArrowRight' && nextChapter) goChapter(nextChapter.id);
      else if (e.key === 'ArrowLeft' && prevChapter) goChapter(prevChapter.id);
    }
  };
  window.addEventListener('keydown', onKeyDown);
  addCleanup(() => window.removeEventListener('keydown', onKeyDown));
  addCleanup(stopTts);

  renderFullShell();

  return () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {}
    }
  };
}
