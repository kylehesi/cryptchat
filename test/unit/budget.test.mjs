import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Budget } from '../../src/renderer/js/media/budget.js';

const feed = (budget, kbps, times) => Array.from({ length: times }, () => budget.check(kbps * 1000)).filter(Boolean).length;
const settled = () => {
  const budget = new Budget();
  feed(budget, 1500, 4);
  return budget;
};

test('no limit while the budget is fine, and none in the first 2 s', () => {
  const budget = new Budget();
  assert.equal(feed(budget, 50, 4), 0, 'the estimate is still climbing');
  assert.equal(feed(budget, 1500, 20), 0);
  assert.equal(budget.maxHeight, Infinity);
});

test('a collapse goes straight to the step it needs', () => {
  const budget = settled();
  assert.equal(feed(budget, 40, 1), 1, 'at the first check');
  assert.equal(budget.maxHeight, 360);
});

test('back up one step at a time, and only after 3 s with room', () => {
  const budget = settled();
  feed(budget, 40, 1);
  assert.equal(feed(budget, 1500, 5), 0, 'not yet');
  assert.equal(feed(budget, 1500, 1), 1);
  assert.equal(budget.maxHeight, 540);
  assert.equal(feed(budget, 1500, 6), 1);
  assert.equal(budget.maxHeight, Infinity);
});

test('a budget around the limit does not make the picture jump', () => {
  const budget = settled();
  feed(budget, 190, 1);
  assert.equal(budget.maxHeight, 540);
  for (let i = 0; i < 20; i++) assert.equal(feed(budget, i % 2 ? 190 : 290, 1), 0);
  assert.equal(feed(budget, 310, 5), 0);
  assert.equal(feed(budget, 250, 1), 0, 'one check without room starts the count again');
  assert.equal(feed(budget, 310, 5), 0);
  assert.equal(feed(budget, 310, 1), 1);
});
