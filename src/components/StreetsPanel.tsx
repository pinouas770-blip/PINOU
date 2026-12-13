import React, {useEffect, useMemo, useState} from 'react';
import {
  CheckCircle2,
  MapPin,
  Navigation,
  Plus,
  Route,
  Trash2,
  Users,
} from 'lucide-react';
import {dataStore} from '../services/dataStore';
import type {SessionUser, StreetClaim, TeamMember} from '../types';
import {fetchParis13StreetGeometry, formatHour} from '../utils/geo';

interface StreetsPanelProps {
  streetClaims: StreetClaim[];
  members: TeamMember[];
  currentUser: SessionUser;
  detectedStreet: string;
  onDetectedStreetChange: (street: string) => void;
  onFeedback: (msg: string, tone?: 'info' | 'warning' | 'success') => void;
}

export const StreetsPanel: React.FC<StreetsPanelProps> = ({
  streetClaims,
  members,
  currentUser,
  detectedStreet,
  onDetectedStreetChange,
  onFeedback,
}) => {
  const [customStreet, setCustomStreet] = useState(detectedStreet);
  const [adminStreet, setAdminStreet] = useState(detectedStreet);
  const [adminPersonId, setAdminPersonId] = useState('');
  const [adminPersonName, setAdminPersonName] = useState('');

  useEffect(() => {
    setCustomStreet(detectedStreet);
  }, [detectedStreet]);

  const isAdmin = currentUser.role === 'admin';
  const myMemberId =
    currentUser.role === 'member' ? currentUser.memberId : 'admin_user';

  const activeClaims = useMemo(
    () => streetClaims.filter((c) => c.status === 'active'),
    [streetClaims]
  );

  const finishedClaims = useMemo(
    () => streetClaims.filter((c) => c.status === 'finished'),
    [streetClaims]
  );

  const myActiveClaim = useMemo(
    () => activeClaims.find((c) => c.memberId === myMemberId) || null,
    [activeClaims, myMemberId]
  );

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = customStreet.trim() || detectedStreet.trim();
    if (!target) return;
    onDetectedStreetChange(target);
    void fetchParis13StreetGeometry(target);
    await dataStore.claimStreet(myMemberId, currentUser.name, target);
    onFeedback(
      `Statut en direct mis à jour : ${target} (affichée en orange sur la carte)`,
      'success'
    );
  };

  const handleFinish = async () => {
    await dataStore.finishStreet(myMemberId);
    onFeedback('Rue libérée et ajoutée aux rues terminées.', 'info');
  };

  const handleAdminAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStreet = adminStreet.trim();
    const targetPerson = adminPersonName.trim();
    if (!targetStreet || !targetPerson) return;

    void fetchParis13StreetGeometry(targetStreet);
    await dataStore.adminAddStreetClaim({
      streetName: targetStreet,
      memberName: targetPerson,
      memberId: adminPersonId || undefined,
    });
    setAdminStreet('');
    setAdminPersonId('');
    setAdminPersonName('');
    onFeedback(
      `Rue ajoutée en orange : ${targetStreet} (${targetPerson})`,
      'success'
    );
  };

  return (
    <div className="space-y-5">
      {/* Claim or release current street */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Anti-doublon par rue
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Indiquez la rue dans laquelle vous travaillez pour l’afficher en
            orange sur la carte et éviter les doublons.
          </p>
        </div>

        {myActiveClaim ? (
          <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-orange-200">
              <Navigation className="h-4 w-4 text-orange-400" />
              <span>
                Vous êtes actuellement sur :{' '}
                <strong className="text-white">
                  {myActiveClaim.streetName}
                </strong>{' '}
                <span className="text-xs font-normal text-orange-300">
                  (en orange sur la carte)
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={handleFinish}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-slate-950 hover:bg-emerald-400 transition-colors"
            >
              <CheckCircle2 className="h-5 w-5" />
              <span>J’ai fini cette rue</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleClaim} className="space-y-3">
            <div>
              <label
                htmlFor="street-claim-input"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Rue détectée par le GPS (modifiable)
              </label>
              <input
                id="street-claim-input"
                type="text"
                value={customStreet}
                onChange={(e) => setCustomStreet(e.target.value)}
                placeholder="Ex : Avenue des Gobelins"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors"
            >
              <Users className="h-5 w-5" />
              <span>Je suis dans cette rue</span>
            </button>
          </form>
        )}
      </section>

      {/* Admin manual orange street creator */}
      {isAdmin && (
        <section className="rounded-2xl border border-orange-500/35 bg-[#0F1626] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-orange-400" />
            <h3 className="font-display text-base font-bold text-white">
              Admin · Tracer une rue en orange
            </h3>
          </div>
          <form onSubmit={handleAdminAssign} className="space-y-3">
            <div>
              <label
                htmlFor="streets-admin-name"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Nom de la rue (Paris 13e)
              </label>
              <input
                id="streets-admin-name"
                type="text"
                required
                value={adminStreet}
                onChange={(e) => setAdminStreet(e.target.value)}
                placeholder="Ex : Rue de Tolbiac"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white focus:border-orange-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="streets-admin-person"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Qui se trouve dans cette rue ?
              </label>
              {members.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {members.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setAdminPersonId(m.id);
                        setAdminPersonName(m.name);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                        adminPersonId === m.id
                          ? 'border-orange-400 bg-orange-500 text-slate-950'
                          : 'border-slate-700 bg-[#0B1120] text-slate-200 hover:border-orange-400/50'
                      }`}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              )}
              <input
                id="streets-admin-person"
                type="text"
                required
                value={adminPersonName}
                onChange={(e) => {
                  setAdminPersonName(e.target.value);
                  setAdminPersonId('');
                }}
                placeholder="Ex : Mendel, ou Pinou & Sarah"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white focus:border-orange-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 text-sm font-bold text-slate-950 hover:bg-orange-400 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Ajouter la rue orange</span>
            </button>
          </form>
        </section>
      )}

      {/* Active occupied streets */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5">
        <h3 className="font-display text-base font-bold text-white mb-3">
          Rues occupées en direct ({activeClaims.length})
        </h3>
        {activeClaims.length === 0 ? (
          <p className="text-sm text-slate-400">
            Aucun équipier n’a encore signalé de rue en cours.
          </p>
        ) : (
          <div className="divide-y divide-slate-800">
            {activeClaims.map((claim) => (
              <div
                key={claim.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/20 text-orange-400">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {claim.memberName} s’occupe de {claim.streetName}
                    </p>
                    <p className="text-xs text-slate-400">
                      Depuis {formatHour(claim.startedAt)}
                    </p>
                  </div>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      await dataStore.deleteStreetClaim(claim.id);
                      onFeedback(
                        `Rue orange supprimée : ${claim.streetName}`,
                        'info'
                      );
                    }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-rose-400 hover:bg-rose-500/15"
                    aria-label={`Enlever la rue orange ${claim.streetName}`}
                    title="Enlever cette rue orange"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Finished streets */}
      <section className="rounded-2xl border border-slate-800 bg-[#0F1626] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-base font-bold text-white">
            Rues terminées aujourd’hui ({finishedClaims.length})
          </h3>
          {isAdmin && finishedClaims.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                await dataStore.clearFinishedStreets();
                onFeedback('Historique des rues terminées vidé.', 'info');
              }}
              className="text-xs font-semibold text-rose-300 hover:text-rose-200"
            >
              Vider
            </button>
          )}
        </div>
        {finishedClaims.length === 0 ? (
          <p className="text-sm text-slate-400">
            Aucune rue clôturée pour l’instant.
          </p>
        ) : (
          <div className="divide-y divide-slate-800">
            {finishedClaims.map((claim) => (
              <div
                key={claim.id}
                className="flex items-center justify-between gap-3 py-2.5 text-sm"
              >
                <span className="font-medium text-slate-200 truncate">
                  {claim.streetName}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-slate-400">
                    {claim.memberName} ·{' '}
                    {claim.finishedAt ? formatHour(claim.finishedAt) : ''}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => dataStore.deleteStreetClaim(claim.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                      aria-label={`Supprimer ${claim.streetName}`}
                      title="Supprimer de l’historique"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
