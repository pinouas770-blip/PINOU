export type HouseholdStatus =
  | 'allumage_fait'
  | 'hanoukia_donnee'
  | 'absent_repasser'
  | 'ne_pas_deranger'
  | 'immeuble_verifie';

export type MarkerColor = 'green' | 'red' | 'yellow';

export interface TeamMember {
  id: string;
  name: string;
  pinHash: string;
  stockHanoukiot: number;
  stockBougies: number;
  activeStreet: string | null;
  activeStreetSince: number | null;
  createdAt: number;
}

export interface BuildingMarker {
  id: string;
  address: string;
  streetName: string;
  houseNumber: string;
  lat: number;
  lng: number;
  color: MarkerColor;
  markerType: 'building' | 'urgency';
  digicode: string;
  urgencyTime?: string;
  urgencyNote?: string;
  completedBy?: string;
  completedAt?: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface HouseholdVisit {
  id: string;
  buildingId: string;
  address: string;
  streetName: string;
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
  createdAt: number;
}

export interface StreetClaim {
  id: string;
  streetName: string;
  memberId: string;
  memberName: string;
  status: 'active' | 'finished';
  startedAt: number;
  finishedAt?: number;
}

export interface PushAlert {
  id: string;
  message: string;
  senderName: string;
  createdAt: number;
}

export type SessionUser =
  | {
      role: 'member';
      memberId: string;
      name: string;
    }
  | {
      role: 'admin';
      name: string;
      token: string;
    };

export const STATUS_LABELS: Record<HouseholdStatus, string> = {
  allumage_fait: 'Allumage fait',
  hanoukia_donnee: 'Hanoukia donnée',
  absent_repasser: 'Absent - repasser',
  ne_pas_deranger: 'Ne pas déranger',
  immeuble_verifie: 'Immeuble vérifié (RAS / Personne)',
};
