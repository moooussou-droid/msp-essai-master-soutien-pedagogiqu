export type RecallRating = 'again' | 'hard' | 'good' | 'easy';

export interface RevisionCardInput {
  level?: string;
  subject?: string;
  topic?: string;
  question: string;
  answer: string;
}

export interface RevisionRecord {
  at: number;
  rating: RecallRating;
  nextReviewAt: number;
}

export interface RevisionCard extends RevisionCardInput {
  id: string;
  level: string;
  subject: string;
  topic: string;
  createdAt: number;
  updatedAt: number;
  nextReviewAt: number;
  intervalMs: number;
  easeFactor: number;
  repetitions: number;
  lapses: number;
  reviews: RevisionRecord[];
}

export const REVISION_STORAGE_KEY: string;
export function createRevisionCard(input: RevisionCardInput, now?: number): RevisionCard;
export function loadRevisionCards(): RevisionCard[];
export function saveRevisionCards(cards: RevisionCard[]): boolean;
export function scheduleRevision(card: RevisionCard, rating: RecallRating, now?: number): RevisionCard;
export function getDueRevisionCards(cards: RevisionCard[], now?: number): RevisionCard[];
export function getNextRevisionAt(cards: RevisionCard[], now?: number): number | null;
export function getReviewsToday(cards: RevisionCard[], now?: number): number;
