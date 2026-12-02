'use strict';

/**
 * WordCloudBalance
 * ----------------
 * Menyeimbangkan kata-kata di kiri dan kanan kata peringkat 0 supaya kata
 * dengan frekuensi tertinggi terlihat benar-benar di tengah.
 *
 * Strategi:
 *  - Kata peringkat 0 tetap di (0, 0).
 *  - Bila jumlah kata lain ganjil, satu kata terkecil diletakkan tepat di atas
 *    atau di bawah kata utama (sumbu x = 0), sehingga sisa kata dapat dibagi
 *    sama banyak ke kiri dan kanan.
 *  - Kata yang berlebih di satu sisi dicerminkan ke sisi lain. Posisi cermin
 *    diperiksa agar tidak menabrak kata lain; bila perlu digeser vertikal.
 *
 * Helper ini tidak menggambar apa pun dan tidak mengubah ukuran font.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.WordCloudBalance = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const EPSILON = 0.5;

  function number(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function findTop(placed) {
    if (!Array.isArray(placed) || placed.length === 0) return null;
    let top = null;
    for (const item of placed) {
      if (!item) continue;
      if (!top || number(item.rank) < number(top.rank)) top = item;
    }
    return top;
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

  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function withinBounds(box, width, height) {
    if (!(width > 0) || !(height > 0)) return true;
    return (
      box.left >= -width / 2 &&
      box.right <= width / 2 &&
      box.top >= -height / 2 &&
      box.bottom <= height / 2
    );
  }

  function countSides(placed, topRank = 0) {
    const top = findTop(placed);
    const axisX = top ? number(top.x) : 0;
    let left = 0;
    let right = 0;
    let center = 0;

    for (const item of Array.isArray(placed) ? placed : []) {
      if (!item || item === top) continue;
      if (number(item.rank) === number(topRank)) continue;
      const x = number(item.x);
      if (x < axisX - EPSILON) left += 1;
      else if (x > axisX + EPSILON) right += 1;
      else center += 1;
    }

    return { left, right, center };
  }

  function balance(placed, options = {}) {
    if (!Array.isArray(placed) || placed.length < 2) return placed;

    const padding = Math.max(0, number(options.padding));
    const step = Math.max(1, number(options.step, Math.max(6, padding * 2)));
    const width = Math.max(0, number(options.width));
    const height = Math.max(0, number(options.height));

    const top = findTop(placed);
    if (!top) return placed;

    const axisX = number(top.x);
    const axisY = number(top.y);

    const boxes = new Map();
    for (const item of placed) {
      if (item) boxes.set(item, boxFor(item, padding));
    }

    function canPlace(item, x, y) {
      const candidate = { x, y, width: item.width, height: item.height };
      const box = boxFor(candidate, padding);
      if (!withinBounds(box, width, height)) return false;
      for (const [other, otherBox] of boxes) {
        if (other === item) continue;
        if (overlaps(box, otherBox)) return false;
      }
      return true;
    }

    function place(item, preferredX, preferredY, maxTries = 18) {
      for (let i = 0; i <= maxTries; i += 1) {
        const offset = i === 0 ? 0 : Math.ceil(i / 2) * step * (i % 2 === 1 ? 1 : -1);
        const x = preferredX;
        const y = preferredY + offset;
        if (canPlace(item, x, y)) {
          item.x = x;
          item.y = y;
          boxes.set(item, boxFor(item, padding));
          return true;
        }
      }
      return false;
    }

    function mirror(item, side) {
      const sign = side === 'left' ? -1 : 1;
      const itemHalfWidth = Math.max(0, number(item.width)) / 2;
      // Cukup pastikan pusat kata berada di sisi yang dituju. Tabrakan dengan
      // kata utama (yang bisa sangat lebar) diperiksa oleh canPlace, sehingga
      // kata masih boleh berada dekat sumbu selama posisinya di atas/bawah.
      const minDistance = Math.max(1, itemHalfWidth + padding + 1);
      const halfWidth = width > 0 ? width / 2 : minDistance + 40 * step;
      const maxDistance = Math.max(
        minDistance,
        halfWidth - itemHalfWidth - padding
      );
      const startDistance = Math.min(
        maxDistance,
        Math.max(minDistance, Math.abs(number(item.x) - axisX))
      );

      const distances = [];
      for (let distance = startDistance; distance <= maxDistance; distance += step) {
        distances.push(distance);
      }
      for (let distance = startDistance - step; distance >= minDistance; distance -= step) {
        distances.push(distance);
      }

      for (const distance of distances) {
        for (let i = 0; i <= 24; i += 1) {
          const offset = i === 0 ? 0 : Math.ceil(i / 2) * step * (i % 2 === 1 ? 1 : -1);
          const x = axisX + sign * distance;
          const y = number(item.y) + offset;
          if (canPlace(item, x, y)) {
            item.x = x;
            item.y = y;
            boxes.set(item, boxFor(item, padding));
            return true;
          }
        }
      }
      return false;
    }

    let others = placed
      .filter((item) => item && item !== top)
      .sort((a, b) => number(a.rank) - number(b.rank));

    // Jumlah ganjil: letakkan satu kata terkecil di sumbu vertikal.
    if (others.length % 2 === 1) {
      for (let index = others.length - 1; index >= 0; index -= 1) {
        const candidate = others[index];
        const belowY =
          axisY + number(top.height) / 2 + padding + padding + number(candidate.height) / 2;
        const aboveY =
          axisY - number(top.height) / 2 - padding - padding - number(candidate.height) / 2;

        if (place(candidate, axisX, belowY) || place(candidate, axisX, aboveY)) {
          others = others.filter((item) => item !== candidate);
          break;
        }
      }
    }

    const left = [];
    const right = [];
    const center = [];

    for (const item of others) {
      const x = number(item.x);
      if (x < axisX - EPSILON) left.push(item);
      else if (x > axisX + EPSILON) right.push(item);
      else center.push(item);
    }

    // Kata yang tepat di sumbu x dipindahkan ke sisi yang lebih sedikit.
    for (const item of center) {
      const side = left.length <= right.length ? 'left' : 'right';
      if (mirror(item, side)) {
        (side === 'left' ? left : right).push(item);
      }
    }

    const total = left.length + right.length;
    const leftTarget = Math.floor(total / 2);
    const rightTarget = total - leftTarget;

    function distance(item) {
      return Math.abs(number(item.x) - axisX);
    }

    while (left.length > leftTarget) {
      const candidates = [...left].sort((a, b) => distance(b) - distance(a));
      const movable = candidates.find((item) => mirror(item, 'right'));
      if (!movable) break;
      left.splice(left.indexOf(movable), 1);
      right.push(movable);
    }

    while (right.length > rightTarget) {
      const candidates = [...right].sort((a, b) => distance(b) - distance(a));
      const movable = candidates.find((item) => mirror(item, 'left'));
      if (!movable) break;
      right.splice(right.indexOf(movable), 1);
      left.push(movable);
    }

    // Jaminan terakhir: kata utama tetap di titik pusat.
    top.x = axisX;
    top.y = axisY;

    return placed;
  }

  return { balance, countSides };
});
