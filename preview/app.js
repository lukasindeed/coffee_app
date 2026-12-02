/**
 * preview/app.js
 * 驱动「咖啡余量」本地预览台：直接调用 window.CaffeineMiniCore 中的真实小程序核心模块与数据包
 */

(function () {
  'use strict';

  const {
    time,
    metabolism,
    catalog: catalogCore,
    catalogOta,
    storage,
    backup,
    chartRenderer,
    COFFEE_CATALOG: BUILTIN_CATALOG
  } = window.CaffeineMiniCore;

  // 基于浏览器 localStorage 的存储适配器（行为与 wx.*StorageSync 一致）
  const lsPrefix = 'caffeine_mp_sim__';
  const browserStorageAdapter = {
    getSync(key) {
      const raw = window.localStorage.getItem(lsPrefix + key);
      if (raw === null) return undefined;
      return JSON.parse(raw);
    },
    setSync(key, value) {
      window.localStorage.setItem(lsPrefix + key, JSON.stringify(value));
    },
    removeSync(key) {
      window.localStorage.removeItem(lsPrefix + key);
    },
    keysSync() {
      const out = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(lsPrefix)) {
          out.push(k.slice(lsPrefix.length));
        }
      }
      return out;
    }
  };

  const repo = storage.createStorageRepo(browserStorageAdapter);
  const migration = repo.migrateIfNeeded();

  let activeCatalogState = catalogOta.resolveActiveCatalog(browserStorageAdapter, BUILTIN_CATALOG);
  let COFFEE_CATALOG = activeCatalogState.catalog;

  function syncActiveCatalogState() {
    activeCatalogState = catalogOta.resolveActiveCatalog(browserStorageAdapter, BUILTIN_CATALOG);
    COFFEE_CATALOG = activeCatalogState.catalog;
  }

  function previewHttpGet(url) {
    return window
      .fetch(url, { method: 'GET', cache: 'no-store' })
      .then(async (res) => ({
        ok: res.ok,
        statusCode: res.status,
        body: await res.text()
      }))
      .catch((err) => ({ ok: false, statusCode: 0, body: '', error: err.message || 'FETCH_ERROR' }));
  }

  let virtualClipboard = '';

  const state = {
    activeTab: 'today',
    spanHours: 30,
    activeScrub: null,
    fontScale: 1,

    // 记录页
    selectedDate: time.formatDateKey(Date.now()),

    // 咖啡库页
    brandGroup: 'all',
    brandId: 'all',
    category: 'all',
    keyword: '',
    evidenceType: 'all',
    favoritesOnly: false,
    scopeExpanded: false,
    detailProduct: null,
    detailVariant: null,

    // 我的页备份与热更状态
    exportedJson: '',
    importText: '',
    importPreview: null,
    otaChecking: false,
    otaConfigOpen: false,
    otaSourceDraft: catalogOta.getOtaConfig(browserStorageAdapter, BUILTIN_CATALOG).customSource || '',

    // 记录弹窗
    editor: null
  };

  const pageRoot = document.getElementById('pageRoot');
  const modalRoot = document.getElementById('modalRoot');
  const navTitle = document.getElementById('wxNavTitle');
  const toastEl = document.getElementById('toastEl');
  const deviceFrame = document.getElementById('deviceFrame');
  const netIndicator = document.getElementById('netIndicator');

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 1800);
  }

  async function copyText(text, okMsg) {
    virtualClipboard = text;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch (_) {}
    showToast(okMsg || '已复制');
  }

  function updateNetworkBadge() {
    const online = navigator.onLine !== false;
    netIndicator.textContent = online ? '● 本机存储 · 无需联网' : '● 离线模式运行中（本机存储可用）';
  }
  window.addEventListener('online', updateNetworkBadge);
  window.addEventListener('offline', updateNetworkBadge);
  updateNetworkBadge();

  // 顶部模拟器尺寸与无障碍切换
  document.querySelectorAll('.sim-chip[data-vp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sim-chip[data-vp]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      deviceFrame.setAttribute('data-vp', btn.dataset.vp);
      setTimeout(() => drawTodayCanvas(), 200);
    });
  });

  document.getElementById('btnLargeFont').addEventListener('click', (e) => {
    const isLarge = deviceFrame.classList.toggle('large-font');
    e.currentTarget.classList.toggle('active', isLarge);
    state.fontScale = isLarge ? 1.15 : 1;
    render();
  });

  document.getElementById('btnSafeArea').addEventListener('click', (e) => {
    const on = deviceFrame.classList.toggle('safe-area-on');
    e.currentTarget.classList.toggle('active', on);
  });

  // TabBar 切换
  function switchTab(tab, catalogDate = '') {
    state.catalogDate = catalogDate;
    state.activeTab = tab;
    state.activeScrub = null;
    const titles = {
      today: '咖啡余量',
      records: '饮用记录',
      catalog: '咖啡库',
      mine: '我的与设置'
    };
    navTitle.textContent = titles[tab] || '咖啡余量';
    document.querySelectorAll('.wx-tab').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('active', active);
      const img = btn.querySelector('img');
      const iconName = img.dataset.icon;
      img.src = `/assets/tabs/${iconName}${active ? '-active' : ''}.png`;
    });
    render();
  }

  document.querySelectorAll('.wx-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 构建今日快捷饮品芯片
  function getQuickChips() {
    const chips = [];
    const seen = new Set();
    for (const vId of repo.getFavoriteVariantIds()) {
      const f = catalogCore.findVariantById(COFFEE_CATALOG, vId);
      if (!f) continue;
      seen.add(vId);
      chips.push({
        variantId: vId,
        product: f.product,
        snapshot: catalogCore.createVariantSnapshot(f.product, f.variant, COFFEE_CATALOG.catalogVersion)
      });
      if (chips.length >= 4) break;
    }
    if (chips.length === 0) {
      const defaults = [
        'luckin_coconut_latte_large_iced_blend_2shot',
        'luckin_americano_large_iced_blend_2shot',
        'starbucks_americano_grande_iced_classic_3shot',
        'chagee_boya_large_iced_official'
      ];
      for (const vId of defaults) {
        const f = catalogCore.findVariantById(COFFEE_CATALOG, vId);
        if (!f) continue;
        chips.push({
          variantId: vId,
          product: f.product,
          snapshot: catalogCore.createVariantSnapshot(f.product, f.variant, COFFEE_CATALOG.catalogVersion)
        });
      }
    }
    return chips;
  }

  let latestTodayCurve = null;
  let latestMetabolismRecords = [];

  function renderToday() {
    const nowMs = Date.now();
    const utcOffset = time.getCurrentUtcOffsetMinutes(new Date(nowMs));
    const todayStr = time.formatDateKey(nowMs, utcOffset);
    const settings = repo.getSettings();
    const metRecords = repo.listRecordsForMetabolism(todayStr, utcOffset);
    const todayList = repo.listRecordsByDate(todayStr, utcOffset);

    const summary = metabolism.calculateDailySummary(metRecords, todayStr, nowMs, {
      ...settings,
      utcOffsetMinutes: utcOffset
    });
    const curve = metabolism.buildMetabolismCurve(metRecords, {
      dateStr: todayStr,
      nowMs,
      halfLifeHours: settings.halfLifeHours,
      spanHours: state.spanHours,
      sleepTime: settings.sleepTime,
      utcOffsetMinutes: utcOffset
    });

    latestTodayCurve = curve;
    latestMetabolismRecords = metRecords;
    const chips = getQuickChips();

    pageRoot.innerHTML = `
      <section class="card hero-card">
        <div class="row-between">
          <div>
            <div class="kicker">当前预计剩余咖啡因</div>
            <div class="muted num-tabular">计算时刻 ${time.formatTimeHHMM(nowMs, utcOffset)} · 半衰期假设 ${summary.halfLifeHours}h</div>
          </div>
          <button type="button" class="halflife-pill num-tabular" id="goMineBtn">H=${summary.halfLifeHours}h ⚙</button>
        </div>
        <div class="mg-hero-row num-tabular">
          <span class="mg-hero-num" id="heroRemainingMg">${summary.currentRemainingMg}</span>
          <span class="mg-hero-unit">mg</span>
        </div>
        ${summary.currentRangeMg ? `<div class="range-pill num-tabular">估算参考区间：${summary.currentRangeMg[0]}–${summary.currentRangeMg[1]} mg</div>` : ''}
        <div class="muted" style="margin-top:7px;">注：简化为记录时刻一次摄入的一阶消除预计剩余量，不代表血液浓度或医学实测值。</div>
        ${summary.sleepPrediction ? `
          <div class="sleep-strip num-tabular">
            <div>🌙 设定睡觉时间（${esc(summary.sleepPrediction.displayTimeLabel)}）预计剩余：<strong style="color:#B45309">${summary.sleepPrediction.remainingMg} mg</strong></div>
            <div class="muted">仅展示该时刻预计余量，不据此断言能否入睡。</div>
          </div>
        ` : ''}
      </section>

      <section class="card">
        <div class="split-2">
          <div class="split-col">
            <div class="muted">今日累计摄入</div>
            <div class="stat-num num-tabular" id="heroDailyIntakeMg">${summary.dailyIntakeMg} <span class="muted">mg</span></div>
            <div class="muted num-tabular">已计入 ${summary.countedTodayCount} 杯</div>
          </div>
          <div class="v-line"></div>
          <div class="split-col">
            <div class="muted">跨午夜前日残留</div>
            <div class="stat-num num-tabular">${summary.carryoverAtNowMg} <span class="muted">mg</span></div>
            <div class="muted num-tabular">今日零点残留 ${summary.carryoverAtDayStartMg} mg</div>
          </div>
        </div>
        ${(summary.uncountedTodayCount > 0 || summary.uncountedPastCount > 0) ? `
          <div class="uncounted-banner">ℹ️ 另有 ${summary.uncountedTodayCount || summary.uncountedPastCount} 条「待补充含量」的记录已保存，明确未计入估算。</div>
        ` : ''}
      </section>

      <section class="card">
        <div class="row-between">
          <div>
            <div class="kicker">代谢趋势曲线</div>
            <div class="muted num-tabular">${state.spanHours === 30 ? '今日 00:00 — 次日 06:00' : '今日 00:00 — 48 小时窗口'}</div>
          </div>
          <div class="seg-switch num-tabular">
            <button type="button" class="seg-btn ${state.spanHours === 30 ? 'active' : ''}" data-span="30">至次日6点</button>
            <button type="button" class="seg-btn ${state.spanHours === 48 ? 'active' : ''}" data-span="48">48小时</button>
          </div>
        </div>
        <div class="chart-legend">
          <span><i class="lg-line"></i>已发生</span>
          <span><i class="lg-line dashed"></i>未来预计</span>
          ${curve.hasUncertaintyBand ? '<span><i class="lg-band"></i>来源估算区间</span>' : ''}
          <span style="margin-left:auto;">拖动曲线查看时刻余量</span>
        </div>
        <canvas id="todayChartCanvas" class="chart-canvas"></canvas>
        <div id="scrubReadout" class="scrub-bar num-tabular" ${state.activeScrub ? '' : 'hidden'}></div>
      </section>

      <section class="card">
        <div class="row-between" style="margin-bottom:8px;">
          <div class="kicker">快速记录</div>
          <a href="#" id="goCatalogLink" style="color:#B45309;font-size:12px;font-weight:600;text-decoration:none;">浏览 ${COFFEE_CATALOG.brands.length} 品牌 ${COFFEE_CATALOG.products.length} 款饮品库 ›</a>
        </div>
        <div class="btn-row">
          <button type="button" class="btn-amber" id="btnPickBrandDrink">＋ 选择品牌咖啡记录</button>
          <button type="button" class="btn-outline" id="btnOpenCustom">自定义饮品</button>
        </div>
        <div class="quick-grid">
          ${chips.map((c, idx) => `
            <button type="button" class="quick-chip" data-qidx="${idx}">
              <div class="drink-wrap" style="font-weight:600;font-size:12.5px;color:#2C1A12;">${esc(c.snapshot.brandName)} · ${esc(c.snapshot.productName)}</div>
              <div class="muted num-tabular">${esc(c.snapshot.cupSize)}/${esc(c.snapshot.temperatureLabel)} · ${c.snapshot.baseCaffeineMg !== null ? c.snapshot.baseCaffeineMg + ' mg' : '待补充'}</div>
            </button>
          `).join('')}
        </div>
      </section>

      <section class="card">
        <div class="row-between" style="margin-bottom:6px;">
          <div class="kicker">今日饮用标记（${todayList.length}）</div>
          <a href="#" id="goRecordsLink" style="color:#B45309;font-size:12px;font-weight:600;text-decoration:none;">按日管理与补记 ›</a>
        </div>
        ${todayList.length === 0 ? '<div class="muted">今日暂无饮用记录。点击上方快捷芯片或咖啡库即可记录。</div>' : todayList.map((r) => `
          <div style="display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px solid #F0E7DC;">
            <span class="num-tabular" style="font-weight:700;color:#B45309;">${time.formatTimeHHMM(r.consumedAt, r.utcOffsetMinutes)}${r.consumedAt > nowMs ? ' · 计划' : ''}</span>
            <span class="drink-wrap" style="flex:1;font-weight:600;">${esc(r.snapshot.brandName)} · ${esc(r.snapshot.productName)} <small class="muted">(${esc(r.snapshot.cupSize)})</small></span>
            <span class="num-tabular" style="font-weight:700;">${r.countedInEstimate ? `+${r.caffeineMg} mg` : '<span class="evidence-badge badge-missing">未计入估算</span>'}</span>
          </div>
        `).join('')}
      </section>
    `;

    document.getElementById('goMineBtn').onclick = () => switchTab('mine');
    document.getElementById('goCatalogLink').onclick = (e) => { e.preventDefault(); switchTab('catalog'); };
    document.getElementById('btnPickBrandDrink').onclick = () => switchTab('catalog');
    document.getElementById('goRecordsLink').onclick = (e) => { e.preventDefault(); switchTab('records'); };
    document.getElementById('btnOpenCustom').onclick = () => openEditor({ mode: 'custom' });

    pageRoot.querySelectorAll('.seg-btn[data-span]').forEach((b) => {
      b.onclick = () => {
        state.spanHours = Number(b.dataset.span);
        render();
      };
    });

    pageRoot.querySelectorAll('.quick-chip').forEach((b) => {
      b.onclick = () => {
        const chip = chips[Number(b.dataset.qidx)];
        openEditor({
          mode: 'create',
          product: chip.product,
          variantId: chip.variantId,
          presetSnapshot: chip.snapshot
        });
      };
    });

    drawTodayCanvas();
    bindCanvasScrub();
  }

  function drawTodayCanvas() {
    const canvas = document.getElementById('todayChartCanvas');
    if (!canvas || !latestTodayCurve) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(240, Math.round(rect.width || 310));
    const height = Math.round(rect.height || 210);
    const dpr = window.devicePixelRatio || 2;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    chartRenderer.renderMetabolismCanvas(ctx, {
      width,
      height,
      curve: latestTodayCurve,
      activeScrub: state.activeScrub,
      fontScale: state.fontScale
    });

    const readout = document.getElementById('scrubReadout');
    if (readout) {
      if (state.activeScrub) {
        readout.hidden = false;
        const s = state.activeScrub;
        readout.innerHTML = `<strong>${esc(s.timeLabel)}</strong> · ${s.isFuture ? '预计剩余' : '当时剩余'} <strong>${s.remainingMg} mg</strong>${s.rangeMg ? `（区间 ${s.rangeMg[0]}–${s.rangeMg[1]} mg）` : ''}${s.snappedMarker ? `<div class="muted">饮用标记：${esc(s.snappedMarker.brandName)} ${esc(s.snappedMarker.productName)}</div>` : ''}`;
      } else {
        readout.hidden = true;
      }
    }
  }

  function bindCanvasScrub() {
    const canvas = document.getElementById('todayChartCanvas');
    if (!canvas) return;
    let dragging = false;

    const handlePoint = (clientX) => {
      const rect = canvas.getBoundingClientRect();
      const localX = clientX - rect.left;
      const ratio = chartRenderer.touchXToRatio(localX, rect.width, state.fontScale);
      state.activeScrub = metabolism.inspectCurveAtRatio(latestMetabolismRecords, latestTodayCurve, ratio);
      drawTodayCanvas();
    };

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      handlePoint(e.clientX);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      handlePoint(e.clientX);
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    }, { once: false });
  }

  function renderRecords() {
    const todayStr = time.formatDateKey(Date.now());
    const sel = state.selectedDate || todayStr;
    const list = repo.listRecordsByDate(sel);
    let sumMg = 0;
    let counted = 0;
    let uncounted = 0;
    const now = Date.now();
    list.forEach((r) => {
      if (r.consumedAt > now) return;
      if (r.countedInEstimate && typeof r.caffeineMg === 'number') {
        sumMg += r.caffeineMg;
        counted += 1;
      } else {
        uncounted += 1;
      }
    });

    pageRoot.innerHTML = `
      <section class="card">
        <div class="row-between num-tabular" style="align-items:center;">
          <button type="button" class="mini-btn" id="btnPrevDay">◀ 前一天</button>
          <input type="date" id="datePickerInput" value="${esc(sel)}" class="form-input" style="width:auto;font-weight:700;" />
          <button type="button" class="mini-btn" id="btnNextDay">后一天 ▶</button>
        </div>
        ${sel !== todayStr ? `<div style="text-align:center;margin-top:8px;"><button type="button" class="mini-btn primary" id="btnBackToday">回到今天 (${todayStr})</button></div>` : ''}
        <div class="row-between num-tabular" style="margin-top:10px;padding-top:8px;border-top:1px solid #EFE6DA;font-size:12.5px;">
          <span>当日摄入合计：<strong style="color:#B45309">${Math.round(sumMg * 10) / 10} mg</strong></span>
          <span>已计入 ${counted} 条${uncounted > 0 ? ` · 未计入估算 ${uncounted} 条` : ''}</span>
        </div>
      </section>

      <div class="btn-row" style="margin-bottom:12px;">
        <button type="button" class="btn-amber" id="btnRecGoCatalog">＋ 从咖啡库${sel === todayStr ? '新增' : '补记'}</button>
        <button type="button" class="btn-outline" id="btnRecCustom">自定义${sel === todayStr ? '记录' : '补记'}</button>
      </div>

      ${list.length === 0 ? `
        <section class="card" style="text-align:center;padding:28px 16px;">
          <div class="kicker">${esc(sel)} 暂无饮用记录</div>
          <div class="muted" style="margin-top:6px;">支持补记过去任意时间饮用的咖啡，跨午夜残留会自动计入曲线。</div>
        </section>
      ` : list.map((r, idx) => `
        <section class="card">
          <div class="row-between num-tabular" style="align-items:center;">
            <span style="background:#F3ECE2;padding:2px 8px;border-radius:6px;font-weight:700;">${time.formatTimeHHMM(r.consumedAt, r.utcOffsetMinutes)}${r.consumedAt > now ? ' · 计划' : ''}</span>
            <span class="evidence-badge badge-${esc(r.evidenceType)}">${esc(r.snapshot.evidenceLabel || '已记录')}</span>
            <span style="margin-left:auto;font-weight:800;font-size:17px;color:#B45309;">
              ${r.countedInEstimate ? `${r.caffeineMg} <small class="muted">mg</small>` : '<span class="evidence-badge badge-missing">未计入估算</span>'}
            </span>
          </div>
          <div class="drink-wrap" style="margin-top:8px;font-weight:700;font-size:15px;">${esc(r.snapshot.brandName)} · ${esc(r.snapshot.productName)}</div>
          <div class="muted num-tabular" style="margin-top:3px;">规格快照：${esc(r.snapshot.cupSize)} · ${esc(r.snapshot.temperatureLabel || '标准')} · ${esc(r.snapshot.beanOption)}</div>
          <div class="muted num-tabular">饮用份量：${r.servings} 份 × ${Math.round(r.consumedRatio * 100)}% 杯量</div>
          ${r.note ? `<div class="muted" style="margin-top:4px;background:#FAF6F0;padding:4px 8px;border-radius:6px;">备注：${esc(r.note)}</div>` : ''}
          <div class="rec-actions">
            <button type="button" class="mini-btn primary" data-repeat="${idx}">再次记录同款</button>
            <button type="button" class="mini-btn" data-edit="${idx}">编辑</button>
            <button type="button" class="mini-btn danger" data-del="${esc(r.id)}">删除</button>
          </div>
        </section>
      `).join('')}
    `;

    document.getElementById('btnPrevDay').onclick = () => { state.selectedDate = time.shiftDateKey(sel, -1); render(); };
    document.getElementById('btnNextDay').onclick = () => { state.selectedDate = time.shiftDateKey(sel, 1); render(); };
    document.getElementById('datePickerInput').onchange = (e) => { if (e.target.value) { state.selectedDate = e.target.value; render(); } };
    const backBtn = document.getElementById('btnBackToday');
    if (backBtn) backBtn.onclick = () => { state.selectedDate = todayStr; render(); };

    document.getElementById('btnRecGoCatalog').onclick = () => switchTab('catalog', sel);
    document.getElementById('btnRecCustom').onclick = () => openEditor({ mode: 'custom', defaultDateStr: sel });

    pageRoot.querySelectorAll('[data-repeat]').forEach((b) => {
      b.onclick = () => {
        const rec = list[Number(b.dataset.repeat)];
        openEditor({ mode: 'create', presetSnapshot: rec.snapshot, defaultDateStr: sel });
      };
    });
    pageRoot.querySelectorAll('[data-edit]').forEach((b) => {
      b.onclick = () => {
        const rec = list[Number(b.dataset.edit)];
        openEditor({ mode: 'edit', editingRecord: rec });
      };
    });
    pageRoot.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = () => {
        const res = repo.deleteRecord(b.dataset.del);
        if (!res.ok) {
          showToast(res.message);
          return;
        }
        showToast('已删除记录');
        render();
      };
    });
  }

  function renderCatalog() {
    const favIds = repo.getFavoriteVariantIds();
    const visibleBrands = state.brandGroup === 'all'
      ? COFFEE_CATALOG.brands
      : COFFEE_CATALOG.brands.filter((b) => b.brandGroup === state.brandGroup);
    const categories = (COFFEE_CATALOG.categories || []).filter((c) => c.productCount > 0);
    const brandGroups = COFFEE_CATALOG.brandGroups || [];

    const products = catalogCore.searchCatalogProducts(COFFEE_CATALOG, {
      brandGroup: state.brandGroup,
      brandId: state.brandId,
      category: state.category,
      keyword: state.keyword,
      evidenceType: state.evidenceType,
      favoritesOnly: state.favoritesOnly,
      favoriteVariantIds: favIds
    });

    const activeBrand = state.brandId !== 'all'
      ? COFFEE_CATALOG.brands.find((b) => b.brandId === state.brandId)
      : null;

    const evFilters = [
      { v: 'all', l: '全部来源' },
      { v: 'official', l: '官方公布' },
      { v: 'tested', l: '抽样实测' },
      { v: 'estimated', l: '配方估算' },
      { v: 'missing', l: '待补充' }
    ];

    pageRoot.innerHTML = `
      <section class="card" style="padding:11px 12px;">
        <div style="display:flex;gap:6px;align-items:center;">
          <input type="search" id="catSearchInput" class="search-input" placeholder="搜饮品/品牌/首字母：生椰、伯牙绝弦、byjx、低因…" value="${esc(state.keyword)}" />
          ${state.keyword ? '<button type="button" class="mini-btn" id="btnClearKw">清除</button>' : ''}
        </div>
        ${categories.length > 0 ? `
          <div class="h-scroll" style="margin-top:8px;margin-bottom:0;">
            <button type="button" class="pill-chip ${state.category === 'all' ? 'active' : ''}" data-cat="all">全部品类</button>
            ${categories.map((c) => `<button type="button" class="pill-chip ${state.category === c.categoryId ? 'active' : ''}" data-cat="${esc(c.categoryId)}">${esc(c.categoryLabel)}</button>`).join('')}
          </div>
        ` : ''}
        <div class="h-scroll" style="margin-top:6px;margin-bottom:0;">
          <button type="button" class="pill-chip ${state.favoritesOnly ? 'active' : ''}" id="btnFavFilter">★ 已收藏</button>
          ${evFilters.map((f) => `<button type="button" class="pill-chip ${state.evidenceType === f.v ? 'active' : ''}" data-ev="${f.v}">${f.l}</button>`).join('')}
        </div>
      </section>

      ${brandGroups.length > 0 ? `
        <div class="h-scroll" style="margin-bottom:6px;">
          <button type="button" class="pill-chip ${state.brandGroup === 'all' ? 'active' : ''}" data-bgroup="all">全部场景 (${COFFEE_CATALOG.brands.length})</button>
          ${brandGroups.map((g) => `
            <button type="button" class="pill-chip ${state.brandGroup === g.groupId ? 'active' : ''}" data-bgroup="${esc(g.groupId)}">
              ${esc(g.groupLabel)} (${g.brandCount})
            </button>
          `).join('')}
        </div>
      ` : ''}

      <div class="h-scroll">
        <button type="button" class="pill-chip ${state.brandId === 'all' ? 'active' : ''}" data-brand="all">全部 ${visibleBrands.length} 品牌</button>
        ${visibleBrands.map((b) => `
          <button type="button" class="pill-chip ${state.brandId === b.brandId ? 'active' : ''}" data-brand="${b.brandId}">
            ${esc(b.brandName)} (${b.productCount})
          </button>
        `).join('')}
      </div>

      ${activeBrand ? `
        <section class="card" style="background:#FCF8F2;padding:10px 12px;">
          <div class="row-between" style="cursor:pointer;" id="toggleBrandScope">
            <div class="drink-wrap">
              <strong>${esc(activeBrand.brandName)}（${esc(activeBrand.brandGroupLabel || '中国大陆')}）</strong>
              <div class="muted num-tabular">已核实 ${activeBrand.productCount} 款 · 数值覆盖 ${activeBrand.coveredVariantCount}/${activeBrand.variantCount} 规格</div>
            </div>
            <span style="color:#B45309;font-size:12px;font-weight:600;">${state.scopeExpanded ? '收起 ▲' : '核实说明 ▼'}</span>
          </div>
          ${state.scopeExpanded ? `
            <div class="muted" style="margin-top:8px;padding-top:8px;border-top:1px dashed #E3D6C5;">
              <div><strong>已核实范围：</strong>${esc(activeBrand.verifiedMenuScope)}</div>
              <div style="margin-top:4px;"><strong>补充说明：</strong>${esc(activeBrand.unverifiedMenuScope)}</div>
            </div>
          ` : ''}
        </section>
      ` : ''}

      <div class="row-between muted num-tabular" style="margin-bottom:8px;padding:0 2px;">
        <span>共匹配 ${products.length} 款饮品</span>
        <a href="#" id="catCustomLink" style="color:#B45309;font-weight:600;text-decoration:none;">未收录？自定义记录 ›</a>
      </div>

      ${products.length === 0 ? `
        <section class="card" style="text-align:center;padding:26px 14px;">
          <div class="kicker">未找到匹配的已收录饮品</div>
          <div class="muted" style="margin:6px 0 14px;">可重置筛选条件、尝试拼音首字母/英文名，或直接自定义记录。</div>
          <div style="display:flex;gap:8px;justify-content:center;">
            <button type="button" class="btn-outline" id="btnResetFilters">重置筛选</button>
            <button type="button" class="btn-amber" id="btnEmptyCustom">＋ 自定义记录</button>
          </div>
        </section>
      ` : products.map((p) => `
        <section class="card prod-item" data-pid="${esc(p.productId)}">
          <div class="prod-head">
            <div class="drink-wrap" style="flex:1;">
              <div class="muted" style="font-weight:600;">
                ${esc(p.brandName)}
                <span style="background:#F3ECE2;color:#6B5344;padding:1px 6px;border-radius:4px;font-size:10.5px;">${esc(p.categoryLabel)}</span>
                ${p.isSeasonal ? `<span style="background:#F6ECE1;color:#92400E;padding:1px 6px;border-radius:4px;font-size:10.5px;">季节限定 · ${esc(p.saleStatusLabel)}</span>` : ''}
                ${p.hasFavorite ? '<span style="color:#D97706;">★</span>' : ''}
              </div>
              <div style="font-weight:700;font-size:15px;margin-top:2px;">${esc(p.productName)}</div>
              ${p.productNameEn ? `<div class="muted" style="font-size:11px;">${esc(p.productNameEn)}</div>` : ''}
            </div>
            <div style="text-align:right;flex-shrink:0;" class="num-tabular">
              <div class="prod-mg">${p.defaultVariant.caffeineMg !== null ? `${p.defaultVariant.caffeineMg} <small class="muted">mg/份</small>` : '待补充'}</div>
              <div style="margin-top:4px;"><span class="evidence-badge badge-${esc(p.defaultVariant.evidenceType)}">${esc(p.defaultVariant.evidenceLabel)}</span></div>
            </div>
          </div>
          <div class="row-between" style="margin-top:8px;padding-top:8px;border-top:1px solid #F2E9DF;align-items:center;">
            <span class="muted drink-wrap" style="flex:1;">${esc(p.defaultVariant.cupSize)} / ${esc(p.defaultVariant.temperatureLabel)} / ${esc(p.defaultVariant.beanOption)}（${p.variants.length}种规格）</span>
            <button type="button" class="mini-btn primary" data-quicklog="${esc(p.productId)}">记一杯</button>
          </div>
        </section>
      `).join('')}
    `;

    const searchEl = document.getElementById('catSearchInput');
    searchEl.oninput = (e) => {
      state.keyword = e.target.value;
      const pos = e.target.selectionStart;
      renderCatalog();
      const nextInput = document.getElementById('catSearchInput');
      if (nextInput) {
        nextInput.focus();
        try { nextInput.setSelectionRange(pos, pos); } catch (_) {}
      }
    };
    const clearBtn = document.getElementById('btnClearKw');
    if (clearBtn) clearBtn.onclick = () => { state.keyword = ''; renderCatalog(); };

    document.getElementById('btnFavFilter').onclick = () => { state.favoritesOnly = !state.favoritesOnly; renderCatalog(); };
    pageRoot.querySelectorAll('[data-ev]').forEach((b) => {
      b.onclick = () => { state.evidenceType = b.dataset.ev; renderCatalog(); };
    });
    pageRoot.querySelectorAll('[data-cat]').forEach((b) => {
      b.onclick = () => { state.category = b.dataset.cat; renderCatalog(); };
    });
    pageRoot.querySelectorAll('[data-bgroup]').forEach((b) => {
      b.onclick = () => {
        const nextGroup = b.dataset.bgroup;
        state.brandGroup = nextGroup;
        if (nextGroup !== 'all' && state.brandId !== 'all') {
          const curBrand = COFFEE_CATALOG.brands.find((x) => x.brandId === state.brandId);
          if (!curBrand || curBrand.brandGroup !== nextGroup) {
            state.brandId = 'all';
          }
        }
        state.scopeExpanded = false;
        renderCatalog();
      };
    });
    pageRoot.querySelectorAll('[data-brand]').forEach((b) => {
      b.onclick = () => { state.brandId = b.dataset.brand; state.scopeExpanded = false; renderCatalog(); };
    });
    const scopeToggle = document.getElementById('toggleBrandScope');
    if (scopeToggle) scopeToggle.onclick = () => { state.scopeExpanded = !state.scopeExpanded; renderCatalog(); };

    document.getElementById('catCustomLink').onclick = (e) => { e.preventDefault(); openEditor({ mode: 'custom' }); };
    const resetBtn = document.getElementById('btnResetFilters');
    if (resetBtn) {
      resetBtn.onclick = () => {
        state.brandGroup = 'all';
        state.brandId = 'all';
        state.category = 'all';
        state.evidenceType = 'all';
        state.favoritesOnly = false;
        state.keyword = '';
        renderCatalog();
      };
    }
    const emptyCustom = document.getElementById('btnEmptyCustom');
    if (emptyCustom) emptyCustom.onclick = () => openEditor({ mode: 'custom' });

    pageRoot.querySelectorAll('[data-quicklog]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const prod = COFFEE_CATALOG.products.find((x) => x.productId === b.dataset.quicklog);
        openEditor({ mode: 'create', product: prod, variantId: prod.variants[0].variantId });
      };
    });

    pageRoot.querySelectorAll('.prod-item').forEach((card) => {
      card.onclick = () => {
        const prod = COFFEE_CATALOG.products.find((x) => x.productId === card.dataset.pid);
        if (!prod) return;
        const resolved = catalogCore.resolveVariantSelection(prod, {});
        state.detailProduct = prod;
        state.detailVariant = resolved.selectedVariant;
        renderDetailModal();
      };
    });
  }

  function renderDetailModal() {
    if (!state.detailProduct || !state.detailVariant) {
      modalRoot.innerHTML = '';
      return;
    }
    const prod = state.detailProduct;
    const v = state.detailVariant;
    const resolved = catalogCore.resolveVariantSelection(prod, { variantId: v.variantId });
    const opts = resolved.options;
    const isFav = repo.getFavoriteVariantIds().includes(v.variantId);
    const prov = v.provenance || {};

    modalRoot.innerHTML = `
      <div class="sheet-mask" id="detailMask">
        <div class="sheet-panel" onclick="event.stopPropagation()">
          <div class="sheet-top">
            <div class="drink-wrap">
              <div class="muted">${esc(prod.brandName)} · 中国大陆菜单</div>
              <div style="font-size:16px;">${esc(prod.productName)}</div>
            </div>
            <button type="button" class="mini-btn" id="closeDetailBtn">✕</button>
          </div>
          <div class="sheet-scroll">
            ${opts.cupSizes.length > 1 ? `
              <div class="muted" style="font-weight:600;">杯型</div>
              <div class="opt-row">
                ${opts.cupSizes.map((c) => `<button type="button" class="opt-btn ${v.cupSize === c ? 'active' : ''}" data-sdim="cupSize" data-sval="${esc(c)}">${esc(c)}</button>`).join('')}
              </div>
            ` : ''}
            ${opts.temperatures.length > 1 ? `
              <div class="muted" style="font-weight:600;">冷热</div>
              <div class="opt-row">
                ${opts.temperatures.map((t) => `<button type="button" class="opt-btn ${v.temperature === t.value ? 'active' : ''}" data-sdim="temperature" data-sval="${esc(t.value)}">${esc(t.label)}</button>`).join('')}
              </div>
            ` : ''}
            ${opts.beanOptions.length > 1 ? `
              <div class="muted" style="font-weight:600;">咖啡豆 / 基底</div>
              <div class="opt-row">
                ${opts.beanOptions.map((b) => `<button type="button" class="opt-btn ${v.beanOption === b ? 'active' : ''}" data-sdim="beanOption" data-sval="${esc(b)}">${esc(b)}</button>`).join('')}
              </div>
            ` : ''}

            <div class="card num-tabular" style="margin-bottom:10px;">
              <div class="row-between">
                <div>
                  <div class="muted">${esc(v.cupSize)}${v.volumeMl ? ` (约${v.volumeMl}mL)` : ''} · ${esc(v.temperatureLabel)} · ${esc(v.beanOption)}${v.shotCount ? ` · ${v.shotCount}份浓缩` : ''}</div>
                  ${v.caffeineMg !== null ? `
                    <div style="font-size:26px;font-weight:800;color:#B45309;margin-top:4px;">${v.caffeineMg} <span style="font-size:13px;color:#6B5344;">mg/份</span></div>
                    ${v.caffeineRangeMg ? `<div class="muted" style="color:#92400E;">有依据参考范围：${v.caffeineRangeMg[0]}–${v.caffeineRangeMg[1]} mg</div>` : ''}
                  ` : `<div style="font-size:15px;font-weight:700;color:#766458;margin-top:6px;">含量待补充（暂未计入数值估算）</div>`}
                </div>
                <span class="evidence-badge badge-${esc(v.evidenceType)}">${esc(v.evidenceLabel)}</span>
              </div>
              ${prod.isSeasonal ? `<div class="muted" style="margin-top:6px;padding-top:6px;border-top:1px dashed #EAE0D5;">季节限定状态：${esc(prod.saleStatusLabel)} · 采集核实日 ${esc(prod.collectedAt)}</div>` : ''}
            </div>

            <div class="card" style="margin-bottom:10px;font-size:12px;">
              <div style="font-weight:700;margin-bottom:5px;">数据溯源与计算依据</div>
              <div><strong>来源：</strong>${esc(prov.sourceTitle)}（${esc(prov.publishedAt)}${prov.isHistoricalSample ? ' · 历史抽样参考' : ''}）</div>
              ${prov.applicableSpec ? `<div><strong>适用规格：</strong>${esc(prov.applicableSpec)}</div>` : ''}
              ${prov.rawValue !== null ? `<div class="num-tabular"><strong>原始标示：</strong>${prov.rawValue} ${esc(prov.rawUnit)}${prov.sampleMassG ? `（样品净重 ${prov.sampleMassG}g）` : ''}</div>` : ''}
              ${prov.calculationNote ? `<div><strong>换算/估算：</strong>${esc(prov.calculationNote)}</div>` : ''}
              ${prov.missingReason ? `<div><strong>待补充说明：</strong>${esc(prov.missingReason)}</div>` : ''}
              ${prov.sourceUrl ? `<div style="margin-top:6px;"><button type="button" class="mini-btn primary" id="copyProvUrl">复制来源链接</button></div>` : ''}
            </div>

            ${prov.supplementaryLabRef ? `
              <div class="card" style="background:#F7F9FC;border-color:#DAE4F0;font-size:12px;margin-bottom:4px;">
                <div style="font-weight:700;margin-bottom:4px;">补充抽检参考（未直接折算每杯毫克数）</div>
                <div><strong>报告：</strong>${esc(prov.supplementaryLabRef.title)}（${esc(prov.supplementaryLabRef.publishedAt)}）</div>
                <div class="num-tabular"><strong>实测浓度：</strong>${prov.supplementaryLabRef.rawValue} ${esc(prov.supplementaryLabRef.rawUnit)}</div>
                <div><strong>条件：</strong>${esc(prov.supplementaryLabRef.sampleCondition)}</div>
                <div><strong>说明：</strong>${esc(prov.supplementaryLabRef.note)}</div>
              </div>
            ` : ''}
          </div>
          <div class="sheet-foot">
            <button type="button" class="btn-outline" id="toggleFavDetailBtn">${isFav ? '★ 已收藏规格' : '☆ 收藏规格'}</button>
            <button type="button" class="btn-amber" id="logFromDetailBtn">以此规格记录饮用</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('detailMask').onclick = () => { state.detailProduct = null; renderDetailModal(); };
    document.getElementById('closeDetailBtn').onclick = () => { state.detailProduct = null; renderDetailModal(); };
    modalRoot.querySelectorAll('[data-sdim]').forEach((b) => {
      b.onclick = () => {
        const next = catalogCore.resolveVariantSelection(prod, {
          cupSize: v.cupSize,
          temperature: v.temperature,
          beanOption: v.beanOption,
          [b.dataset.sdim]: b.dataset.sval,
          changedDim: b.dataset.sdim
        });
        state.detailVariant = next.selectedVariant;
        renderDetailModal();
      };
    });
    const copyBtn = document.getElementById('copyProvUrl');
    if (copyBtn) copyBtn.onclick = () => copyText(prov.sourceUrl, '已复制来源链接');

    document.getElementById('toggleFavDetailBtn').onclick = () => {
      const saved = repo.toggleFavorite(v.variantId);
      if (!saved.ok) return showToast(saved.message);
      renderDetailModal();
      renderCatalog();
    };
    document.getElementById('logFromDetailBtn').onclick = () => {
      state.detailProduct = null;
      openEditor({ mode: 'create', product: prod, variantId: v.variantId });
    };
  }

  function renderMine() {
    const settings = repo.getSettings();
    const meta = repo.getMeta();
    const efsa = COFFEE_CATALOG.efsaReference;
    const otaCfg = catalogOta.getOtaConfig(browserStorageAdapter, BUILTIN_CATALOG);
    const totalVars = (COFFEE_CATALOG.products || []).reduce((acc, p) => acc + (p.variants || []).length, 0);

    pageRoot.innerHTML = `
      <section class="card">
        <div class="row-between" style="align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="kicker" style="margin-bottom:0;">饮品库免发版热更新（OTA / 补丁）</div>
          <span class="evidence-badge ${activeCatalogState.isOtaActive ? 'badge-official' : 'badge-estimated'}">
            ${activeCatalogState.isOtaActive ? '已热更' : '内置库'} · v${esc(COFFEE_CATALOG.catalogVersion)}
          </span>
        </div>
        <div class="muted num-tabular" style="margin-top:6px;">
          当前收录 <strong>${COFFEE_CATALOG.brands.length}</strong> 品牌 · <strong>${COFFEE_CATALOG.products.length}</strong> 款饮品 · <strong>${totalVars}</strong> 规格
        </div>
        ${otaCfg.lastStatus ? `<div class="muted" style="margin-top:3px;">状态：${esc(otaCfg.lastStatus)}</div>` : ''}
        <div class="btn-row" style="margin-top:10px;">
          <button type="button" class="btn-amber" id="btnPreviewCheckOta" ${state.otaChecking ? 'disabled' : ''}>
            ${state.otaChecking ? '正在检查…' : '立即检查更新'}
          </button>
          ${activeCatalogState.isOtaActive ? `<button type="button" class="btn-outline" id="btnPreviewResetOta">恢复内置库</button>` : ''}
        </div>
        <div style="margin-top:8px;">
          <input type="text" class="form-input" id="previewOtaSrcInput" placeholder="可选：填入 owner/repo 或留空使用本地 /ota/manifest.json" value="${esc(state.otaSourceDraft)}" />
        </div>
      </section>

      <section class="card">
        <div class="kicker">个人代谢假设参数</div>
        <div class="muted">无需登录，所有设置保存在当前设备本机。半衰期为计算假设，个体差异显著。</div>
        <div class="row-between num-tabular" style="margin-top:12px;align-items:center;">
          <span style="font-weight:600;">咖啡因消除半衰期 H</span>
          <strong style="color:#B45309;font-size:16px;" id="hlValLabel">${settings.halfLifeHours} 小时</strong>
        </div>
        <input type="range" min="2" max="10" step="0.5" value="${settings.halfLifeHours}" id="hlRangeInput" style="width:100%;accent-color:#D97706;margin:8px 0;" />
        <div class="row-between" style="margin-top:8px;align-items:center;">
          <div>
            <div style="font-weight:600;font-size:13px;">可选睡觉时间参考线</div>
            <div class="muted">仅展示预计余量，不据此断言能否入睡</div>
          </div>
          <input type="time" id="sleepTimeInput" value="${esc(settings.sleepTime)}" class="form-input" style="width:116px;" />
        </div>
        ${settings.sleepTime ? `<div style="margin-top:6px;"><button type="button" class="mini-btn" id="clearSleepBtn">关闭睡觉时间参考</button></div>` : ''}
      </section>

      <section class="card">
        <div class="kicker">本机数据备份与恢复</div>
        <div class="muted num-tabular" style="margin-bottom:10px;">已存 ${meta.totalRecords} 条记录 · ${meta.months.length} 个按月分块 · 协议 v${meta.schemaVersion}</div>
        <div class="btn-row" style="margin-bottom:10px;">
          <button type="button" class="btn-amber" id="btnExportJson">生成并复制 JSON 备份</button>
          <button type="button" class="btn-outline" id="btnPasteJson">读取刚导出的备份</button>
        </div>
        ${state.exportedJson ? `<textarea class="json-box" readonly>${esc(state.exportedJson)}</textarea>` : ''}
        <div style="margin-top:10px;">
          <div class="muted" style="font-weight:600;margin-bottom:4px;">粘贴 JSON 备份执行导入预览与恢复</div>
          <textarea class="json-box" id="importJsonTextarea" placeholder="粘贴带版本号的 caffeine-miniapp-backup JSON…">${esc(state.importText)}</textarea>
          <div style="margin-top:6px;"><button type="button" class="btn-outline" id="btnPreviewBackup" style="width:100%;">校验并预览备份内容</button></div>
        </div>
        ${state.importPreview ? (
          state.importPreview.valid ? `
            <div class="card num-tabular" style="margin-top:8px;background:#F4F9F5;border-color:#C8E2CE;font-size:12px;">
              <div style="font-weight:700;color:#1B653E;">✅ 备份校验通过 (v${state.importPreview.summary.backupVersion})</div>
              <div>唯一有效记录：${state.importPreview.summary.uniqueRecordCount} 条（文件内去重 ${state.importPreview.summary.duplicateInBackupCount} 条，新增 ${state.importPreview.summary.newRecordCount} 条）</div>
              <div class="btn-row" style="margin-top:8px;">
                <button type="button" class="btn-amber" id="btnRestoreMerge">去重合并导入</button>
                <button type="button" class="btn-outline" id="btnRestoreReplace">全量覆盖恢复</button>
              </div>
            </div>
          ` : `
            <div class="card" style="margin-top:8px;background:#FDECE9;border-color:#F5C8C0;color:#A63A2B;font-size:12px;">
              <strong>❌ 备份校验未通过（现有数据未改动）：</strong> ${esc(state.importPreview.errors.join('；'))}
            </div>
          `
        ) : ''}
        <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #E5D7C8;">
          <button type="button" class="btn-danger" id="btnClearAll">清空本机全部饮用记录</button>
        </div>
      </section>

      <section class="card" style="font-size:12.5px;">
        <div class="kicker">计算说明与 EFSA 科学参考</div>
        <div class="num-tabular" style="margin:6px 0;padding:6px 10px;background:#FAF6F0;border:1px solid #E5DACB;border-radius:8px;font-weight:700;color:#B45309;">
          R(t) = Σ Dᵢ × 2^(-(t − tᵢ) / H)（仅 tᵢ ≤ t）
        </div>
        <div class="muted">首版简化为记录时刻一次摄入，不模拟吸收过程；午夜仅重置今日摄入量，不清空体内残留。内置咖啡库版本 ${esc(COFFEE_CATALOG.catalogVersion)}（${COFFEE_CATALOG.brands.length} 个品牌或集合）。</div>
        <div style="margin-top:8px;padding:8px 10px;background:#FCF8F2;border:1px solid #EAE0D5;border-radius:8px;">
          <div style="font-weight:700;">EFSA 咖啡因风险评估科普资料 (2015)</div>
          <div class="muted" style="margin-top:3px;">${esc(efsa.summary)}</div>
          <div style="margin-top:6px;"><button type="button" class="mini-btn primary" id="btnCopyEfsa">复制 EFSA 资料链接</button></div>
        </div>
      </section>
    `;

    const otaSrcInput = document.getElementById('previewOtaSrcInput');
    if (otaSrcInput) {
      otaSrcInput.oninput = (e) => {
        state.otaSourceDraft = e.target.value;
      };
    }
    document.getElementById('btnPreviewCheckOta').onclick = async () => {
      state.otaChecking = true;
      renderMine();
      try {
        catalogOta.saveOtaConfig(browserStorageAdapter, { customSource: state.otaSourceDraft });
        const res = await catalogOta.checkAndApplyRemoteOta({
          adapter: browserStorageAdapter,
          builtInCatalog: BUILTIN_CATALOG,
          currentCatalog: COFFEE_CATALOG,
          httpGet: previewHttpGet,
          force: true,
          extraManifestUrls: ['/ota/manifest.json']
        });
        syncActiveCatalogState();
        if (res.ok && res.updated) {
          showToast(`已热更至 v${res.summary.toVersion}（新增 ${res.summary.addedProducts} 款）`);
          render();
          return;
        }
        showToast(res.ok ? `当前已是最新 v${res.activeVersion}` : res.message);
      } finally {
        state.otaChecking = false;
        renderMine();
      }
    };
    const resetOtaBtn = document.getElementById('btnPreviewResetOta');
    if (resetOtaBtn) {
      resetOtaBtn.onclick = () => {
        catalogOta.resetToBuiltInCatalog(browserStorageAdapter, BUILTIN_CATALOG);
        syncActiveCatalogState();
        showToast(`已恢复内置版本 v${BUILTIN_CATALOG.catalogVersion}`);
        render();
      };
    }

    document.getElementById('hlRangeInput').onchange = (e) => {
      const saved = repo.saveSettings({ halfLifeHours: Number(e.target.value) });
      showToast(saved.ok ? `半衰期已设为 ${e.target.value}h` : saved.message);
      renderMine();
    };
    document.getElementById('sleepTimeInput').onchange = (e) => {
      const saved = repo.saveSettings({ sleepTime: e.target.value });
      showToast(saved.ok ? `睡觉参考时刻 ${e.target.value}` : saved.message);
      renderMine();
    };
    const clearSleepBtn = document.getElementById('clearSleepBtn');
    if (clearSleepBtn) clearSleepBtn.onclick = () => {
      const res = repo.saveSettings({ sleepTime: '' });
      if (!res.ok) showToast(res.message);
      renderMine();
    };

    document.getElementById('btnExportJson').onclick = () => {
      const exp = backup.exportBackupJson(repo);
      state.exportedJson = exp.json;
      copyText(exp.json, `已复制 ${exp.recordCount} 条记录备份`);
      renderMine();
    };
    document.getElementById('btnPasteJson').onclick = () => {
      state.importText = virtualClipboard || state.exportedJson;
      state.importPreview = backup.previewBackupImport(state.importText, repo.listAllRecords());
      renderMine();
    };
    document.getElementById('importJsonTextarea').oninput = (e) => {
      state.importText = e.target.value;
      state.importPreview = null;
    };
    document.getElementById('btnPreviewBackup').onclick = () => {
      state.importPreview = backup.previewBackupImport(state.importText, repo.listAllRecords());
      renderMine();
    };
    const mergeBtn = document.getElementById('btnRestoreMerge');
    if (mergeBtn) mergeBtn.onclick = () => {
      const res = backup.applyBackupRestore(repo, state.importPreview, 'merge');
      if (!res.ok) return showToast(res.message);
      state.importPreview = null;
      state.importText = '';
      showToast('已完成去重合并');
      renderMine();
    };
    const repBtn = document.getElementById('btnRestoreReplace');
    if (repBtn) repBtn.onclick = () => {
      const res = backup.applyBackupRestore(repo, state.importPreview, 'replace');
      if (!res.ok) return showToast(res.message);
      state.importPreview = null;
      state.importText = '';
      showToast('已完成覆盖恢复');
      renderMine();
    };
    document.getElementById('btnClearAll').onclick = () => {
      const res = repo.clearAllRecords();
      showToast(res.ok ? '已清空本机记录' : res.message);
      renderMine();
    };
    document.getElementById('btnCopyEfsa').onclick = () => copyText(efsa.url, '已复制 EFSA 资料链接');
  }

  // 打开新增/编辑/自定义记录弹窗
  function openEditor({ mode = 'create', product = null, variantId = '', presetSnapshot = null, editingRecord = null, defaultDateStr = state.catalogDate || '' }) {
    const nowMs = Date.now();
    const utcOffset = time.getCurrentUtcOffsetMinutes(new Date(nowMs));
    let isCustom = mode === 'custom';
    let selectedVariant = null;
    let snapshot = presetSnapshot;

    if (mode === 'edit' && editingRecord) {
      snapshot = editingRecord.snapshot;
      isCustom = Boolean(snapshot.isCustom);
      state.editor = {
        mode: 'edit',
        id: editingRecord.id,
        original: editingRecord,
        product: null,
        isCustom,
        selectedVariant: null,
        snapshot,
        customName: isCustom ? snapshot.productName : '',
        customBrand: isCustom ? snapshot.brandName : '自定义饮品',
        customMg: isCustom && snapshot.baseCaffeineMg !== null ? String(snapshot.baseCaffeineMg) : '',
        customRangeMg: isCustom ? snapshot.baseRangeMg || null : null,
        customCalcNote: isCustom ? snapshot.calculationNote || '' : '',
        customBeanOption: isCustom ? snapshot.beanOption || '自定义' : '自定义',
        selectedRecipeIds: [],
        saveAsTemplate: false,
        servings: editingRecord.servings || 1,
        consumedRatio: editingRecord.consumedRatio || 1,
        dateStr: time.formatDateKey(editingRecord.consumedAt, editingRecord.utcOffsetMinutes ?? utcOffset),
        timeStr: time.formatTimeHHMM(editingRecord.consumedAt, editingRecord.utcOffsetMinutes ?? utcOffset),
        note: editingRecord.note || ''
      };
    } else if (product) {
      const resolved = catalogCore.resolveVariantSelection(product, { variantId });
      selectedVariant = resolved.selectedVariant;
      snapshot = catalogCore.createVariantSnapshot(product, selectedVariant, COFFEE_CATALOG.catalogVersion);
      state.editor = {
        mode: 'create',
        product,
        isCustom: false,
        selectedVariant,
        snapshot,
        customName: '',
        customBrand: '自定义饮品',
        customMg: '',
        customRangeMg: null,
        customCalcNote: '',
        customBeanOption: '自定义',
        selectedRecipeIds: [],
        saveAsTemplate: false,
        servings: 1,
        consumedRatio: 1,
        dateStr: defaultDateStr || time.formatDateKey(nowMs, utcOffset),
        timeStr: time.formatTimeHHMM(nowMs, utcOffset),
        note: ''
      };
    } else {
      state.editor = {
        mode,
        product: null,
        isCustom: isCustom || Boolean(snapshot && snapshot.isCustom),
        selectedVariant: null,
        snapshot,
        customName: snapshot && snapshot.isCustom ? snapshot.productName : '',
        customBrand: snapshot && snapshot.isCustom ? snapshot.brandName : '自定义饮品',
        customMg: snapshot && snapshot.isCustom && snapshot.baseCaffeineMg !== null ? String(snapshot.baseCaffeineMg) : '',
        customRangeMg: snapshot && snapshot.isCustom ? snapshot.baseRangeMg || null : null,
        customCalcNote: snapshot && snapshot.isCustom ? snapshot.calculationNote || '' : '',
        customBeanOption: snapshot && snapshot.isCustom ? snapshot.beanOption || '自定义' : '自定义',
        selectedRecipeIds: [],
        saveAsTemplate: false,
        servings: 1,
        consumedRatio: 1,
        dateStr: defaultDateStr || time.formatDateKey(nowMs, utcOffset),
        timeStr: time.formatTimeHHMM(nowMs, utcOffset),
        note: ''
      };
    }
    renderEditorModal();
  }

  function renderEditorModal() {
    const ed = state.editor;
    if (!ed) {
      modalRoot.innerHTML = '';
      return;
    }

    let baseMg = null;
    let baseRange = null;
    if (ed.isCustom) {
      const raw = String(ed.customMg || '').trim();
      if (raw !== '' && Number.isFinite(Number(raw))) {
        baseMg = Number(raw);
        baseRange = ed.customRangeMg || null;
      }
    } else if (ed.snapshot) {
      baseMg = ed.snapshot.baseCaffeineMg;
      baseRange = ed.snapshot.baseRangeMg;
    }
    const dose = metabolism.calculateActualDose({
      baseCaffeineMg: baseMg,
      baseRangeMg: baseRange,
      servings: ed.servings,
      consumedRatio: ed.consumedRatio
    });

    const opts = ed.product ? catalogCore.resolveVariantSelection(ed.product, { variantId: ed.selectedVariant.variantId }).options : null;
    const isSoe = !ed.isCustom && catalogCore.isSoeVariant(ed.selectedVariant || ed.snapshot);
    const savedTemplates = ed.isCustom && typeof repo.listCustomTemplates === 'function' ? repo.listCustomTemplates() : [];
    const recipeEst = ed.isCustom && ed.selectedRecipeIds && ed.selectedRecipeIds.length > 0
      ? catalogCore.computeCustomRecipeEstimate(ed.selectedRecipeIds)
      : null;

    modalRoot.innerHTML = `
      <div class="sheet-mask" id="editorMask">
        <div class="sheet-panel" onclick="event.stopPropagation()">
          <div class="sheet-top">
            <span>${ed.mode === 'edit' ? '编辑饮用记录' : '记录咖啡摄入'}</span>
            <button type="button" class="mini-btn" id="closeEditorBtn">✕</button>
          </div>
          <div class="sheet-scroll">
            ${!ed.isCustom && ed.snapshot ? `
              <div class="card" style="margin-bottom:10px;">
                <div class="row-between">
                  <div class="drink-wrap"><strong>${esc(ed.snapshot.brandName)} · ${esc(ed.snapshot.productName)}</strong></div>
                  <span class="evidence-badge badge-${esc(ed.snapshot.evidenceType)}">${esc(ed.snapshot.evidenceLabel)}</span>
                </div>
                <div class="muted">${esc(ed.snapshot.cupSize)} · ${esc(ed.snapshot.temperatureLabel)} · ${esc(ed.snapshot.beanOption)}</div>
              </div>
              ${opts && opts.cupSizes.length > 1 ? `
                <div class="muted">杯型</div>
                <div class="opt-row">
                  ${opts.cupSizes.map((c) => `<button type="button" class="opt-btn ${ed.selectedVariant.cupSize === c ? 'active' : ''}" data-edim="cupSize" data-eval="${esc(c)}">${esc(c)}</button>`).join('')}
                </div>
              ` : ''}
              ${opts && opts.temperatures.length > 1 ? `
                <div class="muted">冷热</div>
                <div class="opt-row">
                  ${opts.temperatures.map((t) => `<button type="button" class="opt-btn ${ed.selectedVariant.temperature === t.value ? 'active' : ''}" data-edim="temperature" data-eval="${esc(t.value)}">${esc(t.label)}</button>`).join('')}
                </div>
              ` : ''}
              ${opts && opts.beanOptions.length > 1 ? `
                <div class="muted">咖啡豆 / 基底</div>
                <div class="opt-row">
                  ${opts.beanOptions.map((b) => `<button type="button" class="opt-btn ${ed.selectedVariant.beanOption === b ? 'active' : ''}" data-edim="beanOption" data-eval="${esc(b)}">${esc(b)}</button>`).join('')}
                </div>
              ` : ''}
            ` : `
              ${savedTemplates.length > 0 ? `
                <div style="margin-bottom:10px;">
                  <div class="muted" style="font-weight:600;margin-bottom:4px;">常喝自定义模板</div>
                  <div class="opt-row">
                    ${savedTemplates.map((t, idx) => `<button type="button" class="opt-btn" data-tplidx="${idx}">${esc(t.snapshot.productName)}${t.snapshot.baseCaffeineMg !== null ? ` · ${t.snapshot.baseCaffeineMg}mg` : ''}</button>`).join('')}
                  </div>
                </div>
              ` : ''}
              <div style="margin-bottom:10px;">
                <div class="muted" style="font-weight:600;margin-bottom:4px;">自定义饮品名称（必填）</div>
                <input type="text" id="edCustomName" class="form-input" placeholder="如：门店当月联名拿铁 / 手冲瑰夏" value="${esc(ed.customName)}" />
              </div>
              <div style="margin-bottom:10px;">
                <div class="muted" style="font-weight:600;margin-bottom:4px;">品牌或来源（选填）</div>
                <input type="text" id="edCustomBrand" class="form-input" placeholder="如：瑞幸 / Manner / 独立咖啡馆" value="${esc(ed.customBrand)}" />
              </div>
              <div class="card" style="margin-bottom:10px;padding:8px 10px;background:#FFFDF9;">
                <div class="muted" style="font-weight:600;margin-bottom:6px;color:#5C4436;">⚡ 首发新品配方速算（点选基底自动算毫克与区间）</div>
                <div class="opt-row" style="margin-bottom:2px;">
                  ${catalogCore.CUSTOM_RECIPE_BLOCKS.map((b) => `
                    <button type="button" class="opt-btn ${(ed.selectedRecipeIds || []).includes(b.id) ? 'active' : ''}" data-rblock="${esc(b.id)}" style="font-size:11.5px;padding:4px 8px;">${esc(b.label)} ${b.mg}mg</button>
                  `).join('')}
                </div>
                ${recipeEst ? `<div class="muted" style="margin-top:4px;color:#92400E;font-size:11.5px;">${esc(recipeEst.formulaText)}</div>` : ''}
              </div>
              <div style="margin-bottom:10px;">
                <div class="muted" style="font-weight:600;margin-bottom:4px;">单份咖啡因含量 mg（可速算填入或手填）</div>
                <input type="number" id="edCustomMg" class="form-input num-tabular" placeholder="留空则保存记录但标记「未计入估算」" value="${esc(ed.customMg)}" />
                ${ed.mode !== 'edit' ? `
                  <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;color:#5C4436;cursor:pointer;">
                    <input type="checkbox" id="edSaveTplChk" ${ed.saveAsTemplate ? 'checked' : ''} style="accent-color:#D97706;" />
                    同时保存为「常喝自定义模板」
                  </label>
                ` : ''}
              </div>
            `}

            <div class="muted" style="font-weight:600;">饮用份数</div>
            <div class="opt-row num-tabular">
              ${[0.5, 1, 1.5, 2].map((s) => `<button type="button" class="opt-btn ${ed.servings === s ? 'active' : ''}" data-serv="${s}">${s} 份</button>`).join('')}
            </div>

            <div class="muted" style="font-weight:600;">实际喝掉单杯比例</div>
            <div class="opt-row">
              ${[{ l: '整杯', v: 1 }, { l: '3/4杯', v: 0.75 }, { l: '半杯', v: 0.5 }, { l: '1/4杯', v: 0.25 }].map((r) => `<button type="button" class="opt-btn ${ed.consumedRatio === r.v ? 'active' : ''}" data-ratio="${r.v}">${r.l}</button>`).join('')}
            </div>

            <div class="muted" style="font-weight:600;margin-bottom:4px;">饮用日期与时间</div>
            <div class="btn-row num-tabular" style="margin-bottom:10px;">
              <input type="date" id="edDateInput" class="form-input" style="flex:1;" value="${esc(ed.dateStr)}" />
              <input type="time" id="edTimeInput" class="form-input" style="flex:1;" value="${esc(ed.timeStr)}" />
            </div>

            <div style="margin-bottom:10px;">
              <div class="muted" style="font-weight:600;margin-bottom:4px;">备注（可选）</div>
              ${isSoe ? `
                <div class="opt-row" style="margin-bottom:6px;">
                  ${catalogCore.SOE_QUICK_NOTE_TAGS.map((tag) => `<button type="button" class="opt-btn" data-soetag="${esc(tag)}" style="font-size:11.5px;padding:3px 8px;border-style:dashed;">+ ${esc(tag)}</button>`).join('')}
                </div>
              ` : ''}
              <input type="text" id="edNoteInput" class="form-input" maxlength="80" placeholder="${isSoe ? '可点选上方当月 SOE 豆种产区，或手填备注' : '如：少冰、空腹饮用'}" value="${esc(ed.note)}" />
            </div>

            <div class="card num-tabular" style="background:${dose.countedInEstimate ? '#FEF7E8' : '#F2EDE7'};margin-bottom:4px;">
              ${dose.countedInEstimate
                ? `本次计入咖啡因：<strong style="color:#B45309;font-size:18px;">${dose.caffeineMg} mg</strong>${dose.caffeineRangeMg ? ` <small class="muted">(${dose.caffeineRangeMg[0]}–${dose.caffeineRangeMg[1]} mg)</small>` : ''}`
                : `<span class="muted">⚠️ 该记录缺少可靠含量数值，保存后将明确显示为「未计入估算」，不会按 0 mg 处理。</span>`
              }
            </div>
          </div>
          <div class="sheet-foot">
            <button type="button" class="btn-outline" id="cancelEditorBtn">取消</button>
            <button type="button" class="btn-amber" id="confirmEditorBtn">${ed.mode === 'edit' ? '保存修改' : '确认记录'}</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('editorMask').onclick = () => { state.editor = null; renderEditorModal(); };
    document.getElementById('closeEditorBtn').onclick = () => { state.editor = null; renderEditorModal(); };
    document.getElementById('cancelEditorBtn').onclick = () => { state.editor = null; renderEditorModal(); };

    modalRoot.querySelectorAll('[data-edim]').forEach((b) => {
      b.onclick = () => {
        const resolved = catalogCore.resolveVariantSelection(ed.product, {
          cupSize: ed.selectedVariant.cupSize,
          temperature: ed.selectedVariant.temperature,
          beanOption: ed.selectedVariant.beanOption,
          [b.dataset.edim]: b.dataset.eval,
          changedDim: b.dataset.edim
        });
        ed.selectedVariant = resolved.selectedVariant;
        ed.snapshot = catalogCore.createVariantSnapshot(ed.product, ed.selectedVariant, COFFEE_CATALOG.catalogVersion);
        renderEditorModal();
      };
    });

    const nameIn = document.getElementById('edCustomName');
    if (nameIn) nameIn.oninput = (e) => { ed.customName = e.target.value; };
    const brandIn = document.getElementById('edCustomBrand');
    if (brandIn) brandIn.oninput = (e) => { ed.customBrand = e.target.value; };
    const tplChk = document.getElementById('edSaveTplChk');
    if (tplChk) tplChk.onchange = (e) => { ed.saveAsTemplate = Boolean(e.target.checked); };
    const noteIn = document.getElementById('edNoteInput');
    if (noteIn) noteIn.oninput = (e) => { ed.note = e.target.value; };

    modalRoot.querySelectorAll('[data-tplidx]').forEach((b) => {
      b.onclick = () => {
        const tpl = savedTemplates[Number(b.dataset.tplidx)];
        if (!tpl || !tpl.snapshot) return;
        ed.selectedRecipeIds = [];
        ed.customName = tpl.snapshot.productName || '';
        ed.customBrand = tpl.snapshot.brandName || '自定义饮品';
        ed.customMg = tpl.snapshot.baseCaffeineMg !== null && tpl.snapshot.baseCaffeineMg !== undefined ? String(tpl.snapshot.baseCaffeineMg) : '';
        ed.customRangeMg = tpl.snapshot.baseRangeMg || null;
        ed.customCalcNote = tpl.snapshot.calculationNote || '';
        ed.customBeanOption = tpl.snapshot.beanOption || '自定义';
        renderEditorModal();
      };
    });

    modalRoot.querySelectorAll('[data-rblock]').forEach((b) => {
      b.onclick = () => {
        ed.selectedRecipeIds = catalogCore.toggleRecipeBlockSelection(ed.selectedRecipeIds || [], b.dataset.rblock);
        const est = catalogCore.computeCustomRecipeEstimate(ed.selectedRecipeIds);
        ed.customMg = est ? String(est.caffeineMg) : '';
        ed.customRangeMg = est ? est.caffeineRangeMg : null;
        ed.customCalcNote = est ? est.formulaText : '';
        ed.customBeanOption = est ? est.beanSummary : '自定义';
        renderEditorModal();
      };
    });

    modalRoot.querySelectorAll('[data-soetag]').forEach((b) => {
      b.onclick = () => {
        const tag = b.dataset.soetag;
        const cur = String(ed.note || '').trim();
        ed.note = cur.includes(tag)
          ? cur.replace(tag, '').replace(/\s*·\s*$/, '').replace(/^\s*·\s*/, '').trim()
          : cur ? `${cur} · ${tag}` : tag;
        renderEditorModal();
      };
    });

    const mgIn = document.getElementById('edCustomMg');
    if (mgIn) {
      mgIn.oninput = (e) => {
        ed.customMg = e.target.value;
        ed.selectedRecipeIds = [];
        ed.customRangeMg = null;
        ed.customCalcNote = '';
        ed.customBeanOption = '自定义';
      };
    }

    modalRoot.querySelectorAll('[data-serv]').forEach((b) => {
      b.onclick = () => { ed.servings = Number(b.dataset.serv); renderEditorModal(); };
    });
    modalRoot.querySelectorAll('[data-ratio]').forEach((b) => {
      b.onclick = () => { ed.consumedRatio = Number(b.dataset.ratio); renderEditorModal(); };
    });
    document.getElementById('edDateInput').onchange = (e) => { ed.dateStr = e.target.value; };
    document.getElementById('edTimeInput').onchange = (e) => { ed.timeStr = e.target.value; };

    document.getElementById('confirmEditorBtn').onclick = () => {
      try {
        const finalSnap = ed.isCustom
          ? catalogCore.createCustomSnapshot({
              productName: ed.customName,
              brandName: ed.customBrand,
              beanOption: ed.customBeanOption,
              customCaffeineMg: ed.customMg,
              customRangeMg: ed.customRangeMg,
              calculationNote: ed.customCalcNote
            })
          : ed.snapshot;
        const timing = time.resolveEditorTime(ed.dateStr, ed.timeStr, ed.original);
        const res = repo.saveRecord({
          id: ed.id,
          ...timing,
          snapshot: finalSnap,
          servings: ed.servings,
          consumedRatio: ed.consumedRatio,
          note: ed.note
        });
        if (!res.ok) {
          showToast(res.message);
          return;
        }
        if (ed.isCustom && ed.saveAsTemplate && typeof repo.saveCustomTemplate === 'function') {
          repo.saveCustomTemplate(finalSnap);
        }
        state.editor = null;
        renderEditorModal();
        showToast(res.data.countedInEstimate ? '已记录饮用' : '已保存（未计入估算）');
        render();
      } catch (err) {
        showToast(err.message || '请检查输入');
      }
    };
  }

  function render() {
    if (state.activeTab === 'today') renderToday();
    else if (state.activeTab === 'records') renderRecords();
    else if (state.activeTab === 'catalog') renderCatalog();
    else if (state.activeTab === 'mine') renderMine();
  }

  render();
  if (!migration.ok) showToast(migration.message);
  setInterval(() => {
    if (state.activeTab === 'today' && !state.editor) {
      renderToday();
    }
  }, 60 * 1000);
})();
