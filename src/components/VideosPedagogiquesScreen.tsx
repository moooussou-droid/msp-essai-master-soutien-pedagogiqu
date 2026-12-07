/**
 * ÉCRAN « VIDÉOS PÉDAGOGIQUES »
 *
 * Bibliothèque de capsules vidéo de l'application :
 *  - les capsules de formation déjà tournées (fichiers Google Drive, lues
 *    directement dans l'application) ;
 *  - le catalogue des vidéos prévues, classé par thème, avec un état
 *    « Bientôt disponible » tant que le fichier n'est pas livré.
 *
 * Les données vivent dans `src/data/pedagoVideos.ts` : pour publier une
 * nouvelle vidéo, il suffit d'y renseigner son identifiant Drive et de
 * passer `dispo` à true.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, Search, PlayCircle, Clock, GraduationCap, Users, Star, X,
  ExternalLink, Film, WifiOff, CheckCircle2, BookOpen,
} from 'lucide-react';
import { useSmartBack } from '../utils/useSmartBack';
import {
  PEDAGO_THEMES, PEDAGO_VIDEOS, PedagoVideo, drivePreviewUrl, driveThumbUrl,
} from '../data/pedagoVideos';

const FAVS_KEY = 'msp_pedago_favoris';

type Filtre = 'tout' | 'dispo' | 'formation' | 'lecons' | 'favoris';

const FILTRES: { id: Filtre; label: string }[] = [
  { id: 'tout', label: 'Tout' },
  { id: 'dispo', label: 'Disponibles' },
  { id: 'formation', label: 'Formation' },
  { id: 'lecons', label: 'Leçons' },
  { id: 'favoris', label: 'Mes vidéos' },
];

function lireFavoris(): string[] {
  try {
    const brut = localStorage.getItem(FAVS_KEY);
    const liste = brut ? JSON.parse(brut) : [];
    return Array.isArray(liste) ? liste.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export default function VideosPedagogiquesScreen() {
  const goBack = useSmartBack();
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState<Filtre>('tout');
  const [theme, setTheme] = useState('Tous les thèmes');
  const [favoris, setFavoris] = useState<string[]>([]);
  const [lecture, setLecture] = useState<PedagoVideo | null>(null);
  const [apercu, setApercu] = useState<PedagoVideo | null>(null);
  const [enLigne, setEnLigne] = useState(true);

  useEffect(() => {
    setFavoris(lireFavoris());
    const majReseau = () => setEnLigne(navigator.onLine);
    majReseau();
    window.addEventListener('online', majReseau);
    window.addEventListener('offline', majReseau);
    return () => {
      window.removeEventListener('online', majReseau);
      window.removeEventListener('offline', majReseau);
    };
  }, []);

  const nbDispo = useMemo(() => PEDAGO_VIDEOS.filter((v) => v.dispo).length, []);
  const nbPrevu = PEDAGO_VIDEOS.length - nbDispo;

  function basculerFavori(code: string) {
    setFavoris((actuels) => {
      const suivant = actuels.includes(code)
        ? actuels.filter((c) => c !== code)
        : [...actuels, code];
      try { localStorage.setItem(FAVS_KEY, JSON.stringify(suivant)); } catch { /* stockage plein */ }
      return suivant;
    });
  }

  function ouvrir(video: PedagoVideo) {
    if (!video.dispo || !video.driveId) {
      setApercu(video);
      return;
    }
    setLecture(video);
  }

  const resultats = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return PEDAGO_VIDEOS.filter((v) => {
      if (filtre === 'dispo' && !v.dispo) return false;
      if (filtre === 'formation' && v.public !== 'Enseignants') return false;
      if (filtre === 'lecons' && v.public !== 'Élèves') return false;
      if (filtre === 'favoris' && !favoris.includes(v.code)) return false;
      if (theme !== 'Tous les thèmes' && v.theme !== theme) return false;
      if (!q) return true;
      return `${v.titre} ${v.objectif} ${v.code} ${v.theme} ${v.niveau}`
        .toLowerCase()
        .includes(q);
    }).sort((a, b) => {
      if (a.dispo !== b.dispo) return a.dispo ? -1 : 1;
      if (a.theme !== b.theme) return PEDAGO_THEMES.indexOf(a.theme) - PEDAGO_THEMES.indexOf(b.theme);
      return a.code.localeCompare(b.code);
    });
  }, [recherche, filtre, theme, favoris]);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-20 bg-emerald-700 text-white p-4 shadow">
        <div className="flex items-center gap-3">
          <button onClick={() => goBack()} className="p-2 bg-white/20 rounded-lg" aria-label="Retour">
            <ChevronLeft className="w-6 h-6" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold leading-tight">Vidéos pédagogiques</h1>
            <p className="text-white/80 text-sm truncate">Formation des enseignants &amp; leçons pour les élèves</p>
          </div>
        </div>
      </header>

      <main className="p-4 pb-28">
        {/* Bandeau de synthèse */}
        <section className="rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white p-4 shadow">
          <div className="flex items-center gap-2">
            <Film className="w-5 h-5" />
            <span className="font-bold">La vidéothèque</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-white/15 p-2">
              <div className="text-xl font-black">{nbDispo}</div>
              <div className="text-[11px] leading-tight text-white/85">disponibles</div>
            </div>
            <div className="rounded-xl bg-white/15 p-2">
              <div className="text-xl font-black">{nbPrevu}</div>
              <div className="text-[11px] leading-tight text-white/85">en préparation</div>
            </div>
            <div className="rounded-xl bg-white/15 p-2">
              <div className="text-xl font-black">{PEDAGO_THEMES.length}</div>
              <div className="text-[11px] leading-tight text-white/85">thèmes</div>
            </div>
          </div>
          {!enLigne && (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-amber-400/20 p-2 text-xs text-amber-50">
              <WifiOff className="w-4 h-4 shrink-0" />
              Hors connexion : les vidéos déjà regardées restent accessibles, les autres nécessitent Internet.
            </p>
          )}
        </section>

        {/* Recherche */}
        <div className="relative mt-4">
          <Search className="w-5 h-5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher un titre, un thème, un niveau…"
            data-testid="pedago-recherche"
            className="w-full pl-10 pr-4 py-3 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        {/* Filtres */}
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {FILTRES.map((f) => (
            <button
              key={f.id}
              onClick={() => setFiltre(f.id)}
              data-testid={`pedago-filtre-${f.id}`}
              className={`px-3 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap border ${
                filtre === f.id
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-gray-600 border-gray-200'
              }`}
            >
              {f.label}
              {f.id === 'favoris' && favoris.length > 0 ? ` (${favoris.length})` : ''}
            </button>
          ))}
        </div>

        <select
          value={theme}
          onChange={(e) => setTheme(e.target.value)}
          data-testid="pedago-theme"
          className="mt-3 w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-700"
        >
          <option>Tous les thèmes</option>
          {PEDAGO_THEMES.map((t) => <option key={t}>{t}</option>)}
        </select>

        <p className="mt-3 text-xs text-gray-500">
          {resultats.length} vidéo{resultats.length > 1 ? 's' : ''} affichée{resultats.length > 1 ? 's' : ''}
        </p>

        {/* Liste */}
        <div className="mt-2 space-y-3">
          {resultats.map((v) => (
            <article
              key={v.code}
              className="bg-white rounded-2xl shadow-sm p-3 flex gap-3"
            >
              <button
                onClick={() => ouvrir(v)}
                data-testid={`pedago-carte-${v.code}`}
                className="relative w-28 h-20 rounded-xl overflow-hidden shrink-0 bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center"
                aria-label={v.dispo ? `Regarder ${v.titre}` : `Détails de ${v.titre}`}
              >
                {v.dispo && v.driveId && (
                  <img
                    src={driveThumbUrl(v.driveId)}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                )}
                {!v.dispo && <Film className="w-8 h-8 text-white/80" />}
                {v.dispo && (
                  <span className="absolute inset-0 bg-black/25 flex items-center justify-center">
                    <PlayCircle className="w-9 h-9 text-white drop-shadow" />
                  </span>
                )}
                <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {v.duree}
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-2">
                  <button onClick={() => ouvrir(v)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">{v.code}</span>
                      {v.dispo ? (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">Disponible</span>
                      ) : (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">Bientôt</span>
                      )}
                    </div>
                    <h2 className="mt-1 text-sm font-bold leading-tight text-gray-900">{v.titre}</h2>
                    <p className="mt-1 line-clamp-2 text-xs text-gray-500">{v.objectif}</p>
                  </button>
                  <button
                    onClick={() => basculerFavori(v.code)}
                    aria-label={favoris.includes(v.code) ? 'Retirer de mes vidéos' : 'Ajouter à mes vidéos'}
                    data-testid={`pedago-favori-${v.code}`}
                    className="p-1.5 rounded-lg hover:bg-gray-100"
                  >
                    <Star
                      className={`w-5 h-5 ${favoris.includes(v.code) ? 'text-amber-400 fill-amber-400' : 'text-gray-300'}`}
                    />
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
                  <span className="inline-flex items-center gap-1">
                    {v.public === 'Enseignants' ? <GraduationCap className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                    {v.public}
                  </span>
                  <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" />{v.niveau}</span>
                  <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{v.duree}</span>
                </div>
              </div>
            </article>
          ))}

          {resultats.length === 0 && (
            <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
              <Film className="mx-auto w-10 h-10 text-gray-300" />
              <p className="mt-2 font-semibold text-gray-700">Aucune vidéo ne correspond</p>
              <p className="mt-1 text-sm text-gray-500">Essayez un autre mot-clé ou retirez un filtre.</p>
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-gray-400">
          Les vidéos sont hébergées sur Google Drive et lues dans l’application. Une connexion Internet est
          nécessaire pour un premier visionnage.
        </p>
      </main>

      {/* Lecteur */}
      {lecture && lecture.driveId && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/85 p-3"
          onClick={() => setLecture(null)}
          data-testid="pedago-lecteur"
        >
          <div className="flex items-start justify-between gap-2 text-white">
            <div className="min-w-0">
              <p className="text-xs text-white/70">{lecture.code} · {lecture.public} · {lecture.niveau}</p>
              <h2 className="truncate text-base font-bold">{lecture.titre}</h2>
            </div>
            <button onClick={() => setLecture(null)} className="rounded-lg bg-white/15 p-2" aria-label="Fermer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="mt-3 w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: '16 / 9' }} onClick={(e) => e.stopPropagation()}>
            <iframe
              src={drivePreviewUrl(lecture.driveId)}
              title={lecture.titre}
              allow="autoplay; fullscreen"
              allowFullScreen
              className="h-full w-full"
            />
          </div>
          <p className="mt-3 text-sm text-white/80">{lecture.objectif}</p>
          <a
            href={`https://drive.google.com/file/d/${lecture.driveId}/view`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-2 self-start rounded-lg bg-white/15 px-3 py-2 text-sm text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink className="w-4 h-4" /> Ouvrir dans Google Drive
          </a>
        </div>
      )}

      {/* Fiche d'une vidéo encore en préparation */}
      {apercu && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60 p-3 sm:items-center sm:justify-center" onClick={() => setApercu(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">Bientôt disponible</span>
                <h2 className="mt-2 text-lg font-bold text-gray-900">{apercu.titre}</h2>
              </div>
              <button onClick={() => setApercu(null)} className="rounded-lg bg-gray-100 p-2" aria-label="Fermer">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <p className="mt-2 text-sm text-gray-600">{apercu.objectif}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-600">
              <div className="rounded-lg bg-gray-50 p-2"><dt className="text-gray-400">Code</dt><dd className="font-semibold">{apercu.code}</dd></div>
              <div className="rounded-lg bg-gray-50 p-2"><dt className="text-gray-400">Durée prévue</dt><dd className="font-semibold">{apercu.duree}</dd></div>
              <div className="rounded-lg bg-gray-50 p-2"><dt className="text-gray-400">Public</dt><dd className="font-semibold">{apercu.public}</dd></div>
              <div className="rounded-lg bg-gray-50 p-2"><dt className="text-gray-400">Niveau</dt><dd className="font-semibold">{apercu.niveau}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-gray-500">
              Vague de production n°{apercu.priorite}. Cette capsule sera ajoutée à la vidéothèque dès son tournage.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                onClick={() => { basculerFavori(apercu.code); setApercu(null); }}
                className="flex items-center justify-center gap-2 rounded-xl bg-amber-100 py-3 text-sm font-bold text-amber-900"
              >
                <Star className="w-4 h-4" /> {favoris.includes(apercu.code) ? 'Retirer' : 'Suivre'}
              </button>
              <button onClick={() => setApercu(null)} className="rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white">
                J’ai compris
              </button>
            </div>
          </div>
        </div>
      )}

      {/* repère visuel discret, jamais bloquant */}
      {lecture && !lecture.driveId && (
        <span className="hidden"><CheckCircle2 /></span>
      )}
    </div>
  );
}
