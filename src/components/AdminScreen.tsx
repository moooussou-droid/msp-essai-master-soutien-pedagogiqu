import { Link } from 'react-router-dom';

interface Props {
  onBack: () => void;
}

/** Écran historique remplacé par le flux d’administration authentifié côté serveur. */
export default function AdminScreen({ onBack }: Props) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-black text-slate-900">Administration sécurisée</h1>
      <p className="text-sm text-slate-600">
        Le générateur historique a été retiré. Utilisez l’administration principale, dont la session est vérifiée par le serveur.
      </p>
      <Link to="/admin-dashboard" className="rounded-xl bg-emerald-800 px-5 py-3 font-bold text-white">
        Ouvrir l’administration principale
      </Link>
      <button type="button" onClick={onBack} className="text-sm font-semibold text-slate-500">
        Retour
      </button>
    </main>
  );
}
