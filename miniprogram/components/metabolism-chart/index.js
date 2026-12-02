/**
 * miniprogram/components/metabolism-chart/index.js
 * 原生微信小程序 Canvas 2D 交互式代谢曲线组件
 */

'use strict';

const { inspectCurveAtRatio } = require('../../core/metabolism');
const { touchXToRatio, renderMetabolismCanvas } = require('../../core/chart-renderer');

Component({
  properties: {
    curve: {
      type: Object,
      value: null
    },
    records: {
      type: Array,
      value: []
    }
  },

  data: {
    activeScrub: null
  },

  observers: {
    curve() {
      this.setData({ activeScrub: null });
      this.scheduleDraw();
    }
  },

  lifetimes: {
    ready() {
      this.initCanvas();
    },
    detached() {
      this._canvas = null;
      this._ctx = null;
    }
  },

  methods: {
    initCanvas() {
      const query = this.createSelectorQuery();
      query
        .select('#metabolismCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          if (!res || !res[0] || !res[0].node) return;
          const { node, width, height } = res[0];
          const dpr = this.getPixelRatio();
          node.width = Math.round(width * dpr);
          node.height = Math.round(height * dpr);
          const ctx = node.getContext('2d');
          ctx.scale(dpr, dpr);

          this._canvas = node;
          this._ctx = ctx;
          this._width = width;
          this._height = height;
          this.draw();
        });
    },

    getPixelRatio() {
      try {
        if (typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function') {
          return wx.getWindowInfo().pixelRatio || 2;
        }
        if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
          return wx.getSystemInfoSync().pixelRatio || 2;
        }
      } catch (_) {}
      return 2;
    },

    scheduleDraw() {
      if (!this._ctx) {
        this.initCanvas();
        return;
      }
      this.draw();
    },

    draw() {
      if (!this._ctx || !this.data.curve) return;
      renderMetabolismCanvas(this._ctx, {
        width: this._width,
        height: this._height,
        curve: this.data.curve,
        activeScrub: this.data.activeScrub,
        fontScale: 1
      });
    },

    handleTouch(e) {
      const curve = this.data.curve;
      if (!curve || !this._width) return;
      const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!touch) return;

      // 优先读取相对画布坐标 x；若某些机型只返回 clientX，则查询布局左偏移兜底
      if (typeof touch.x === 'number') {
        this.updateScrubByLocalX(touch.x);
      } else if (typeof touch.clientX === 'number') {
        this.createSelectorQuery()
          .select('#chartBox')
          .boundingClientRect((rect) => {
            if (!rect) return;
            this.updateScrubByLocalX(touch.clientX - rect.left);
          })
          .exec();
      }
    },

    updateScrubByLocalX(localX) {
      const ratio = touchXToRatio(localX, this._width, 1);
      const scrub = inspectCurveAtRatio(this.data.records || [], this.data.curve, ratio);
      this.setData({ activeScrub: scrub });
      this.draw();
      this.triggerEvent('scrub', scrub);
    },

    handleTouchEnd() {
      // 松手后保留提示条 2.5 秒方便阅读，再次触摸可立即刷新
      if (this._clearTimer) {
        clearTimeout(this._clearTimer);
      }
      this._clearTimer = setTimeout(() => {
        this.setData({ activeScrub: null });
        this.draw();
      }, 2500);
    }
  }
});
