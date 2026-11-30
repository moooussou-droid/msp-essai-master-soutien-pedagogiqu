/**
 * Révisions espacées — moteur local, sans appel réseau.
 * Les cartes sont conservées dans localStorage et la clé est incluse dans
 * la sauvegarde manuelle générale de l’application.
 */
export const REVISION_STORAGE_KEY = 'msp_spaced_review_cards_v1';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MAX_HISTORY_PER_CARD = 160;

function makeId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  } catch { /* repli pour les anciens WebView */ }
  return `revision-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function cleanText(value, maxLength = 300) {
  return String(value ?? '').trim().slice(0, maxLength);
}

/** @param {{ level?: string, subject?: string, topic?: string, question: string, answer: string }} input @param {number} [now] */
export function createRevisionCard(input, now = Date.now()) {
  const question = cleanText(input?.question, 1000);
  const answer = cleanText(input?.answer, 1600);
  if (!question || !answer) throw new Error('Saisissez une question et sa réponse.');
  return {
    id: makeId(),
    level: cleanText(input?.level, 80),
    subject: cleanText(input?.subject, 100),
    topic: cleanText(input?.topic, 140),
    question,
    answer,
    createdAt: now,
    updatedAt: now,
    nextReviewAt: now,
    intervalMs: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    reviews: [],
  };
}

/** @param {unknown} value */
function isValidCard(value) {
  if (!value || typeof value !== 'object') return false;
  const card = value;
  return typeof card.id === 'string'
    && typeof card.question === 'string'
    && typeof card.answer === 'string'
    && typeof card.nextReviewAt === 'number'
    && Number.isFinite(card.nextReviewAt)
    && typeof card.intervalMs === 'number'
    && typeof card.repetitions === 'number'
    && Array.isArray(card.reviews);
}

export function loadRevisionCards() {
  try {
    const raw = globalThis.localStorage?.getItem(REVISION_STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.filter(isValidCard) : [];
  } catch {
    return [];
  }
}

/** @param {Array} cards */
export function saveRevisionCards(cards) {
  try {
    if (!Array.isArray(cards)) return false;
    globalThis.localStorage?.setItem(REVISION_STORAGE_KEY, JSON.stringify(cards));
    return Boolean(globalThis.localStorage);
  } catch {
    return false;
  }
}

/**
 * Met à jour l’échéance après une réponse, selon une version simple et
 * explicable de la répétition espacée.
 * « À revoir » remet la carte en apprentissage et la repropose dans 10 min.
 * @param {import('./spacedReview.mjs').RevisionCard} card
 * @param {import('./spacedReview.mjs').RecallRating} rating
 * @param {number} [now]
 */
export function scheduleRevision(card, rating, now = Date.now()) {
  const oldRepetitions = Math.max(0, Number(card.repetitions) || 0);
  const oldInterval = Math.max(0, Number(card.intervalMs) || 0);
  const oldEase = Math.min(3.2, Math.max(1.3, Number(card.easeFactor) || 2.5));
  let intervalMs = DAY_MS;
  let repetitions = oldRepetitions + 1;
  let easeFactor = oldEase;
  let lapses = Math.max(0, Number(card.lapses) || 0);

  if (rating === 'again') {
    intervalMs = 10 * MINUTE_MS;
    repetitions = 0;
    easeFactor = Math.max(1.3, oldEase - 0.2);
    lapses++;
  } else if (rating === 'hard') {
    intervalMs = oldRepetitions === 0 ? 12 * HOUR_MS : Math.max(DAY_MS, Math.round(oldInterval * 1.2));
    easeFactor = Math.max(1.3, oldEase - 0.1);
  } else if (rating === 'good') {
    intervalMs = oldRepetitions === 0 ? DAY_MS : oldRepetitions === 1 ? 3 * DAY_MS : Math.round(oldInterval * oldEase);
  } else if (rating === 'easy') {
    intervalMs = oldRepetitions === 0 ? 4 * DAY_MS : Math.round(oldInterval * (oldEase + 0.3));
    easeFactor = Math.min(3.2, oldEase + 0.15);
  } else {
    throw new Error('Évaluation de réponse inconnue.');
  }

  const nextReviewAt = now + intervalMs;
  const reviews = Array.isArray(card.reviews) ? card.reviews : [];
  return {
    ...card,
    updatedAt: now,
    nextReviewAt,
    intervalMs,
    easeFactor,
    repetitions,
    lapses,
    reviews: [...reviews, { at: now, rating, nextReviewAt }].slice(-MAX_HISTORY_PER_CARD),
  };
}

/** @param {Array} cards @param {number} [now] */
export function getDueRevisionCards(cards, now = Date.now()) {
  return [...(Array.isArray(cards) ? cards : [])]
    .filter(card => isValidCard(card) && card.nextReviewAt <= now)
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt || a.createdAt - b.createdAt);
}

/** @param {Array} cards @param {number} [now] */
export function getNextRevisionAt(cards, now = Date.now()) {
  const times = (Array.isArray(cards) ? cards : [])
    .filter(isValidCard)
    .map(card => card.nextReviewAt)
    .filter(time => time > now);
  return times.length ? Math.min(...times) : null;
}

/** @param {Array} cards @param {number} [now] */
export function getReviewsToday(cards, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = start.getTime() + DAY_MS;
  return (Array.isArray(cards) ? cards : []).reduce((count, card) => {
    if (!Array.isArray(card?.reviews)) return count;
    return count + card.reviews.filter(review => Number.isFinite(review?.at) && review.at >= start.getTime() && review.at < end).length;
  }, 0);
}
