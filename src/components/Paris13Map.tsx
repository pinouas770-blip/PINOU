import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  Polyline,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crosshair,
  Edit3,
  KeyRound,
  MapPin,
  Plus,
  Route,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {dataStore} from '../services/dataStore';
import {
  STATUS_LABELS,
  type BuildingMarker,
  type HouseholdVisit,
  type MarkerColor,
  type SessionUser,
  type StreetClaim,
  type TeamMember,
} from '../types';
import {
  fetchParis13StreetGeometry,
  formatHour,
  forwardGeocodeParis13,
  PARIS_13_CENTER,
  reverseGeocodeParis13,
  type StreetPolyline,
} from '../utils/geo';

interface Paris13MapProps {
  buildings: BuildingMarker[];
  visits: HouseholdVisit[];
  streetClaims: StreetClaim[];
  members: TeamMember[];
  currentUser: SessionUser;
  detectedStreet: string;
  onDetectedStreetChange: (street: string) => void;
  userCoords: {lat: number; lng: number} | null;
  onRequestLocate: () => void;
  locating: boolean;
  onOpenQuickAddForBuilding: (building: BuildingMarker) => void;
  onFeedback: (message: string, tone?: 'info' | 'warning' | 'success') => void;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const PARIS_13_DEFAULT_CENTER = {
  lat: PARIS_13_CENTER[0],
  lng: PARIS_13_CENTER[1],
};

const PIN_PALETTE: Record<
  MarkerColor,
  {bg: string; border: string; text: string}
> = {
  green: {
    bg: '#10B981',
    border: '#D1FAE5',
    text: '#052E16',
  },
  red: {
    bg: '#EF4444',
    border: '#FEE2E2',
    text: '#FFFFFF',
  },
  yellow: {
    bg: '#F5B841',
    border: '#FEF3C7',
    text: '#0B1120',
  },
};

function getPinSymbol(color: MarkerColor, markerType: 'building' | 'urgency') {
  if (color === 'green') return '✓';
  if (color === 'red') return '!';
  return markerType === 'urgency' ? '★' : '⏱';
}

const MapInstanceBridge: React.FC<{
  onMapReady: (map: google.maps.Map | null) => void;
}> = ({onMapReady}) => {
  const map = useMap();
  useEffect(() => {
    onMapReady(map);
    return () => onMapReady(null);
  }, [map, onMapReady]);
  return null;
};

interface GoogleMapViewportProps {
  filteredBuildings: BuildingMarker[];
  activeClaims: StreetClaim[];
  streetGeometries: Record<string, StreetPolyline[]>;
  userCoords: {lat: number; lng: number} | null;
  currentUser: SessionUser;
  selectedClaimPopup: {
    claim: StreetClaim;
    position: google.maps.LatLngLiteral;
  } | null;
  onSelectBuilding: (buildingId: string) => void;
  onSelectClaimPopup: (
    popup: {claim: StreetClaim; position: google.maps.LatLngLiteral} | null
  ) => void;
  onEditClaim: (claim: StreetClaim) => void;
  onDeleteClaim: (claim: StreetClaim) => void;
  onMapReady: (map: google.maps.Map | null) => void;
}

const GoogleMapViewport: React.FC<GoogleMapViewportProps> = ({
  filteredBuildings,
  activeClaims,
  streetGeometries,
  userCoords,
  currentUser,
  selectedClaimPopup,
  onSelectBuilding,
  onSelectClaimPopup,
  onEditClaim,
  onDeleteClaim,
  onMapReady,
}) => {
  const apiStatus = useApiLoadingStatus();

  if (
    apiStatus === APILoadingStatus.FAILED ||
    apiStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="flex h-full min-h-[420px] w-full flex-col items-center justify-center gap-3 bg-[#0B1120] p-6 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-400" />
        <p className="text-sm font-semibold text-white">
          Impossible de charger Google Maps pour le moment.
        </p>
        <p className="max-w-sm text-xs text-slate-400">
          Vérifiez votre connexion internet ou la configuration de la clé Google
          Maps API.
        </p>
      </div>
    );
  }

