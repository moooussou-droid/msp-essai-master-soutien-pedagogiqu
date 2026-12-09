/**
 * GESTION DES PAIEMENTS ET DÉVERROUILLAGES (v38 → v95).
 *
 * v95 : les demandes arrivent désormais du SERVEUR (`/api/payments/requests`).
 * Auparavant elles n'étaient enregistrées que dans le stockage local de
 * l'appareil de l'utilisateur : l'administrateur ne les voyait jamais.
 *
 * Le panneau affiche en tête les « notifications de demande » (nouveaux
 * clics sur « J'ai déjà payé »), puis toutes les demandes, le calcul manuel de
 * code et les accès accordés.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellRing, CheckCircle2, Copy, Lock, MessageCircle, RefreshCw, Unlock, Wallet } from 'lucide-react';
import {
  PaymentContact, getPaymentContact, loadPaymentRequests, loadUnlocks,
  markRequestPaid, grantUnlock, revokeUnlock, savePaymentContact, unlockCodeFor,
} from '../utils/coursePayment';
import { copyText } from '../utils/clipboard';
import {
  countNewRequests, fetchPaymentRequests, markRequestsSeen,
  updatePaymentRequestStatus, type PaymentRegistryStatus, type RemotePaymentRequest,
} from '../utils/paymentRequestSync';

const KIND_LABEL: Record<string, string> = {
  livre: 'Livre', image: 'Image', signature: 'Signature', fiche: 'Fiche (filigrane)',
  bulletin: 'Bulletin (PDF)', formation: 'Formation MOOC', cours: 'Cours',
};

function timeAgo(ms: number): string {
  const diff = Date.now() - ms;
  if (!Number.isFinite(diff) || diff < 0) return 'à l’instant';
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hier' : `il y a ${d} jours`;
}

export default function PaymentsAdminPanel() {
  const [contact, setContact] = useState<PaymentContact>(() => getPaymentContact());
  const [requests, setRequests] = useState(() => loadPaymentRequests());
  const [unlocks, setUnlocks] = useState(() => loadUnlocks());
  const [saved, setSaved] = useState(false);

  /* v95 : demandes reçues du serveur. */
  const [serverRequests, setServerRequests] = useState<RemotePaymentRequest[]>([]);
  const [serverState, setServerState] = useState<'loading' | PaymentRegistryStatus>('loading');
  const [registryMessage, setRegistryMessage] = useState('');
  const [seenTick, setSeenTick] = useState(0);
  /* Session serveur : le mot de passe principal (celui du serveur, différent
     du mot de passe local de l'appareil) ouvre le cookie signé qui autorise la
     lecture du registre. */
  const [serverPassword, setServerPassword] = useState('');
  const [serverLoginBusy, setServerLoginBusy] = useState(false);
  const [serverLoginError, setServerLoginError] = useState('');
  const mounted = useRef(true);

  // Calcul manuel d'un code
  const [manualContent, setManualContent] = useState('');
  const [manualDevice, setManualDevice] = useState('');

  const refresh = useCallback(async () => {
    const result = await fetchPaymentRequests();
    if (!mounted.current) return;
    setServerState(result.status);
    setRegistryMessage(result.message);
    if (result.ok) setServerRequests(result.requests);
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    const onFocus = () => { void refresh(); };
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const newRequests = useMemo(
    () => {
      void seenTick;
      return serverRequests.filter((item) => item.status === 'en_attente');
    },
    [serverRequests, seenTick],
  );
  const newCount = useMemo(() => countNewRequests(serverRequests), [serverRequests, seenTick]);

  /** Demandes locales + serveur, sans doublon (même contenu + même appareil). */
  const allRequests = useMemo(() => {
    const merged: Array<{
      key: string; serverId?: string; contentId: string; kind: string; title: string;
      price: string; deviceId: string; date: number; userName?: string;
      status: 'en_attente' | 'paye' | 'traite';
    }> = [];
    for (const item of serverRequests) {
      merged.push({
        key: `s-${item.id}`, serverId: item.id, contentId: item.contentId, kind: item.kind,
        title: item.title, price: item.price, deviceId: item.deviceId, date: item.createdAt,
        userName: item.userName,
        status: item.status === 'paye' ? 'paye' : item.status === 'traite' ? 'traite' : 'en_attente',
      });
    }
    for (const item of requests) {
      const duplicate = merged.some((row) => row.contentId === item.contentId && row.deviceId === item.deviceId);
      if (duplicate) continue;
      merged.push({
        key: `l-${item.contentId}-${item.deviceId}`, contentId: item.contentId, kind: item.kind,
        title: item.title, price: item.price, deviceId: item.deviceId, date: item.requestedAt,
        status: item.status,
      });
    }
    return merged.sort((a, b) => b.date - a.date);
  }, [serverRequests, requests]);

  function update(patch: Partial<PaymentContact>) {
    setContact(savePaymentContact(patch));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  }

  function copy(text: string) {
    void copyText(text);
  }

  /** Ouvre WhatsApp (sélecteur de contact) avec le code et le mode d'emploi. */
  function sendByWhatsApp(code: string, title: string, deviceId: string, price: string) {
    const message = [
      `Bonjour, votre paiement pour « ${title} »${price ? ` (${price} FCFA)` : ''} est bien reçu.`,
      '',
      `Voici votre code de déverrouillage : ${code}`,
      '',
      `Identifiant de votre appareil : ${deviceId}`,
      'Dans l’application, ouvrez le contenu concerné, puis saisissez ce code dans la fenêtre de déverrouillage pour télécharger le document complet.',
      '',
      'Master Soutien Pédagogique',
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
  }

  async function unlock(serverId: string | undefined, contentId: string, kind: string, title: string) {
    markRequestPaid(contentId);
    grantUnlock(contentId, kind as never, title, 'admin');
    setUnlocks(loadUnlocks());
    setRequests(loadPaymentRequests());
    if (serverId) {
      const done = await updatePaymentRequestStatus(serverId, 'traite');
      if (done) void refresh();
    }
  }

  function markAllSeen() {
    markRequestsSeen(serverRequests.filter((item) => item.status === 'en_attente').map((item) => item.id));
    setSeenTick((value) => value + 1);
  }

  return (
    <div className="space-y-4">
      {/* Notifications de demande (v95) */}
      <section
        data-testid="admin-notifications-demandes"
        className={`rounded-2xl shadow-sm p-4 ring-1 ${newCount > 0 ? 'bg-amber-50 ring-amber-300' : 'bg-white ring-transparent'}`}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold text-gray-800 flex items-center gap-2">
            {newCount > 0 ? <BellRing className="w-5 h-5 text-amber-600" /> : <Bell className="w-5 h-5 text-gray-400" />}
            Notifications de demande
            {newCount > 0 && (
              <span data-testid="admin-notifications-compteur" className="ml-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-black text-white">
                {newCount} nouvelle{newCount > 1 ? 's' : ''}
              </span>
            )}
          </h3>
          <div className="flex items-center gap-1">
            <button onClick={() => { void refresh(); }} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Rafraîchir les demandes">
              <RefreshCw className="w-4 h-4" />
            </button>
            {newCount > 0 && (
              <button onClick={markAllSeen} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-600 underline underline-offset-2">
                Tout marquer comme lu
              </button>
            )}
          </div>
        </div>

        {serverState !== 'ok' && serverState !== 'loading' && (
          <div
            data-testid="admin-registre-etat"
            data-etat={serverState}
            className={`mt-2 rounded-lg border p-2 text-[11px] leading-relaxed ${serverState === 'unauthorized'
              ? 'border-blue-200 bg-blue-50 text-blue-900'
              : 'border-amber-200 bg-amber-100/60 text-amber-900'}`}
          >
            <p className="font-bold">
              {serverState === 'static' && 'Version sans fonctions serveur'}
              {serverState === 'unauthorized' && 'Session serveur non ouverte'}
              {serverState === 'not_configured' && 'Registre non configuré sur le serveur'}
              {serverState === 'offline' && 'Hors connexion'}
              {serverState === 'error' && 'Registre momentanément indisponible'}
            </p>
            <p className="mt-0.5">{registryMessage}</p>
            {serverState === 'unauthorized' && (
              <form
                className="mt-2 flex flex-col gap-1.5 sm:flex-row"
                onSubmit={async event => {
                  event.preventDefault();
                  if (!serverPassword.trim() || serverLoginBusy) return;
                  setServerLoginBusy(true);
                  setServerLoginError('');
                  try {
                    const response = await fetch('/api/admin/session', {
                      method: 'POST',
                      credentials: 'same-origin',
                      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                      body: JSON.stringify({ password: serverPassword }),
                    });
                    let body: { authenticated?: boolean; message?: string; error?: string } = {};
                    try { body = await response.json(); } catch { /* réponse non JSON */ }
                    if (!response.ok || body.authenticated !== true) {
                      setServerLoginError(body.message || body.error || 'Mot de passe principal refusé.');
                      return;
                    }
                    setServerPassword('');
                    setServerState('loading');
                    void refresh();
                  } catch {
                    setServerLoginError('Service injoignable : vérifiez la connexion puis réessayez.');
                  } finally {
                    setServerLoginBusy(false);
                  }
                }}
              >
                <label className="sr-only" htmlFor="admin-session-mot-de-passe">Mot de passe principal</label>
                <input
                  id="admin-session-mot-de-passe"
                  data-testid="admin-session-mot-de-passe"
                  type="password"
                  autoComplete="current-password"
                  value={serverPassword}
                  onChange={event => setServerPassword(event.target.value)}
                  placeholder="Mot de passe principal"
                  className="min-w-0 flex-1 rounded-md border border-blue-200 bg-white px-2 py-1 text-[11px] text-gray-800"
                />
                <button
                  type="submit"
                  disabled={serverLoginBusy || !serverPassword.trim()}
                  data-testid="admin-session-ouvrir"
                  className="inline-flex items-center justify-center gap-1 rounded-md bg-blue-700 px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                >
                  <Lock className="w-3 h-3" /> {serverLoginBusy ? 'Ouverture…' : 'Ouvrir la session serveur'}
                </button>
                {serverLoginError && <p role="alert" className="text-[11px] font-semibold text-red-700 sm:basis-full">{serverLoginError}</p>}
              </form>
            )}
            <button
              onClick={() => { setServerState('loading'); void refresh(); }}
              data-testid="admin-registre-reessayer"
              className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-white/70 px-2 py-1 text-[11px] font-semibold text-gray-700 ring-1 ring-black/5"
            >
              <RefreshCw className="w-3 h-3" /> Réessayer
            </button>
          </div>
        )}

        <div className="mt-3 space-y-2">
          {newCount === 0 && (
            <p className="text-sm text-gray-400">
              {serverState === 'loading'
                ? 'Chargement des demandes…'
                : serverState === 'ok'
                  ? 'Aucune nouvelle demande pour le moment.'
                  : 'Aucune demande reçue depuis cet appareil.'}
            </p>
          )}
          {newRequests
            .filter((item) => countNewRequests([item]) > 0)
            .map((item) => (
              <div key={item.id} className="rounded-xl border border-amber-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{item.title}</p>
                    <p className="text-[11px] text-gray-500">
                      {KIND_LABEL[item.kind] || item.kind} · {item.price} FCFA · <span className="font-mono">{item.deviceId}</span>
                      {item.userName ? ` · ${item.userName}` : ''} · {timeAgo(item.createdAt)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">NOUVEAU</span>
                </div>
                <div className="mt-2 flex items-center gap-2 rounded-lg bg-gray-50 p-2">
                  <span className="text-xs text-gray-500">Code :</span>
                  <code className="font-mono font-bold text-gray-900">{unlockCodeFor(item.contentId, item.deviceId)}</code>
                  <button onClick={() => copy(unlockCodeFor(item.contentId, item.deviceId))} className="p-1 text-gray-500" aria-label="Copier le code">
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => sendByWhatsApp(unlockCodeFor(item.contentId, item.deviceId), item.title, item.deviceId, item.price)}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-[#25D366] py-2 text-xs font-semibold text-white"
                  >
                    <MessageCircle className="w-4 h-4" /> Envoyer le code
                  </button>
                  <button
                    onClick={() => { void unlock(item.id, item.contentId, item.kind, item.title); }}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white"
                  >
                    <Unlock className="w-4 h-4" /> Déverrouiller
                  </button>
                </div>
              </div>
            ))}
        </div>
      </section>

      {/* Coordonnées */}
      <section className="bg-white rounded-2xl shadow-sm p-4">
        <h3 className="font-bold text-gray-800 flex items-center gap-2 mb-1">
          <Wallet className="w-5 h-5 text-amber-600" /> Coordonnées de paiement
        </h3>
        <p className="text-xs text-gray-500 mb-3">
          Ces informations s’affichent à l’utilisateur lorsqu’il demande l’accès à un cours ou
          à un livre payant. Renseignez-les avec soin.
        </p>
        <div className="space-y-2">
          <input value={contact.name} onChange={(e) => update({ name: e.target.value })} placeholder="Nom affiché" className="w-full p-3 border rounded-lg" />
          <div className="grid grid-cols-2 gap-2">
            <input value={contact.phone} onChange={(e) => update({ phone: e.target.value })} placeholder="Téléphone / Mobile Money" className="p-3 border rounded-lg" />
            <input value={contact.whatsapp} onChange={(e) => update({ whatsapp: e.target.value })} placeholder="WhatsApp" className="p-3 border rounded-lg" />
          </div>
          <input value={contact.email} onChange={(e) => update({ email: e.target.value })} placeholder="E-mail (facultatif)" className="w-full p-3 border rounded-lg" />
          <textarea value={contact.instructions} onChange={(e) => update({ instructions: e.target.value })} placeholder="Consignes de paiement" rows={3} className="w-full p-3 border rounded-lg" />
        </div>
        {saved && <p className="text-emerald-700 text-sm mt-2">✅ Enregistré.</p>}
      </section>

      {/* Demandes */}
      <section className="bg-white rounded-2xl shadow-sm p-4">
        <h3 className="font-bold text-gray-800 mb-1">Demandes d’accès ({allRequests.length})</h3>
        <p className="text-xs text-gray-500 mb-2">
          Après encaissement : générez le code, envoyez-le par WhatsApp, ou déverrouillez directement.
        </p>
        <ol className="mb-3 grid gap-1 rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] leading-relaxed text-amber-900">
          <li><span className="font-bold">1.</span> Vérifiez le paiement (Mobile Money / espèces).</li>
          <li><span className="font-bold">2.</span> Le code ci-dessous correspond à ce contenu et à l’identifiant de l’utilisateur.</li>
          <li><span className="font-bold">3.</span> « Envoyer le code par WhatsApp » transmet le code ; l’utilisateur le saisit pour télécharger.</li>
        </ol>
        {allRequests.length === 0 && <p className="text-sm text-gray-400">Aucune demande pour le moment.</p>}
        <div className="space-y-2">
          {allRequests.map((r) => {
            const code = unlockCodeFor(r.contentId, r.deviceId);
            const done = !!unlocks[r.contentId];
            return (
              <div key={r.key} className="border border-gray-100 rounded-xl p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-800 text-sm">{r.title}</p>
                    <p className="text-xs text-gray-500">
                      {KIND_LABEL[r.kind] || r.kind} · {r.price} FCFA · identifiant <code className="font-mono">{r.deviceId}</code>
                      {r.userName ? ` · ${r.userName}` : ''} · {timeAgo(r.date)}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[10px] font-bold px-2 py-1 rounded-full ${done ? 'bg-emerald-100 text-emerald-700' : r.status === 'paye' ? 'bg-blue-100 text-blue-700' : r.status === 'traite' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                    {done ? 'DÉVERROUILLÉ' : r.status === 'paye' || r.status === 'traite' ? 'PAYÉ' : 'EN ATTENTE'}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2 bg-gray-50 rounded-lg p-2">
                  <span className="text-xs text-gray-500">Code :</span>
                  <code data-testid={`admin-code-${r.contentId}`} className="font-mono font-bold text-gray-900">{code}</code>
                  <button onClick={() => copy(code)} className="p-1 text-gray-500" aria-label="Copier le code"><Copy className="w-4 h-4" /></button>
                </div>
                <button
                  onClick={() => sendByWhatsApp(code, r.title, r.deviceId, r.price)}
                  data-testid={`admin-whatsapp-${r.contentId}`}
                  className="mt-2 w-full bg-[#25D366] text-white py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" /> Envoyer le code par WhatsApp
                </button>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <button
                    onClick={() => { void unlock(r.serverId, r.contentId, r.kind, r.title); }}
                    className="bg-emerald-600 text-white py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Unlock className="w-4 h-4" /> Déverrouiller
                  </button>
                  <button
                    onClick={() => { revokeUnlock(r.contentId); setUnlocks(loadUnlocks()); }}
                    className="bg-gray-100 text-gray-700 py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Lock className="w-4 h-4" /> Retirer
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Code manuel */}
      <section className="bg-white rounded-2xl shadow-sm p-4">
        <h3 className="font-bold text-gray-800 mb-1">Calculer un code manuellement</h3>
        <p className="text-xs text-gray-500 mb-3">
          Si l’utilisateur vous appelle sans avoir envoyé de demande, saisissez l’identifiant du
          contenu et celui de son appareil.
        </p>
        <input value={manualContent} onChange={(e) => setManualContent(e.target.value)} placeholder="Identifiant du cours / livre" className="w-full p-3 border rounded-lg mb-2" />
        <input value={manualDevice} onChange={(e) => setManualDevice(e.target.value.toUpperCase())} placeholder="Identifiant de l’utilisateur (MSP-XXXXX-XXXXX)" className="w-full p-3 border rounded-lg mb-2 font-mono" />
        {manualContent && manualDevice && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 bg-emerald-50 rounded-lg p-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <code data-testid="admin-code-manuel" className="font-mono font-bold text-emerald-900 text-lg">{unlockCodeFor(manualContent.trim(), manualDevice.trim())}</code>
              <button onClick={() => copy(unlockCodeFor(manualContent.trim(), manualDevice.trim()))} className="p-1 text-emerald-700" aria-label="Copier"><Copy className="w-4 h-4" /></button>
            </div>
            <button
              onClick={() => sendByWhatsApp(unlockCodeFor(manualContent.trim(), manualDevice.trim()), manualContent.trim(), manualDevice.trim(), '')}
              className="w-full bg-[#25D366] text-white py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" /> Envoyer ce code par WhatsApp
            </button>
          </div>
        )}
      </section>

      {/* Accès accordés */}
      <section className="bg-white rounded-2xl shadow-sm p-4">
        <h3 className="font-bold text-gray-800 mb-2">Accès accordés ({Object.keys(unlocks).length})</h3>
        {Object.keys(unlocks).length === 0 && <p className="text-sm text-gray-400">Aucun contenu déverrouillé.</p>}
        <div className="space-y-2">
          {Object.values(unlocks).map((u) => (
            <div key={u.contentId} className="flex items-center gap-3 border border-gray-100 rounded-xl p-3">
              <Unlock className="w-5 h-5 text-emerald-600 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-800 text-sm truncate">{u.title}</p>
                <p className="text-xs text-gray-500">
                  {u.kind === 'livre' ? 'Livre' : u.kind === 'bulletin' ? 'Bulletin (PDF)' : u.kind === 'formation' ? 'Formation MOOC' : 'Cours'} · {new Date(u.unlockedAt).toLocaleDateString('fr-FR')} · {u.via === 'code' ? 'par code' : 'par l’administrateur'}
                </p>
              </div>
              <button onClick={() => { revokeUnlock(u.contentId); setUnlocks(loadUnlocks()); }} className="px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg text-xs font-bold">
                Retirer
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
