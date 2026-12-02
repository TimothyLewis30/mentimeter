'use strict';

/**
 * WordCloudOverlap
 * ----------------
 * Pemeriksaan tabrakan kotak kata setelah d3-cloud menempatkan kata.
 *
 * d3-cloud sudah mencegah glyph saling menimpa lewat mask, tetapi posisi kata
 * masih bisa bergeser karena penskalaan/pemusatan. Helper ini menjadi jaring
 * pengaman terakhir: kata dengan peringkat lebih rendah dibuang bila kotaknya
 * benar-benar menimpa kata yang sudah diterima.
 *
 * Koordinat memakai origin (0, 0) di tengah kanvas, sama seperti layout
 * d3-cloud. `width` dan `height` adalah ukuran penuh kata.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.WordCloudOverlap = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  function number(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function boxFor(item, padding) {
    const width = Math.max(0, number(item.width)) + padding * 2;
    const height = Math.max(0, number(item.height)) + padding * 2;
    const x = number(item.x);
    const y = number(item.y);
    return {
      left: x - width / 2,
      right: x + width / 2,
      top: y - height / 2,
      bottom: y + height / 2,
    };
  }

  function intersectionArea(a, b) {
    const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return width * height;
  }

  function area(box) {
    return Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
  }

  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  /**
   * @param {Array<{x:number,y:number,width:number,height:number,rank?:number}>} placed
   * @param {{padding?:number, minOverlapRatio?:number}} [options]
   * @returns {Array} kata yang tidak saling menimpa, urut peringkat
   */
  function removeOverlaps(placed, options = {}) {
    if (!Array.isArray(placed) || placed.length === 0) return [];

    const padding = Math.max(0, number(options.padding));
    const minOverlapRatio = Math.max(
      0,
      Math.min(1, number(options.minOverlapRatio, 0.08))
    );

    const sorted = [...placed].sort(
      (a, b) => number(a && a.rank) - number(b && b.rank)
    );
    const kept = [];
    const boxes = [];

    for (const item of sorted) {
      const box = boxFor(item, padding);
      const itemArea = area(box);
      let blocked = false;

      for (const other of boxes) {
        if (!overlaps(box, other)) continue;
        const shared = intersectionArea(box, other);
        const smaller = Math.min(itemArea, area(other));
        if (smaller <= 0 || shared / smaller >= minOverlapRatio) {
          blocked = true;
          break;
        }
      }

      if (blocked) continue;
      boxes.push(box);
      kept.push(item);
    }

    return kept;
  }

  return { removeOverlaps, overlaps, boxFor };
});
