'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { balance, countSides } = require('../public/js/wordcloud-balance');
const { boxFor, overlaps } = require('../public/js/wordcloud-overlap');

function word(text, rank, x, y, size = 40) {
  return { text, rank, x, y, size, width: size * 2, height: size };
}

function topWord(size = 80) {
  return word('pusat', 0, 0, 0, size);
}

function sides(placed) {
  return countSides(placed);
}

function assertNoOverlap(placed, padding = 0) {
  const boxes = placed.map((item) => boxFor(item, padding));
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert.equal(
        overlaps(boxes[i], boxes[j]),
        false,
        `${placed[i].text} overlaps ${placed[j].text}`
      );
    }
  }
}

test('countSides separates words to the left, right, and axis', () => {
  const placed = [topWord(), word('kiri', 1, -100, 0), word('kanan', 2, 100, 0), word('tengah', 3, 0, 120)];
  assert.deepEqual(sides(placed), { left: 1, right: 1, center: 1 });
});

test('balance keeps the top word exactly at the center', () => {
  const placed = [topWord(), word('a', 1, 300, -100), word('b', 2, 320, 0), word('c', 3, 340, 100)];
  balance(placed, { width: 1200, height: 800, padding: 8 });
  const top = placed.find((item) => item.rank === 0);
  assert.equal(top.x, 0);
  assert.equal(top.y, 0);
});

test('balance splits an even number of words equally left and right', () => {
  const placed = [
    topWord(),
    word('a', 1, 300, -100),
    word('b', 2, 320, 0),
    word('c', 3, 340, 100),
    word('d', 4, 360, 200),
  ];
  balance(placed, { width: 1200, height: 800, padding: 8 });
  const result = sides(placed);
  assert.equal(result.left, 2);
  assert.equal(result.right, 2);
});

test('balance uses an axis word for an odd number so left and right match', () => {
  const placed = [
    topWord(),
    word('a', 1, 300, -100),
    word('b', 2, 320, 0),
    word('c', 3, 340, 100),
    word('d', 4, 360, 200),
    word('e', 5, 380, 260),
  ];
  balance(placed, { width: 1200, height: 800, padding: 8 });
  const result = sides(placed);
  assert.equal(result.left, 2);
  assert.equal(result.right, 2);
  assert.equal(result.center, 1);
});

test('balanced words do not overlap', () => {
  const placed = [
    topWord(),
    word('a', 1, 300, -100),
    word('b', 2, 320, 0),
    word('c', 3, 340, 100),
    word('d', 4, 360, 200),
  ];
  balance(placed, { width: 1200, height: 800, padding: 8 });
  assertNoOverlap(placed, 0);
});

test('a crowded side is rebalanced without creating overlaps', () => {
  const placed = [topWord(80)];
  for (let i = 1; i <= 6; i += 1) {
    placed.push(word(`k${i}`, i, 300, -150 + i * 50, 40));
  }
  balance(placed, { width: 1200, height: 800, padding: 8, step: 24 });
  const result = sides(placed);
  assert.equal(result.left, 3);
  assert.equal(result.right, 3);
  assertNoOverlap(placed, 0);
});

test('a large crowded side still ends up with equal left and right counts', () => {
  const placed = [topWord(90)];
  for (let i = 1; i <= 20; i += 1) {
    const column = (i - 1) % 4;
    const row = Math.floor((i - 1) / 4);
    placed.push(word(`k${i}`, i, 250 + column * 120, -400 + row * 80, 34));
  }
  balance(placed, { width: 1500, height: 900, padding: 10, step: 16 });
  const result = sides(placed);
  assert.equal(result.left, result.right);
  assertNoOverlap(placed, 0);
});

test('a word can move beside a very wide top word by sitting above or below it', () => {
  const top = word('pengharapan', 0, 0, 0, 111);
  top.width = 672;
  top.height = 128;
  const placed = [
    top,
    word('pelayanan', 1, -364, 125, 42),
    word('percaya', 2, -364, 250, 42),
  ];
  balance(placed, { width: 1001, height: 687, padding: 12, step: 12 });
  const result = sides(placed);
  assert.equal(result.left, 1);
  assert.equal(result.right, 1);
  assertNoOverlap(placed, 0);
});

test('an empty or single-word layout is left untouched', () => {
  const empty = [];
  balance(empty);
  assert.deepEqual(empty, []);

  const single = [topWord()];
  balance(single);
  assert.equal(single[0].x, 0);
  assert.equal(single[0].y, 0);
});

test('words stay inside the canvas when bounds are provided', () => {
  const placed = [
    topWord(),
    word('a', 1, 200, -100),
    word('b', 2, 200, 0),
    word('c', 3, 200, 100),
  ];
  const width = 600;
  const height = 400;
  balance(placed, { width, height, padding: 8 });
  for (const item of placed) {
    const box = boxFor(item, 0);
    assert.ok(box.left >= -width / 2, `${item.text} left out of bounds`);
    assert.ok(box.right <= width / 2, `${item.text} right out of bounds`);
    assert.ok(box.top >= -height / 2, `${item.text} top out of bounds`);
    assert.ok(box.bottom <= height / 2, `${item.text} bottom out of bounds`);
  }
});
