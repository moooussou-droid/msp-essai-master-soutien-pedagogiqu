import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRevisionCard,
  getDueRevisionCards,
  getReviewsToday,
  loadRevisionCards,
  saveRevisionCards,
  scheduleRevision,
} from '../src/utils/spacedReview.mjs';

const DAY = 24 * 60 * 60 * 1000;

test('une nouvelle carte est immédiatement due et « bien » la reporte d’un jour', () => {
  const now = Date.UTC(2026, 0, 10, 12);
  const card = createRevisionCard({ question: 'Combien font 6 × 7 ?', answer: '42' }, now);
  assert.equal(card.nextReviewAt, now);
  assert.equal(getDueRevisionCards([card], now).length, 1);
  assert.equal(scheduleRevision(card, 'hard', now).nextReviewAt, now + 12 * 60 * 60 * 1000);
  const reviewed = scheduleRevision(card, 'good', now);
  assert.equal(reviewed.nextReviewAt, now + DAY);
  assert.equal(reviewed.repetitions, 1);
  assert.equal(getDueRevisionCards([reviewed], now).length, 0);
});

test('« facile » espace davantage; « à revoir » remet la carte en apprentissage', () => {
  const now = Date.UTC(2026, 0, 10, 12);
  let card = createRevisionCard({ question: 'Question', answer: 'Réponse' }, now);
  card = scheduleRevision(card, 'good', now);
  const easy = scheduleRevision(card, 'easy', now + DAY);
  assert.ok(easy.nextReviewAt > now + DAY + DAY);
  assert.equal(easy.easeFactor, 2.65);
  const again = scheduleRevision(easy, 'again', now + 2 * DAY);
  assert.equal(again.nextReviewAt, now + 2 * DAY + 10 * 60 * 1000);
  assert.equal(again.repetitions, 0);
  assert.equal(again.lapses, 1);
});

test('le compteur du jour et le tri des cartes dues sont corrects', () => {
  const now = new Date(2026, 4, 5, 12, 0, 0).getTime();
  const first = createRevisionCard({ question: 'Q1', answer: 'R1' }, now - 1000);
  const second = createRevisionCard({ question: 'Q2', answer: 'R2' }, now - 2000);
  const reviewed = scheduleRevision(first, 'hard', now - 500);
  const due = getDueRevisionCards([reviewed, second], now);
  assert.deepEqual(due.map(card => card.id), [second.id]);
  assert.equal(getReviewsToday([reviewed, second], now), 1);
});

test('les cartes et leur historique sont conservés dans le stockage local', () => {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
    },
  });
  try {
    const now = Date.UTC(2026, 6, 1);
    const card = createRevisionCard({ question: 'Quelle est la capitale du Bénin ?', answer: 'Porto-Novo' }, now);
    const reviewed = scheduleRevision(card, 'good', now);
    assert.equal(saveRevisionCards([reviewed]), true);
    assert.deepEqual(loadRevisionCards(), [reviewed]);
  } finally {
    if (previousDescriptor) Object.defineProperty(globalThis, 'localStorage', previousDescriptor);
    else delete globalThis.localStorage;
  }
});