  return (
    <GoogleMap
      mapId="DEMO_MAP_ID"
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      colorScheme={ColorScheme.DARK}
      defaultCenter={PARIS_13_DEFAULT_CENTER}
      defaultZoom={15}
      gestureHandling="greedy"
      mapTypeControl={false}
      streetViewControl={false}
      fullscreenControl={false}
      zoomControl={true}
      className="h-full w-full"
      style={{width: '100%', height: '100%', minHeight: '420px'}}
      onClick={() => onSelectClaimPopup(null)}
    >
      <MapInstanceBridge onMapReady={onMapReady} />

      {/* Orange claimed streets rendered via Google Maps Polylines */}
      {activeClaims.map((claim) => {
        const polylines = streetGeometries[claim.streetName.trim()];
        if (!polylines || !polylines.length) return null;

        return polylines.map((coords, segIdx) => {
          if (coords.length < 2) return null;
          const path = coords.map(([lat, lng]) => ({lat, lng}));
          const midPoint = path[Math.floor(path.length / 2)];

          return (
            <React.Fragment key={`${claim.id}-seg-${segIdx}`}>
              <Polyline
                path={path}
                strokeColor="#FB923C"
                strokeWeight={14}
                strokeOpacity={0.32}
                clickable={false}
                zIndex={10}
              />
              <Polyline
                path={path}
                strokeColor="#F97316"
                strokeWeight={6}
                strokeOpacity={0.96}
                clickable={true}
                zIndex={11}
                onClick={(e) => {
                  const pos = e.latLng
                    ? {lat: e.latLng.lat(), lng: e.latLng.lng()}
                    : midPoint;
                  onSelectClaimPopup({claim, position: pos});
                }}
              />
            </React.Fragment>
          );
        });
      })}

      {/* Building & Urgency Markers via AdvancedMarker */}
      {filteredBuildings.map((b) => {
        const cfg = PIN_PALETTE[b.color];
        const symbol = getPinSymbol(b.color, b.markerType);
        return (
          <AdvancedMarker
            key={b.id}
            position={{lat: b.lat, lng: b.lng}}
            anchorLeft="-50%"
            anchorTop="-50%"
            zIndex={b.color === 'yellow' ? 30 : 20}
            title={b.address}
            onClick={() => onSelectBuilding(b.id)}
          >
            <div
              className="flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-full text-[15px] font-extrabold shadow-[0_4px_12px_rgba(0,0,0,0.55)] transition-transform hover:scale-110"
              style={{
                backgroundColor: cfg.bg,
                border: `2.5px solid ${cfg.border}`,
                color: cfg.text,
              }}
            >
              {symbol}
            </div>
          </AdvancedMarker>
        );
      })}

      {/* Current User GPS Blue Dot */}
      {userCoords && (
        <AdvancedMarker
          position={userCoords}
          anchorLeft="-50%"
          anchorTop="-50%"
          zIndex={100}
          title="Votre position GPS"
        >
          <div className="h-[18px] w-[18px] rounded-full border-[3px] border-white bg-[#38BDF8] shadow-[0_0_12px_rgba(56,189,248,0.85)]" />
        </AdvancedMarker>
      )}

      {/* Popup InfoWindow when an orange street polyline is tapped */}
      {selectedClaimPopup && (
        <InfoWindow
          position={selectedClaimPopup.position}
          onCloseClick={() => onSelectClaimPopup(null)}
        >
          <div className="min-w-[180px] p-0.5 font-sans text-slate-900">
            <div className="text-[13px] font-bold text-orange-600">
              {selectedClaimPopup.claim.streetName}
            </div>
            <div className="mt-0.5 text-xs text-slate-800">
              Occupée par {selectedClaimPopup.claim.memberName} · depuis{' '}
              {formatHour(selectedClaimPopup.claim.startedAt)}
            </div>
            {currentUser.role === 'admin' && (
              <div className="mt-2 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onEditClaim(selectedClaimPopup.claim)}
                  className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-slate-100"
                >
                  Modifier
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteClaim(selectedClaimPopup.claim)}
                  className="flex-1 rounded-lg bg-rose-500 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-rose-600"
                >
                  Enlever
                </button>
              </div>
            )}
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export const Paris13Map: React.FC<Paris13MapProps> = ({
  buildings,
  visits,
  streetClaims,
  members,
  currentUser,
  detectedStreet,
  onDetectedStreetChange,
  userCoords,
  onRequestLocate,
  locating,
  onOpenQuickAddForBuilding,
  onFeedback,
}) => {
  const googleMapRef = useRef<google.maps.Map | null>(null);
  const pendingAutoFocusStreetRef = useRef<string | null>(null);

  const [streetGeometries, setStreetGeometries] = useState<
    Record<string, StreetPolyline[]>
  >({});

  const [colorFilter, setColorFilter] = useState<'all' | MarkerColor>('all');
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(
    null
  );
  const [selectedClaimPopup, setSelectedClaimPopup] = useState<{
    claim: StreetClaim;
    position: google.maps.LatLngLiteral;
  } | null>(null);

  const [editingStreet, setEditingStreet] = useState(false);
  const [streetDraft, setStreetDraft] = useState(detectedStreet);
  const [showAddRedModal, setShowAddRedModal] = useState(false);
  const [redAddress, setRedAddress] = useState('');
  const [redDigicode, setRedDigicode] = useState('');
  const [addingRed, setAddingRed] = useState(false);

  // Admin modal to add or edit an orange street & assign who is there
  const [showAdminOrangeModal, setShowAdminOrangeModal] = useState(false);
  const [editingOrangeClaimId, setEditingOrangeClaimId] = useState<string | null>(
    null
  );
  const [adminOrangeStreet, setAdminOrangeStreet] = useState('');
  const [adminOrangeAssigneeId, setAdminOrangeAssigneeId] = useState('');
  const [adminOrangeAssigneeName, setAdminOrangeAssigneeName] = useState('');
  const [savingAdminOrange, setSavingAdminOrange] = useState(false);

  useEffect(() => {
    setStreetDraft(detectedStreet);
  }, [detectedStreet]);

  const activeClaims = useMemo(
    () => streetClaims.filter((c) => c.status === 'active'),
    [streetClaims]
  );

  const myMemberId =
    currentUser.role === 'member' ? currentUser.memberId : 'admin_user';

  const myActiveClaim = useMemo(
    () => activeClaims.find((c) => c.memberId === myMemberId) || null,
    [activeClaims, myMemberId]
  );

  const selectedBuilding = useMemo(
    () => buildings.find((b) => b.id === selectedBuildingId) || null,
    [buildings, selectedBuildingId]
  );

  const selectedBuildingVisits = useMemo(() => {
    if (!selectedBuilding) return [];
    return visits.filter(
      (v) =>
        v.buildingId === selectedBuilding.id ||
        v.address.trim().toLowerCase() ===
          selectedBuilding.address.trim().toLowerCase()
    );
  }, [visits, selectedBuilding]);

  const filteredBuildings = useMemo(() => {
    if (colorFilter === 'all') return buildings;
    return buildings.filter((b) => b.color === colorFilter);
  }, [buildings, colorFilter]);

  const handleMapReady = useCallback((map: google.maps.Map | null) => {
    googleMapRef.current = map;
  }, []);

  const focusStreetPolylines = useCallback((polylines: StreetPolyline[]) => {
    const map = googleMapRef.current;
    if (!map || typeof google === 'undefined' || !google.maps?.LatLngBounds) {
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    let pointCount = 0;
    polylines.forEach((seg) =>
      seg.forEach(([lat, lng]) => {
        bounds.extend({lat, lng});
        pointCount += 1;
      })
    );
    if (pointCount === 0 || bounds.isEmpty()) return;
    map.fitBounds(bounds, 48);
    google.maps.event.addListenerOnce(map, 'idle', () => {
      const z = map.getZoom();
      if (z !== undefined && z > 16) {
        map.setZoom(16);
      }
    });
  }, []);

  const panAndZoom = useCallback((lat: number, lng: number, zoom = 16) => {
    const map = googleMapRef.current;
    if (!map) return;
    map.panTo({lat, lng});
    map.setZoom(zoom);
  }, []);

  // Fetch OSM geometries for all currently claimed ("active") streets
  useEffect(() => {
    let cancelled = false;
    const uniqueNames = Array.from(
      new Set(activeClaims.map((c) => c.streetName.trim()).filter(Boolean))
    );

    uniqueNames.forEach((streetName) => {
      if (streetGeometries[streetName]?.length) return;
      fetchParis13StreetGeometry(streetName).then((polylines) => {
        if (cancelled || !polylines.length) return;
        setStreetGeometries((prev) => {
          if (prev[streetName]?.length) return prev;
          return {...prev, [streetName]: polylines};
        });
      });
    });

    return () => {
      cancelled = true;
    };
  }, [activeClaims, streetGeometries]);

  // Auto-focus newly claimed/edited street once its geometry is available
  useEffect(() => {
    const targetName = pendingAutoFocusStreetRef.current;
    if (!targetName) return;

    const matchingClaim = activeClaims.find(
      (c) => c.streetName.trim().toLowerCase() === targetName.toLowerCase()
    );
    if (!matchingClaim) return;

    const polylines = streetGeometries[matchingClaim.streetName.trim()];
    if (polylines?.length && googleMapRef.current) {
      pendingAutoFocusStreetRef.current = null;
      focusStreetPolylines(polylines);
    }
  }, [activeClaims, streetGeometries, focusStreetPolylines]);

  const handleRecenter = () => {
    onRequestLocate();
    const target = userCoords || PARIS_13_DEFAULT_CENTER;
    panAndZoom(target.lat, target.lng, 16);
  };

  const handleClaimStreet = async () => {
    const targetStreet = streetDraft.trim() || detectedStreet.trim();
    if (!targetStreet) return;
    pendingAutoFocusStreetRef.current = targetStreet;
    onDetectedStreetChange(targetStreet);
    setEditingStreet(false);
    await dataStore.claimStreet(myMemberId, currentUser.name, targetStreet);
    onFeedback(
      `Vous occupez maintenant : ${targetStreet} (affichée en orange sur la carte)`,
      'success'
    );
  };

  const handleFinishStreet = async () => {
    await dataStore.finishStreet(myMemberId);
    setSelectedClaimPopup(null);
    onFeedback('Rue libérée et marquée comme terminée.', 'info');
  };

  const handleAdminSaveOrangeStreet = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStreet = adminOrangeStreet.trim();
    const targetPerson = adminOrangeAssigneeName.trim();
    if (!targetStreet || !targetPerson) return;

    setSavingAdminOrange(true);
    try {
      pendingAutoFocusStreetRef.current = targetStreet;
      if (editingOrangeClaimId) {
        await dataStore.updateStreetClaim(editingOrangeClaimId, {
          streetName: targetStreet,
          memberName: targetPerson,
        });
        onFeedback(
          `Rue orange modifiée : ${targetStreet} (${targetPerson})`,
          'success'
        );
      } else {
        await dataStore.adminAddStreetClaim({
          streetName: targetStreet,
          memberName: targetPerson,
          memberId: adminOrangeAssigneeId || undefined,
        });
        onFeedback(
          `Rue ajoutée en orange : ${targetStreet} (${targetPerson})`,
          'success'
        );
      }
      setEditingOrangeClaimId(null);
      setAdminOrangeStreet('');
      setAdminOrangeAssigneeId('');
      setAdminOrangeAssigneeName('');
      setShowAdminOrangeModal(false);
    } finally {
      setSavingAdminOrange(false);
    }
  };

  const handleAddRedBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redAddress.trim()) return;
    setAddingRed(true);
    try {
      const geo = await forwardGeocodeParis13(redAddress);
      const lat = geo?.lat ?? (userCoords?.lat ?? PARIS_13_CENTER[0]);
      const lng = geo?.lng ?? (userCoords?.lng ?? PARIS_13_CENTER[1]);
      await dataStore.addBuildingMarker({
        address: redAddress.trim(),
        lat,
        lng,
        color: 'red',
        markerType: 'building',
        digicode: redDigicode.trim(),
        createdBy: currentUser.name,
      });
      setRedAddress('');
      setRedDigicode('');
      setShowAddRedModal(false);
      panAndZoom(lat, lng, 16);
      onFeedback('Immeuble « À faire » ajouté en rouge sur la carte.', 'info');
    } finally {
      setAddingRed(false);
    }
  };

  const handleQuickFillCurrentGpsForRed = async () => {
    if (!userCoords) {
      onRequestLocate();
      return;
    }
    const geo = await reverseGeocodeParis13(userCoords.lat, userCoords.lng);
    setRedAddress(geo.fullAddress);
  };

  const counts = useMemo(
    () => ({
      green: buildings.filter((b) => b.color === 'green').length,
      red: buildings.filter((b) => b.color === 'red').length,
      yellow: buildings.filter((b) => b.color === 'yellow').length,
    }),
    [buildings]
  );

  return (
    <div className="relative flex flex-1 min-h-[480px] h-full w-full flex-col overflow-hidden rounded-none lg:rounded-2xl border-0 lg:border lg:border-slate-800 bg-[#0B1120]">
      {/* Anti-doublon rue banner at top of map */}
      <div className="z-20 border-b border-slate-800 bg-[#0F1626]/95 backdrop-blur-md px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-amber-400" />
            {editingStreet ? (
              <div className="flex flex-1 items-center gap-1.5">
                <input
                  type="text"
                  value={streetDraft}
                  onChange={(e) => setStreetDraft(e.target.value)}
                  placeholder="Nom de la rue..."
                  className="min-h-[40px] w-full max-w-xs rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    onDetectedStreetChange(streetDraft.trim() || detectedStreet);
                    setEditingStreet(false);
                  }}
                  className="min-h-[40px] rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  OK
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingStreet(true)}
                className="flex min-w-0 items-center gap-1.5 text-left group min-h-[36px]"
                title="Modifier la rue détectée"
              >
                <span className="truncate text-sm font-semibold text-white">
                  {detectedStreet || 'Détection de la rue...'}
                </span>
                <Edit3 className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-amber-400" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {myActiveClaim ? (
              <button
                type="button"
                onClick={handleFinishStreet}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>J’ai fini cette rue</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClaimStreet}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap"
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>Je suis dans cette rue</span>
              </button>
            )}
          </div>
        </div>

        {/* Live occupied streets strip */}
        {activeClaims.length > 0 && (
          <div className="mt-2 flex items-center gap-2 overflow-x-auto pb-0.5 text-xs text-slate-300">
            <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-orange-400">
              <span
                className="inline-block h-2 w-3.5 rounded-full bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.8)]"
                aria-hidden="true"
              />
              En cours :
            </span>
            {activeClaims.map((claim, idx) => (
              <span
                key={claim.id}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
              >
                {idx > 0 && (
                  <span className="mr-1 text-slate-600" aria-hidden="true">
                    ·
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const polylines = streetGeometries[claim.streetName.trim()];
                    if (polylines?.length && googleMapRef.current) {
                      focusStreetPolylines(polylines);
                    } else {
                      pendingAutoFocusStreetRef.current = claim.streetName.trim();
                    }
                  }}
                  className="hover:underline text-left"
                  title={`Centrer sur ${claim.streetName}`}
                >
                  <strong className="text-white">{claim.memberName}</strong> sur{' '}
                  <span className="text-orange-300 font-medium">
                    {claim.streetName}
                  </span>
                </button>
                {currentUser.role === 'admin' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOrangeClaimId(claim.id);
                        setAdminOrangeStreet(claim.streetName);
                        setAdminOrangeAssigneeId(claim.memberId);
                        setAdminOrangeAssigneeName(claim.memberName);
                        setShowAdminOrangeModal(true);
                      }}
                      className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-700/80 text-slate-200 hover:bg-sky-500 hover:text-white transition-colors"
                      aria-label={`Modifier ${claim.streetName}`}
                      title="Modifier la rue ou la personne"
                    >
                      <Edit3 className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setSelectedClaimPopup(null);
                        await dataStore.deleteStreetClaim(claim.id);
                        onFeedback(
                          `Ligne orange retirée : ${claim.streetName}`,
                          'info'
                        );
                      }}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-500/20 text-rose-300 hover:bg-rose-500 hover:text-white transition-colors"
                      aria-label={`Enlever la rue orange ${claim.streetName}`}
                      title="Enlever cette rue orange"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </>
                )}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Map canvas */}
      <div className="relative flex-1 w-full min-h-[420px] h-[56dvh] lg:h-full">
        <div className="h-full w-full min-h-[420px]">
          {MAPS_API_KEY ? (
            <APIProvider
              apiKey={MAPS_API_KEY}
              language="fr"
              region="FR"
              libraries={['marker']}
            >
              <GoogleMapViewport
                filteredBuildings={filteredBuildings}
                activeClaims={activeClaims}
                streetGeometries={streetGeometries}
                userCoords={userCoords}
                currentUser={currentUser}
                selectedClaimPopup={selectedClaimPopup}
                onSelectBuilding={(id) => setSelectedBuildingId(id)}
                onSelectClaimPopup={setSelectedClaimPopup}
                onEditClaim={(claim) => {
                  setSelectedClaimPopup(null);
                  setEditingOrangeClaimId(claim.id);
                  setAdminOrangeStreet(claim.streetName);
                  setAdminOrangeAssigneeId(claim.memberId);
                  setAdminOrangeAssigneeName(claim.memberName);
                  setShowAdminOrangeModal(true);
                }}
                onDeleteClaim={async (claim) => {
                  setSelectedClaimPopup(null);
                  await dataStore.deleteStreetClaim(claim.id);
                  onFeedback(
                    `Rue orange supprimée : ${claim.streetName}`,
                    'info'
                  );
                }}
                onMapReady={handleMapReady}
              />
            </APIProvider>
          ) : (
            <div className="flex h-full min-h-[420px] w-full flex-col items-center justify-center gap-3 bg-[#0B1120] p-6 text-center">
              <AlertTriangle className="h-8 w-8 text-amber-400" />
              <p className="text-sm font-semibold text-white">
                Clé Google Maps API non configurée.
              </p>
              <p className="max-w-sm text-xs text-slate-400">
                Activez Google Maps dans les paramètres de l’application pour
                afficher la carte interactive de Paris 13e.
              </p>
            </div>
          )}
        </div>

        {/* Map top-left color filters */}
        <div className="absolute left-3 top-3 z-[400] flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0B1120]/90 p-1 backdrop-blur-md shadow-lg">
          <button
            type="button"
            onClick={() => setColorFilter('all')}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              colorFilter === 'all'
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Tous ({buildings.length})
          </button>
          <button
            type="button"
            onClick={() => setColorFilter('green')}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              colorFilter === 'green'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-emerald-300 hover:bg-emerald-500/15'
            }`}
          >
            Fait ({counts.green})
          </button>
          <button
            type="button"
            onClick={() => setColorFilter('red')}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              colorFilter === 'red'
                ? 'bg-rose-500 text-white'
                : 'text-rose-300 hover:bg-rose-500/15'
            }`}
          >
            À faire ({counts.red})
          </button>
          <button
            type="button"
            onClick={() => setColorFilter('yellow')}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              colorFilter === 'yellow'
                ? 'bg-amber-400 text-slate-950'
                : 'text-amber-300 hover:bg-amber-400/15'
            }`}
          >
            Urgence / RDV ({counts.yellow})
          </button>
        </div>

        {/* Map top-right utility buttons */}
        <div className="absolute right-3 top-3 z-[400] flex flex-col gap-2">
          <button
            type="button"
            onClick={handleRecenter}
            aria-label="Recentrer sur ma position GPS"
            title="Recentrer GPS"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0F1626]/95 text-sky-400 shadow-lg hover:bg-slate-800 transition-colors"
          >
            <Crosshair
              className={`h-5 w-5 ${locating ? 'animate-spin' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => setShowAddRedModal(true)}
            aria-label="Ajouter un immeuble à faire (Rouge)"
            title="Cibler un immeuble à faire (Rouge)"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-rose-500/40 bg-[#0F1626]/95 text-rose-400 shadow-lg hover:bg-rose-500/20 transition-colors"
          >
            <Plus className="h-5 w-5" />
          </button>
          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => {
                setEditingOrangeClaimId(null);
                setAdminOrangeStreet(detectedStreet || '');
                setAdminOrangeAssigneeId('');
                setAdminOrangeAssigneeName('');
                setShowAdminOrangeModal(true);
              }}
              aria-label="Ajouter une rue en orange (Admin)"
              title="Ajouter une rue en orange et assigner quelqu’un"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-orange-500/50 bg-[#0F1626]/95 text-orange-400 shadow-lg hover:bg-orange-500/20 transition-colors"
            >
              <Route className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      {/* Selected Marker Detail Sheet */}
      {selectedBuilding && (
        <div
          className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Détails de l’immeuble"
        >
          <div className="w-full max-w-lg max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-[#0F1626] shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-400">
                  {selectedBuilding.color === 'green'
                    ? 'VERT · Immeuble fait'
                    : selectedBuilding.color === 'yellow'
                    ? selectedBuilding.markerType === 'urgency'
                      ? 'JAUNE · Urgence / RDV'
                      : 'JAUNE · À repasser'
                    : 'ROUGE · À faire'}
                  {selectedBuilding.completedBy &&
                    ` · Par ${selectedBuilding.completedBy}`}
                  {selectedBuilding.completedAt &&
                    ` à ${formatHour(selectedBuilding.completedAt)}`}
                </p>
                <h3 className="mt-1 font-display text-lg font-bold text-white truncate">
                  {selectedBuilding.address}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBuildingId(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Digicode & Urgency block */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-3.5">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <KeyRound className="h-4 w-4 text-amber-400" />
                    <span>Digicode / Interphone</span>
                  </div>
                  <p className="mt-1 font-mono-nums text-lg font-bold text-white">
                    {selectedBuilding.digicode || 'Non renseigné'}
                  </p>
                </div>

                {selectedBuilding.urgencyTime && (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3.5">
                    <div className="flex items-center gap-2 text-xs text-amber-300">
                      <Clock className="h-4 w-4" />
                      <span>Heure souhaitée / RDV</span>
                    </div>
                    <p className="mt-1 font-mono-nums text-lg font-bold text-amber-200">
                      {selectedBuilding.urgencyTime}
                    </p>
                  </div>
                )}
              </div>

              {selectedBuilding.urgencyNote && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3.5 text-sm text-amber-100">
                  <p className="text-xs font-semibold text-amber-300 mb-1">
                    Consigne / Note :
                  </p>
                  <p>{selectedBuilding.urgencyNote}</p>
                </div>
              )}

              {/* Recorded households in this building */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                  Foyers enregistrés ({selectedBuildingVisits.length})
                </h4>
                {selectedBuildingVisits.length === 0 ? (
                  <p className="rounded-xl border border-slate-800 bg-[#0B1120] p-4 text-sm text-slate-400">
                    Aucun foyer détaillé enregistré pour cette adresse.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0B1120]">
                    {selectedBuildingVisits.map((v) => (
                      <div key={v.id} className="p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-white">
                            {v.familyName || 'Foyer sans nom'}
                          </p>
                          <span className="text-xs font-medium text-amber-300">
                            {STATUS_LABELS[v.status]}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          {[
                            v.batiment && `Bât. ${v.batiment}`,
                            v.etage && `Étage ${v.etage}`,
                            v.porte && `Porte ${v.porte}`,
                            v.digicode && `Code ${v.digicode}`,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Emplacement non précisé'}
                        </p>
                        {v.preferredTime && (
                          <p className="text-xs text-amber-200">
                            Repasser à : {v.preferredTime}
                          </p>
                        )}
                        {v.note && (
                          <p className="text-xs text-slate-300 italic">
                            « {v.note} »
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500">
                          Enregistré par {v.memberName} ·{' '}
                          {formatHour(v.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-slate-800 bg-[#0B1120] p-4 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = selectedBuilding;
                  setSelectedBuildingId(null);
                  onOpenQuickAddForBuilding(target);
                }}
                className="flex-1 min-h-[48px] rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors"
              >
                Ajouter un foyer ici
              </button>

              {selectedBuilding.color !== 'green' && (
                <button
                  type="button"
                  onClick={async () => {
                    await dataStore.updateBuildingColor(
                      selectedBuilding.id,
                      'green',
                      currentUser.name
                    );
                    onFeedback('Immeuble validé en VERT sur la carte.', 'success');
                  }}
                  className="flex-1 min-h-[48px] rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 transition-colors"
                >
                  Passer en VERT
                </button>
              )}

              {currentUser.role === 'admin' && (
                <button
                  type="button"
                  onClick={async () => {
                    await dataStore.deleteBuildingMarker(selectedBuilding.id);
                    setSelectedBuildingId(null);
                    onFeedback('Marqueur supprimé.', 'info');
                  }}
                  className="flex h-12 w-full sm:w-12 items-center justify-center rounded-xl border border-rose-500/40 text-rose-400 hover:bg-rose-500/15"
                  aria-label="Supprimer ce marqueur"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal to add a Red target building ("À faire") */}
      {showAddRedModal && (
        <div
          className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cibler un immeuble à faire"
        >
          <form
            onSubmit={handleAddRedBuilding}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-800 bg-[#0F1626] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                Marquer un immeuble « À faire » (Rouge)
              </h3>
              <button
                type="button"
                onClick={() => setShowAddRedModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="red-address"
                  className="text-sm font-medium text-slate-200"
                >
                  Adresse (Paris 13e)
                </label>
                <button
                  type="button"
                  onClick={handleQuickFillCurrentGpsForRed}
                  className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                >
                  Utiliser ma position GPS
                </button>
              </div>
              <input
                id="red-address"
                type="text"
                required
                value={redAddress}
                onChange={(e) => setRedAddress(e.target.value)}
                placeholder="Ex : 102 Avenue d’Italie"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="red-digicode"
                className="text-sm font-medium text-slate-200 block mb-1"
              >
                Digicode connu (facultatif)
              </label>
              <input
                id="red-digicode"
                type="text"
                value={redDigicode}
                onChange={(e) => setRedDigicode(e.target.value)}
                placeholder="Ex : A4512"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 font-mono-nums text-sm text-white placeholder:text-slate-500 focus:border-rose-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={addingRed}
              className="w-full min-h-[50px] rounded-xl bg-rose-500 font-bold text-sm text-white hover:bg-rose-400 transition-colors disabled:opacity-60"
            >
              {addingRed ? 'Localisation...' : 'Placer le marqueur ROUGE'}
            </button>
          </form>
        </div>
      )}

      {/* Admin Modal to add or edit an Orange street with exact assignee */}
      {showAdminOrangeModal && currentUser.role === 'admin' && (
        <div
          className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            editingOrangeClaimId
              ? 'Modifier une rue en orange'
              : 'Ajouter une rue en orange'
          }
        >
          <form
            onSubmit={handleAdminSaveOrangeStreet}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-orange-500/35 bg-[#0F1626] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Route className="h-5 w-5 text-orange-400" />
                <h3 className="font-display text-lg font-bold text-white">
                  {editingOrangeClaimId
                    ? 'Modifier cette rue orange'
                    : 'Tracer une rue en orange'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAdminOrangeModal(false);
                  setEditingOrangeClaimId(null);
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="admin-orange-street"
                  className="text-sm font-medium text-slate-200"
                >
                  Rue (Paris 13e)
                </label>
                {detectedStreet && (
                  <button
                    type="button"
                    onClick={() => setAdminOrangeStreet(detectedStreet)}
                    className="text-xs font-semibold text-orange-400 hover:text-orange-300"
                  >
                    Rue détectée
                  </button>
                )}
              </div>
              <input
                id="admin-orange-street"
                type="text"
                required
                value={adminOrangeStreet}
                onChange={(e) => setAdminOrangeStreet(e.target.value)}
                placeholder="Ex : Rue de Tolbiac"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="admin-orange-person"
                className="text-sm font-medium text-slate-200 block mb-1.5"
              >
                Qui se trouve dans cette rue ?
              </label>
              {members.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {members.map((m) => {
                    const selected = adminOrangeAssigneeId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setAdminOrangeAssigneeId(m.id);
                          setAdminOrangeAssigneeName(m.name);
                        }}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                          selected
                            ? 'border-orange-400 bg-orange-500 text-slate-950'
                            : 'border-slate-700 bg-[#0B1120] text-slate-200 hover:border-orange-400/50'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                id="admin-orange-person"
                type="text"
                required
                value={adminOrangeAssigneeName}
                onChange={(e) => {
                  setAdminOrangeAssigneeName(e.target.value);
                  setAdminOrangeAssigneeId('');
                }}
                placeholder="Ex : Mendel, ou Pinou & Sarah"
                className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-[#070B14] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-400 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="submit"
                disabled={savingAdminOrange}
                className="w-full min-h-[50px] rounded-xl bg-orange-500 font-bold text-sm text-slate-950 hover:bg-orange-400 transition-colors disabled:opacity-60"
              >
                {savingAdminOrange
                  ? 'Enregistrement...'
                  : editingOrangeClaimId
                  ? 'Enregistrer les modifications'
                  : 'Afficher toute la rue en orange'}
              </button>

              {editingOrangeClaimId && (
                <button
                  type="button"
                  onClick={async () => {
                    const id = editingOrangeClaimId;
                    setShowAdminOrangeModal(false);
                    setEditingOrangeClaimId(null);
                    await dataStore.deleteStreetClaim(id);
                    onFeedback(
                      'Rue orange complètement retirée de la carte.',
                      'info'
                    );
                  }}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 font-bold text-sm text-rose-300 hover:bg-rose-500 hover:text-white transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Enlever la rue orange (effacer)</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
