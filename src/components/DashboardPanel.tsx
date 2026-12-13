import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  Check,
  Edit2,
  History,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {dataStore} from '../services/dataStore';
import {
  STATUS_LABELS,
  type BuildingMarker,
  type HouseholdStatus,
  type HouseholdVisit,
  type SessionUser,
  type TeamMember,
} from '../types';
import {formatDateTime, formatHour} from '../utils/geo';

interface DashboardPanelProps {
  members: TeamMember[];
  buildings: BuildingMarker[];
  visits: HouseholdVisit[];
  currentUser: SessionUser;
}

const ALL_STATUSES: HouseholdStatus[] = [
  'allumage_fait',
  'hanoukia_donnee',
  'absent_repasser',
  'ne_pas_deranger',
  'immeuble_verifie',
];

export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  members,
  buildings,
  visits,
  currentUser,
}) => {
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | HouseholdStatus>('all');
  const [selectedVisitIds, setSelectedVisitIds] = useState<string[]>([]);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [editingVisitId, setEditingVisitId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    address: string;
    familyName: string;
    memberName: string;
    status: HouseholdStatus;
    digicode: string;
    batiment: string;
    etage: string;
    porte: string;
    note: string;
  } | null>(null);

  const isAdmin = currentUser.role === 'admin';

  const myMember = useMemo(
    () =>
      currentUser.role === 'member'
        ? members.find((m) => m.id === currentUser.memberId) || null
        : null,
    [members, currentUser]
  );

  const stats = useMemo(() => {
    const totalAllumages = visits.filter(
      (v) => v.status === 'allumage_fait' || v.status === 'hanoukia_donnee'
    ).length;
    const totalHanoukiot = visits.filter(
      (v) => v.status === 'hanoukia_donnee'
    ).length;
    const totalImmeublesVerifies = buildings.filter(
      (b) => b.color === 'green'
    ).length;

    return {
      totalAllumages,
      totalHanoukiot,
      totalImmeublesVerifies,
    };
  }, [visits, buildings]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return visits.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.address.toLowerCase().includes(q) ||
        v.familyName.toLowerCase().includes(q) ||
        v.memberName.toLowerCase().includes(q) ||
        v.note.toLowerCase().includes(q)
      );
    });
  }, [visits, historySearch, statusFilter]);

  const handleAdjustStock = async (
    field: 'hanoukiot' | 'bougies',
    delta: number
  ) => {
    if (!myMember) return;
    const nextH =
      field === 'hanoukiot'
        ? Math.max(0, myMember.stockHanoukiot + delta)
        : myMember.stockHanoukiot;
    const nextB =
      field === 'bougies'
        ? Math.max(0, myMember.stockBougies + delta)
        : myMember.stockBougies;
    await dataStore.updateMemberStock(myMember.id, nextH, nextB);
  };

  const toggleSelectVisit = (id: string) => {
    setSelectedVisitIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const startEditVisit = (v: HouseholdVisit) => {
    setEditingVisitId(v.id);
    setEditDraft({
      address: v.address,
      familyName: v.familyName,
      memberName: v.memberName,
      status: v.status,
      digicode: v.digicode,
      batiment: v.batiment,
      etage: v.etage,
      porte: v.porte,
      note: v.note,
    });
  };

  const handleSaveEditVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVisitId || !editDraft) return;
    await dataStore.updateVisit(editingVisitId, editDraft);
    setEditingVisitId(null);
    setEditDraft(null);
  };

  return (
    <div className="space-y-5">
      {/* Live Scoreboard */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Tableau de score familial
          </h2>
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5" />
            <span>{isAdmin ? 'Gérer l’historique' : 'Voir tout l’historique'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-3">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-amber-400">
              {stats.totalAllumages}
            </p>
            <p className="mt-0.5 text-xs text-slate-300 leading-snug">
              Allumages réalisés
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-3">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-sky-400">
              {stats.totalHanoukiot}
            </p>
            <p className="mt-0.5 text-xs text-slate-300 leading-snug">
              Hanoukiot distribuées
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-3">
            <p className="font-mono-nums text-2xl sm:text-3xl font-bold text-emerald-400">
              {stats.totalImmeublesVerifies}
            </p>
            <p className="mt-0.5 text-xs text-slate-300 leading-snug">
              Immeubles vérifiés
            </p>
          </div>
        </div>
      </section>

      {/* Personal Stock Management (for logged-in team members) */}
      {myMember && (
        <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-white">
              Mon stock personnel
            </h2>
            <span className="text-xs text-slate-400">
              Déduit automatiquement au don
            </span>
          </div>

          {myMember.stockHanoukiot === 0 && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-100"
            >
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                <strong>Stock de Hanoukiot à 0 !</strong> Prévenez l’Admin ou
                rapprochez-vous d’un point de ravitaillement.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Hanoukiot counter */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#0B1120] p-3.5">
              <div>
                <p className="text-xs text-slate-400">Hanoukiot</p>
                <p
                  className={`font-mono-nums text-2xl font-bold ${
                    myMember.stockHanoukiot === 0
                      ? 'text-rose-400'
                      : 'text-amber-400'
                  }`}
                >
                  {myMember.stockHanoukiot}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAdjustStock('hanoukiot', -1)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0F1626] text-slate-200 hover:bg-slate-800"
                  aria-label="Diminuer le stock de Hanoukiot"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjustStock('hanoukiot', 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400 text-slate-950 hover:bg-amber-300"
                  aria-label="Augmenter le stock de Hanoukiot"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Candle boxes counter */}
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#0B1120] p-3.5">
              <div>
                <p className="text-xs text-slate-400">Boîtes de bougies</p>
                <p className="font-mono-nums text-2xl font-bold text-sky-400">
                  {myMember.stockBougies}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAdjustStock('bougies', -1)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0F1626] text-slate-200 hover:bg-slate-800"
                  aria-label="Diminuer le stock de boîtes de bougies"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjustStock('bougies', 1)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-400 text-slate-950 hover:bg-sky-300"
                  aria-label="Augmenter le stock de boîtes de bougies"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Recent visits preview */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-base font-bold text-white">
            Derniers passages enregistrés
          </h2>
          {isAdmin && visits.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistoryModal(true)}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300"
            >
              Modifier / Supprimer
            </button>
          )}
        </div>
        {visits.length === 0 ? (
          <p className="text-sm text-slate-400">
            Utilisez le bouton « + » pour enregistrer le premier foyer.
          </p>
        ) : (
          <div className="divide-y divide-slate-800">
            {visits.slice(0, 6).map((v) => (
              <div
                key={v.id}
                className="flex items-start justify-between gap-2 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white truncate">
                      {v.address}
                    </p>
                    <span className="font-mono-nums text-xs text-slate-400 shrink-0">
                      {formatHour(v.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    {STATUS_LABELS[v.status]}
                    {v.familyName ? ` · Famille ${v.familyName}` : ''}
                    {` · Par ${v.memberName}`}
                  </p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => dataStore.deleteVisit(v.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/15 hover:text-rose-400"
                    aria-label={`Supprimer le passage ${v.address}`}
                    title="Supprimer ce passage"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Full History Modal (with Admin Edit / Bulk Delete / Clear) */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Historique complet"
        >
          <div className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-[#0F1626] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <h3 className="font-display text-lg font-bold text-white">
                Historique complet ({visits.length})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowHistoryModal(false);
                  setEditingVisitId(null);
                  setEditDraft(null);
                  setConfirmClearAll(false);
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-800 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Rechercher une adresse, un nom, un équipier..."
                  className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    statusFilter === 'all'
                      ? 'bg-slate-100 text-slate-950'
                      : 'bg-[#0B1120] text-slate-300 hover:text-white'
                  }`}
                >
                  Tous ({visits.length})
                </button>
                {ALL_STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      statusFilter === st
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-[#0B1120] text-slate-300 hover:text-white'
                    }`}
                  >
                    {STATUS_LABELS[st]}
                  </button>
                ))}
              </div>

              {isAdmin && visits.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const filteredIds = filteredHistory.map((v) => v.id);
                        const allSelected =
                          filteredIds.length > 0 &&
                          filteredIds.every((id) =>
                            selectedVisitIds.includes(id)
                          );
                        setSelectedVisitIds(allSelected ? [] : filteredIds);
                      }}
                      className="rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"
                    >
                      {filteredHistory.length > 0 &&
                      filteredHistory.every((v) =>
                        selectedVisitIds.includes(v.id)
                      )
                        ? 'Tout désélectionner'
                        : 'Tout sélectionner'}
                    </button>

                    {selectedVisitIds.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await dataStore.deleteVisitsBulk(selectedVisitIds);
                          setSelectedVisitIds([]);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-2.5 py-1.5 font-bold text-white hover:bg-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>
                          Supprimer la sélection ({selectedVisitIds.length})
                        </span>
                      </button>
                    )}
                  </div>

                  <div>
                    {confirmClearAll ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await dataStore.deleteVisitsBulk(
                              visits.map((v) => v.id)
                            );
                            setSelectedVisitIds([]);
                            setConfirmClearAll(false);
                          }}
                          className="rounded-lg bg-rose-600 px-2.5 py-1.5 font-bold text-white hover:bg-rose-500"
                        >
                          Confirmer tout vider
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:bg-slate-800"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/15"
                      >
                        Tout vider
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800 px-5">
              {filteredHistory.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-400">
                  Aucun enregistrement ne correspond à la recherche.
                </p>
              ) : (
                filteredHistory.map((v) => {
                  const isEditing = editingVisitId === v.id && editDraft;
                  const isSelected = selectedVisitIds.includes(v.id);

                  if (isEditing) {
                    return (
                      <form
                        key={v.id}
                        onSubmit={handleSaveEditVisit}
                        className="py-3.5 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            required
                            value={editDraft.address}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                address: e.target.value,
                              })
                            }
                            placeholder="Adresse"
                            className="min-h-[40px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.familyName}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                familyName: e.target.value,
                              })
                            }
                            placeholder="Famille"
                            className="min-h-[40px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={editDraft.status}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                status: e.target.value as HouseholdStatus,
                              })
                            }
                            className="min-h-[40px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-amber-400 focus:outline-none"
                          >
                            {ALL_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {STATUS_LABELS[st]}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editDraft.memberName}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                memberName: e.target.value,
                              })
                            }
                            placeholder="Équipier"
                            className="min-h-[40px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                        </div>
                        <div className="grid grid-cols-4 gap-2">
                          <input
                            type="text"
                            value={editDraft.digicode}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                digicode: e.target.value,
                              })
                            }
                            placeholder="Code"
                            className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.batiment}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                batiment: e.target.value,
                              })
                            }
                            placeholder="Bât."
                            className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.etage}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                etage: e.target.value,
                              })
                            }
                            placeholder="Étage"
                            className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editDraft.porte}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                porte: e.target.value,
                              })
                            }
                            placeholder="Porte"
                            className="min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                          />
                        </div>
                        <input
                          type="text"
                          value={editDraft.note}
                          onChange={(e) =>
                            setEditDraft({...editDraft, note: e.target.value})
                          }
                          placeholder="Note"
                          className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070B14] px-3 text-xs text-white focus:border-amber-400 focus:outline-none"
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
                              setEditDraft(null);
                            }}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                          >
                            Annuler
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={v.id}
                      className="flex items-start gap-3 py-3.5"
                    >
                      {isAdmin && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectVisit(v.id)}
                          aria-label={`Sélectionner ${v.address}`}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-600 bg-[#070B14] accent-amber-400"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-white truncate">
                            {v.address}
                          </p>
                          <span className="font-mono-nums text-xs text-slate-400 shrink-0">
                            {formatDateTime(v.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-amber-300 font-medium">
                          {STATUS_LABELS[v.status]}
                          {v.familyName && ` · ${v.familyName}`}
                        </p>
                        <p className="text-xs text-slate-400">
                          {[
                            v.digicode && `Code ${v.digicode}`,
                            v.batiment && `Bât. ${v.batiment}`,
                            v.etage && `Étage ${v.etage}`,
                            v.porte && `Porte ${v.porte}`,
                            `Par ${v.memberName}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {v.note && (
                          <p className="text-xs text-slate-300 italic">
                            « {v.note} »
                          </p>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditVisit(v)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-sky-400"
                            aria-label={`Modifier ${v.address}`}
                            title="Modifier"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedVisitIds((prev) =>
                                prev.filter((id) => id !== v.id)
                              );
                              void dataStore.deleteVisit(v.id);
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                            aria-label={`Supprimer ${v.address}`}
                            title="Supprimer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
