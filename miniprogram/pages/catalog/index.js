/**
 * miniprogram/pages/catalog/index.js
 * 「咖啡库」页：全场景分组、31 品牌筛选、12 细分品类、中英/别名/拼音首字母检索、规格切换与来源溯源
 */

'use strict';

const { searchCatalogProducts, resolveVariantSelection } = require('../../core/catalog');

Page({
  data: {
    catalogVersion: '2026.12.2',
    brandGroups: [],
    selectedGroupId: 'all',
    brands: [],
    visibleBrands: [],
    categories: [],
    selectedCategory: 'all',
    selectedBrandId: 'all',
    activeBrandMeta: null,
    scopeExpanded: false,
    keyword: '',
    favoritesOnly: false,
    evidenceType: 'all',
    evidenceFilters: [
      { value: 'all', label: '全部来源' },
      { value: 'official', label: '官方公布' },
      { value: 'tested', label: '抽样实测' },
      { value: 'estimated', label: '配方估算' },
      { value: 'missing', label: '待补充' }
    ],
    products: [],
    favoriteIds: [],

    // 详情抽屉
    detailProduct: null,
    detailVariant: null,
    detailOptions: null,
    detailFavorited: false,

    // 记录编辑器
    editorVisible: false,
    editorMode: 'create',
    editorProduct: null,
    editorVariantId: ''
  },

  onLoad() {
    const catalog = getApp().getCatalog();
    const allBrands = catalog.brands || [];
    this.setData({
      catalogVersion: catalog.catalogVersion,
      brandGroups: catalog.brandGroups || [],
      categories: (catalog.categories || []).filter((c) => c.productCount > 0),
      brands: allBrands,
      visibleBrands: allBrands
    });
  },

  onShow() {
    const app = getApp();
    this.setData({ catalogDate: app.globalData.pendingCatalogDate || '' });
    app.globalData.pendingCatalogDate = null;
    if (app.globalData.pendingCatalogKeyword) {
      const kw = app.globalData.pendingCatalogKeyword;
      app.globalData.pendingCatalogKeyword = null;
      this.setData({ keyword: kw });
    }
    this.refreshList();
  },

  noop() {},

  refreshList() {
    const app = getApp();
    const catalog = app.getCatalog();
    const repo = app.getRepo();
    const favoriteIds = repo.getFavoriteVariantIds();

    const allBrands = catalog.brands || [];
    const visibleBrands =
      this.data.selectedGroupId === 'all'
        ? allBrands
        : allBrands.filter((b) => b.brandGroup === this.data.selectedGroupId);

    const products = searchCatalogProducts(catalog, {
      brandGroup: this.data.selectedGroupId,
      brandId: this.data.selectedBrandId,
      category: this.data.selectedCategory,
      keyword: this.data.keyword,
      evidenceType: this.data.evidenceType,
      favoritesOnly: this.data.favoritesOnly,
      favoriteVariantIds: favoriteIds
    });

    const activeBrandMeta =
      this.data.selectedBrandId !== 'all'
        ? allBrands.find((b) => b.brandId === this.data.selectedBrandId) || null
        : null;

    const detailFavorited =
      this.data.detailVariant ? favoriteIds.includes(this.data.detailVariant.variantId) : false;

    this.setData({
      catalogVersion: catalog.catalogVersion,
      brandGroups: catalog.brandGroups || [],
      categories: (catalog.categories || []).filter((c) => c.productCount > 0),
      brands: allBrands,
      favoriteIds,
      visibleBrands,
      products,
      activeBrandMeta,
      detailFavorited
    });
  },

  onSearchInput(e) {
    this.setData({ keyword: e.detail.value }, () => this.refreshList());
  },

  onClearKeyword() {
    this.setData({ keyword: '' }, () => this.refreshList());
  },

  onResetAllFilters() {
    this.setData(
      {
        selectedGroupId: 'all',
        selectedBrandId: 'all',
        selectedCategory: 'all',
        evidenceType: 'all',
        favoritesOnly: false,
        keyword: ''
      },
      () => this.refreshList()
    );
  },

  onToggleFavFilter() {
    this.setData({ favoritesOnly: !this.data.favoritesOnly }, () => this.refreshList());
  },

  onSelectEvidenceFilter(e) {
    const val = e.currentTarget.dataset.val;
    this.setData({ evidenceType: val }, () => this.refreshList());
  },

  onSelectGroup(e) {
    const groupId = e.currentTarget.dataset.group;
    const catalog = getApp().getCatalog();
    let nextBrandId = this.data.selectedBrandId;
    if (groupId !== 'all' && nextBrandId !== 'all') {
      const b = (catalog.brands || []).find((x) => x.brandId === nextBrandId);
      if (!b || b.brandGroup !== groupId) {
        nextBrandId = 'all';
      }
    }
    this.setData(
      {
        selectedGroupId: groupId,
        selectedBrandId: nextBrandId,
        scopeExpanded: false
      },
      () => this.refreshList()
    );
  },

  onSelectCategory(e) {
    const cat = e.currentTarget.dataset.cat;
    this.setData({ selectedCategory: cat }, () => this.refreshList());
  },

  onSelectBrand(e) {
    const brandId = e.currentTarget.dataset.brand;
    this.setData(
      {
        selectedBrandId: brandId,
        scopeExpanded: false
      },
      () => this.refreshList()
    );
  },

  onToggleScopeExpand() {
    this.setData({ scopeExpanded: !this.data.scopeExpanded });
  },

  findProductInCatalog(productId) {
    const catalog = getApp().getCatalog();
    return (catalog.products || []).find((p) => p.productId === productId) || null;
  },

  onOpenProductDetail(e) {
    const productId = e.currentTarget.dataset.id;
    const prod = this.findProductInCatalog(productId);
    if (!prod) return;
    const listMatched = this.data.products.find((p) => p.productId === productId);
    const desiredId = listMatched && listMatched.defaultVariant ? listMatched.defaultVariant.variantId : undefined;
    const resolved = resolveVariantSelection(prod, { variantId: desiredId });
    const favSet = new Set(this.data.favoriteIds);
    this.setData({
      detailProduct: prod,
      detailVariant: resolved.selectedVariant,
      detailOptions: resolved.options,
      detailFavorited: favSet.has(resolved.selectedVariant.variantId)
    });
  },

  onSwitchDetailSpec(e) {
    const { dim, val } = e.currentTarget.dataset;
    const prod = this.data.detailProduct;
    const cur = this.data.detailVariant;
    if (!prod || !cur) return;
    const resolved = resolveVariantSelection(prod, {
      cupSize: cur.cupSize,
      temperature: cur.temperature,
      beanOption: cur.beanOption,
      [dim]: val,
      changedDim: dim
    });
    const favSet = new Set(this.data.favoriteIds);
    this.setData({
      detailVariant: resolved.selectedVariant,
      detailFavorited: favSet.has(resolved.selectedVariant.variantId)
    });
  },

  closeDetail() {
    this.setData({
      detailProduct: null,
      detailVariant: null,
      detailOptions: null
    });
  },

  onToggleFavoriteVariant() {
    const v = this.data.detailVariant;
    if (!v) return;
    const res = getApp().getRepo().toggleFavorite(v.variantId);
    if (!res.ok) {
      wx.showToast({ title: res.message || '收藏失败', icon: 'none' });
      return;
    }
    wx.showToast({
      title: res.data.favorited ? '已加入收藏' : '已取消收藏',
      icon: 'none'
    });
    this.refreshList();
  },

  onCopyUrl(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.setClipboardData({
      data: url,
      success: () => {
        wx.showToast({ title: '已复制来源链接', icon: 'success' });
      }
    });
  },

  onLogFromDetail() {
    const prod = this.data.detailProduct;
    const variant = this.data.detailVariant;
    if (!prod || !variant) return;
    this.setData({
      detailProduct: null,
      editorVisible: true,
      editorMode: 'create',
      editorProduct: prod,
      editorVariantId: variant.variantId
    });
  },

  onQuickLogProduct(e) {
    const productId = e.currentTarget.dataset.id;
    const prod = this.findProductInCatalog(productId);
    if (!prod) return;
    const listMatched = this.data.products.find((p) => p.productId === productId);
    const initialVariantId =
      listMatched && listMatched.defaultVariant ? listMatched.defaultVariant.variantId : prod.variants[0].variantId;

    this.setData({
      editorVisible: true,
      editorMode: 'create',
      editorProduct: prod,
      editorVariantId: initialVariantId
    });
  },

  openCustomFromCatalog() {
    this.setData({
      editorVisible: true,
      editorMode: 'custom',
      editorProduct: null,
      editorVariantId: ''
    });
  },

  closeEditor() {
    this.setData({ editorVisible: false });
  },

  onSubmitEditor(e) {
    const repo = getApp().getRepo();
    const saveRes = repo.saveRecord(e.detail);
    if (!saveRes.ok) {
      wx.showModal({
        title: '保存失败',
        content: saveRes.message || '本机存储写入异常，原有数据未改动',
        showCancel: false
      });
      return;
    }
    if (e.detail.saveAsTemplate && e.detail.snapshot && e.detail.snapshot.isCustom && typeof repo.saveCustomTemplate === 'function') {
      repo.saveCustomTemplate(e.detail.snapshot);
    }
    this.setData({ editorVisible: false });
    wx.showToast({
      title: saveRes.data.countedInEstimate ? '已记入代谢曲线' : '已保存（未计入估算）',
      icon: 'success'
    });
  }
});
