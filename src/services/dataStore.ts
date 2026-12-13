import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {firestoreDb, isFirebaseConfigured} from '../firebaseConfig';
import type {
  BuildingMarker,
  HouseholdStatus,
  HouseholdVisit,
  MarkerColor,
  PushAlert,
  StreetClaim,
  TeamMember,
} from '../types';
import {generateId, hashMemberPin} from '../utils/crypto';
import {extractStreetAndNumber} from '../utils/geo';

export type SyncMode = 'firestore' | 'demo';

export interface AppDataState {
  members: TeamMember[];
  buildings: BuildingMarker[];
  visits: HouseholdVisit[];
  streetClaims: StreetClaim[];
  alerts: PushAlert[];
  syncMode: SyncMode;
  loading: boolean;
  firestoreError: string | null;
}

const STORAGE_KEY = 'mivtsaim_paris13_demo_v1';
const CHANNEL_NAME = 'mivtsaim_paris13_sync_v1';

interface LocalSnapshot {
  members: TeamMember[];
  buildings: BuildingMarker[];
  visits: HouseholdVisit[];
  streetClaims: StreetClaim[];
  alerts: PushAlert[];
}

const EMPTY_LOCAL: LocalSnapshot = {
  members: [],
  buildings: [],
  visits: [],
  streetClaims: [],
  alerts: [],
};

function readLocal(): LocalSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {...EMPTY_LOCAL};
    const parsed = JSON.parse(raw) as Partial<LocalSnapshot>;
    return {
      members: Array.isArray(parsed.members) ? parsed.members : [],
      buildings: Array.isArray(parsed.buildings) ? parsed.buildings : [],
      visits: Array.isArray(parsed.visits) ? parsed.visits : [],
      streetClaims: Array.isArray(parsed.streetClaims) ? parsed.streetClaims : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
    };
  } catch {
    return {...EMPTY_LOCAL};
  }
}

let broadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  broadcastChannel = null;
}

function writeLocal(data: LocalSnapshot) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    broadcastChannel?.postMessage({type: 'sync', payload: data});
  } catch {
    // Ignore storage quota errors
  }
}

class MivtsaimStore {
  private state: AppDataState = {
    members: [],
    buildings: [],
    visits: [],
    streetClaims: [],
    alerts: [],
    syncMode: isFirebaseConfigured && firestoreDb ? 'firestore' : 'demo',
    loading: true,
    firestoreError: null,
  };

  private listeners = new Set<(state: AppDataState) => void>();
  private unsubscribes: Unsubscribe[] = [];
  private initialized = false;

