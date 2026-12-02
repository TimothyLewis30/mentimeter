'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { removeOverlaps, overlaps } = require('../public/js/wordcloud-overlap');

function word(text, rank, x, y, width = 100, height = 40) {
  return { text, rank, x, y, width, height };
}

test('non-overlapping words are all kept', () => {
  const placed = [word('fokus', 0, 0, 0), word('tim', 1, 220, 0), word('kerja', 2, -220, 0)];
  const kept = removeOverlaps(placed, { padding: 0 });
  assert.deepEqual(kept.map((item) => item.text), ['fokus', 'tim', 'kerja']);
});

test('the lower-ranked word is dropped when boxes overlap heavily', () => {
  const placed = [word('fokus', 0, 0, 0), word('tim', 1, 20, 10)];
  const kept = removeOverlaps(placed, { padding: 0 });
  assert.deepEqual(kept.map((item) => item.text), ['fokus']);
});

test('the top word is kept even when a higher-ranked box is placed later', () => {
  const placed = [word('tim', 1, 0, 0), word('fokus', 0, 10, 0)];
  const kept = removeOverlaps(placed, { padding: 0 });
  assert.equal(kept[0].text, 'fokus');
  assert.equal(kept.length, 1);
});

test('a tiny corner touch is not treated as an overlap', () => {
  const placed = [word('fokus', 0, 0, 0), word('tim', 1, 99, 0)];
  const kept = removeOverlaps(placed, { padding: 0, minOverlapRatio: 0.08 });
  assert.equal(kept.length, 2);
});

test('padding makes near-touching boxes overlap', () => {
  const placed = [word('fokus', 0, 0, 0), word('tim', 1, 99, 0)];
  const kept = removeOverlaps(placed, { padding: 10, minOverlapRatio: 0 });
  assert.equal(kept.length, 1);
});

test('an empty or missing layout returns an empty array', () => {
  assert.deepEqual(removeOverlaps([]), []);
  assert.deepEqual(removeOverlaps(null), []);
});

test('overlaps reports intersecting boxes', () => {
  assert.equal(
    overlaps({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 5, right: 15, top: 5, bottom: 15 }),
    true
  );
  assert.equal(
    overlaps({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 20, right: 30, top: 20, bottom: 30 }),
    false
  );
});
