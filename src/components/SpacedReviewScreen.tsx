import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ArrowLeft, BookOpen, CalendarClock, Check, ChevronRight, Clock3,
  Layers3, Pencil, Plus, Search, Sparkles, Trash2, X,
} from 'lucide-react';
import { useSmartBack } from '../utils/useSmartBack';
import {
  createRevisionCard, getDueRevisionCards, getNextRevisionAt, getReviewsToday,
  loadRevisionCards, saveRevisionCards, scheduleRevision,
} from '../utils/spacedReview.mjs';
import type { RecallRating, RevisionCard, RevisionCardInput } from '../utils/spacedReview.mjs';

type Page = 'home' | 'review' | 'complete' | 'cards' | 'form';

const EMPTY_FORM: RevisionCardInput = {
  level: '', subject: '', topic: '', question: '', answer: '',
};
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function intervalText(ms: number): string {
  if (ms < HOUR_MS) return `dans ${Math.max(1, Math.round(ms / MINUTE_MS))} min`;
  if (ms < DAY_MS) return `dans ${Math.max(1, Math.round(ms / HOUR_MS))} h`;
  const days = Math.max(1, Math.round(ms / DAY_MS));
  return days === 1 ? 'demain' : `dans ${days} jours`;
}

function dueText(timestamp: number, now: number): string {
  if (timestamp <= now) return 'À revoir maintenant';
  const date = new Date(timestamp);
  return `À revoir le ${date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}`;
}