  subscribe(listener: (state: AppDataState) => void): () => void {
    this.listeners.add(listener);
    if (!this.initialized) {
      this.init();
    } else {
      listener(this.state);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snapshot = {...this.state};
    this.listeners.forEach((cb) => cb(snapshot));
  }

  private switchToDemo(reason?: string) {
    this.unsubscribes.forEach((u) => u());
    this.unsubscribes = [];
    const local = readLocal();
    this.state = {
      ...local,
      syncMode: 'demo',
      loading: false,
      firestoreError: reason || null,
    };
    this.emit();
  }

  private init() {
    this.initialized = true;

    if (broadcastChannel) {
      broadcastChannel.onmessage = (event) => {
        if (this.state.syncMode === 'demo' && event.data?.type === 'sync') {
          const local = event.data.payload as LocalSnapshot;
          this.state = {
            ...this.state,
            ...local,
            loading: false,
          };
          this.emit();
        }
      };
    }

    if (!isFirebaseConfigured || !firestoreDb) {
      this.switchToDemo();
      return;
    }

    let resolvedCollections = 0;
    const markResolved = () => {
      resolvedCollections += 1;
      if (resolvedCollections >= 5 && this.state.loading) {
        this.state = {...this.state, loading: false};
        this.emit();
      }
    };

    const handleFsError = (err: unknown) => {
      const msg =
        err instanceof Error ? err.message : 'Connexion Firestore indisponible';
      console.warn('Firestore fallback vers mode local:', msg);
      this.switchToDemo(
        'Mode local actif (vérifiez les règles Firestore si la synchro distante est attendue).'
      );
    };

    try {
      const db = firestoreDb;
      this.unsubscribes.push(
        onSnapshot(
          query(collection(db, 'mivtsaim_members'), orderBy('createdAt', 'asc')),
          (snap) => {
            this.state = {
              ...this.state,
              members: snap.docs.map((d) => d.data() as TeamMember),
            };
            markResolved();
            this.emit();
          },
          handleFsError
        ),
        onSnapshot(
          query(collection(db, 'mivtsaim_buildings'), orderBy('updatedAt', 'desc')),
          (snap) => {
            this.state = {
              ...this.state,
              buildings: snap.docs.map((d) => d.data() as BuildingMarker),
            };
            markResolved();
            this.emit();
          },
          handleFsError
        ),
        onSnapshot(
          query(collection(db, 'mivtsaim_visits'), orderBy('createdAt', 'desc')),
          (snap) => {
            this.state = {
              ...this.state,
              visits: snap.docs.map((d) => d.data() as HouseholdVisit),
            };
            markResolved();
            this.emit();
          },
          handleFsError
        ),
        onSnapshot(
          query(collection(db, 'mivtsaim_streets'), orderBy('startedAt', 'desc')),
          (snap) => {
            this.state = {
              ...this.state,
              streetClaims: snap.docs.map((d) => d.data() as StreetClaim),
            };
            markResolved();
            this.emit();
          },
          handleFsError
        ),
        onSnapshot(
          query(collection(db, 'mivtsaim_alerts'), orderBy('createdAt', 'desc')),
          (snap) => {
            this.state = {
              ...this.state,
              alerts: snap.docs.map((d) => d.data() as PushAlert),
            };
            markResolved();
            this.emit();
          },
          handleFsError
        )
      );
    } catch (err) {
      handleFsError(err);
    }
  }

  private persistDemo(updater: (prev: LocalSnapshot) => LocalSnapshot) {
    const next = updater({
      members: this.state.members,
      buildings: this.state.buildings,
      visits: this.state.visits,
      streetClaims: this.state.streetClaims,
      alerts: this.state.alerts,
    });
    writeLocal(next);
    this.state = {...this.state, ...next, loading: false};
    this.emit();
  }

  async addOrUpdateMember(params: {
    id?: string;
    name: string;
    pin?: string;
    stockHanoukiot?: number;
    stockBougies?: number;
  }): Promise<TeamMember> {
    const id = params.id || generateId('mem');
    const existing = this.state.members.find((m) => m.id === id);
    const pinHash = params.pin
      ? await hashMemberPin(id, params.pin)
      : existing?.pinHash || (await hashMemberPin(id, '0000'));

    const member: TeamMember = {
      id,
      name: params.name.trim(),
      pinHash,
      stockHanoukiot:
        params.stockHanoukiot ?? existing?.stockHanoukiot ?? 10,
      stockBougies: params.stockBougies ?? existing?.stockBougies ?? 12,
      activeStreet: existing?.activeStreet ?? null,
      activeStreetSince: existing?.activeStreetSince ?? null,
      createdAt: existing?.createdAt ?? Date.now(),
    };

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await setDoc(doc(firestoreDb, 'mivtsaim_members', id), member);
        return member;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      members: existing
        ? prev.members.map((m) => (m.id === id ? member : m))
        : [...prev.members, member],
    }));
    return member;
  }

  async deleteMember(memberId: string): Promise<void> {
    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await deleteDoc(doc(firestoreDb, 'mivtsaim_members', memberId));
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      members: prev.members.filter((m) => m.id !== memberId),
    }));
  }

  async updateMemberStock(
    memberId: string,
    stockHanoukiot: number,
    stockBougies: number
  ): Promise<void> {
    const safeH = Math.max(0, Math.round(stockHanoukiot));
    const safeB = Math.max(0, Math.round(stockBougies));

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await updateDoc(doc(firestoreDb, 'mivtsaim_members', memberId), {
          stockHanoukiot: safeH,
          stockBougies: safeB,
        });
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === memberId
          ? {...m, stockHanoukiot: safeH, stockBougies: safeB}
          : m
      ),
    }));
  }

  async claimStreet(
    memberId: string,
    memberName: string,
    streetName: string
  ): Promise<void> {
    const cleanStreet = streetName.trim();
    if (!cleanStreet) return;
    const now = Date.now();
    const claimId = generateId('str');
    const newClaim: StreetClaim = {
      id: claimId,
      streetName: cleanStreet,
      memberId,
      memberName,
      status: 'active',
      startedAt: now,
    };

    const existingActive = this.state.streetClaims.filter(
      (c) => c.memberId === memberId && c.status === 'active'
    );
    const memberExists = this.state.members.some((m) => m.id === memberId);

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        existingActive.forEach((c) => {
          batch.update(doc(firestoreDb!, 'mivtsaim_streets', c.id), {
            status: 'finished',
            finishedAt: now,
          });
        });
        batch.set(doc(firestoreDb, 'mivtsaim_streets', claimId), newClaim);
        if (memberExists) {
          batch.update(doc(firestoreDb, 'mivtsaim_members', memberId), {
            activeStreet: cleanStreet,
            activeStreetSince: now,
          });
        }
        await batch.commit();
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      streetClaims: [
        newClaim,
        ...prev.streetClaims.map((c) =>
          c.memberId === memberId && c.status === 'active'
            ? {...c, status: 'finished' as const, finishedAt: now}
            : c
        ),
      ],
      members: prev.members.map((m) =>
        m.id === memberId
          ? {...m, activeStreet: cleanStreet, activeStreetSince: now}
          : m
      ),
    }));
  }

  async finishStreet(memberId: string): Promise<void> {
    const now = Date.now();
    const activeClaims = this.state.streetClaims.filter(
      (c) => c.memberId === memberId && c.status === 'active'
    );
    const memberExists = this.state.members.some((m) => m.id === memberId);

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        activeClaims.forEach((c) => {
          batch.update(doc(firestoreDb!, 'mivtsaim_streets', c.id), {
            status: 'finished',
            finishedAt: now,
          });
        });
        if (memberExists) {
          batch.update(doc(firestoreDb, 'mivtsaim_members', memberId), {
            activeStreet: null,
            activeStreetSince: null,
          });
        }
        await batch.commit();
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      streetClaims: prev.streetClaims.map((c) =>
        c.memberId === memberId && c.status === 'active'
          ? {...c, status: 'finished' as const, finishedAt: now}
          : c
      ),
      members: prev.members.map((m) =>
        m.id === memberId
          ? {...m, activeStreet: null, activeStreetSince: null}
          : m
      ),
    }));
  }

  async adminAddStreetClaim(params: {
    streetName: string;
    memberName: string;
    memberId?: string;
  }): Promise<StreetClaim | null> {
    const cleanStreet = params.streetName.trim();
    const cleanMember = params.memberName.trim();
    if (!cleanStreet || !cleanMember) return null;

    const now = Date.now();
    const claimId = generateId('str');
    const assignedMemberId = params.memberId?.trim() || generateId('adm_str');
    const memberExists = this.state.members.some(
      (m) => m.id === assignedMemberId
    );

    const newClaim: StreetClaim = {
      id: claimId,
      streetName: cleanStreet,
      memberId: assignedMemberId,
      memberName: cleanMember,
      status: 'active',
      startedAt: now,
    };

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        batch.set(doc(firestoreDb, 'mivtsaim_streets', claimId), newClaim);
        if (memberExists) {
          batch.update(doc(firestoreDb, 'mivtsaim_members', assignedMemberId), {
            activeStreet: cleanStreet,
            activeStreetSince: now,
          });
        }
        await batch.commit();
        return newClaim;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      streetClaims: [newClaim, ...prev.streetClaims],
      members: prev.members.map((m) =>
        m.id === assignedMemberId
          ? {...m, activeStreet: cleanStreet, activeStreetSince: now}
          : m
      ),
    }));
    return newClaim;
  }

  async updateStreetClaim(
    claimId: string,
    patch: Partial<Pick<StreetClaim, 'streetName' | 'memberName' | 'status'>>
  ): Promise<void> {
    const target = this.state.streetClaims.find((c) => c.id === claimId);
    if (!target) return;

    const now = Date.now();
    const nextPatch: Partial<StreetClaim> = {
      ...(patch.streetName !== undefined
        ? {streetName: patch.streetName.trim()}
        : {}),
      ...(patch.memberName !== undefined
        ? {memberName: patch.memberName.trim()}
        : {}),
      ...(patch.status !== undefined
        ? {
            status: patch.status,
            ...(patch.status === 'finished' ? {finishedAt: now} : {}),
          }
        : {}),
    };

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await updateDoc(doc(firestoreDb, 'mivtsaim_streets', claimId), nextPatch);
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      streetClaims: prev.streetClaims.map((c) =>
        c.id === claimId ? {...c, ...nextPatch} : c
      ),
    }));
  }

  async deleteStreetClaim(claimId: string): Promise<void> {
    const target = this.state.streetClaims.find((c) => c.id === claimId);
    const remainingActiveForMember = target
      ? this.state.streetClaims.filter(
          (c) =>
            c.id !== claimId &&
            c.memberId === target.memberId &&
            c.status === 'active'
        )
      : [];
    const memberExists = target
      ? this.state.members.some((m) => m.id === target.memberId)
      : false;
    const nextActiveStreet = remainingActiveForMember[0]?.streetName ?? null;
    const nextActiveSince = remainingActiveForMember[0]?.startedAt ?? null;

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        batch.delete(doc(firestoreDb, 'mivtsaim_streets', claimId));
        if (target && memberExists && target.status === 'active') {
          batch.update(doc(firestoreDb, 'mivtsaim_members', target.memberId), {
            activeStreet: nextActiveStreet,
            activeStreetSince: nextActiveSince,
          });
        }
        await batch.commit();
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      streetClaims: prev.streetClaims.filter((c) => c.id !== claimId),
      members:
        target && target.status === 'active'
          ? prev.members.map((m) =>
              m.id === target.memberId
                ? {
                    ...m,
                    activeStreet: nextActiveStreet,
                    activeStreetSince: nextActiveSince,
                  }
                : m
            )
          : prev.members,
    }));
  }

  async clearFinishedStreets(): Promise<void> {
    const finished = this.state.streetClaims.filter(
      (c) => c.status === 'finished'
    );
    if (!finished.length) return;

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        finished.forEach((c) => {
          batch.delete(doc(firestoreDb!, 'mivtsaim_streets', c.id));
        });
        await batch.commit();
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      streetClaims: prev.streetClaims.filter((c) => c.status !== 'finished'),
    }));
  }

  async recordVisit(params: {
    address: string;
    lat: number;
    lng: number;
    digicode: string;
    batiment: string;
    etage: string;
    porte: string;
    familyName: string;
    status: HouseholdStatus;
    preferredTime?: string;
    note: string;
    memberId: string;
    memberName: string;
    validateWholeBuilding: boolean;
    existingBuildingId?: string;
  }): Promise<{depletedHanoukiot: boolean; remainingHanoukiot: number}> {
    const now = Date.now();
    const parsed = extractStreetAndNumber(params.address);
    const normalizedAddr = params.address.trim().toLowerCase();

    const matchedBuilding =
      (params.existingBuildingId &&
        this.state.buildings.find((b) => b.id === params.existingBuildingId)) ||
      this.state.buildings.find(
        (b) =>
          b.address.trim().toLowerCase() === normalizedAddr ||
          (Math.abs(b.lat - params.lat) < 0.00018 &&
            Math.abs(b.lng - params.lng) < 0.00018 &&
            b.markerType === 'building')
      );

    const buildingId = matchedBuilding?.id || generateId('bld');
    const visitId = generateId('vis');

    // Marker color rules:
    // - Validate whole building OR status 'immeuble_verifie' => GREEN
    // - Status 'absent_repasser' (when not validating whole building) => YELLOW
    // - Otherwise if building wasn't already green/yellow, saving a foyer sets it GREEN (or preserves yellow urgency if not validating whole building)
    let nextColor: MarkerColor = 'green';
    if (params.validateWholeBuilding || params.status === 'immeuble_verifie') {
      nextColor = 'green';
    } else if (params.status === 'absent_repasser') {
      nextColor = 'yellow';
    } else if (matchedBuilding?.color === 'yellow') {
      nextColor = 'yellow';
    } else {
      nextColor = 'green';
    }

    const buildingDoc: BuildingMarker = {
      id: buildingId,
      address: params.address.trim(),
      streetName: parsed.streetName,
      houseNumber: parsed.houseNumber,
      lat: params.lat,
      lng: params.lng,
      color: nextColor,
      markerType:
        matchedBuilding?.markerType === 'urgency' && !params.validateWholeBuilding
          ? 'urgency'
          : 'building',
      digicode: params.digicode.trim() || matchedBuilding?.digicode || '',
      urgencyTime:
        params.status === 'absent_repasser' && params.preferredTime
          ? params.preferredTime
          : matchedBuilding?.urgencyTime,
      urgencyNote:
        params.status === 'absent_repasser' && params.note
          ? params.note
          : matchedBuilding?.urgencyNote,
      completedBy:
        nextColor === 'green' ? params.memberName : matchedBuilding?.completedBy,
      completedAt: nextColor === 'green' ? now : matchedBuilding?.completedAt,
      createdBy: matchedBuilding?.createdBy || params.memberName,
      createdAt: matchedBuilding?.createdAt || now,
      updatedAt: now,
    };

    const visitDoc: HouseholdVisit = {
      id: visitId,
      buildingId,
      address: params.address.trim(),
      streetName: parsed.streetName,
      lat: params.lat,
      lng: params.lng,
      digicode: params.digicode.trim(),
      batiment: params.batiment.trim(),
      etage: params.etage.trim(),
      porte: params.porte.trim(),
      familyName: params.familyName.trim(),
      status: params.status,
      preferredTime: params.preferredTime?.trim() || undefined,
      note: params.note.trim(),
      memberId: params.memberId,
      memberName: params.memberName,
      createdAt: now,
    };

    // Decrement Hanoukia stock if status === 'hanoukia_donnee'
    const member = this.state.members.find((m) => m.id === params.memberId);
    let remainingHanoukiot = member?.stockHanoukiot ?? 0;
    let depletedHanoukiot = false;

    if (params.status === 'hanoukia_donnee' && member) {
      remainingHanoukiot = Math.max(0, member.stockHanoukiot - 1);
      depletedHanoukiot = remainingHanoukiot === 0;
    }

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        batch.set(doc(firestoreDb, 'mivtsaim_buildings', buildingId), buildingDoc);
        batch.set(doc(firestoreDb, 'mivtsaim_visits', visitId), visitDoc);
        if (params.status === 'hanoukia_donnee' && member) {
          batch.update(doc(firestoreDb, 'mivtsaim_members', member.id), {
            stockHanoukiot: remainingHanoukiot,
          });
        }
        await batch.commit();
        return {depletedHanoukiot, remainingHanoukiot};
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      buildings: matchedBuilding
        ? prev.buildings.map((b) => (b.id === buildingId ? buildingDoc : b))
        : [buildingDoc, ...prev.buildings],
      visits: [visitDoc, ...prev.visits],
      members:
        params.status === 'hanoukia_donnee' && member
          ? prev.members.map((m) =>
              m.id === member.id
                ? {...m, stockHanoukiot: remainingHanoukiot}
                : m
            )
          : prev.members,
    }));

    return {depletedHanoukiot, remainingHanoukiot};
  }

  async addBuildingMarker(params: {
    address: string;
    lat: number;
    lng: number;
    color: MarkerColor;
    markerType: 'building' | 'urgency';
    digicode?: string;
    urgencyTime?: string;
    urgencyNote?: string;
    createdBy: string;
  }): Promise<BuildingMarker> {
    const now = Date.now();
    const id = generateId(params.markerType === 'urgency' ? 'urg' : 'bld');
    const parsed = extractStreetAndNumber(params.address);

    const building: BuildingMarker = {
      id,
      address: params.address.trim(),
      streetName: parsed.streetName,
      houseNumber: parsed.houseNumber,
      lat: params.lat,
      lng: params.lng,
      color: params.color,
      markerType: params.markerType,
      digicode: params.digicode?.trim() || '',
      urgencyTime: params.urgencyTime?.trim() || undefined,
      urgencyNote: params.urgencyNote?.trim() || undefined,
      completedBy: params.color === 'green' ? params.createdBy : undefined,
      completedAt: params.color === 'green' ? now : undefined,
      createdBy: params.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await setDoc(doc(firestoreDb, 'mivtsaim_buildings', id), building);
        return building;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      buildings: [building, ...prev.buildings],
    }));
    return building;
  }

  async updateBuildingColor(
    buildingId: string,
    color: MarkerColor,
    actorName: string
  ): Promise<void> {
    const now = Date.now();
    const patch: Partial<BuildingMarker> = {
      color,
      updatedAt: now,
      ...(color === 'green'
        ? {completedBy: actorName, completedAt: now}
        : {}),
    };

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await updateDoc(doc(firestoreDb, 'mivtsaim_buildings', buildingId), patch);
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      buildings: prev.buildings.map((b) =>
        b.id === buildingId ? {...b, ...patch} : b
      ),
    }));
  }

  async deleteBuildingMarker(buildingId: string): Promise<void> {
    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await deleteDoc(doc(firestoreDb, 'mivtsaim_buildings', buildingId));
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      buildings: prev.buildings.filter((b) => b.id !== buildingId),
    }));
  }

  async deleteBuildingsBulk(buildingIds: string[]): Promise<void> {
    if (!buildingIds.length) return;
    const idSet = new Set(buildingIds);

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        buildingIds.forEach((id) => {
          batch.delete(doc(firestoreDb!, 'mivtsaim_buildings', id));
        });
        await batch.commit();
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      buildings: prev.buildings.filter((b) => !idSet.has(b.id)),
    }));
  }

  async updateVisit(
    visitId: string,
    patch: Partial<
      Pick<
        HouseholdVisit,
        | 'address'
        | 'familyName'
        | 'status'
        | 'digicode'
        | 'batiment'
        | 'etage'
        | 'porte'
        | 'preferredTime'
        | 'note'
        | 'memberName'
      >
    >
  ): Promise<void> {
    const cleanPatch: Record<string, unknown> = {};
    if (patch.address !== undefined) {
      const addr = patch.address.trim();
      cleanPatch.address = addr;
      cleanPatch.streetName = extractStreetAndNumber(addr).streetName;
    }
    if (patch.familyName !== undefined) cleanPatch.familyName = patch.familyName.trim();
    if (patch.status !== undefined) cleanPatch.status = patch.status;
    if (patch.digicode !== undefined) cleanPatch.digicode = patch.digicode.trim();
    if (patch.batiment !== undefined) cleanPatch.batiment = patch.batiment.trim();
    if (patch.etage !== undefined) cleanPatch.etage = patch.etage.trim();
    if (patch.porte !== undefined) cleanPatch.porte = patch.porte.trim();
    if (patch.preferredTime !== undefined) {
      cleanPatch.preferredTime = patch.preferredTime.trim() || undefined;
    }
    if (patch.note !== undefined) cleanPatch.note = patch.note.trim();
    if (patch.memberName !== undefined) cleanPatch.memberName = patch.memberName.trim();

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await updateDoc(doc(firestoreDb, 'mivtsaim_visits', visitId), cleanPatch);
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      visits: prev.visits.map((v) =>
        v.id === visitId ? {...v, ...(cleanPatch as Partial<HouseholdVisit>)} : v
      ),
    }));
  }

  async deleteVisit(visitId: string): Promise<void> {
    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await deleteDoc(doc(firestoreDb, 'mivtsaim_visits', visitId));
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      visits: prev.visits.filter((v) => v.id !== visitId),
    }));
  }

  async deleteVisitsBulk(visitIds: string[]): Promise<void> {
    if (!visitIds.length) return;
    const idSet = new Set(visitIds);

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        // Firestore batch limit is 500 ops
        for (let i = 0; i < visitIds.length; i += 400) {
          const chunk = visitIds.slice(i, i + 400);
          const batch = writeBatch(firestoreDb);
          chunk.forEach((id) => {
            batch.delete(doc(firestoreDb!, 'mivtsaim_visits', id));
          });
          await batch.commit();
        }
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      visits: prev.visits.filter((v) => !idSet.has(v.id)),
    }));
  }

  async sendPushAlert(message: string, senderName: string): Promise<PushAlert> {
    const alert: PushAlert = {
      id: generateId('alrt'),
      message: message.trim(),
      senderName,
      createdAt: Date.now(),
    };

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await setDoc(doc(firestoreDb, 'mivtsaim_alerts', alert.id), alert);
        return alert;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      alerts: [alert, ...prev.alerts],
    }));
    return alert;
  }

  async deletePushAlert(alertId: string): Promise<void> {
    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        await deleteDoc(doc(firestoreDb, 'mivtsaim_alerts', alertId));
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      ...prev,
      alerts: prev.alerts.filter((a) => a.id !== alertId),
    }));
  }

  async resetForNewEvening(options?: {
    resetStocks?: boolean;
    defaultHanoukiot?: number;
    defaultBougies?: number;
  }): Promise<void> {
    const resetStocks = options?.resetStocks ?? false;
    const safeH = Math.max(0, Math.round(options?.defaultHanoukiot ?? 0));
    const safeB = Math.max(0, Math.round(options?.defaultBougies ?? 0));

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const db = firestoreDb;
        const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

        this.state.buildings.forEach((item) =>
          ops.push((b) => b.delete(doc(db, 'mivtsaim_buildings', item.id)))
        );
        this.state.visits.forEach((item) =>
          ops.push((b) => b.delete(doc(db, 'mivtsaim_visits', item.id)))
        );
        this.state.streetClaims.forEach((item) =>
          ops.push((b) => b.delete(doc(db, 'mivtsaim_streets', item.id)))
        );
        this.state.alerts.forEach((item) =>
          ops.push((b) => b.delete(doc(db, 'mivtsaim_alerts', item.id)))
        );
        this.state.members.forEach((m) =>
          ops.push((b) =>
            b.update(doc(db, 'mivtsaim_members', m.id), {
              activeStreet: null,
              activeStreetSince: null,
              ...(resetStocks
                ? {stockHanoukiot: safeH, stockBougies: safeB}
                : {}),
            })
          )
        );

        for (let i = 0; i < ops.length; i += 400) {
          const batch = writeBatch(db);
          ops.slice(i, i + 400).forEach((apply) => apply(batch));
          await batch.commit();
        }
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo((prev) => ({
      members: prev.members.map((m) => ({
        ...m,
        activeStreet: null,
        activeStreetSince: null,
        ...(resetStocks ? {stockHanoukiot: safeH, stockBougies: safeB} : {}),
      })),
      buildings: [],
      visits: [],
      streetClaims: [],
      alerts: [],
    }));
  }

  async seedStarterParis13(starterPin: string): Promise<void> {
    const now = Date.now();
    const names = ['Pinou', 'Mendel', 'Sarah', 'Léa', 'David', 'Rivka'];
    const members: TeamMember[] = await Promise.all(
      names.map(async (name, i) => {
        const id = `mem_starter_${i + 1}`;
        return {
          id,
          name,
          pinHash: await hashMemberPin(id, starterPin),
          stockHanoukiot: 12 - i,
          stockBougies: 16,
          activeStreet: i === 1 ? 'Rue de Tolbiac' : null,
          activeStreetSince: i === 1 ? now - 1000 * 60 * 14 : null,
          createdAt: now - (6 - i) * 60000,
        };
      })
    );

    const buildings: BuildingMarker[] = [
      {
        id: 'bld_demo_1',
        address: '42 Avenue des Gobelins, 75013 Paris',
        streetName: 'Avenue des Gobelins',
        houseNumber: '42',
        lat: 48.8351,
        lng: 2.3536,
        color: 'green',
        markerType: 'building',
        digicode: '48B2',
        completedBy: 'Pinou',
        completedAt: now - 1000 * 60 * 35,
        createdBy: 'Pinou',
        createdAt: now - 1000 * 60 * 40,
        updatedAt: now - 1000 * 60 * 35,
      },
      {
        id: 'bld_demo_2',
        address: '15 Place d’Italie, 75013 Paris',
        streetName: 'Place d’Italie',
        houseNumber: '15',
        lat: 48.8313,
        lng: 2.3559,
        color: 'yellow',
        markerType: 'urgency',
        digicode: 'A1940',
        urgencyTime: '20:30',
        urgencyNote:
          'Famille Cohen demande une Hanoukia + allumage à 20h30 précises (Esc. B, 4e étage).',
        createdBy: 'Admin',
        createdAt: now - 1000 * 60 * 25,
        updatedAt: now - 1000 * 60 * 25,
      },
      {
        id: 'bld_demo_3',
        address: '118 Rue de Tolbiac, 75013 Paris',
        streetName: 'Rue de Tolbiac',
        houseNumber: '118',
        lat: 48.8266,
        lng: 2.3585,
        color: 'red',
        markerType: 'building',
        digicode: '',
        createdBy: 'Admin',
        createdAt: now - 1000 * 60 * 20,
        updatedAt: now - 1000 * 60 * 20,
      },
      {
        id: 'bld_demo_4',
        address: '64 Boulevard Auguste Blanqui, 75013 Paris',
        streetName: 'Boulevard Auguste Blanqui',
        houseNumber: '64',
        lat: 48.8299,
        lng: 2.3489,
        color: 'green',
        markerType: 'building',
        digicode: '2390*',
        completedBy: 'Sarah',
        completedAt: now - 1000 * 60 * 18,
        createdBy: 'Sarah',
        createdAt: now - 1000 * 60 * 22,
        updatedAt: now - 1000 * 60 * 18,
      },
      {
        id: 'bld_demo_5',
        address: '89 Avenue de Choisy, 75013 Paris',
        streetName: 'Avenue de Choisy',
        houseNumber: '89',
        lat: 48.8249,
        lng: 2.3612,
        color: 'red',
        markerType: 'building',
        digicode: '',
        createdBy: 'Admin',
        createdAt: now - 1000 * 60 * 12,
        updatedAt: now - 1000 * 60 * 12,
      },
    ];

    const visits: HouseholdVisit[] = [
      {
        id: 'vis_demo_1',
        buildingId: 'bld_demo_1',
        address: '42 Avenue des Gobelins, 75013 Paris',
        streetName: 'Avenue des Gobelins',
        lat: 48.8351,
        lng: 2.3536,
        digicode: '48B2',
        batiment: 'Bât. A',
        etage: '3e',
        porte: 'Gauche',
        familyName: 'Lévy',
        status: 'allumage_fait',
        note: 'Très bon accueil, allumage avec les enfants.',
        memberId: 'mem_starter_1',
        memberName: 'Pinou',
        createdAt: now - 1000 * 60 * 35,
      },
      {
        id: 'vis_demo_2',
        buildingId: 'bld_demo_4',
        address: '64 Boulevard Auguste Blanqui, 75013 Paris',
        streetName: 'Boulevard Auguste Blanqui',
        lat: 48.8299,
        lng: 2.3489,
        digicode: '2390*',
        batiment: 'Principal',
        etage: '5e',
        porte: 'Droite',
        familyName: 'Azoulay',
        status: 'hanoukia_donnee',
        note: 'Kit complet donné, gardien très sympa.',
        memberId: 'mem_starter_3',
        memberName: 'Sarah',
        createdAt: now - 1000 * 60 * 18,
      },
    ];

    const streetClaims: StreetClaim[] = [
      {
        id: 'str_demo_1',
        streetName: 'Rue de Tolbiac',
        memberId: 'mem_starter_2',
        memberName: 'Mendel',
        status: 'active',
        startedAt: now - 1000 * 60 * 14,
      },
    ];

    const alerts: PushAlert[] = [
      {
        id: 'alrt_demo_1',
        message:
          'Il reste 15 Hanoukiot au métro Place d’Italie si quelqu’un est à sec !',
        senderName: 'Admin',
        createdAt: now - 1000 * 60 * 10,
      },
    ];

    if (this.state.syncMode === 'firestore' && firestoreDb) {
      try {
        const batch = writeBatch(firestoreDb);
        members.forEach((m) =>
          batch.set(doc(firestoreDb!, 'mivtsaim_members', m.id), m)
        );
        buildings.forEach((b) =>
          batch.set(doc(firestoreDb!, 'mivtsaim_buildings', b.id), b)
        );
        visits.forEach((v) =>
          batch.set(doc(firestoreDb!, 'mivtsaim_visits', v.id), v)
        );
        streetClaims.forEach((s) =>
          batch.set(doc(firestoreDb!, 'mivtsaim_streets', s.id), s)
        );
        alerts.forEach((a) =>
          batch.set(doc(firestoreDb!, 'mivtsaim_alerts', a.id), a)
        );
        await batch.commit();
        return;
      } catch {
        this.switchToDemo();
      }
    }

    this.persistDemo(() => ({
      members,
      buildings,
      visits,
      streetClaims,
      alerts,
    }));
  }
}

export const dataStore = new MivtsaimStore();
