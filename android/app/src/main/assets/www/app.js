/**
 * android/web-src/app.js
 * 「咖啡余量」Android App 界面与原生桥接驱动层
 *
 * 100% 复用 miniprogram/core/* 纯函数核心与 31 品牌咖啡库，
 * 结合 Android 原生持久化文件存储 (NativeKvStore) 与系统文件选择器 (SAF) 导出/导入 .json 备份。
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

  const host = typeof window.AndroidHost !== 'undefined' ? window.AndroidHost : null;
  const isNativeAndroid = window.CaffeineAndroidStorage.isNativeBridgeAvailable(host);
  const storageAdapter = window.CaffeineAndroidStorage.createAndroidStorageAdapter({ hostObj: host });
  const repo = storage.createStorageRepo(storageAdapter);
  const migration = repo.migrateIfNeeded();

  let activeCatalogState = catalogOta.resolveActiveCatalog(storageAdapter, BUILTIN_CATALOG);
  let COFFEE_CATALOG = activeCatalogState.catalog;

  function syncActiveCatalogState() {
    activeCatalogState = catalogOta.resolveActiveCatalog(storageAdapter, BUILTIN_CATALOG);
    COFFEE_CATALOG = activeCatalogState.catalog;
  }

  // 原生只读 HTTPS 拉取桥接（规避 file:// WebView 跨域限制，同时保持 WebView 自身断网沙箱）
  const pendingHttpRequests = new Map();
  let httpSeq = 0;

  window.__onAndroidHttpResult = function (payload) {
    if (!payload || !payload.requestId) return;
    const entry = pendingHttpRequests.get(payload.requestId);
    if (!entry) return;
    pendingHttpRequests.delete(payload.requestId);
    clearTimeout(entry.timer);
    entry.resolve({
      ok: Boolean(payload.ok),
      statusCode: Number(payload.statusCode) || 0,
      body: typeof payload.body === 'string' ? payload.body : '',
      error: payload.error || ''
    });
  };

  function otaHttpGet(url) {
    if (isNativeAndroid && host && typeof host.fetchRemoteText === 'function') {
      return new Promise((resolve) => {
        httpSeq += 1;
        const reqId = `ota_${Date.now()}_${httpSeq}`;
        const timer = setTimeout(() => {
          if (pendingHttpRequests.has(reqId)) {
            pendingHttpRequests.delete(reqId);
            resolve({ ok: false, statusCode: 0, body: '', error: 'REQUEST_TIMEOUT' });
          }
        }, 12000);
        pendingHttpRequests.set(reqId, { resolve, timer });
        try {
          host.fetchRemoteText(reqId, String(url));
        } catch (err) {
          clearTimeout(timer);
          pendingHttpRequests.delete(reqId);
          resolve({ ok: false, statusCode: 0, body: '', error: err.message || 'BRIDGE_ERROR' });
        }
      });
    }

    if (typeof window.fetch === 'function') {
      return window
        .fetch(url, { method: 'GET', cache: 'no-store' })
        .then(async (res) => ({
          ok: res.ok,
          statusCode: res.status,
          body: await res.text()
        }))
        .catch((err) => ({ ok: false, statusCode: 0, body: '', error: err.message || 'FETCH_ERROR' }));
    }

    return Promise.resolve({ ok: false, statusCode: 0, body: '', error: 'NO_HTTP_SUPPORT' });
  }

  const UI_PREFS_KEY = 'cm_android_ui_prefs_v1';
  function readUiPrefs() {
    try {
      const raw = storageAdapter.getSync(UI_PREFS_KEY);
      if (raw && typeof raw === 'object') {
        return {
          largeFont: Boolean(raw.largeFont),
          lastBackupFileName: typeof raw.lastBackupFileName === 'string' ? raw.lastBackupFileName : '',
          lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : ''
        };
      }
    } catch (_) {}
    return { largeFont: false, lastBackupFileName: '', lastBackupAt: '' };
  }

  function saveUiPrefs(patch) {
    const next = { ...readUiPrefs(), ...patch };
    try {
      storageAdapter.setSync(UI_PREFS_KEY, next);
    } catch (_) {}
    return next;
  }

  const initialPrefs = readUiPrefs();

  const state = {
    activeTab: 'today',
    spanHours: 30,
    activeScrub: null,
    largeFont: initialPrefs.largeFont,
    fontScale: initialPrefs.largeFont ? 1.16 : 1,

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

    // 我的页备份与饮品库热更状态
    lastBackupFileName: initialPrefs.lastBackupFileName,
    lastBackupAt: initialPrefs.lastBackupAt,
    importedFileName: '',
    importPreview: null,
    clipboardPanelOpen: false,
    exportedJson: '',
    importText: '',
    otaConfigOpen: false,
    otaChecking: false,
    otaSourceDraft: catalogOta.getOtaConfig(storageAdapter, BUILTIN_CATALOG).customSource || '',

    // 抽屉与确认弹窗
    editor: null,
    confirmDialog: null
  };

  const appShell = document.getElementById('appShell');
  const pageScroll = document.getElementById('appPageScroll');
  const pageRoot = document.getElementById('pageRoot');
  const modalRoot = document.getElementById('modalRoot');
  const confirmRoot = document.getElementById('confirmRoot');
  const navTitle = document.getElementById('appNavTitle');
  const btnLargeFont = document.getElementById('btnLargeFont');
  const toastEl = document.getElementById('toastEl');

  function applyFontScaleUi() {
    appShell.classList.toggle('large-font', state.largeFont);
    btnLargeFont.classList.toggle('active', state.largeFont);
    state.fontScale = state.largeFont ? 1.16 : 1;
  }
  applyFontScaleUi();

  btnLargeFont.addEventListener('click', () => {
    state.largeFont = !state.largeFont;
    saveUiPrefs({ largeFont: state.largeFont });
    applyFontScaleUi();
    showToast(state.largeFont ? '已开启大字号模式' : '已切换为标准字号');
    render();
  });

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    if (!msg) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2100);
  }
  window.__showAndroidToast = showToast;

  async function copyText(text, okMsg) {
    try {
      if (isNativeAndroid && typeof host.copyToClipboard === 'function') {
        host.copyToClipboard(String(text ?? ''));
        showToast(okMsg || '已复制到剪贴板');
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text ?? ''));
      }
    } catch (_) {}
    showToast(okMsg || '已复制');
  }

  function openExternalLink(url) {
    if (!url) return;
    if (isNativeAndroid && typeof host.openExternalUrl === 'function') {
      host.openExternalUrl(String(url));
    } else {
      window.open(url, '_blank', 'noopener');
    }
  }

  function buildSuggestedBackupFileName() {
    const nowMs = Date.now();
    const utcOffset = time.getCurrentUtcOffsetMinutes(new Date(nowMs));
    const dateKey = time.formatDateKey(nowMs, utcOffset);
    const hhmm = time.formatTimeHHMM(nowMs, utcOffset).replace(':', '');
    return `咖啡余量备份_${dateKey}_${hhmm}.json`;
  }

  function formatNowLabel() {
    const nowMs = Date.now();
    const utcOffset = time.getCurrentUtcOffsetMinutes(new Date(nowMs));
    return `${time.formatDateKey(nowMs, utcOffset)} ${time.formatTimeHHMM(nowMs, utcOffset)}`;
  }

  // 导出备份文件（优先走 Android SAF 系统文件保存器，桌面浏览器降级为 Blob 下载）
  function triggerExportBackupFile() {
    const exp = backup.exportBackupJson(repo);
    const fileName = buildSuggestedBackupFileName();
    if (isNativeAndroid && typeof host.exportBackupToFile === 'function') {
      host.exportBackupToFile(fileName, exp.json);
      return;
    }
    const blob = new Blob([exp.json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const stamp = formatNowLabel();
    state.lastBackupFileName = fileName;
    state.lastBackupAt = stamp;
    saveUiPrefs({ lastBackupFileName: fileName, lastBackupAt: stamp });
    showToast(`已导出 ${exp.recordCount} 条记录备份`);
    if (state.activeTab === 'mine') renderMine();
  }

  // 选择本地备份文件导入（优先走 Android SAF 系统文件选择器，桌面浏览器降级为 file input）
  function triggerImportBackupFile() {
    if (isNativeAndroid && typeof host.importBackupFromFile === 'function') {
      host.importBackupFromFile();
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json,text/plain';
    input.onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        handleImportedBackupContent(file.name, String(reader.result || ''));
      };
      reader.readAsText(file, 'utf-8');
    };
    input.click();
  }

  function applyLocalOtaPayload(rawContent, sourceLabel) {
    const res = catalogOta.importOtaPayloadText(
      storageAdapter,
      BUILTIN_CATALOG,
      COFFEE_CATALOG,
      rawContent,
      { sourceLabel }
    );
    if (!res.ok) {
      showToast(res.message || '饮品库更新包校验未通过');
      return false;
    }
    syncActiveCatalogState();
    showToast(
      `饮品库已升至 v${res.summary.toVersion}（共 ${res.summary.totalProducts} 款饮品${res.summary.addedProducts > 0 ? `，新增 ${res.summary.addedProducts} 款` : ''}）`
    );
    render();
    return true;
  }

  async function triggerOtaCheck(force = true) {
    if (state.otaChecking) return;
    state.otaChecking = true;
    if (force && state.activeTab === 'mine') renderMine();
    try {
      if (force) {
        catalogOta.saveOtaConfig(storageAdapter, { customSource: state.otaSourceDraft });
      }
      const res = await catalogOta.checkAndApplyRemoteOta({
        adapter: storageAdapter,
        builtInCatalog: BUILTIN_CATALOG,
        currentCatalog: COFFEE_CATALOG,
        httpGet: otaHttpGet,
        force
      });
      syncActiveCatalogState();
      if (res.ok && res.updated && res.summary) {
        showToast(
          `已热更至 v${res.summary.toVersion}（${res.summary.addedProducts > 0 ? `新增 ${res.summary.addedProducts} 款饮品` : `共 ${res.summary.totalProducts} 款`}）`
        );
        render();
      } else if (force) {
        if (res.ok && res.upToDate) {
          showToast(`当前已是最新饮品库 v${res.activeVersion}`);
        } else if (!res.ok) {
          showToast(res.message || '暂无法连接更新源');
        }
        if (state.activeTab === 'mine') renderMine();
      }
    } finally {
      state.otaChecking = false;
      if (force && state.activeTab === 'mine') renderMine();
    }
  }

  function handleImportedBackupContent(fileName, rawContent) {
    if (catalogOta.detectJsonKind(rawContent) === 'ota') {
      applyLocalOtaPayload(rawContent, fileName || '本地更新包');
      return;
    }
    state.importedFileName = fileName || '备份文件.json';
    state.importPreview = backup.previewBackupImport(rawContent, repo.listAllRecords());
    if (state.importPreview.valid) {
      showToast(`已读取「${state.importedFileName}」，请确认恢复方式`);
    } else {
      showToast('文件格式校验未通过');
    }
    if (state.activeTab === 'mine') {
      renderMine();
    }
  }

  // Android 原生文件保存结果回调
  window.__onAndroidBackupExportResult = function (res) {
    if (!res || res.cancelled) return;
    if (res.ok) {
      const stamp = formatNowLabel();
      state.lastBackupFileName = res.fileName || '咖啡余量备份.json';
      state.lastBackupAt = stamp;
      saveUiPrefs({
        lastBackupFileName: state.lastBackupFileName,
        lastBackupAt: stamp
      });
      showToast(`已保存备份：${state.lastBackupFileName}`);
      if (state.activeTab === 'mine') renderMine();
    } else {
      showToast(res.message || '导出备份文件失败');
    }
  };

  // Android 原生文件读取结果回调
  window.__onAndroidBackupImportResult = function (res) {
    if (!res || res.cancelled) return;
    if (res.ok) {
      handleImportedBackupContent(res.fileName, res.content);
    } else {
      showToast(res.message || '读取备份文件失败');
    }
  };

  // 通用安全确认弹窗
  function openConfirmDialog({ title, message, confirmLabel = '确认', danger = false, onConfirm }) {
    state.confirmDialog = { title, message, confirmLabel, danger, onConfirm };
    renderConfirmModal();
  }

  function closeConfirmDialog() {
    state.confirmDialog = null;
    confirmRoot.innerHTML = '';
  }

  function renderConfirmModal() {
    const dlg = state.confirmDialog;
    if (!dlg) {
      confirmRoot.innerHTML = '';
      return;
    }
    confirmRoot.innerHTML = `
      <div class="sheet-mask confirm-layer" id="confirmMask">
        <div class="confirm-card" onclick="event.stopPropagation()">
          <div style="font-weight:800;font-size:16px;color:#2C1A12;">${esc(dlg.title)}</div>
          <div class="muted" style="margin-top:8px;font-size:13px;line-height:1.55;">${esc(dlg.message)}</div>
          <div class="btn-row" style="margin-top:16px;">
            <button type="button" class="btn-outline" id="btnConfirmCancel">取消</button>
            <button type="button" class="${dlg.danger ? 'btn-danger' : 'btn-amber'}" style="flex:1.2;width:auto;" id="btnConfirmOk">${esc(dlg.confirmLabel)}</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('confirmMask').onclick = closeConfirmDialog;
    document.getElementById('btnConfirmCancel').onclick = closeConfirmDialog;
    document.getElementById('btnConfirmOk').onclick = () => {
      const fn = dlg.onConfirm;
      closeConfirmDialog();
      if (typeof fn === 'function') fn();
    };
  }

  // TabBar 切换
  function switchTab(tab, catalogDate = '') {
    state.catalogDate = catalogDate;
    state.activeTab = tab;
    state.activeScrub = null;
    const titles = {
      today: '咖啡余量',
      records: '饮用记录',
      catalog: '咖啡库',
      mine: '我的与备份'
    };
    navTitle.textContent = titles[tab] || '咖啡余量';
    document.querySelectorAll('.app-tab').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('active', active);
      const img = btn.querySelector('img');
      const iconName = img.dataset.icon;
      img.src = `./assets/tabs/${iconName}${active ? '-active' : ''}.png`;
    });
    pageScroll.scrollTop = 0;
    render();
  }

  document.querySelectorAll('.app-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 构建今日快捷饮品芯片（优先展示用户常喝与收藏，无记录时展示代表性单品）
  function getQuickChips() {
    const chips = [];
    const seen = new Set();

    for (const recSnap of repo.listRecentUniqueSnapshots(3)) {
      if (!recSnap || !recSnap.snapshot) continue;
      if (!recSnap.snapshot.isCustom && recSnap.snapshot.variantId) {
        const found = catalogCore.findVariantById(COFFEE_CATALOG, recSnap.snapshot.variantId);
        if (found) {
          seen.add(recSnap.snapshot.variantId);
          chips.push({
            variantId: recSnap.snapshot.variantId,
            product: found.product,
            snapshot: recSnap.snapshot
          });
        }
      }
    }

    for (const vId of repo.getFavoriteVariantIds()) {
      if (seen.has(vId)) continue;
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
    return chips.slice(0, 4);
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
          <span style="margin-left:auto;">触摸曲线查看时刻余量</span>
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
          <button type="button" class="btn-amber" id="btnPickBrandDrink">＋ 选择品牌饮品记录</button>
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
        ${todayList.length === 0 ? '<div class="muted">今日暂无饮用记录。点击上方快捷卡片或咖啡库即可记录。</div>' : todayList.map((r) => `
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
        renderToday();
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
    const width = Math.max(240, Math.round(rect.width || 330));
    const height = Math.round(rect.height || 216);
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

  let activeScrubCanvas = null;
  let canvasDragging = false;

  function bindCanvasScrub() {
    const canvas = document.getElementById('todayChartCanvas');
    if (!canvas) return;
    activeScrubCanvas = canvas;

    const handlePoint = (clientX) => {
      const rect = canvas.getBoundingClientRect();
      const localX = clientX - rect.left;
      const ratio = chartRenderer.touchXToRatio(localX, rect.width, state.fontScale);
      state.activeScrub = metabolism.inspectCurveAtRatio(latestMetabolismRecords, latestTodayCurve, ratio);
      drawTodayCanvas();
    };

    canvas.onpointerdown = (e) => {
      canvasDragging = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      handlePoint(e.clientX);
    };
    canvas.onpointermove = (e) => {
      if (!canvasDragging || activeScrubCanvas !== canvas) return;
      handlePoint(e.clientX);
    };
    canvas.onpointerup = () => {
      canvasDragging = false;
    };
    canvas.onpointercancel = () => {
      canvasDragging = false;
    };
  }

  window.addEventListener('resize', () => {
    if (state.activeTab === 'today') {
      drawTodayCanvas();
    }
  });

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
          <div class="muted" style="margin-top:6px;">支持补记过去任意时间饮用的咖啡或茶饮，跨午夜残留会自动计入曲线。</div>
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
            <button type="button" class="mini-btn danger" data-del="${idx}">删除</button>
          </div>
        </section>
      `).join('')}
    `;

    document.getElementById('btnPrevDay').onclick = () => { state.selectedDate = time.shiftDateKey(sel, -1); renderRecords(); };
    document.getElementById('btnNextDay').onclick = () => { state.selectedDate = time.shiftDateKey(sel, 1); renderRecords(); };
    document.getElementById('datePickerInput').onchange = (e) => { if (e.target.value) { state.selectedDate = e.target.value; renderRecords(); } };
    const backBtn = document.getElementById('btnBackToday');
    if (backBtn) backBtn.onclick = () => { state.selectedDate = todayStr; renderRecords(); };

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
        const rec = list[Number(b.dataset.del)];
        openConfirmDialog({
          title: '删除这条饮用记录？',
          message: `${time.formatTimeHHMM(rec.consumedAt, rec.utcOffsetMinutes)} · ${rec.snapshot.brandName} ${rec.snapshot.productName}`,
          confirmLabel: '确认删除',
          danger: true,
          onConfirm: () => {
            const res = repo.deleteRecord(rec.id);
            if (!res.ok) {
              showToast(res.message);
              return;
            }
            showToast('已删除记录');
            renderRecords();
          }
        });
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
      { v: 'estimated', l: '配方估算' }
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
    let composing = false;
    searchEl.addEventListener('compositionstart', () => { composing = true; });
    searchEl.addEventListener('compositionend', (e) => {
      composing = false;
      state.keyword = e.target.value;
      refreshSearchFocus(e.target.selectionStart);
    });
    searchEl.addEventListener('input', (e) => {
      if (composing) return;
      state.keyword = e.target.value;
      refreshSearchFocus(e.target.selectionStart);
    });

    function refreshSearchFocus(cursorPos) {
      renderCatalog();
      const nextInput = document.getElementById('catSearchInput');
      if (nextInput) {
        nextInput.focus();
        try {
          const pos = typeof cursorPos === 'number' ? cursorPos : nextInput.value.length;
          nextInput.setSelectionRange(pos, pos);
        } catch (_) {}
      }
    }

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
              <div class="muted" style="font-weight:600;">咖啡豆 / 茶底 / 配方</div>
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
                    ${v.caffeineRangeMg ? `<div class="muted" style="color:#92400E;">参考波动区间：${v.caffeineRangeMg[0]}–${v.caffeineRangeMg[1]} mg</div>` : ''}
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
              ${prov.rawValue !== null && prov.rawValue !== undefined ? `<div class="num-tabular"><strong>原始标示：</strong>${prov.rawValue} ${esc(prov.rawUnit)}${prov.sampleMassG ? `（样品净重 ${prov.sampleMassG}g）` : ''}</div>` : ''}
              ${prov.calculationNote ? `<div><strong>换算/估算：</strong>${esc(prov.calculationNote)}</div>` : ''}
              ${prov.missingReason ? `<div><strong>待补充说明：</strong>${esc(prov.missingReason)}</div>` : ''}
              ${prov.sourceUrl ? `
                <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
                  <button type="button" class="mini-btn primary" id="copyProvUrl">复制来源链接</button>
                  <button type="button" class="mini-btn" id="openProvUrl">系统浏览器打开</button>
                </div>
              ` : ''}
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
    const openBtn = document.getElementById('openProvUrl');
    if (openBtn) openBtn.onclick = () => openExternalLink(prov.sourceUrl);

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

  function renderBackupPreviewBox() {
    const pv = state.importPreview;
    if (!pv) return '';
    if (!pv.valid) {
      return `
        <div class="card" style="margin-top:10px;margin-bottom:0;background:#FDECE9;border-color:#F5C8C0;color:#A63A2B;font-size:12px;">
          <strong>❌ 备份校验未通过（本机现有数据未改动）：</strong>
          <div style="margin-top:4px;">${esc(pv.errors.join('；'))}</div>
        </div>
      `;
    }
    const s = pv.summary;
    const rangeText = s.dateRange ? `${s.dateRange.firstDate} 至 ${s.dateRange.lastDate}` : '无饮用记录';
    return `
      <div class="card num-tabular" style="margin-top:10px;margin-bottom:0;background:#F4F9F5;border-color:#C8E2CE;font-size:12.5px;">
        <div style="font-weight:700;color:#1B653E;">✅ 备份校验通过${state.importedFileName ? ` · ${esc(state.importedFileName)}` : ''} (v${s.backupVersion})</div>
        <div style="margin-top:4px;">唯一有效记录：<strong>${s.uniqueRecordCount}</strong> 条（新增 <strong>${s.newRecordCount}</strong> 条 · 与本机已有重复 ${s.alreadyExistingCount} 条）</div>
        <div class="muted" style="margin-top:2px;">记录时间范围：${esc(rangeText)} · 收藏 ${s.favoriteCount} 款 · 半衰期 ${s.halfLifeHours}h</div>
        <div class="btn-row" style="margin-top:10px;">
          <button type="button" class="btn-amber" id="btnRestoreMerge">去重合并导入（推荐）</button>
          <button type="button" class="btn-outline" id="btnRestoreReplace">全量覆盖恢复</button>
        </div>
      </div>
    `;
  }

  function renderMine() {
    const settings = repo.getSettings();
    const meta = repo.getMeta();
    const favCount = repo.getFavoriteVariantIds().length;
    const efsa = COFFEE_CATALOG.efsaReference;
    const appVer = isNativeAndroid && typeof host.getAppVersion === 'function' ? host.getAppVersion() : '1.2.4';
    const otaCfg = catalogOta.getOtaConfig(storageAdapter, BUILTIN_CATALOG);
    const totalVars = (COFFEE_CATALOG.products || []).reduce((acc, p) => acc + (p.variants || []).length, 0);

    pageRoot.innerHTML = `
      <section class="card">
        <div class="row-between" style="align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="kicker" style="margin-bottom:0;">饮品库免重装热更新（月度 SOE / 季节新品）</div>
          <span class="storage-status-pill" style="${activeCatalogState.isOtaActive ? 'background:#FEF3C7;color:#92400E;border-color:#F59E0B;' : ''}">
            ● ${activeCatalogState.isOtaActive ? '已热更生效' : '安装包内置库'} · v${esc(COFFEE_CATALOG.catalogVersion)}
          </span>
        </div>
        <div class="muted num-tabular" style="margin-top:8px;">
          当前收录 <strong>${COFFEE_CATALOG.brands.length}</strong> 品牌 · <strong>${COFFEE_CATALOG.products.length}</strong> 款饮品 · <strong>${totalVars}</strong> 个规格
        </div>
        ${otaCfg.lastStatus ? `<div class="muted" style="margin-top:4px;color:#5C4436;">最近状态：${esc(otaCfg.lastStatus)}</div>` : ''}
        <div class="btn-row" style="margin-top:10px;">
          <button type="button" class="btn-amber" id="btnCheckOtaNow" ${state.otaChecking ? 'disabled' : ''}>
            ${state.otaChecking ? '正在检查更新…' : '立即检查在线更新'}
          </button>
          <button type="button" class="btn-outline" id="btnImportOtaFile">选择本地 .json 更新包</button>
        </div>
        <div style="margin-top:10px;padding-top:8px;border-top:1px dashed #E5D7C8;">
          <div class="row-between" style="align-items:center;cursor:pointer;" id="toggleOtaCfg">
            <span class="muted" style="font-weight:600;color:#5C4436;">⚙ 配置 GitHub 仓库或自定义静态更新源</span>
            <span class="muted" style="color:#B45309;font-weight:600;">${state.otaConfigOpen ? '收起 ▲' : '展开 ▼'}</span>
          </div>
          ${state.otaConfigOpen ? `
            <div style="margin-top:8px;">
              <div class="muted" style="margin-bottom:6px;">
                填入 GitHub 仓库简称（如 <code>owner/repo</code>，自动启用 jsDelivr 国内加速镜像 + GitHub Pages 多线路容灾）或完整 <code>https://.../manifest.json</code> 地址：
              </div>
              <input type="text" class="form-input" id="otaSourceInput" placeholder="例如：lukasindeed/coffee_app 或 https://.../manifest.json" value="${esc(state.otaSourceDraft)}" />
              <div class="btn-row" style="margin-top:8px;">
                <button type="button" class="mini-btn primary" id="btnSaveOtaSource">保存更新源</button>
                ${activeCatalogState.isOtaActive ? `<button type="button" class="mini-btn" id="btnResetBuiltinCat" style="color:#A63A2B;">恢复安装包内置库 (v${esc(BUILTIN_CATALOG.catalogVersion)})</button>` : ''}
              </div>
            </div>
          ` : ''}
        </div>
      </section>

      <section class="card">
        <div class="kicker">本机持久化数据与文件备份</div>
        <div class="storage-status-pill">
          ● ${isNativeAndroid ? 'Android 应用私有目录持久化 · 清理系统缓存不丢失' : '浏览器本机存储运行中'}
        </div>
        <div class="muted num-tabular" style="margin-top:8px;">
          当前已存 <strong>${meta.totalRecords}</strong> 条记录 · <strong>${meta.months.length}</strong> 个按月分块 · 收藏 <strong>${favCount}</strong> 款规格
        </div>
        ${state.lastBackupAt ? `
          <div class="muted num-tabular" style="margin-top:3px;color:#1B653E;">
            上次导出备份：${esc(state.lastBackupAt)}${state.lastBackupFileName ? `（${esc(state.lastBackupFileName)}）` : ''}
          </div>
        ` : ''}

        <div class="btn-row" style="margin-top:12px;">
          <button type="button" class="btn-amber" id="btnExportFile">导出 .json 备份到手机</button>
          <button type="button" class="btn-outline" id="btnImportFile">选择 .json 备份文件恢复</button>
        </div>
        <div class="muted" style="margin-top:6px;">
          直接调用安卓系统文件管理器保存或读取 <code>.json</code> 文件（如保存到「下载 / 文档」目录），无需服务器、无需复制粘贴。
        </div>

        ${renderBackupPreviewBox()}

        <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #E5D7C8;">
          <div class="row-between" style="align-items:center;cursor:pointer;" id="toggleClipboardBackup">
            <span class="muted" style="font-weight:600;color:#5C4436;">⇄ 与微信小程序互传备份（剪贴板 JSON 文本）</span>
            <span class="muted" style="color:#B45309;font-weight:600;">${state.clipboardPanelOpen ? '收起 ▲' : '展开 ▼'}</span>
          </div>
          ${state.clipboardPanelOpen ? `
            <div style="margin-top:10px;">
              <div class="btn-row" style="margin-bottom:8px;">
                <button type="button" class="mini-btn primary" id="btnCopyBackupText">复制当前 JSON 备份文本</button>
                <button type="button" class="mini-btn" id="btnPasteClipboard">从剪贴板读取并校验</button>
              </div>
              <textarea class="json-box" id="importJsonTextarea" placeholder="在此粘贴从微信小程序导出的 caffeine-miniapp-backup JSON 文本…">${esc(state.importText)}</textarea>
              <div style="margin-top:6px;">
                <button type="button" class="btn-outline" id="btnPreviewTextBackup" style="width:100%;">校验文本框中的备份内容</button>
              </div>
            </div>
          ` : ''}
        </div>

        <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #E5D7C8;">
          <button type="button" class="btn-danger" id="btnClearAll">清空本机全部饮用记录</button>
        </div>
      </section>

      <section class="card">
        <div class="kicker">个人代谢假设参数</div>
        <div class="muted">所有参数保存在当前手机本机。半衰期为估算假设，个体差异显著（常见 3–7 小时）。</div>
        <div class="row-between num-tabular" style="margin-top:12px;align-items:center;">
          <span style="font-weight:600;">咖啡因消除半衰期 H</span>
          <strong style="color:#B45309;font-size:16px;" id="hlValLabel">${settings.halfLifeHours} 小时</strong>
        </div>
        <input type="range" min="2" max="10" step="0.5" value="${settings.halfLifeHours}" id="hlRangeInput" style="width:100%;accent-color:#D97706;margin:8px 0 4px;" />
        <div class="opt-row num-tabular" style="margin-top:4px;">
          ${[{ l: '3.5h 代谢较快', v: 3.5 }, { l: '5.0h 成人均值', v: 5 }, { l: '7.0h 代谢较慢', v: 7 }].map((p) => `
            <button type="button" class="opt-btn ${settings.halfLifeHours === p.v ? 'active' : ''}" data-hlpreset="${p.v}">${p.l}</button>
          `).join('')}
        </div>
        <div class="row-between" style="margin-top:8px;align-items:center;">
          <div>
            <div style="font-weight:600;font-size:13px;">可选睡觉时间参考线</div>
            <div class="muted">仅展示该时刻预计余量，不据此断言能否入睡</div>
          </div>
          <input type="time" id="sleepTimeInput" value="${esc(settings.sleepTime)}" class="form-input" style="width:120px;" />
        </div>
        ${settings.sleepTime ? `<div style="margin-top:6px;"><button type="button" class="mini-btn" id="clearSleepBtn">关闭睡觉时间参考</button></div>` : ''}
      </section>

      <section class="card" style="font-size:12.5px;">
        <div class="kicker">计算模型与离线隐私说明</div>
        <div class="num-tabular" style="margin:6px 0;padding:6px 10px;background:#FAF6F0;border:1px solid #E5DACB;border-radius:8px;font-weight:700;color:#B45309;">
          R(t) = Σ Dᵢ × 2^(-(t − tᵢ) / H)（仅 tᵢ ≤ t）
        </div>
        <div class="muted">
          个人饮用记录 100% 离线保存在手机本机（零上传）；联网权限仅在检查饮品库更新时只读拉取静态公开 JSON。当前生效咖啡库 v${esc(COFFEE_CATALOG.catalogVersion)}（覆盖 ${COFFEE_CATALOG.brands.length} 品牌 / ${COFFEE_CATALOG.products.length} 款饮品）· Android 客户端 v${esc(appVer)}。
        </div>
        <div style="margin-top:8px;padding:8px 10px;background:#FCF8F2;border:1px solid #EAE0D5;border-radius:8px;">
          <div style="font-weight:700;">EFSA 咖啡因风险评估科普资料 (2015)</div>
          <div class="muted" style="margin-top:3px;">${esc(efsa.summary)}</div>
          <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="mini-btn primary" id="btnCopyEfsa">复制 EFSA 链接</button>
            <button type="button" class="mini-btn" id="btnOpenEfsa">浏览器查看</button>
          </div>
        </div>
      </section>
    `;

    document.getElementById('btnCheckOtaNow').onclick = () => triggerOtaCheck(true);
    document.getElementById('btnImportOtaFile').onclick = triggerImportBackupFile;
    document.getElementById('toggleOtaCfg').onclick = () => {
      state.otaConfigOpen = !state.otaConfigOpen;
      renderMine();
    };
    const otaInputEl = document.getElementById('otaSourceInput');
    if (otaInputEl) {
      otaInputEl.oninput = (e) => {
        state.otaSourceDraft = e.target.value;
      };
    }
    const saveOtaBtn = document.getElementById('btnSaveOtaSource');
    if (saveOtaBtn) {
      saveOtaBtn.onclick = () => {
        catalogOta.saveOtaConfig(storageAdapter, { customSource: state.otaSourceDraft });
        showToast(state.otaSourceDraft.trim() ? '已保存饮品库更新源' : '已恢复默认更新源');
        renderMine();
      };
    }
    const resetOtaBtn = document.getElementById('btnResetBuiltinCat');
    if (resetOtaBtn) {
      resetOtaBtn.onclick = () => {
        openConfirmDialog({
          title: '恢复安装包内置咖啡库？',
          message: `将回退至内置版本 v${BUILTIN_CATALOG.catalogVersion}（不会删除或影响任何本机已保存的饮用记录）。`,
          confirmLabel: '确认恢复内置库',
          danger: false,
          onConfirm: () => {
            catalogOta.resetToBuiltInCatalog(storageAdapter, BUILTIN_CATALOG);
            syncActiveCatalogState();
            showToast(`已恢复内置咖啡库 v${BUILTIN_CATALOG.catalogVersion}`);
            render();
          }
        });
      };
    }

    document.getElementById('btnExportFile').onclick = triggerExportBackupFile;
    document.getElementById('btnImportFile').onclick = triggerImportBackupFile;

    document.getElementById('toggleClipboardBackup').onclick = () => {
      state.clipboardPanelOpen = !state.clipboardPanelOpen;
      renderMine();
    };

    const copyTextBtn = document.getElementById('btnCopyBackupText');
    if (copyTextBtn) {
      copyTextBtn.onclick = () => {
        const exp = backup.exportBackupJson(repo);
        state.exportedJson = exp.json;
        copyText(exp.json, `已复制 ${exp.recordCount} 条记录备份 JSON`);
      };
    }

    const pasteClipBtn = document.getElementById('btnPasteClipboard');
    if (pasteClipBtn) {
      pasteClipBtn.onclick = async () => {
        let clip = '';
        if (isNativeAndroid && typeof host.readClipboard === 'function') {
          clip = host.readClipboard() || '';
        } else if (navigator.clipboard && navigator.clipboard.readText) {
          try { clip = await navigator.clipboard.readText(); } catch (_) {}
        }
        if (!clip.trim()) {
          showToast('剪贴板为空，请先复制备份 JSON');
          return;
        }
        if (catalogOta.detectJsonKind(clip) === 'ota') {
          applyLocalOtaPayload(clip, '剪贴板热更包');
          return;
        }
        state.importText = clip;
        state.importedFileName = '剪贴板文本';
        state.importPreview = backup.previewBackupImport(state.importText, repo.listAllRecords());
        renderMine();
      };
    }

    const importArea = document.getElementById('importJsonTextarea');
    if (importArea) {
      importArea.oninput = (e) => {
        state.importText = e.target.value;
      };
    }

    const previewTextBtn = document.getElementById('btnPreviewTextBackup');
    if (previewTextBtn) {
      previewTextBtn.onclick = () => {
        state.importedFileName = '文本框内容';
        state.importPreview = backup.previewBackupImport(state.importText, repo.listAllRecords());
        renderMine();
      };
    }

    const mergeBtn = document.getElementById('btnRestoreMerge');
    if (mergeBtn) {
      mergeBtn.onclick = () => {
        const res = backup.applyBackupRestore(repo, state.importPreview, 'merge');
        if (!res.ok) {
          showToast(res.message);
          return;
        }
        state.importPreview = null;
        state.importText = '';
        state.importedFileName = '';
        showToast(`已完成去重合并（当前共 ${res.data.totalRecordsAfterRestore} 条记录）`);
        renderMine();
      };
    }

    const repBtn = document.getElementById('btnRestoreReplace');
    if (repBtn) {
      repBtn.onclick = () => {
        const pv = state.importPreview;
        openConfirmDialog({
          title: '确认全量覆盖恢复？',
          message: `将使用备份中的 ${pv.summary.uniqueRecordCount} 条记录替换当前手机上的 ${meta.totalRecords} 条记录。若需保留当前记录并追加新记录，请选择「去重合并导入」。`,
          confirmLabel: '确认全量覆盖',
          danger: true,
          onConfirm: () => {
            const res = backup.applyBackupRestore(repo, pv, 'replace');
            if (!res.ok) {
              showToast(res.message);
              return;
            }
            state.importPreview = null;
            state.importText = '';
            state.importedFileName = '';
            showToast(`已覆盖恢复 ${res.data.totalRecordsAfterRestore} 条记录`);
            renderMine();
          }
        });
      };
    }

    document.getElementById('btnClearAll').onclick = () => {
      if (meta.totalRecords === 0) {
        showToast('当前没有可清空的饮用记录');
        return;
      }
      openConfirmDialog({
        title: `确认清空全部 ${meta.totalRecords} 条记录？`,
        message: '清空后无法直接撤销（半衰期设置与收藏规格会保留）。建议清空前先点击上方「导出 .json 备份到手机」留底。',
        confirmLabel: '确认清空记录',
        danger: true,
        onConfirm: () => {
          const res = repo.clearAllRecords();
          if (!res.ok) {
            showToast(res.message);
            return;
          }
          showToast('已清空本机全部饮用记录');
          renderMine();
        }
      });
    };

    const hlRange = document.getElementById('hlRangeInput');
    hlRange.oninput = (e) => {
      document.getElementById('hlValLabel').textContent = `${e.target.value} 小时`;
    };
    hlRange.onchange = (e) => {
      const saved = repo.saveSettings({ halfLifeHours: Number(e.target.value) });
      showToast(saved.ok ? `半衰期已设为 ${e.target.value}h` : saved.message);
      renderMine();
    };

    pageRoot.querySelectorAll('[data-hlpreset]').forEach((b) => {
      b.onclick = () => {
        const val = Number(b.dataset.hlpreset);
        const saved = repo.saveSettings({ halfLifeHours: val });
        showToast(saved.ok ? `半衰期已设为 ${val}h` : saved.message);
        renderMine();
      };
    });

    document.getElementById('sleepTimeInput').onchange = (e) => {
      const saved = repo.saveSettings({ sleepTime: e.target.value });
      showToast(saved.ok ? (e.target.value ? `睡觉参考时刻 ${e.target.value}` : '已关闭睡觉参考') : saved.message);
      renderMine();
    };
    const clearSleepBtn = document.getElementById('clearSleepBtn');
    if (clearSleepBtn) {
      clearSleepBtn.onclick = () => {
        const saved = repo.saveSettings({ sleepTime: '' });
        showToast(saved.ok ? '已关闭睡觉时间参考' : saved.message);
        renderMine();
      };
    }

    document.getElementById('btnCopyEfsa').onclick = () => copyText(efsa.url, '已复制 EFSA 资料链接');
    document.getElementById('btnOpenEfsa').onclick = () => openExternalLink(efsa.url);
  }

  // 打开新增/编辑/自定义记录抽屉
  function openEditor({ mode = 'create', product = null, variantId = '', presetSnapshot = null, editingRecord = null, defaultDateStr = state.catalogDate || '' }) {
    const nowMs = Date.now();
    const utcOffset = time.getCurrentUtcOffsetMinutes(new Date(nowMs));
    let isCustom = mode === 'custom';
    let selectedVariant = null;
    let snapshot = presetSnapshot;

    if (mode === 'edit' && editingRecord) {
      snapshot = editingRecord.snapshot;
      isCustom = Boolean(snapshot.isCustom);
      const foundInCat = !isCustom && snapshot.variantId
        ? catalogCore.findVariantById(COFFEE_CATALOG, snapshot.variantId)
        : null;
      const matchedProd = foundInCat
        ? foundInCat.product
        : (!isCustom && snapshot.productId
          ? COFFEE_CATALOG.products.find((x) => x.productId === snapshot.productId) || null
          : null);
      const matchedVar = matchedProd
        ? catalogCore.resolveVariantSelection(matchedProd, { variantId: snapshot.variantId }).selectedVariant
        : null;
      state.editor = {
        mode: 'edit',
        id: editingRecord.id,
        original: editingRecord,
        product: matchedProd,
        isCustom,
        selectedVariant: matchedVar,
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

  function computeEditorDosePreview(ed) {
    let baseMg = null;
    let baseRange = null;
    if (ed.isCustom) {
      const raw = String(ed.customMg || '').trim();
      if (raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
        baseMg = Number(raw);
        baseRange = ed.customRangeMg || null;
      }
    } else if (ed.snapshot) {
      baseMg = ed.snapshot.baseCaffeineMg;
      baseRange = ed.snapshot.baseRangeMg;
    }
    return metabolism.calculateActualDose({
      baseCaffeineMg: baseMg,
      baseRangeMg: baseRange,
      servings: ed.servings,
      consumedRatio: ed.consumedRatio
    });
  }

  function renderDoseSummaryHtml(dose) {
    return dose.countedInEstimate
      ? `本次计入咖啡因：<strong style="color:#B45309;font-size:18px;">${dose.caffeineMg} mg</strong>${dose.caffeineRangeMg ? ` <small class="muted">(${dose.caffeineRangeMg[0]}–${dose.caffeineRangeMg[1]} mg)</small>` : ''}`
      : `<span class="muted">⚠️ 该记录缺少可靠含量数值，保存后将明确显示为「未计入估算」，不会按 0 mg 处理。</span>`;
  }

  function renderEditorModal() {
    const ed = state.editor;
    if (!ed) {
      modalRoot.innerHTML = '';
      return;
    }

    const dose = computeEditorDosePreview(ed);
    const opts = ed.product && ed.selectedVariant
      ? catalogCore.resolveVariantSelection(ed.product, { variantId: ed.selectedVariant.variantId }).options
      : null;
    const isSoe = !ed.isCustom && catalogCore.isSoeVariant(ed.selectedVariant || ed.snapshot);
    const savedTemplates = ed.isCustom && typeof repo.listCustomTemplates === 'function' ? repo.listCustomTemplates() : [];
    const recipeEst = ed.isCustom && ed.selectedRecipeIds && ed.selectedRecipeIds.length > 0
      ? catalogCore.computeCustomRecipeEstimate(ed.selectedRecipeIds)
      : null;

    modalRoot.innerHTML = `
      <div class="sheet-mask" id="editorMask">
        <div class="sheet-panel" onclick="event.stopPropagation()">
          <div class="sheet-top">
            <span>${ed.mode === 'edit' ? '编辑饮用记录' : '记录咖啡因摄入'}</span>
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
                <div class="muted">咖啡豆 / 茶底 / 配方</div>
                <div class="opt-row">
                  ${opts.beanOptions.map((b) => `<button type="button" class="opt-btn ${ed.selectedVariant.beanOption === b ? 'active' : ''}" data-edim="beanOption" data-eval="${esc(b)}">${esc(b)}</button>`).join('')}
                </div>
              ` : ''}
            ` : `
              ${savedTemplates.length > 0 ? `
                <div style="margin-bottom:10px;">
                  <div class="muted" style="font-weight:600;margin-bottom:4px;">常喝自定义模板（点选填入）</div>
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
                <div class="muted" style="font-weight:600;margin-bottom:6px;color:#5C4436;">⚡ 首发新品配方速算（点选基底自动算毫克与波动区间）</div>
                <div class="opt-row" style="margin-bottom:2px;">
                  ${catalogCore.CUSTOM_RECIPE_BLOCKS.map((b) => `
                    <button type="button" class="opt-btn ${(ed.selectedRecipeIds || []).includes(b.id) ? 'active' : ''}" data-rblock="${esc(b.id)}" style="font-size:11.5px;padding:4px 8px;">${esc(b.label)} ${b.mg}mg</button>
                  `).join('')}
                </div>
                ${recipeEst ? `<div class="muted" style="margin-top:4px;color:#92400E;font-size:11.5px;">${esc(recipeEst.formulaText)}</div>` : ''}
              </div>
              <div style="margin-bottom:10px;">
                <div class="muted" style="font-weight:600;margin-bottom:4px;">单份咖啡因含量 mg（可速算填入或手填）</div>
                <input type="number" min="0" step="1" id="edCustomMg" class="form-input num-tabular" placeholder="留空则保存记录但标记「未计入估算」" value="${esc(ed.customMg)}" />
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
              <input type="text" id="edNoteInput" class="form-input" maxlength="120" placeholder="${isSoe ? '可点选上方当月 SOE 豆种产区，或手填备注' : '如：少冰无糖 / 下午开会前'}" value="${esc(ed.note)}" />
            </div>

            <div id="edDosePreviewCard" class="card num-tabular" style="background:${dose.countedInEstimate ? '#FEF7E8' : '#F2EDE7'};margin-bottom:4px;">
              ${renderDoseSummaryHtml(dose)}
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
        const nextDose = computeEditorDosePreview(ed);
        const card = document.getElementById('edDosePreviewCard');
        if (card) {
          card.style.background = nextDose.countedInEstimate ? '#FEF7E8' : '#F2EDE7';
          card.innerHTML = renderDoseSummaryHtml(nextDose);
        }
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
    document.getElementById('edNoteInput').oninput = (e) => { ed.note = e.target.value; };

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
        showToast(res.data.countedInEstimate ? '已保存饮用记录' : '已保存（未计入估算）');
        render();
      } catch (err) {
        showToast(err.message || '请检查输入');
      }
    };
  }

  // Android 物理返回键与侧滑返回钩子
  window.__handleAndroidBack = function () {
    if (state.confirmDialog) {
      closeConfirmDialog();
      return 'HANDLED';
    }
    if (state.editor) {
      state.editor = null;
      renderEditorModal();
      return 'HANDLED';
    }
    if (state.detailProduct) {
      state.detailProduct = null;
      state.detailVariant = null;
      renderDetailModal();
      return 'HANDLED';
    }
    if (state.activeTab !== 'today') {
      switchTab('today');
      return 'HANDLED';
    }
    return 'EXIT';
  };

  // Android 切回前台时立即按最新时刻刷新今日剩余量与曲线
  window.__onAndroidAppResume = function () {
    if (state.activeTab === 'today' && !state.editor && !state.confirmDialog) {
      renderToday();
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.activeTab === 'today' && !state.editor && !state.confirmDialog) {
      renderToday();
    }
  });

  function render() {
    if (state.activeTab === 'today') renderToday();
    else if (state.activeTab === 'records') renderRecords();
    else if (state.activeTab === 'catalog') renderCatalog();
    else if (state.activeTab === 'mine') renderMine();
  }

  render();
  if (!migration.ok) showToast(migration.message);
  // 首屏渲染完成后异步执行静默饮品库检查（24h 冷却，未配置或无网时零打扰）
  if (catalogOta.resolveOtaManifestUrls(storageAdapter, BUILTIN_CATALOG).length > 0) {
    setTimeout(() => {
      triggerOtaCheck(false).catch(() => {});
    }, 600);
  }
  setInterval(() => {
    if (state.activeTab === 'today' && !state.editor && !state.confirmDialog) {
      renderToday();
    }
  }, 60 * 1000);
})();
