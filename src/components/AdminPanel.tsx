import React, {useMemo, useState} from 'react';
import {
  AlertCircle,
  Bell,
  Building2,
  Check,
  Clock,
  Edit2,
  History,
  KeyRound,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Route,
  Search,
  Send,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {dataStore} from '../services/dataStore';
import {
  getNotificationPermissionState,
  requestPushNotificationPermission,
  triggerDevicePushAlert,
} from '../services/pushNotifications';
import {
  STATUS_LABELS,
  type BuildingMarker,
  type HouseholdStatus,
  type HouseholdVisit,
  type MarkerColor,
  type PushAlert,
  type SessionUser,
  type StreetClaim,
  type TeamMember,
} from '../types';
import {
  fetchParis13StreetGeometry,
  formatDateTime,
  formatHour,
  forwardGeocodeParis13,
  PARIS_13_CENTER,
} from '../utils/geo';

interface AdminPanelProps {
  currentUser: SessionUser;
  members: TeamMember[];
  buildings: BuildingMarker[];
  visits: HouseholdVisit[];
  streetClaims: StreetClaim[];
  alerts: PushAlert[];
  onFeedback: (msg: string, tone?: 'info' | 'warning' | 'success') => void;
}

const ALL_STATUSES: HouseholdStatus[] = [
  'allumage_fait',
  'hanoukia_donnee',
  'absent_repasser',
  'ne_pas_deranger',
  'immeuble_verifie',
];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentUser,
  members,
  buildings,
  visits,
  streetClaims,
  alerts,
  onFeedback,
}) => {
  // Security guard: never render admin controls for non-admin users
  if (currentUser.role !== 'admin') {
    return null;
  }

  // Push Alert composer state
  const [alertMessage, setAlertMessage] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);
  const [notifPermission, setNotifPermission] = useState(
    getNotificationPermissionState()
  );

  // Orange Street Manager state
  const [orangeStreetInput, setOrangeStreetInput] = useState('');
  const [orangeAssigneeId, setOrangeAssigneeId] = useState('');
  const [orangeAssigneeName, setOrangeAssigneeName] = useState('');
  const [savingOrange, setSavingOrange] = useState(false);
  const [editingClaimId, setEditingClaimId] = useState<string | null>(null);
  const [claimDraftStreet, setClaimDraftStreet] = useState('');
  const [claimDraftPerson, setClaimDraftPerson] = useState('');

  // History Manager state (Visits & Buildings)
  const [historyTab, setHistoryTab] = useState<'visits' | 'buildings'>('visits');
  const [historySearch, setHistorySearch] = useState('');
  const [selectedVisitIds, setSelectedVisitIds] = useState<string[]>([]);
  const [selectedBuildingIds, setSelectedBuildingIds] = useState<string[]>([]);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [editingVisitId, setEditingVisitId] = useState<string | null>(null);
  const [visitDraft, setVisitDraft] = useState<{
    address: string;
    familyName: string;
    memberName: string;
    status: HouseholdStatus;
    digicode: string;
    note: string;
  } | null>(null);

  // Whitelist & stock add/edit state
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberPin, setMemberPin] = useState('');
  const [memberHanoukiot, setMemberHanoukiot] = useState('10');
  const [memberBougies, setMemberBougies] = useState('12');
  const [savingMember, setSavingMember] = useState(false);

  // Per-member inline stock drafts (for typing exact numbers)
  const [stockEdits, setStockEdits] = useState<
    Record<string, {hanoukiot: string; bougies: string}>
  >({});

  // Full evening reset ("Nouveau soir") state
  const [resetStocksToo, setResetStocksToo] = useState(true);
  const [resetDefaultHanoukiot, setResetDefaultHanoukiot] = useState('0');
  const [resetDefaultBougies, setResetDefaultBougies] = useState('0');
  const [confirmEveningReset, setConfirmEveningReset] = useState(false);
  const [resettingEvening, setResettingEvening] = useState(false);

  // Yellow Urgency / RDV form state
  const [urgAddress, setUrgAddress] = useState('');
  const [urgTime, setUrgTime] = useState('20:30');
  const [urgDigicode, setUrgDigicode] = useState('');
  const [urgNote, setUrgNote] = useState('');
  const [savingUrgency, setSavingUrgency] = useState(false);

  const urgencies = buildings.filter((b) => b.color === 'yellow');
  const activeClaims = useMemo(
    () => streetClaims.filter((c) => c.status === 'active'),
    [streetClaims]
  );
  const finishedClaims = useMemo(
    () => streetClaims.filter((c) => c.status === 'finished'),
    [streetClaims]
  );

  const filteredVisits = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return visits;
    return visits.filter(
      (v) =>
        v.address.toLowerCase().includes(q) ||
        v.familyName.toLowerCase().includes(q) ||
        v.memberName.toLowerCase().includes(q) ||
        v.note.toLowerCase().includes(q) ||
        STATUS_LABELS[v.status].toLowerCase().includes(q)
    );
  }, [visits, historySearch]);

  const filteredBuildings = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return buildings;
    return buildings.filter(
      (b) =>
        b.address.toLowerCase().includes(q) ||
        b.createdBy.toLowerCase().includes(q) ||
        (b.completedBy || '').toLowerCase().includes(q) ||
        b.digicode.toLowerCase().includes(q)
    );
  }, [buildings, historySearch]);

  const handleEnableBrowserNotifications = async () => {
    const next = await requestPushNotificationPermission();
    setNotifPermission(next);
    if (next === 'granted') {
      onFeedback('Notifications navigateur activées sur cet appareil.', 'success');
    } else {
      onFeedback('Permission de notification refusée ou indisponible.', 'warning');
    }
  };

  const handleSendPushAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = alertMessage.trim();
    if (!msg) return;
    setSendingAlert(true);
    try {
      await dataStore.sendPushAlert(msg, currentUser.name);
      await triggerDevicePushAlert({
        title: 'Alerte équipe Mivtsaïm 13e',
        body: msg,
        tag: `alert-${Date.now()}`,
      });
      setAlertMessage('');
      onFeedback('Alerte diffusée en direct à toute l’équipe !', 'success');
    } finally {
      setSendingAlert(false);
    }
  };

  const handleAddOrangeStreet = async (e: React.FormEvent) => {
    e.preventDefault();
    const st = orangeStreetInput.trim();
    const person = orangeAssigneeName.trim();
    if (!st || !person) return;
    setSavingOrange(true);
    try {
      void fetchParis13StreetGeometry(st);
      await dataStore.adminAddStreetClaim({
        streetName: st,
        memberName: person,
        memberId: orangeAssigneeId || undefined,
      });
      setOrangeStreetInput('');
      setOrangeAssigneeId('');
      setOrangeAssigneeName('');
      onFeedback(`Rue ajoutée en orange : ${st} (${person})`, 'success');
    } finally {
      setSavingOrange(false);
    }
  };

  const handleSaveClaimEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClaimId || !claimDraftStreet.trim() || !claimDraftPerson.trim()) {
      return;
    }
    void fetchParis13StreetGeometry(claimDraftStreet.trim());
    await dataStore.updateStreetClaim(editingClaimId, {
      streetName: claimDraftStreet.trim(),
      memberName: claimDraftPerson.trim(),
    });
    setEditingClaimId(null);
    onFeedback('Rue orange mise à jour.', 'success');
  };

  const handleSaveVisitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVisitId || !visitDraft) return;
    await dataStore.updateVisit(editingVisitId, visitDraft);
    setEditingVisitId(null);
    setVisitDraft(null);
    onFeedback('Entrée d’historique modifiée.', 'success');
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = memberName.trim();
    if (!cleanName) return;
    if (!editingMemberId && !/^\d{4}$/.test(memberPin)) {
      onFeedback('Définissez un code PIN à 4 chiffres pour le membre.', 'warning');
      return;
    }
    if (memberPin && !/^\d{4}$/.test(memberPin)) {
      onFeedback('Le nouveau code PIN doit contenir exactement 4 chiffres.', 'warning');
      return;
    }

    setSavingMember(true);
    try {
      await dataStore.addOrUpdateMember({
        id: editingMemberId || undefined,
        name: cleanName,
        pin: memberPin || undefined,
        stockHanoukiot: Math.max(0, Number.parseInt(memberHanoukiot, 10) || 0),
        stockBougies: Math.max(0, Number.parseInt(memberBougies, 10) || 0),
      });
      onFeedback(
        editingMemberId
          ? `Membre ${cleanName} mis à jour.`
          : `${cleanName} ajouté à la liste blanche.`,
        'success'
      );
      setEditingMemberId(null);
      setMemberName('');
      setMemberPin('');
      setMemberHanoukiot('10');
      setMemberBougies('12');
    } finally {
      setSavingMember(false);
    }
  };

  const handleResetForNewEvening = async () => {
    setResettingEvening(true);
    try {
      await dataStore.resetForNewEvening({
        resetStocks: resetStocksToo,
        defaultHanoukiot: Math.max(
          0,
          Number.parseInt(resetDefaultHanoukiot, 10) || 0
        ),
        defaultBougies: Math.max(
          0,
          Number.parseInt(resetDefaultBougies, 10) || 0
        ),
      });
      setStockEdits({});
      setConfirmEveningReset(false);
      onFeedback(
        resetStocksToo
          ? 'Tout a été remis à zéro pour le nouveau soir (compteurs, carte, rues et stocks).'
          : 'Tout a été remis à zéro pour le nouveau soir (stocks conservés).',
        'success'
      );
    } finally {
      setResettingEvening(false);
    }
  };

  const handleCreateUrgency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urgAddress.trim()) return;
    setSavingUrgency(true);
    try {
      const geo = await forwardGeocodeParis13(urgAddress);
      const lat = geo?.lat ?? PARIS_13_CENTER[0];
      const lng = geo?.lng ?? PARIS_13_CENTER[1];
      await dataStore.addBuildingMarker({
        address: urgAddress.trim(),
        lat,
        lng,
        color: 'yellow',
        markerType: 'urgency',
        digicode: urgDigicode.trim(),
        urgencyTime: urgTime.trim(),
        urgencyNote: urgNote.trim(),
        createdBy: currentUser.name,
      });
      setUrgAddress('');
      setUrgDigicode('');
      setUrgNote('');
      onFeedback('Point Jaune (Urgence / RDV) ajouté sur la carte !', 'success');
    } finally {
      setSavingUrgency(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 0. New Evening Full Reset ("Tout remettre à zéro") */}
      <section className="rounded-2xl border border-rose-500/40 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400">
            <RotateCcw className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Nouveau soir de Hanoucca · Tout remettre à zéro
            </h2>
            <p className="text-xs text-slate-400">
              Efface tous les passages, marqueurs de la carte, rues en orange et
              alertes pour repartir de zéro (la liste des équipiers et leurs
              codes PIN sont conservés).
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-3.5 space-y-3">
          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={resetStocksToo}
              onChange={(e) => setResetStocksToo(e.target.checked)}
              className="h-4 w-4 rounded accent-amber-400"
            />
            <span>
              Réinitialiser aussi le stock de chacun (vous pourrez ensuite
              ajuster chaque personne individuellement ci-dessous)
            </span>
          </label>

          {resetStocksToo && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="reset-def-h"
                  className="block text-xs font-semibold text-slate-400 mb-1"
                >
                  Hanoukiot de départ (par équipier)
                </label>
                <input
                  id="reset-def-h"
                  type="number"
                  min={0}
                  value={resetDefaultHanoukiot}
                  onChange={(e) => setResetDefaultHanoukiot(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070B14] px-3 font-mono-nums text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="reset-def-b"
                  className="block text-xs font-semibold text-slate-400 mb-1"
                >
                  Boîtes de bougies de départ
                </label>
                <input
                  id="reset-def-b"
                  type="number"
                  min={0}
                  value={resetDefaultBougies}
                  onChange={(e) => setResetDefaultBougies(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070B14] px-3 font-mono-nums text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {confirmEveningReset ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={resettingEvening}
              onClick={handleResetForNewEvening}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-bold text-white hover:bg-rose-500 transition-colors disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" />
              <span>
                {resettingEvening
                  ? 'Remise à zéro...'
                  : 'Confirmer : tout remettre à zéro'}
              </span>
            </button>
            <button
              type="button"
              disabled={resettingEvening}
              onClick={() => setConfirmEveningReset(false)}
              className="min-h-[48px] rounded-xl border border-slate-700 px-4 text-sm font-semibold text-slate-300 hover:bg-slate-800"
            >
              Annuler
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmEveningReset(true)}
            className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 px-5 text-sm font-bold text-rose-200 hover:bg-rose-500 hover:text-white transition-colors"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Tout remettre à zéro pour ce soir</span>
          </button>
        )}
      </section>

      {/* 1. Orange Streets Manager (Add / Edit / Remove orange lines on map) */}
      <section className="rounded-2xl border border-orange-500/35 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/20 text-orange-400">
            <Route className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Gestion des rues en orange ({activeClaims.length})
            </h2>
            <p className="text-xs text-slate-400">
              Ajoutez une rue orange en indiquant qui s’y trouve, ou retirez une
              ligne orange de la carte
            </p>
          </div>
        </div>

        <form onSubmit={handleAddOrangeStreet} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="adm-orange-street"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Rue (Paris 13e)
              </label>
              <input
                id="adm-orange-street"
                type="text"
                required
                value={orangeStreetInput}
                onChange={(e) => setOrangeStreetInput(e.target.value)}
                placeholder="Ex : Rue de Tolbiac"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="adm-orange-person"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Qui se trouve là-bas ?
              </label>
              <input
                id="adm-orange-person"
                type="text"
                required
                value={orangeAssigneeName}
                onChange={(e) => {
                  setOrangeAssigneeName(e.target.value);
                  setOrangeAssigneeId('');
                }}
                placeholder="Ex : Mendel, ou Pinou & Sarah"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
              />
            </div>
          </div>

          {members.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1">
                Choix rapide :
              </span>
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setOrangeAssigneeId(m.id);
                    setOrangeAssigneeName(m.name);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                    orangeAssigneeId === m.id
                      ? 'border-orange-400 bg-orange-500 text-slate-950'
                      : 'border-slate-700 bg-[#0B1120] text-slate-200 hover:border-orange-400/50'
                  }`}
                >
                  {m.name}
                </button>
              ))}
            </div>
          )}

          <button
            type="submit"
            disabled={savingOrange}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 text-sm font-bold text-slate-950 hover:bg-orange-400 transition-colors disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>
              {savingOrange
                ? 'Ajout...'
                : 'Afficher toute la rue en orange'}
            </span>
          </button>
        </form>

        {/* Active orange streets list */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-400">
            Rues actuellement affichées en orange ({activeClaims.length})
          </p>
          {activeClaims.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-[#0B1120] p-3.5 text-xs text-slate-400">
              Aucune rue orange active sur la carte.
            </p>
          ) : (
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120]">
              {activeClaims.map((claim) =>
                editingClaimId === claim.id ? (
                  <form
                    key={claim.id}
                    onSubmit={handleSaveClaimEdit}
                    className="p-3 space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={claimDraftStreet}
                        onChange={(e) => setClaimDraftStreet(e.target.value)}
                        placeholder="Nom de la rue"
                        className="min-h-[40px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-orange-400 focus:outline-none"
                      />
                      <input
                        type="text"
                        required
                        value={claimDraftPerson}
                        onChange={(e) => setClaimDraftPerson(e.target.value)}
                        placeholder="Qui s’y trouve"
                        className="min-h-[40px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-orange-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Enregistrer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingClaimId(null)}
                        className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                      >
                        Annuler
                      </button>
                    </div>
                  </form>
                ) : (
                  <div
                    key={claim.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500"
                          aria-hidden="true"
                        />
                        <p className="text-sm font-bold text-white truncate">
                          {claim.streetName}
                        </p>
                      </div>
                      <p className="text-xs text-orange-300 mt-0.5">
                        {claim.memberName} · depuis {formatHour(claim.startedAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingClaimId(claim.id);
                          setClaimDraftStreet(claim.streetName);
                          setClaimDraftPerson(claim.memberName);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-sky-400"
                        aria-label={`Modifier ${claim.streetName}`}
                        title="Modifier rue ou personne"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dataStore.deleteStreetClaim(claim.id);
                          onFeedback(
                            `Ligne orange supprimée : ${claim.streetName}`,
                            'info'
                          );
                        }}
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500 hover:text-white transition-colors"
                        title="Enlever cette rue orange"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Enlever</span>
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>

        {/* Finished streets history */}
        {finishedClaims.length > 0 && (
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-400">
                Historique des rues terminées ({finishedClaims.length})
              </p>
              <button
                type="button"
                onClick={async () => {
                  await dataStore.clearFinishedStreets();
                  onFeedback('Historique des rues terminées vidé.', 'info');
                }}
                className="text-xs font-semibold text-rose-300 hover:text-rose-200"
              >
                Tout supprimer
              </button>
            </div>
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120] max-h-48 overflow-y-auto">
              {finishedClaims.map((claim) => (
                <div
                  key={claim.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                >
                  <span className="text-slate-200 truncate">
                    <strong>{claim.streetName}</strong> · {claim.memberName}
                    {claim.finishedAt ? ` (${formatHour(claim.finishedAt)})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => dataStore.deleteStreetClaim(claim.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                    aria-label={`Supprimer ${claim.streetName}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Full History Manager (Visits & Building Markers) */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-400/15 text-sky-400">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                Gestion des historiques
              </h2>
              <p className="text-xs text-slate-400">
                Modifiez, filtrez ou supprimez n’importe quel passage ou marqueur
              </p>
            </div>
          </div>

          <div className="flex rounded-xl border border-slate-800 bg-[#0B1120] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setHistoryTab('visits');
                setConfirmClearHistory(false);
              }}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                historyTab === 'visits'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Passages ({visits.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setHistoryTab('buildings');
                setConfirmClearHistory(false);
              }}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                historyTab === 'buildings'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Immeubles ({buildings.length})
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder={
              historyTab === 'visits'
                ? 'Rechercher une adresse, famille, équipier, note...'
                : 'Rechercher un immeuble, digicode, équipier...'
            }
            className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070B14] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        {historyTab === 'visits' ? (
          <>
            {visits.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ids = filteredVisits.map((v) => v.id);
                      const allSel =
                        ids.length > 0 &&
                        ids.every((id) => selectedVisitIds.includes(id));
                      setSelectedVisitIds(allSel ? [] : ids);
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    {filteredVisits.length > 0 &&
                    filteredVisits.every((v) => selectedVisitIds.includes(v.id))
                      ? 'Tout désélectionner'
                      : 'Tout sélectionner'}
                  </button>
                  {selectedVisitIds.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await dataStore.deleteVisitsBulk(selectedVisitIds);
                        setSelectedVisitIds([]);
                        onFeedback('Passages sélectionnés supprimés.', 'info');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 font-bold text-white hover:bg-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Supprimer ({selectedVisitIds.length})</span>
                    </button>
                  )}
                </div>

                {confirmClearHistory ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await dataStore.deleteVisitsBulk(visits.map((v) => v.id));
                        setSelectedVisitIds([]);
                        setConfirmClearHistory(false);
                        onFeedback('Tout l’historique des passages a été vidé.', 'info');
                      }}
                      className="rounded-lg bg-rose-600 px-2.5 py-1.5 font-bold text-white hover:bg-rose-500"
                    >
                      Confirmer tout supprimer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:bg-slate-800"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/15"
                  >
                    Vider les passages
                  </button>
                )}
              </div>
            )}

            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120] max-h-80 overflow-y-auto">
              {filteredVisits.length === 0 ? (
                <p className="p-4 text-sm text-slate-400">
                  Aucun passage trouvé.
                </p>
              ) : (
                filteredVisits.map((v) =>
                  editingVisitId === v.id && visitDraft ? (
                    <form
                      key={v.id}
                      onSubmit={handleSaveVisitEdit}
                      className="p-3.5 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={visitDraft.address}
                          onChange={(e) =>
                            setVisitDraft({
                              ...visitDraft,
                              address: e.target.value,
                            })
                          }
                          placeholder="Adresse"
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={visitDraft.familyName}
                          onChange={(e) =>
                            setVisitDraft({
                              ...visitDraft,
                              familyName: e.target.value,
                            })
                          }
                          placeholder="Famille"
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={visitDraft.status}
                          onChange={(e) =>
                            setVisitDraft({
                              ...visitDraft,
                              status: e.target.value as HouseholdStatus,
                            })
                          }
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white"
                        >
                          {ALL_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={visitDraft.memberName}
                          onChange={(e) =>
                            setVisitDraft({
                              ...visitDraft,
                              memberName: e.target.value,
                            })
                          }
                          placeholder="Équipier"
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={visitDraft.digicode}
                          onChange={(e) =>
                            setVisitDraft({
                              ...visitDraft,
                              digicode: e.target.value,
                            })
                          }
                          placeholder="Digicode"
                          className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white"
                        />
                      </div>
                      <input
                        type="text"
                        value={visitDraft.note}
                        onChange={(e) =>
                          setVisitDraft({...visitDraft, note: e.target.value})
                        }
                        placeholder="Note"
                        className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Enregistrer</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVisitId(null);
                            setVisitDraft(null);
                          }}
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          Annuler
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div
                      key={v.id}
                      className="flex items-start gap-2.5 px-3.5 py-3"
                    >
                      <input
                        type="checkbox"
                        checked={selectedVisitIds.includes(v.id)}
                        onChange={() =>
                          setSelectedVisitIds((prev) =>
                            prev.includes(v.id)
                              ? prev.filter((id) => id !== v.id)
                              : [...prev, v.id]
                          )
                        }
                        aria-label={`Sélectionner ${v.address}`}
                        className="mt-1 h-4 w-4 shrink-0 accent-amber-400"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-white truncate">
                            {v.address}
                          </p>
                          <span className="font-mono-nums text-[11px] text-slate-400 shrink-0">
                            {formatDateTime(v.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-amber-300">
                          {STATUS_LABELS[v.status]}
                          {v.familyName ? ` · ${v.familyName}` : ''}
                          {` · Par ${v.memberName}`}
                        </p>
                        {v.note && (
                          <p className="text-xs text-slate-400 italic truncate">
                            « {v.note} »
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVisitId(v.id);
                            setVisitDraft({
                              address: v.address,
                              familyName: v.familyName,
                              memberName: v.memberName,
                              status: v.status,
                              digicode: v.digicode,
                              note: v.note,
                            });
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-sky-400"
                          aria-label={`Modifier ${v.address}`}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await dataStore.deleteVisit(v.id);
                            setSelectedVisitIds((prev) =>
                              prev.filter((id) => id !== v.id)
                            );
                            onFeedback('Passage supprimé.', 'info');
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                          aria-label={`Supprimer ${v.address}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                )
              )}
            </div>
          </>
        ) : (
          <>
            {buildings.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ids = filteredBuildings.map((b) => b.id);
                      const allSel =
                        ids.length > 0 &&
                        ids.every((id) => selectedBuildingIds.includes(id));
                      setSelectedBuildingIds(allSel ? [] : ids);
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    {filteredBuildings.length > 0 &&
                    filteredBuildings.every((b) =>
                      selectedBuildingIds.includes(b.id)
                    )
                      ? 'Tout désélectionner'
                      : 'Tout sélectionner'}
                  </button>
                  {selectedBuildingIds.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await dataStore.deleteBuildingsBulk(selectedBuildingIds);
                        setSelectedBuildingIds([]);
                        onFeedback('Marqueurs sélectionnés supprimés.', 'info');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 font-bold text-white hover:bg-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Supprimer ({selectedBuildingIds.length})</span>
                    </button>
                  )}
                </div>

                {confirmClearHistory ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await dataStore.deleteBuildingsBulk(
                          buildings.map((b) => b.id)
                        );
                        setSelectedBuildingIds([]);
                        setConfirmClearHistory(false);
                        onFeedback('Tous les immeubles ont été supprimés.', 'info');
                      }}
                      className="rounded-lg bg-rose-600 px-2.5 py-1.5 font-bold text-white hover:bg-rose-500"
                    >
                      Confirmer tout supprimer
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:bg-slate-800"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/15"
                  >
                    Vider les immeubles
                  </button>
                )}
              </div>
            )}

            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120] max-h-80 overflow-y-auto">
              {filteredBuildings.length === 0 ? (
                <p className="p-4 text-sm text-slate-400">
                  Aucun immeuble trouvé.
                </p>
              ) : (
                filteredBuildings.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center gap-2.5 px-3.5 py-3"
                  >
                    <input
                      type="checkbox"
                      checked={selectedBuildingIds.includes(b.id)}
                      onChange={() =>
                        setSelectedBuildingIds((prev) =>
                          prev.includes(b.id)
                            ? prev.filter((id) => id !== b.id)
                            : [...prev, b.id]
                        )
                      }
                      aria-label={`Sélectionner ${b.address}`}
                      className="h-4 w-4 shrink-0 accent-amber-400"
                    />
                    <Building2
                      className={`h-4 w-4 shrink-0 ${
                        b.color === 'green'
                          ? 'text-emerald-400'
                          : b.color === 'yellow'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white truncate">
                        {b.address}
                      </p>
                      <p className="text-xs text-slate-400">
                        {b.color === 'green'
                          ? 'VERT'
                          : b.color === 'yellow'
                          ? 'JAUNE'
                          : 'ROUGE'}
                        {b.digicode ? ` · Code ${b.digicode}` : ''}
                        {` · ${b.completedBy || b.createdBy}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <select
                        aria-label={`Couleur de ${b.address}`}
                        value={b.color}
                        onChange={(e) =>
                          dataStore.updateBuildingColor(
                            b.id,
                            e.target.value as MarkerColor,
                            currentUser.name
                          )
                        }
                        className="h-8 rounded-lg border border-slate-700 bg-[#070B14] px-2 text-xs text-slate-200"
                      >
                        <option value="green">Vert</option>
                        <option value="red">Rouge</option>
                        <option value="yellow">Jaune</option>
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          await dataStore.deleteBuildingMarker(b.id);
                          setSelectedBuildingIds((prev) =>
                            prev.filter((id) => id !== b.id)
                          );
                          onFeedback('Marqueur supprimé.', 'info');
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                        aria-label={`Supprimer ${b.address}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </section>

      {/* 3. Push Notification Broadcaster */}
      <section className="rounded-2xl border border-amber-400/35 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/20 text-amber-400">
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                Envoi d’alerte Push en direct
              </h2>
              <p className="text-xs text-slate-400">
                Déclenche bannière, vibration et notification sur tous les
                appareils connectés
              </p>
            </div>
          </div>

          {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={handleEnableBrowserNotifications}
              className="min-h-[40px] rounded-xl border border-sky-400/40 bg-sky-400/10 px-3 text-xs font-semibold text-sky-300 hover:bg-sky-400/20"
            >
              Activer notifications ici
            </button>
          )}
        </div>

        <form onSubmit={handleSendPushAlert} className="space-y-3">
          <textarea
            rows={2}
            required
            value={alertMessage}
            onChange={(e) => setAlertMessage(e.target.value)}
            placeholder="Ex : Il me reste 15 Hanoukiot au métro Place d’Italie si quelqu’un est à sec"
            className="w-full rounded-xl border border-slate-700 bg-[#070B14] p-3.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sendingAlert || !alertMessage.trim()}
            className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>
              {sendingAlert ? 'Envoi...' : 'Diffuser à toute l’équipe'}
            </span>
          </button>
        </form>

        {alerts.length > 0 && (
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <p className="text-xs font-semibold text-slate-400">
              Historique des alertes diffusées ({alerts.length})
            </p>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-[#0B1120] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="text-slate-100">{a.message}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {a.senderName} · {formatHour(a.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => dataStore.deletePushAlert(a.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                    aria-label="Supprimer cette alerte"
                    title="Supprimer cette alerte"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4. Yellow Urgencies / RDV Manager */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
            <AlertCircle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Urgences & RDV (Marqueurs Jaunes)
            </h2>
            <p className="text-xs text-slate-400">
              Signalez où l’équipe est attendue en priorité sur la carte
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateUrgency} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="urg-addr"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Adresse (Paris 13e)
              </label>
              <input
                id="urg-addr"
                type="text"
                required
                value={urgAddress}
                onChange={(e) => setUrgAddress(e.target.value)}
                placeholder="Ex : 28 Rue de Tolbiac, 75013 Paris"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="urg-time"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Heure RDV
              </label>
              <input
                id="urg-time"
                type="time"
                value={urgTime}
                onChange={(e) => setUrgTime(e.target.value)}
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 font-mono-nums text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="urg-code"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Digicode (optionnel)
              </label>
              <input
                id="urg-code"
                type="text"
                value={urgDigicode}
                onChange={(e) => setUrgDigicode(e.target.value)}
                placeholder="Ex : B192"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 font-mono-nums text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="urg-note"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Consigne pour l’équipe
              </label>
              <input
                id="urg-note"
                type="text"
                required
                value={urgNote}
                onChange={(e) => setUrgNote(e.target.value)}
                placeholder="Ex : Personne âgée demande allumage à 20h30"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingUrgency}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            <span>
              {savingUrgency ? 'Placement...' : 'Créer le point Jaune'}
            </span>
          </button>
        </form>

        {urgencies.length > 0 && (
          <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120]">
            {urgencies.map((u) => (
              <div
                key={u.id}
                className="flex items-start justify-between gap-3 p-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <MapPin className="h-4 w-4 text-amber-400 shrink-0" />
                    <span className="truncate">{u.address}</span>
                  </div>
                  <p className="text-xs text-amber-200 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{u.urgencyTime || 'Urgent'}</span>
                    {u.digicode && <span>· Code {u.digicode}</span>}
                  </p>
                  {u.urgencyNote && (
                    <p className="text-xs text-slate-300">{u.urgencyNote}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      dataStore.updateBuildingColor(
                        u.id,
                        'green',
                        currentUser.name
                      )
                    }
                    className="min-h-[40px] rounded-lg bg-emerald-500/20 px-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
                  >
                    Clôturer
                  </button>
                  <button
                    type="button"
                    onClick={() => dataStore.deleteBuildingMarker(u.id)}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15"
                    aria-label="Supprimer cette urgence"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Whitelist, PIN & Individual Stock Management */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-400/15 text-sky-400">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              Équipe, Codes PIN & Stocks de chacun ({members.length})
            </h2>
            <p className="text-xs text-slate-400">
              Gérez les prénoms autorisés et décidez exactement du stock de
              Hanoukiot et bougies de chaque équipier
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveMember} className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              required
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="Prénom (ex : Pinou)"
              className="sm:col-span-5 min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <div className="relative sm:col-span-4">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={4}
                value={memberPin}
                onChange={(e) =>
                  setMemberPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
                placeholder={
                  editingMemberId ? 'Nouveau PIN (optionnel)' : 'PIN 4 chiffres'
                }
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] pl-9 pr-3 font-mono-nums text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <button
                type="submit"
                disabled={savingMember}
                className="flex-1 min-h-[46px] rounded-xl bg-sky-400 px-4 text-sm font-bold text-slate-950 hover:bg-sky-300 transition-colors"
              >
                {editingMemberId ? 'Mettre à jour' : 'Ajouter'}
              </button>
              {editingMemberId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMemberId(null);
                    setMemberName('');
                    setMemberPin('');
                    setMemberHanoukiot('10');
                    setMemberBougies('12');
                  }}
                  className="min-h-[46px] rounded-xl border border-slate-700 px-3 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Annuler
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="mem-stock-h"
                className="block text-[11px] font-semibold text-slate-400 mb-1"
              >
                Stock Hanoukiot
              </label>
              <input
                id="mem-stock-h"
                type="number"
                min={0}
                value={memberHanoukiot}
                onChange={(e) => setMemberHanoukiot(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070B14] px-3 font-mono-nums text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="mem-stock-b"
                className="block text-[11px] font-semibold text-slate-400 mb-1"
              >
                Stock Boîtes de bougies
              </label>
              <input
                id="mem-stock-b"
                type="number"
                min={0}
                value={memberBougies}
                onChange={(e) => setMemberBougies(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#070B14] px-3 font-mono-nums text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>
        </form>

        <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120]">
          {members.length === 0 ? (
            <p className="p-4 text-sm text-slate-400">
              Aucun membre enregistré dans la liste blanche.
            </p>
          ) : (
            members.map((m) => {
              const draft = stockEdits[m.id];
              const valH =
                draft !== undefined ? draft.hanoukiot : String(m.stockHanoukiot);
              const valB =
                draft !== undefined ? draft.bougies : String(m.stockBougies);
              const hasPendingDraft =
                draft !== undefined &&
                (Number.parseInt(draft.hanoukiot, 10) !== m.stockHanoukiot ||
                  Number.parseInt(draft.bougies, 10) !== m.stockBougies);

              return (
                <div key={m.id} className="px-4 py-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {m.name}
                      </p>
                      <p className="text-xs text-slate-400 font-mono-nums">
                        {m.stockHanoukiot} Hanouk. · {m.stockBougies} bougies
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMemberId(m.id);
                          setMemberName(m.name);
                          setMemberPin('');
                          setMemberHanoukiot(String(m.stockHanoukiot));
                          setMemberBougies(String(m.stockBougies));
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 hover:text-sky-400"
                        aria-label={`Modifier ${m.name}`}
                        title="Modifier / Réinitialiser PIN"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => dataStore.deleteMember(m.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                        aria-label={`Supprimer ${m.name}`}
                        title="Supprimer de la liste"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Direct per-member exact stock controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold text-amber-300">
                        Hanoukiot
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            dataStore.updateMemberStock(
                              m.id,
                              Math.max(0, m.stockHanoukiot - 1),
                              m.stockBougies
                            )
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800"
                          aria-label={`Retirer 1 Hanoukia à ${m.name}`}
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={valH}
                          onChange={(e) =>
                            setStockEdits((prev) => ({
                              ...prev,
                              [m.id]: {
                                hanoukiot: e.target.value,
                                bougies:
                                  prev[m.id]?.bougies ?? String(m.stockBougies),
                              },
                            }))
                          }
                          onBlur={() => {
                            const parsedH = Math.max(
                              0,
                              Number.parseInt(valH, 10) || 0
                            );
                            const parsedB = Math.max(
                              0,
                              Number.parseInt(valB, 10) || 0
                            );
                            if (parsedH !== m.stockHanoukiot) {
                              void dataStore.updateMemberStock(
                                m.id,
                                parsedH,
                                parsedB
                              );
                            }
                            setStockEdits((prev) => {
                              const next = {...prev};
                              delete next[m.id];
                              return next;
                            });
                          }}
                          aria-label={`Stock Hanoukiot de ${m.name}`}
                          className="w-14 h-7 rounded-md border border-slate-700 bg-[#0B1120] text-center font-mono-nums text-xs font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            dataStore.updateMemberStock(
                              m.id,
                              m.stockHanoukiot + 1,
                              m.stockBougies
                            )
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-400 text-slate-950 hover:bg-amber-300"
                          aria-label={`Ajouter 1 Hanoukia à ${m.name}`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold text-sky-300">
                        Bougies
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            dataStore.updateMemberStock(
                              m.id,
                              m.stockHanoukiot,
                              Math.max(0, m.stockBougies - 1)
                            )
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800"
                          aria-label={`Retirer 1 boîte de bougies à ${m.name}`}
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={valB}
                          onChange={(e) =>
                            setStockEdits((prev) => ({
                              ...prev,
                              [m.id]: {
                                hanoukiot:
                                  prev[m.id]?.hanoukiot ??
                                  String(m.stockHanoukiot),
                                bougies: e.target.value,
                              },
                            }))
                          }
                          onBlur={() => {
                            const parsedH = Math.max(
                              0,
                              Number.parseInt(valH, 10) || 0
                            );
                            const parsedB = Math.max(
                              0,
                              Number.parseInt(valB, 10) || 0
                            );
                            if (parsedB !== m.stockBougies) {
                              void dataStore.updateMemberStock(
                                m.id,
                                parsedH,
                                parsedB
                              );
                            }
                            setStockEdits((prev) => {
                              const next = {...prev};
                              delete next[m.id];
                              return next;
                            });
                          }}
                          aria-label={`Stock bougies de ${m.name}`}
                          className="w-14 h-7 rounded-md border border-slate-700 bg-[#0B1120] text-center font-mono-nums text-xs font-bold text-sky-300 focus:border-sky-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            dataStore.updateMemberStock(
                              m.id,
                              m.stockHanoukiot,
                              m.stockBougies + 1
                            )
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-400 text-slate-950 hover:bg-sky-300"
                          aria-label={`Ajouter 1 boîte de bougies à ${m.name}`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {hasPendingDraft && (
                    <button
                      type="button"
                      onClick={async () => {
                        const parsedH = Math.max(
                          0,
                          Number.parseInt(valH, 10) || 0
                        );
                        const parsedB = Math.max(
                          0,
                          Number.parseInt(valB, 10) || 0
                        );
                        await dataStore.updateMemberStock(
                          m.id,
                          parsedH,
                          parsedB
                        );
                        setStockEdits((prev) => {
                          const next = {...prev};
                          delete next[m.id];
                          return next;
                        });
                        onFeedback(`Stock de ${m.name} mis à jour.`, 'success');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Valider le stock</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