export default function SpacedReviewScreen() {
  const goBack = useSmartBack();
  const [page, setPage] = useState<Page>('home');
  const [cards, setCards] = useState<RevisionCard[]>(() => loadRevisionCards());
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<RevisionCardInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState('');
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const dueCards = useMemo(() => getDueRevisionCards(cards, now), [cards, now]);
  const nextDue = getNextRevisionAt(cards, now);
  const reviewedToday = getReviewsToday(cards, now);
  const activeCard = cards.find(card => card.id === queueIds[queueIndex]);

  function persist(next: RevisionCard[]): boolean {
    setCards(next);
    const ok = saveRevisionCards(next);
    if (!ok) setMessage('Le stockage local n’est pas accessible sur cet appareil; vérifiez les réglages du navigateur.');
    return ok;
  }

  function beginReview(allCards = false) {
    const candidates = allCards
      ? [...cards].sort((a, b) => a.nextReviewAt - b.nextReviewAt)
      : dueCards;
    if (candidates.length === 0) {
      setMessage('Aucune carte n’est due pour le moment.');
      return;
    }
    setQueueIds(candidates.map(card => card.id));
    setQueueIndex(0);
    setShowAnswer(false);
    setMessage('');
    setPage('review');
  }

  function startNewCard() {
    setEditingId('');
    setForm(EMPTY_FORM);
    setMessage('');
    setPage('form');
  }

  function editCard(card: RevisionCard) {
    setEditingId(card.id);
    setForm({ level: card.level, subject: card.subject, topic: card.topic, question: card.question, answer: card.answer });
    setMessage('');
    setPage('form');
  }

  function submitCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = form.question.trim();
    const answer = form.answer.trim();
    if (!question || !answer) {
      setMessage('Ajoute une question et sa réponse avant d’enregistrer.');
      return;
    }

    let next: RevisionCard[];
    if (editingId) {
      next = cards.map(card => card.id === editingId
        ? { ...card, ...form, question, answer, updatedAt: Date.now() }
        : card);
    } else {
      try {
        next = [...cards, createRevisionCard({ ...form, question, answer })];
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Impossible de créer la carte.');
        return;
      }
    }

    const ok = persist(next);
    if (ok) {
      setMessage(editingId ? 'Carte mise à jour.' : 'Carte ajoutée; elle est prête à être révisée.');
      setPage('cards');
    }
  }

  function removeCard(card: RevisionCard) {
    if (!window.confirm(`Supprimer cette carte ?\n\n${card.question}`)) return;
    persist(cards.filter(item => item.id !== card.id));
    setMessage('Carte supprimée.');
  }

  function rateCard(rating: RecallRating) {
    if (!activeCard) return;
    const nowAt = Date.now();
    setNow(nowAt);
    const updated = scheduleRevision(activeCard, rating, nowAt);
    const next = cards.map(card => card.id === updated.id ? updated : card);
    persist(next);
    setShowAnswer(false);
    if (queueIndex + 1 >= queueIds.length) {
      setPage('complete');
    } else {
      setQueueIndex(index => index + 1);
    }
  }

  function closeReview() {
    setShowAnswer(false);
    setPage('home');
  }

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return [...cards]
      .filter(card => !q || `${card.question} ${card.answer} ${card.level} ${card.subject} ${card.topic}`
        .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q))
      .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  }, [cards, query]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-10">
      <header className="bg-gradient-to-r from-violet-800 via-indigo-700 to-blue-700 text-white px-4 pt-5 pb-6 shadow-lg">
        <div className="max-w-3xl mx-auto">
          <button
            onClick={page === 'home' ? goBack : closeReview}
            className="inline-flex items-center gap-1 text-white/90 text-sm font-semibold mb-3"
            aria-label={page === 'home' ? 'Retour' : 'Quitter cette vue'}
          >
            {page === 'home' ? <ArrowLeft className="w-5 h-5" /> : <X className="w-5 h-5" />}
            {page === 'home' ? 'Retour' : 'Fermer'}
          </button>
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white/15 p-3"><Sparkles className="w-7 h-7" /></div>
            <div>
              <h1 className="text-xl font-extrabold">Révisions intelligentes</h1>
              <p className="text-sm text-white/85">Retrouve les notions au bon moment, même hors connexion.</p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 -mt-3 space-y-4">
        {message && (
          <div role="status" className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 flex items-start justify-between gap-3">
            <span>{message}</span>
            <button onClick={() => setMessage('')} aria-label="Fermer le message"><X className="w-4 h-4" /></button>
          </div>
        )}

        {page === 'home' && (
          <>
            <section className="rounded-2xl bg-white dark:bg-slate-900 border border-violet-100 dark:border-slate-800 shadow-sm p-4">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-violet-100 text-violet-700 p-2.5"><CalendarClock className="w-6 h-6" /></div>
                <div className="flex-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-violet-700">À revoir aujourd’hui</p>
                  <p className="mt-1 text-4xl font-black text-slate-900 dark:text-white">{dueCards.length}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {dueCards.length === 1 ? 'carte attend ta révision.' : 'cartes attendent ta révision.'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => beginReview(false)}
                disabled={dueCards.length === 0}
                className="mt-4 w-full rounded-xl bg-violet-700 px-4 py-3.5 font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                {dueCards.length ? `Commencer la révision · ${dueCards.length} carte${dueCards.length > 1 ? 's' : ''}` : 'Aucune carte à revoir maintenant'}
              </button>
            </section>

            <section className="grid grid-cols-3 gap-2">
              <StatCard icon={<Layers3 className="w-4 h-4" />} label="Mes cartes" value={cards.length} />
              <StatCard icon={<Check className="w-4 h-4" />} label="Réponses aujourd’hui" value={reviewedToday} />
              <StatCard icon={<Clock3 className="w-4 h-4" />} label="Prochaine échéance" value={nextDue ? new Date(nextDue).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '—'} compact />
            </section>

            <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button onClick={startNewCard} className="rounded-2xl bg-indigo-700 p-4 text-left text-white shadow-sm hover:bg-indigo-800">
                <Plus className="w-6 h-6 mb-2" />
                <span className="block font-bold">Créer une carte</span>
                <span className="mt-1 block text-sm text-white/80">Question au recto, réponse au verso.</span>
              </button>
              <button onClick={() => setPage('cards')} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 text-left text-slate-900 dark:text-white shadow-sm hover:border-violet-300">
                <BookOpen className="w-6 h-6 mb-2 text-violet-700" />
                <span className="block font-bold">Gérer mes cartes</span>
                <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">Rechercher, modifier ou supprimer.</span>
              </button>
            </section>

            {cards.length > 0 && dueCards.length === 0 && (
              <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <p className="font-bold flex items-center gap-2"><Check className="w-4 h-4" /> Tout est à jour.</p>
                {nextDue && <p className="mt-1">Prochaine carte : {dueText(nextDue, now).toLowerCase()}.</p>}
                <button onClick={() => beginReview(true)} className="mt-3 inline-flex items-center gap-2 font-bold text-emerald-800 underline underline-offset-2">
                  Réviser tout de même toutes mes cartes <ChevronRight className="w-4 h-4" />
                </button>
              </section>
            )}

            {cards.length === 0 && (
              <section className="rounded-2xl border border-dashed border-violet-300 bg-white dark:bg-slate-900 p-5 text-center">
                <BookOpen className="mx-auto w-9 h-9 text-violet-600" />
                <h2 className="mt-2 font-bold text-slate-900 dark:text-white">Commence avec une notion</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Écris une question et sa réponse. La première révision sera disponible immédiatement.</p>
                <button onClick={startNewCard} className="mt-4 rounded-xl bg-violet-700 px-5 py-3 font-bold text-white">Créer ma première carte</button>
              </section>
            )}

            <p className="rounded-xl bg-slate-100 dark:bg-slate-900 p-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <strong>Confidentialité :</strong> tes cartes restent sur cet appareil; elles ne sont pas envoyées dans le cloud. Elles sont incluses dans la sauvegarde manuelle de l’application.
            </p>
          </>
        )}

        {page === 'review' && activeCard && (
          <section className="space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>Carte {queueIndex + 1} sur {queueIds.length}</span>
              <span>{activeCard.subject || 'Révision libre'}{activeCard.level ? ` · ${activeCard.level}` : ''}</span>
            </div>
            <div className="rounded-2xl border border-violet-100 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-sm min-h-56 flex flex-col justify-center">
              {activeCard.topic && <p className="mb-3 text-center text-xs font-bold uppercase tracking-wide text-violet-700">{activeCard.topic}</p>}
              <p className="mb-2 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400">Question</p>
              <p className="text-center text-xl sm:text-2xl font-extrabold leading-relaxed text-slate-900 dark:text-white">{activeCard.question}</p>
              {showAnswer && (
                <div className="mt-5 border-t border-slate-100 dark:border-slate-700 pt-5">
                  <p className="mb-2 text-center text-[11px] font-bold uppercase tracking-wider text-emerald-700">Réponse</p>
                  <p className="whitespace-pre-wrap text-center text-lg font-semibold leading-relaxed text-slate-800 dark:text-slate-100">{activeCard.answer}</p>
                </div>
              )}
            </div>
            {!showAnswer ? (
              <button onClick={() => setShowAnswer(true)} className="w-full rounded-xl bg-violet-700 px-4 py-4 font-bold text-white shadow-sm">
                Afficher la réponse
              </button>
            ) : (
              <>
                <p className="text-center text-sm font-semibold text-slate-700 dark:text-slate-300">Comment t’en es-tu souvenu ?</p>
                <div className="grid grid-cols-2 gap-2">
                  <RatingButton label="À revoir" hint={intervalText(scheduleRevision(activeCard, 'again').intervalMs)} color="rose" onClick={() => rateCard('again')} />
                  <RatingButton label="Difficile" hint={intervalText(scheduleRevision(activeCard, 'hard').intervalMs)} color="amber" onClick={() => rateCard('hard')} />
                  <RatingButton label="Bien" hint={intervalText(scheduleRevision(activeCard, 'good').intervalMs)} color="blue" onClick={() => rateCard('good')} />
                  <RatingButton label="Facile" hint={intervalText(scheduleRevision(activeCard, 'easy').intervalMs)} color="emerald" onClick={() => rateCard('easy')} />
                </div>
              </>
            )}
            <button onClick={closeReview} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-300">Quitter la session</button>
          </section>
        )}

        {page === 'complete' && (
          <section className="rounded-2xl border border-emerald-200 bg-white dark:bg-slate-900 p-6 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Check className="h-8 w-8" /></div>
            <h2 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-white">Session terminée !</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Tu as révisé {queueIds.length} carte{queueIds.length > 1 ? 's' : ''}. Les prochaines échéances sont enregistrées sur cet appareil.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button onClick={() => setPage('home')} className="rounded-xl bg-violet-700 px-4 py-3 font-bold text-white">Voir le résumé</button>
              <button onClick={startNewCard} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-3 font-bold text-slate-700 dark:text-slate-200">Créer une carte</button>
            </div>
          </section>
        )}

        {page === 'cards' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">Mes cartes ({cards.length})</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Les plus proches de leur révision apparaissent en premier.</p>
              </div>
              <button onClick={startNewCard} className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-violet-700 px-3 py-2.5 text-sm font-bold text-white"><Plus className="w-4 h-4" /> Ajouter</button>
            </div>
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3">
              <Search className="w-4 h-4 text-slate-400" />
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Chercher par notion, matière ou classe" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none text-slate-800 dark:text-white" />
            </label>
            {filteredCards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center text-sm text-slate-500">
                {cards.length ? 'Aucune carte ne correspond à cette recherche.' : 'Aucune carte créée pour le moment.'}
              </div>
            ) : filteredCards.map(card => (
              <article key={card.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 rounded-lg p-2 ${card.nextReviewAt <= now ? 'bg-amber-100 text-amber-700' : 'bg-violet-100 text-violet-700'}`}><BookOpen className="w-4 h-4" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 dark:text-white">{card.question}</p>
                    <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{card.answer}</p>
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      {[card.level, card.subject, card.topic].filter(Boolean).join(' · ') || 'Sans classement'} · {dueText(card.nextReviewAt, now)}
                      <br />{card.repetitions} révision{card.repetitions === 1 ? '' : 's'} réussie{card.repetitions === 1 ? '' : 's'} d’affilée · {card.lapses} reprise{card.lapses === 1 ? '' : 's'} à revoir
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <button onClick={() => editCard(card)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"><Pencil className="w-3.5 h-3.5" /> Modifier</button>
                  <button onClick={() => removeCard(card)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700"><Trash2 className="w-3.5 h-3.5" /> Supprimer</button>
                </div>
              </article>
            ))}
          </section>
        )}

        {page === 'form' && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">{editingId ? 'Modifier la carte' : 'Nouvelle carte'}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">Une question courte au recto, une réponse claire au verso.</p>
              </div>
              <button onClick={() => setPage('cards')} aria-label="Annuler" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={submitCard} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Field label="Classe ou niveau" value={form.level || ''} placeholder="Ex. CE2, 6e" onChange={value => setForm(current => ({ ...current, level: value }))} />
                <Field label="Matière" value={form.subject || ''} placeholder="Ex. Mathématiques" onChange={value => setForm(current => ({ ...current, subject: value }))} />
                <Field label="Thème (facultatif)" value={form.topic || ''} placeholder="Ex. Fractions" onChange={value => setForm(current => ({ ...current, topic: value }))} />
              </div>
              <label className="block">
                <span className="mb-1 block text-sm font-bold text-slate-700 dark:text-slate-200">Question</span>
                <textarea required maxLength={1000} rows={3} value={form.question} onChange={event => setForm(current => ({ ...current, question: event.target.value }))} placeholder="Ex. Comment additionner deux fractions de même dénominateur ?" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white" />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-bold text-slate-700 dark:text-slate-200">Réponse</span>
                <textarea required maxLength={1600} rows={4} value={form.answer} onChange={event => setForm(current => ({ ...current, answer: event.target.value }))} placeholder="Écris la règle ou les étapes essentielles." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white" />
              </label>
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button type="button" onClick={() => setPage('cards')} className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-3 font-bold text-slate-700 dark:text-slate-200">Annuler</button>
                <button type="submit" className="flex-1 rounded-xl bg-violet-700 px-4 py-3 font-bold text-white"><Check className="mr-1 inline w-4 h-4" /> Enregistrer la carte</button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}

function StatCard({ icon, label, value, compact = false }: { icon: ReactNode; label: string; value: string | number; compact?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-sm">
      <div className="flex items-center gap-1.5 text-violet-700">{icon}<span className="truncate text-[10px] font-bold uppercase tracking-wide">{label}</span></div>
      <p className={`${compact ? 'text-base' : 'text-2xl'} mt-2 truncate font-black text-slate-900 dark:text-white`}>{value}</p>
    </div>
  );
}

function RatingButton({ label, hint, color, onClick }: { label: string; hint: string; color: 'rose' | 'amber' | 'blue' | 'emerald'; onClick: () => void }) {
  const tones = {
    rose: 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100',
    amber: 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100',
    blue: 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
  };
  return (
    <button onClick={onClick} className={`rounded-xl border p-3 text-left transition ${tones[color]}`}>
      <span className="block font-extrabold">{label}</span>
      <span className="mt-0.5 block text-xs opacity-75">{hint}</span>
    </button>
  );
}

function Field({ label, value, placeholder, onChange }: { label: string; value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-bold text-slate-700 dark:text-slate-200">{label}</span>
      <input maxLength={140} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-3 text-sm text-slate-900 dark:text-white" />
    </label>
  );
}
