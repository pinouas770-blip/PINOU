import React, {useEffect, useState} from 'react';
import {
  Building2,
  CheckCircle2,
  Crosshair,
  Flame,
  Loader2,
  X,
} from 'lucide-react';
import {dataStore} from '../services/dataStore';
import {
  STATUS_LABELS,
  type BuildingMarker,
  type HouseholdStatus,
  type SessionUser,
} from '../types';
import {
  forwardGeocodeParis13,
  PARIS_13_CENTER,
  reverseGeocodeParis13,
} from '../utils/geo';

interface QuickAddSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: SessionUser;
  buildings: BuildingMarker[];
  prefillBuilding?: BuildingMarker | null;
  onSaved: (result: {
    depletedHanoukiot: boolean;
    remainingHanoukiot: number;
    validatedWholeBuilding: boolean;
  }) => void;
}

const STATUS_OPTIONS: Array<{
  value: HouseholdStatus;
  label: string;
  hint?: string;
}> = [
  {value: 'allumage_fait', label: STATUS_LABELS.allumage_fait},
  {
    value: 'hanoukia_donnee',
    label: STATUS_LABELS.hanoukia_donnee,
    hint: 'Déduit 1 Hanoukia de votre stock',
  },
  {
    value: 'absent_repasser',
    label: STATUS_LABELS.absent_repasser,
    hint: 'Passe le marqueur en Jaune',
  },
  {value: 'ne_pas_deranger', label: STATUS_LABELS.ne_pas_deranger},
  {
    value: 'immeuble_verifie',
    label: STATUS_LABELS.immeuble_verifie,
    hint: 'Valide l’immeuble en Vert',
  },
];

