/**
 * miniprogram/components/intake-editor/index.js
 * 快速记录 / 新增补记 / 编辑记录 / 首发新品配方速算积木 / SOE 快捷产区备注弹窗组件
 */

'use strict';

const { formatDateKey, formatTimeHHMM, resolveEditorTime, getCurrentUtcOffsetMinutes } = require('../../core/time');
const { calculateActualDose } = require('../../core/metabolism');
const {
  SOE_QUICK_NOTE_TAGS,
  CUSTOM_RECIPE_BLOCKS,
  isSoeVariant,
  toggleRecipeBlockSelection,
  computeCustomRecipeEstimate,
  resolveVariantSelection,
  createVariantSnapshot,
  createCustomSnapshot
} = require('../../core/catalog');

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    mode: {
      type: String,
      value: 'create' // 'create' | 'edit' | 'custom'
    },
    product: {
      type: Object,
      value: null
    },
    initialVariantId: {
      type: String,
      value: ''
    },
    presetSnapshot: {
      type: Object,
      value: null
    },
    editingRecord: {
      type: Object,
      value: null
    },
    defaultDateStr: {
      type: String,
      value: ''
    },
    catalogVersion: {
      type: String,
      value: '2026.12.3'
    }
  },

  data: {
    isCustomMode: false,
    selectedVariant: null,
    isSoeSelected: false,
    soeNoteTags: SOE_QUICK_NOTE_TAGS,
    recipeBlocks: CUSTOM_RECIPE_BLOCKS,
    selectedRecipeIds: [],
    recipeEstimate: null,
    customTemplates: [],
    saveAsTemplate: false,
    specOptions: null,
    snapshotPreview: null,
    customName: '',
    customBrand: '自定义饮品',
    customMg: '',
    customRangeMg: null,
    customCalcNote: '',
    customBeanOption: '自定义',
    servingPresets: [0.5, 1, 1.5, 2, 3],
    ratioPresets: [
      { label: '整杯', value: 1 },
      { label: '3/4杯', value: 0.75 },
      { label: '半杯', value: 0.5 },
      { label: '1/4杯', value: 0.25 }
    ],
    servings: 1,
    consumedRatio: 1,
    ratioPercent: 100,
    timePreset: 'now',
    dateStr: '',
    timeStr: '',
    note: '',
    dosePreview: {
      caffeineMg: 0,
      caffeineRangeMg: null,
      countedInEstimate: true
    }
  },

  observers: {
    visible(isOpen) {
      if (isOpen) {
        this.hydrateFromProps();
      }
    }
  },

  methods: {
    noop() {},

    loadSavedTemplates() {
      try {
        const app = typeof getApp === 'function' ? getApp() : null;
        const repo = app && typeof app.getRepo === 'function' ? app.getRepo() : null;
        if (repo && typeof repo.listCustomTemplates === 'function') {
          return repo.listCustomTemplates();
        }
      } catch (_) {}
      return [];
    },

    hydrateFromProps() {
      const nowMs = Date.now();
      const utcOffset = getCurrentUtcOffsetMinutes(new Date(nowMs));
      const mode = this.data.mode;
      const customTemplates = this.loadSavedTemplates();

      if (mode === 'edit' && this.data.editingRecord) {
        const rec = this.data.editingRecord;
        const snap = rec.snapshot || {};
        const isCustom = Boolean(snap.isCustom);
        const recOffset = rec.utcOffsetMinutes !== undefined ? rec.utcOffsetMinutes : utcOffset;
        this.setData(
          {
            isCustomMode: isCustom,
            isSoeSelected: !isCustom && isSoeVariant(snap),
            customTemplates,
            selectedRecipeIds: [],
            recipeEstimate: null,
            saveAsTemplate: false,
            snapshotPreview: snap,
            customName: isCustom ? snap.productName : '',
            customBrand: isCustom ? snap.brandName : '自定义饮品',
            customMg: isCustom && snap.baseCaffeineMg !== null ? String(snap.baseCaffeineMg) : '',
            customRangeMg: isCustom ? snap.baseRangeMg || null : null,
            customCalcNote: isCustom ? snap.calculationNote || '' : '',
            customBeanOption: isCustom ? snap.beanOption || '自定义' : '自定义',
            servings: rec.servings || 1,
            consumedRatio: rec.consumedRatio || 1,
            ratioPercent: Math.round((rec.consumedRatio || 1) * 100),
            timePreset: 'manual',
            dateStr: formatDateKey(rec.consumedAt, recOffset),
            timeStr: formatTimeHHMM(rec.consumedAt, recOffset),
            note: rec.note || ''
          },
          () => this.refreshDosePreview()
        );
        return;
      }

      const defaultDate = this.data.defaultDateStr || formatDateKey(nowMs, utcOffset);
      const todayDate = formatDateKey(nowMs, utcOffset);
      const isToday = defaultDate === todayDate;

      if (mode === 'custom' || (!this.data.product && !this.data.presetSnapshot)) {
        this.setData(
          {
            isCustomMode: true,
            selectedVariant: null,
            isSoeSelected: false,
            customTemplates,
            selectedRecipeIds: [],
            recipeEstimate: null,
            saveAsTemplate: false,
            specOptions: null,
            snapshotPreview: null,
            customName: '',
            customBrand: '自定义饮品',
            customMg: '',
            customRangeMg: null,
            customCalcNote: '',
            customBeanOption: '自定义',
            servings: 1,
            consumedRatio: 1,
            ratioPercent: 100,
            timePreset: isToday ? 'now' : 'manual',
            dateStr: defaultDate,
            timeStr: formatTimeHHMM(nowMs, utcOffset),
            note: ''
          },
          () => this.refreshDosePreview()
        );
        return;
      }

      if (this.data.product) {
        const resolved = resolveVariantSelection(this.data.product, {
          variantId: this.data.initialVariantId
        });
        const snap = createVariantSnapshot(
          this.data.product,
          resolved.selectedVariant,
          this.data.catalogVersion
        );
        this.setData(
          {
            isCustomMode: false,
            selectedVariant: resolved.selectedVariant,
            isSoeSelected: isSoeVariant(resolved.selectedVariant),
            customTemplates,
            selectedRecipeIds: [],
            recipeEstimate: null,
            saveAsTemplate: false,
            specOptions: resolved.options,
            snapshotPreview: snap,
            servings: 1,
            consumedRatio: 1,
            ratioPercent: 100,
            timePreset: isToday ? 'now' : 'manual',
            dateStr: defaultDate,
            timeStr: formatTimeHHMM(nowMs, utcOffset),
            note: ''
          },
          () => this.refreshDosePreview()
        );
        return;
      }

      if (this.data.presetSnapshot) {
        const snap = this.data.presetSnapshot;
        this.setData(
          {
            isCustomMode: Boolean(snap.isCustom),
            selectedVariant: null,
            isSoeSelected: !snap.isCustom && isSoeVariant(snap),
            customTemplates,
            selectedRecipeIds: [],
            recipeEstimate: null,
            saveAsTemplate: false,
            specOptions: null,
            snapshotPreview: snap,
            customName: snap.isCustom ? snap.productName : '',
            customBrand: snap.isCustom ? snap.brandName : '自定义饮品',
            customMg: snap.isCustom && snap.baseCaffeineMg !== null ? String(snap.baseCaffeineMg) : '',
            customRangeMg: snap.isCustom ? snap.baseRangeMg || null : null,
            customCalcNote: snap.isCustom ? snap.calculationNote || '' : '',
            customBeanOption: snap.isCustom ? snap.beanOption || '自定义' : '自定义',
            servings: 1,
            consumedRatio: 1,
            ratioPercent: 100,
            timePreset: isToday ? 'now' : 'manual',
            dateStr: defaultDate,
            timeStr: formatTimeHHMM(nowMs, utcOffset),
            note: ''
          },
          () => this.refreshDosePreview()
        );
      }
    },

    switchSourceMode(e) {
      const isCustom = e.currentTarget.dataset.custom === 'true';
      this.setData({ isCustomMode: isCustom }, () => this.refreshDosePreview());
    },

    onChangeSpecDim(e) {
      const { dim, val } = e.currentTarget.dataset;
      if (!this.data.product || !this.data.selectedVariant) return;
      const desired = {
        cupSize: this.data.selectedVariant.cupSize,
        temperature: this.data.selectedVariant.temperature,
        beanOption: this.data.selectedVariant.beanOption,
        [dim]: val,
        changedDim: dim
      };
      const resolved = resolveVariantSelection(this.data.product, desired);
      const snap = createVariantSnapshot(
        this.data.product,
        resolved.selectedVariant,
        this.data.catalogVersion
      );
      this.setData(
        {
          selectedVariant: resolved.selectedVariant,
          isSoeSelected: isSoeVariant(resolved.selectedVariant),
          snapshotPreview: snap
        },
        () => this.refreshDosePreview()
      );
    },

    onTapSoeNoteTag(e) {
      const tag = e.currentTarget.dataset.tag;
      if (!tag) return;
      const cur = String(this.data.note || '').trim();
      const next = cur.includes(tag)
        ? cur.replace(tag, '').replace(/\s*·\s*$/, '').replace(/^\s*·\s*/, '').trim()
        : cur ? `${cur} · ${tag}` : tag;
      this.setData({ note: next.slice(0, 80) });
    },

    onPickCustomTemplate(e) {
      const idx = Number(e.currentTarget.dataset.idx);
      const tpl = this.data.customTemplates[idx];
      if (!tpl || !tpl.snapshot) return;
      const s = tpl.snapshot;
      this.setData(
        {
          selectedRecipeIds: [],
          recipeEstimate: null,
          customName: s.productName || '',
          customBrand: s.brandName || '自定义饮品',
          customMg: s.baseCaffeineMg !== null && s.baseCaffeineMg !== undefined ? String(s.baseCaffeineMg) : '',
          customRangeMg: s.baseRangeMg || null,
          customCalcNote: s.calculationNote || '',
          customBeanOption: s.beanOption || '自定义'
        },
        () => this.refreshDosePreview()
      );
    },

    onToggleRecipeBlock(e) {
      const id = e.currentTarget.dataset.id;
      const nextIds = toggleRecipeBlockSelection(this.data.selectedRecipeIds, id);
      const est = computeCustomRecipeEstimate(nextIds);
      const decoratedBlocks = CUSTOM_RECIPE_BLOCKS.map((b) => ({
        ...b,
        active: nextIds.includes(b.id)
      }));
      this.setData(
        {
          recipeBlocks: decoratedBlocks,
          selectedRecipeIds: nextIds,
          recipeEstimate: est,
          customMg: est ? String(est.caffeineMg) : '',
          customRangeMg: est ? est.caffeineRangeMg : null,
          customCalcNote: est ? est.formulaText : '',
          customBeanOption: est ? est.beanSummary : '自定义'
        },
        () => this.refreshDosePreview()
      );
    },

    onToggleSaveTemplate() {
      this.setData({ saveAsTemplate: !this.data.saveAsTemplate });
    },

    onInputCustomName(e) {
      this.setData({ customName: e.detail.value });
    },

    onInputCustomBrand(e) {
      this.setData({ customBrand: e.detail.value });
    },

    onInputCustomMg(e) {
      this.setData(
        {
          customMg: e.detail.value,
          selectedRecipeIds: [],
          recipeEstimate: null,
          customRangeMg: null,
          customCalcNote: '',
          customBeanOption: '自定义',
          recipeBlocks: CUSTOM_RECIPE_BLOCKS.map((b) => ({ ...b, active: false }))
        },
        () => this.refreshDosePreview()
      );
    },

    onSelectServings(e) {
      const val = Number(e.currentTarget.dataset.val);
      this.setData({ servings: val }, () => this.refreshDosePreview());
    },

    onSelectRatio(e) {
      const val = Number(e.currentTarget.dataset.val);
      this.setData(
        {
          consumedRatio: val,
          ratioPercent: Math.round(val * 100)
        },
        () => this.refreshDosePreview()
      );
    },

    onSlideRatio(e) {
      const pct = Number(e.detail.value) || 100;
      this.setData(
        {
          ratioPercent: pct,
          consumedRatio: pct / 100
        },
        () => this.refreshDosePreview()
      );
    },

    onQuickTime(e) {
      const preset = e.currentTarget.dataset.preset;
      const offsetMinMap = { now: 0, '15m': 15, '30m': 30, '60m': 60 };
      const deltaMin = offsetMinMap[preset] || 0;
      const targetMs = Date.now() - deltaMin * 60 * 1000;
      const utcOffset = getCurrentUtcOffsetMinutes(new Date(targetMs));
      this.setData({
        timePreset: preset,
        dateStr: formatDateKey(targetMs, utcOffset),
        timeStr: formatTimeHHMM(targetMs, utcOffset)
      });
    },

    onPickDate(e) {
      this.setData({
        timePreset: 'manual',
        dateStr: e.detail.value
      });
    },

    onPickTime(e) {
      this.setData({
        timePreset: 'manual',
        timeStr: e.detail.value
      });
    },

    onInputNote(e) {
      this.setData({ note: e.detail.value });
    },

    refreshDosePreview() {
      let baseMg = null;
      let baseRange = null;

      if (this.data.isCustomMode) {
        const raw = String(this.data.customMg || '').trim();
        if (raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
          baseMg = Number(raw);
          baseRange = this.data.customRangeMg || null;
        }
      } else if (this.data.snapshotPreview) {
        baseMg = this.data.snapshotPreview.baseCaffeineMg;
        baseRange = this.data.snapshotPreview.baseRangeMg;
      }

      const dose = calculateActualDose({
        baseCaffeineMg: baseMg,
        baseRangeMg: baseRange,
        servings: this.data.servings,
        consumedRatio: this.data.consumedRatio
      });
      this.setData({ dosePreview: dose });
    },

    handleMaskClose() {
      this.handleClose();
    },

    handleClose() {
      this.triggerEvent('close');
    },

    handleSubmit() {
      try {
        let snapshot;
        if (this.data.isCustomMode) {
          snapshot = createCustomSnapshot({
            productName: this.data.customName,
            brandName: this.data.customBrand,
            beanOption: this.data.customBeanOption,
            customCaffeineMg: this.data.customMg,
            customRangeMg: this.data.customRangeMg,
            calculationNote: this.data.customCalcNote
          });
        } else {
          snapshot = this.data.snapshotPreview;
        }

        if (!snapshot) {
          wx.showToast({ title: '请先选择饮品规格', icon: 'none' });
          return;
        }

        const nowMs = Date.now();
        const original = this.data.mode === 'edit' ? this.data.editingRecord : null;
        const timing = this.data.timePreset === 'now'
          ? { consumedAt: nowMs, utcOffsetMinutes: getCurrentUtcOffsetMinutes(new Date(nowMs)) }
          : resolveEditorTime(this.data.dateStr, this.data.timeStr, this.data.timePreset === 'manual' ? original : null);

        this.triggerEvent('submit', {
          id: original ? original.id : undefined,
          ...timing,
          snapshot,
          servings: this.data.servings,
          consumedRatio: this.data.consumedRatio,
          note: this.data.note,
          saveAsTemplate: Boolean(this.data.isCustomMode && this.data.saveAsTemplate)
        });
      } catch (err) {
        wx.showToast({
          title: err.message || '输入有误，请检查',
          icon: 'none'
        });
      }
    }
  }
});
