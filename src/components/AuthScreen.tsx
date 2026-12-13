import React, {useEffect, useState} from 'react';
import {
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {dataStore, type SyncMode} from '../services/dataStore';
import type {SessionUser, TeamMember} from '../types';
import {hashMemberPin} from '../utils/crypto';
import {PWAInstallButton} from './PWAInstallButton';

interface AuthScreenProps {
  members: TeamMember[];
  syncMode: SyncMode;
  loading: boolean;
  onAuthenticated: (user: SessionUser) => void;
}

const LOCAL_ADMIN_HASH_KEY = 'mivtsaim_static_admin_v1';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  members,
  syncMode,
  loading,
  onAuthenticated,
}) => {
  const [activeTab, setActiveTab] = useState<'member' | 'admin'>('member');

  // Member login state
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [pin, setPin] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [verifyingMember, setVerifyingMember] = useState(false);

  // Demo quick-init state (only shown if whitelist is empty)
  const [demoPinInput, setDemoPinInput] = useState('');
  const [demoSeededPin, setDemoSeededPin] = useState<string | null>(null);
  const [seedingDemo, setSeedingDemo] = useState(false);

  // Admin login / claim state
  const [adminStatus, setAdminStatus] = useState<{
    configured: boolean;
    envManaged: boolean;
    backendAvailable: boolean;
  }>({configured: true, envManaged: false, backendAvailable: true});
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [submittingAdmin, setSubmittingAdmin] = useState(false);
  const [seedOnClaim, setSeedOnClaim] = useState(true);
  const [claimStarterPin, setClaimStarterPin] = useState('');

  useEffect(() => {
    if (members.length > 0 && !selectedMemberId) {
      setSelectedMemberId(members[0].id);
    }
  }, [members, selectedMemberId]);

  useEffect(() => {
    let cancelled = false;
    async function checkAdminStatus() {
      try {
        const res = await fetch('/api/admin/status');
        if (!res.ok) throw new Error('No backend');
        const data = (await res.json()) as {
          configured: boolean;
          envManaged: boolean;
        };
        if (!cancelled) {
          setAdminStatus({
            configured: data.configured,
            envManaged: data.envManaged,
            backendAvailable: true,
          });
        }
      } catch {
        // Static hosting fallback (if Node server is absent)
        const stored = localStorage.getItem(LOCAL_ADMIN_HASH_KEY);
        if (!cancelled) {
          setAdminStatus({
            configured: Boolean(stored),
            envManaged: false,
            backendAvailable: false,
          });
        }
      }
    }
    checkAdminStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError(null);
    const member = members.find((m) => m.id === selectedMemberId);
    if (!member) {
      setMemberError('Veuillez sélectionner votre prénom dans la liste.');
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setMemberError('Le code PIN doit contenir exactement 4 chiffres.');
      return;
    }

    setVerifyingMember(true);
    try {
      const candidateHash = await hashMemberPin(member.id, pin);
      if (candidateHash !== member.pinHash) {
        setMemberError('Code PIN incorrect. Réessayez ou demandez à l’Admin.');
        setPin('');
        return;
      }
      onAuthenticated({
        role: 'member',
        memberId: member.id,
        name: member.name,
      });
    } finally {
      setVerifyingMember(false);
    }
  };

  const handleSeedDemo = async () => {
    setSeedingDemo(true);
    setMemberError(null);
    try {
      const chosenPin =
        /^\d{4}$/.test(demoPinInput)
          ? demoPinInput
          : String(Math.floor(1000 + Math.random() * 9000));
      await dataStore.seedStarterParis13(chosenPin);
      setDemoSeededPin(chosenPin);
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const cleanUser = adminUsername.trim() || 'admin';
    if (!adminPassword) {
      setAdminError('Veuillez saisir le mot de passe.');
      return;
    }

    setSubmittingAdmin(true);
    try {
      if (adminStatus.backendAvailable) {
        const endpoint = adminStatus.configured
          ? '/api/admin/login'
          : '/api/admin/claim';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            username: cleanUser,
            password: adminPassword,
          }),
        });
        const data = (await res.json()) as {
          token?: string;
          username?: string;
          error?: string;
        };
        if (!res.ok || !data.token) {
          setAdminError(data.error || 'Connexion administrateur refusée.');
          return;
        }
        if (!adminStatus.configured && seedOnClaim && members.length === 0) {
          const pinToUse = /^\d{4}$/.test(claimStarterPin)
            ? claimStarterPin
            : String(Math.floor(1000 + Math.random() * 9000));
          await dataStore.seedStarterParis13(pinToUse);
        }
        onAuthenticated({
          role: 'admin',
          name: data.username || cleanUser,
          token: data.token,
        });
      } else {
        // Static fallback (e.g. Firebase Hosting without Express)
        const storedRaw = localStorage.getItem(LOCAL_ADMIN_HASH_KEY);
        if (!storedRaw) {
          const hash = await hashMemberPin(`admin:${cleanUser}`, adminPassword);
          localStorage.setItem(
            LOCAL_ADMIN_HASH_KEY,
            JSON.stringify({username: cleanUser, hash})
          );
          if (seedOnClaim && members.length === 0) {
            const pinToUse = /^\d{4}$/.test(claimStarterPin)
              ? claimStarterPin
              : String(Math.floor(1000 + Math.random() * 9000));
            await dataStore.seedStarterParis13(pinToUse);
          }
          onAuthenticated({
            role: 'admin',
            name: cleanUser,
            token: 'local-session',
          });
        } else {
          const stored = JSON.parse(storedRaw) as {
            username: string;
            hash: string;
          };
          const candidate = await hashMemberPin(
            `admin:${cleanUser}`,
            adminPassword
          );
          if (
            cleanUser.toLowerCase() !== stored.username.toLowerCase() ||
            candidate !== stored.hash
          ) {
            setAdminError('Identifiant ou mot de passe incorrect.');
            return;
          }
          onAuthenticated({
            role: 'admin',
            name: stored.username,
            token: 'local-session',
          });
        }
      }
    } catch {
      setAdminError('Erreur de connexion au serveur d’authentification.');
    } finally {
      setSubmittingAdmin(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#070B14] text-slate-100 flex flex-col justify-between px-4 py-6 sm:px-6 lg:px-10">
      {/* Top minimal bar */}
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-400">
            <Flame className="h-5 w-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Mivtsaïm Paris 13e
          </span>
        </div>
        <PWAInstallButton compact />
      </div>

      {/* Main split container on desktop, focused card on mobile */}
      <main className="mx-auto my-8 grid w-full max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
        {/* Left editorial context */}
        <section className="lg:col-span-6 space-y-5">
          <p className="text-xs font-medium tracking-wide text-amber-400">
            Hanoucca · 13e arrondissement de Paris
          </p>
          <h1
            className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.12]"
            style={{textWrap: 'balance'}}
          >
            Coordination familiale sur le terrain, en temps réel.
          </h1>
          <p className="max-w-xl text-base text-slate-300 leading-relaxed">
            Accès protégé pour préserver les digicodes, coordonnées des familles
            et répartition des rues entre les 20 membres de l’équipe.
          </p>

          <div className="grid grid-cols-3 gap-4 pt-2 border-t border-slate-800/80 max-w-md">
            <div>
              <p className="font-mono-nums text-xl font-bold text-amber-400">
                13e
              </p>
              <p className="text-xs text-slate-400">Secteur couvert</p>
            </div>
            <div>
              <p className="font-mono-nums text-xl font-bold text-sky-400">
                {members.length || '20'}
              </p>
              <p className="text-xs text-slate-400">Équipiers autorisés</p>
            </div>
            <div>
              <p className="font-mono-nums text-xl font-bold text-emerald-400">
                {syncMode === 'firestore' ? 'Direct' : 'Démo'}
              </p>
              <p className="text-xs text-slate-400">Synchronisation</p>
            </div>
          </div>
        </section>

        {/* Right authentication card */}
        <section className="lg:col-span-6">
          <div className="rounded-3xl border border-slate-800 bg-[#0F1626] p-5 sm:p-7 shadow-2xl">
            {/* Two-tab switcher */}
            <div
              className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#070B14] p-1.5 border border-slate-800/80"
              role="tablist"
              aria-label="Mode de connexion"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'member'}
                onClick={() => setActiveTab('member')}
                className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'member'
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>Membre</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'admin'}
                onClick={() => setActiveTab('admin')}
                className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'admin'
                    ? 'bg-sky-400 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Administrateur</span>
              </button>
            </div>

            {activeTab === 'member' ? (
              <div className="mt-6 space-y-5">
                {loading ? (
                  <p className="py-6 text-center text-sm text-slate-400">
                    Chargement de la liste des membres...
                  </p>
                ) : members.length === 0 ? (
                  <div className="space-y-4 rounded-2xl border border-slate-800 bg-[#0B1120] p-4">
                    <div className="flex items-start gap-3">
                      <Sparkles className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-white">
                          Liste blanche vide pour le moment
                        </p>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Connectez-vous via l’onglet Administrateur pour
                          ajouter les prénoms de la famille, ou activez l’équipe
                          de démonstration Paris 13e.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="demo-pin-choice"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Choisissez un code PIN à 4 chiffres pour tester l’équipe
                        (facultatif : généré si vide)
                      </label>
                      <input
                        id="demo-pin-choice"
                        type="tel"
                        inputMode="numeric"
                        maxLength={4}
                        value={demoPinInput}
                        onChange={(e) =>
                          setDemoPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                        }
                        placeholder="4 chiffres (ex. 2026)"
                        className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm font-mono-nums text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={seedingDemo}
                      onClick={handleSeedDemo}
                      className="w-full min-h-[48px] rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors disabled:opacity-60"
                    >
                      {seedingDemo
                        ? 'Initialisation...'
                        : 'Activer l’équipe de démonstration'}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleMemberSubmit} className="space-y-4">
                    {demoSeededPin && (
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                        Équipe prête ! Code PIN des membres démo :{' '}
                        <strong className="font-mono-nums text-sm text-white">
                          {demoSeededPin}
                        </strong>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="member-select"
                        className="block text-sm font-medium text-slate-200 mb-1.5"
                      >
                        Votre prénom (liste autorisée)
                      </label>
                      <select
                        id="member-select"
                        value={selectedMemberId}
                        onChange={(e) => {
                          setSelectedMemberId(e.target.value);
                          setMemberError(null);
                        }}
                        className="w-full min-h-[50px] rounded-xl border border-slate-700 bg-[#070B14] px-4 text-base font-medium text-white focus:border-amber-400 focus:outline-none"
                      >
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="member-pin"
                        className="block text-sm font-medium text-slate-200 mb-1.5"
                      >
                        Code PIN personnel (4 chiffres)
                      </label>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                        <input
                          id="member-pin"
                          type="password"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={4}
                          autoComplete="one-time-code"
                          value={pin}
                          onChange={(e) => {
                            setPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                            setMemberError(null);
                          }}
                          placeholder="••••"
                          className="w-full min-h-[52px] rounded-xl border border-slate-700 bg-[#070B14] pl-11 pr-4 text-xl font-mono-nums tracking-[0.45em] text-white placeholder:tracking-widest placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Quick tactile keypad for gloved/cold night fingers */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Effacer', '0', 'OK'].map(
                        (key) => {
                          if (key === 'Effacer') {
                            return (
                              <button
                                key={key}
                                type="button"
                                onClick={() => setPin((p) => p.slice(0, -1))}
                                className="min-h-[46px] rounded-xl border border-slate-800 bg-[#0B1120] text-xs font-medium text-slate-300 hover:bg-slate-800 active:scale-[0.98]"
                              >
                                Effacer
                              </button>
                            );
                          }
                          if (key === 'OK') {
                            return (
                              <button
                                key={key}
                                type="submit"
                                disabled={verifyingMember || pin.length < 4}
                                className="min-h-[46px] rounded-xl bg-amber-400 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40 active:scale-[0.98]"
                              >
                                OK
                              </button>
                            );
                          }
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() =>
                                setPin((p) => (p.length < 4 ? p + key : p))
                              }
                              className="min-h-[46px] rounded-xl border border-slate-800 bg-[#0B1120] font-mono-nums text-lg font-semibold text-white hover:bg-slate-800 active:scale-[0.98]"
                            >
                              {key}
                            </button>
                          );
                        }
                      )}
                    </div>

                    {memberError && (
                      <p
                        role="alert"
                        className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200"
                      >
                        {memberError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={verifyingMember}
                      className="w-full min-h-[52px] rounded-xl bg-amber-400 px-5 py-3 text-base font-bold text-slate-950 hover:bg-amber-300 transition-colors disabled:opacity-60"
                    >
                      {verifyingMember
                        ? 'Vérification...'
                        : 'Accéder au terrain'}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <form onSubmit={handleAdminSubmit} className="mt-6 space-y-4">
                {!adminStatus.configured && (
                  <div className="rounded-xl border border-sky-400/30 bg-sky-400/10 px-4 py-3 text-xs text-sky-100 leading-relaxed">
                    <strong>Première configuration :</strong> définissez
                    l’identifiant et le mot de passe Administrateur pour
                    verrouiller l’accès de gestion.
                  </div>
                )}

                <div>
                  <label
                    htmlFor="admin-user"
                    className="block text-sm font-medium text-slate-200 mb-1.5"
                  >
                    Identifiant Administrateur
                  </label>
                  <input
                    id="admin-user"
                    type="text"
                    autoComplete="username"
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-4 text-base text-white focus:border-sky-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-pass"
                    className="block text-sm font-medium text-slate-200 mb-1.5"
                  >
                    Mot de passe sécurisé
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="admin-pass"
                      type={showAdminPass ? 'text' : 'password'}
                      autoComplete={
                        adminStatus.configured
                          ? 'current-password'
                          : 'new-password'
                      }
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Saisissez le mot de passe"
                      className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] pl-10 pr-12 text-base text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPass((s) => !s)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100"
                      aria-label={
                        showAdminPass
                          ? 'Masquer le mot de passe'
                          : 'Afficher le mot de passe'
                      }
                    >
                      {showAdminPass ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {!adminStatus.configured && members.length === 0 && (
                  <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0B1120] p-3.5">
                    <label className="flex items-center gap-3 text-sm text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={seedOnClaim}
                        onChange={(e) => setSeedOnClaim(e.target.checked)}
                        className="h-5 w-5 rounded border-slate-600 accent-sky-400"
                      />
                      <span>
                        Pré-remplir 6 équipiers & adresses Paris 13e
                      </span>
                    </label>
                    {seedOnClaim && (
                      <div>
                        <label
                          htmlFor="claim-starter-pin"
                          className="block text-xs text-slate-400 mb-1"
                        >
                          PIN initial de ces 6 équipiers (4 chiffres, modifiable
                          ensuite)
                        </label>
                        <input
                          id="claim-starter-pin"
                          type="tel"
                          inputMode="numeric"
                          maxLength={4}
                          value={claimStarterPin}
                          onChange={(e) =>
                            setClaimStarterPin(
                              e.target.value.replace(/\D/g, '').slice(0, 4)
                            )
                          }
                          placeholder="4 chiffres (sinon aléatoire)"
                          className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#070B14] px-3 text-sm font-mono-nums text-white placeholder:text-slate-500"
                        />
                      </div>
                    )}
                  </div>
                )}

                {adminError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200"
                  >
                    {adminError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submittingAdmin}
                  className="w-full min-h-[52px] rounded-xl bg-sky-400 px-5 py-3 text-base font-bold text-slate-950 hover:bg-sky-300 transition-colors disabled:opacity-60"
                >
                  {submittingAdmin
                    ? 'Connexion...'
                    : adminStatus.configured
                    ? 'Se connecter en Admin'
                    : 'Créer l’accès Admin et entrer'}
                </button>
              </form>
            )}
          </div>
        </section>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-slate-500">
        Accès réservé à l’équipe familiale Mivtsaïm · Paris 13e
      </footer>
    </div>
  );
};