export const QuickAddSheet: React.FC<QuickAddSheetProps> = ({
  isOpen,
  onClose,
  currentUser,
  buildings,
  prefillBuilding,
  onSaved,
}) => {
  const [address, setAddress] = useState('');
  const [coords, setCoords] = useState<{lat: number; lng: number}>({
    lat: PARIS_13_CENTER[0],
    lng: PARIS_13_CENTER[1],
  });
  const [detectingGps, setDetectingGps] = useState(false);
  const [digicode, setDigicode] = useState('');
  const [batiment, setBatiment] = useState('');
  const [etage, setEtage] = useState('');
  const [porte, setPorte] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [status, setStatus] = useState<HouseholdStatus>('allumage_fait');
  const [preferredTime, setPreferredTime] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [addressEditedManually, setAddressEditedManually] = useState(false);

  const detectLocation = () => {
    if (!navigator.geolocation) {
      setAddress('Avenue des Gobelins, 75013 Paris');
      return;
    }
    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCoords({lat, lng});
        const geo = await reverseGeocodeParis13(lat, lng);
        setAddress(geo.fullAddress);
        setAddressEditedManually(false);
        // Auto-fill known digicode if matching building exists
        const existing = buildings.find(
          (b) =>
            b.address.trim().toLowerCase() === geo.fullAddress.toLowerCase()
        );
        if (existing?.digicode) {
          setDigicode(existing.digicode);
        }
        setDetectingGps(false);
      },
      () => {
        setAddress((prev) => prev || 'Place d’Italie, 75013 Paris');
        setDetectingGps(false);
      },
      {enableHighAccuracy: true, timeout: 7000}
    );
  };

  useEffect(() => {
    if (!isOpen) return;

    // Reset form on each open
    setBatiment('');
    setEtage('');
    setPorte('');
    setFamilyName('');
    setStatus('allumage_fait');
    setPreferredTime('');
    setNote('');

    if (prefillBuilding) {
      setAddress(prefillBuilding.address);
      setCoords({lat: prefillBuilding.lat, lng: prefillBuilding.lng});
      setDigicode(prefillBuilding.digicode || '');
      setAddressEditedManually(false);
    } else {
      setDigicode('');
      detectLocation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, prefillBuilding]);

  if (!isOpen) return null;

  const submitVisit = async (validateWholeBuilding: boolean) => {
    const cleanAddress = address.trim() || 'Paris 13e';
    setSaving(true);
    try {
      let finalLat = coords.lat;
      let finalLng = coords.lng;

      if (addressEditedManually) {
        const geocoded = await forwardGeocodeParis13(cleanAddress);
        if (geocoded) {
          finalLat = geocoded.lat;
          finalLng = geocoded.lng;
        }
      }

      const memberId =
        currentUser.role === 'member' ? currentUser.memberId : 'admin_user';

      const result = await dataStore.recordVisit({
        address: cleanAddress,
        lat: finalLat,
        lng: finalLng,
        digicode,
        batiment,
        etage,
        porte,
        familyName,
        status,
        preferredTime: status === 'absent_repasser' ? preferredTime : undefined,
        note,
        memberId,
        memberName: currentUser.name,
        validateWholeBuilding,
        existingBuildingId: prefillBuilding?.id,
      });

      onSaved({
        ...result,
        validatedWholeBuilding:
          validateWholeBuilding || status === 'immeuble_verifie',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Enregistrement rapide terrain"
    >
      <div className="w-full max-w-xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-[#0F1626] shadow-2xl overflow-hidden">
        {/* Drag handle & Header */}
        <div className="border-b border-slate-800 px-5 pt-3 pb-3.5">
          <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-slate-700 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400 text-slate-950">
                <Flame className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold text-white">
                  Ajout terrain rapide
                </h2>
                <p className="text-xs text-slate-400">
                  Enregistrement instantané · Paris 13e
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Fermer le formulaire"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Address with auto GPS */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="qa-address"
                className="text-sm font-semibold text-slate-200"
              >
                Adresse (Numéro + Rue)
              </label>
              <button
                type="button"
                onClick={detectLocation}
                disabled={detectingGps}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-sky-400/15 px-2.5 text-xs font-semibold text-sky-300 hover:bg-sky-400/25"
              >
                {detectingGps ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Crosshair className="h-3.5 w-3.5" />
                )}
                <span>{detectingGps ? 'GPS...' : 'Actualiser GPS'}</span>
              </button>
            </div>
            <input
              id="qa-address"
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setAddressEditedManually(true);
              }}
              placeholder="Ex : 42 Avenue des Gobelins, 75013 Paris"
              className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm font-medium text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          {/* Digicode & Family Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qa-digicode"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Digicode / Interphone
              </label>
              <input
                id="qa-digicode"
                type="text"
                value={digicode}
                onChange={(e) => setDigicode(e.target.value)}
                placeholder="Ex : 48B2 ou #1234"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 font-mono-nums text-base text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="qa-family"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                Nom de famille
              </label>
              <input
                id="qa-family"
                type="text"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                placeholder="Ex : Famille Cohen"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Batiment / Etage / Porte */}
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="qa-bat"
                className="block text-xs font-medium text-slate-400 mb-1"
              >
                Bât. / Esc.
              </label>
              <input
                id="qa-bat"
                type="text"
                value={batiment}
                onChange={(e) => setBatiment(e.target.value)}
                placeholder="Bât A"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3 text-sm text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="qa-etage"
                className="block text-xs font-medium text-slate-400 mb-1"
              >
                Étage
              </label>
              <input
                id="qa-etage"
                type="text"
                value={etage}
                onChange={(e) => setEtage(e.target.value)}
                placeholder="3e"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3 text-sm text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="qa-porte"
                className="block text-xs font-medium text-slate-400 mb-1"
              >
                Porte
              </label>
              <input
                id="qa-porte"
                type="text"
                value={porte}
                onChange={(e) => setPorte(e.target.value)}
                placeholder="Droite"
                className="w-full min-h-[46px] rounded-xl border border-slate-700 bg-[#070B14] px-3 text-sm text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Tactile Status Radio Buttons */}
          <div>
            <p className="text-sm font-semibold text-slate-200 mb-2">
              Statut de la visite
            </p>
            <div className="space-y-2" role="radiogroup" aria-label="Statut">
              {STATUS_OPTIONS.map((opt) => {
                const active = status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setStatus(opt.value)}
                    className={`w-full min-h-[50px] flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-amber-400 bg-amber-400/15 text-white'
                        : 'border-slate-800 bg-[#0B1120] text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{opt.label}</p>
                      {opt.hint && (
                        <p className="text-xs text-slate-400">{opt.hint}</p>
                      )}
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        active
                          ? 'border-amber-400 bg-amber-400'
                          : 'border-slate-600'
                      }`}
                    >
                      {active && (
                        <span className="h-2 w-2 rounded-full bg-slate-950" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conditional preferred return time when "Absent - repasser" */}
          {status === 'absent_repasser' && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3.5">
              <label
                htmlFor="qa-repasser-time"
                className="block text-xs font-semibold text-amber-200 mb-1"
              >
                Heure de passage souhaitée
              </label>
              <input
                id="qa-repasser-time"
                type="time"
                value={preferredTime}
                onChange={(e) => setPreferredTime(e.target.value)}
                className="w-full min-h-[46px] rounded-xl border border-amber-400/40 bg-[#070B14] px-3.5 font-mono-nums text-base text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          )}

          {/* Free Note */}
          <div>
            <label
              htmlFor="qa-note"
              className="block text-xs font-semibold text-slate-300 mb-1"
            >
              Note libre
            </label>
            <textarea
              id="qa-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex : Très bon accueil, repasser l’année prochaine / Gardien sympa"
              className="w-full rounded-xl border border-slate-700 bg-[#070B14] p-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>

        {/* Sticky Bottom Dual Validation Buttons */}
        <div className="border-t border-slate-800 bg-[#0B1120] p-4 pb-safe space-y-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => submitVisit(false)}
            className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm sm:text-base font-bold text-slate-950 hover:bg-amber-300 transition-colors disabled:opacity-60"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>{saving ? 'Enregistrement...' : 'Enregistrer ce foyer'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => submitVisit(true)}
            className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm sm:text-base font-bold text-slate-950 hover:bg-emerald-400 transition-colors disabled:opacity-60"
          >
            <Building2 className="h-5 w-5 shrink-0" />
            <span>Valider tout l’immeuble (Passe en VERT sur la carte)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
