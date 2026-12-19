import {Vendor} from '../vendor';
import {VendorNeighborType} from '../vendorModel';

/**
 * Sanction entries attached to an entity (only loaded when the "Load sanctions" admin setting is on).
 */
export const OPEN_SANCTIONS_SANCTION_NEIGHBOR: VendorNeighborType = {
  nodeCategory: 'Sanction',
  edgeType: 'HAS_SANCTION',
  isEnabled: (adminSettings) => adminSettings['sanctions'] === true
};

export class OpenSanctions extends Vendor<
  OpenSanctionsSearchQuery,
  OpenSanctionsSearchResponse,
  OpenSanctionsDetailsResponse
> {
  constructor() {
    super({
      key: 'opensanctions',
      name: 'OpenSanctions',
      strategy: 'searchAndDetails',
      neighborTypes: [OPEN_SANCTIONS_SANCTION_NEIGHBOR],
      description: `Screen people and companies against sanctions lists, politically exposed persons (PEPs) and other watchlists using the OpenSanctions matching API, see <a target="_blank" rel="noopener noreferrer" href="https://www.opensanctions.org/docs/api/">details</a>`,
      adminFields: [
        {
          type: 'password',
          key: 'apiKey',
          name: 'API Key (optional for a self-hosted yente server)'
        },
        {
          type: 'string',
          key: 'baseUrl',
          name: 'API base URL (default: https://api.opensanctions.org)'
        },
        {
          type: 'string',
          key: 'dataset',
          name: 'Dataset or collection to screen against (default: default)'
        },
        {
          type: 'string',
          key: 'topics',
          name: 'Only match entities with these topics, comma-separated (e.g. sanction,role.pep)'
        },
        {
          type: 'string',
          key: 'threshold',
          name: 'Match score threshold between 0 and 1 (default: 0.7)'
        },
        {type: 'boolean', key: 'sanctions', name: 'Load sanctions'}
      ],
      searchQueryFields: {
        // "Person", "Company", "Organization", "Vessel", "Vehicle" or "LegalEntity" (default)
        schema: {type: 'string', required: false},
        name: {type: 'string', required: true},
        birthDate: {type: 'string', required: false},
        nationality: {type: 'string', required: false},
        country: {type: 'string', required: false},
        jurisdiction: {type: 'string', required: false},
        idNumber: {type: 'string', required: false},
        taxNumber: {type: 'string', required: false},
        registrationNumber: {type: 'string', required: false},
        leiCode: {type: 'string', required: false}
      },
      searchResponseFields: {
        caption: {type: 'string', required: true},
        schema: {type: 'string', required: true},
        score: {type: 'number', required: true},
        match: {type: 'boolean', required: true},
        target: {type: 'boolean', required: true},
        datasets: {type: 'string', required: false},
        topics: {type: 'string', required: false},
        alias: {type: 'string', required: false},
        birthDate: {type: 'string', required: false},
        birthPlace: {type: 'string', required: false},
        deathDate: {type: 'string', required: false},
        nationality: {type: 'string', required: false},
        citizenship: {type: 'string', required: false},
        country: {type: 'string', required: false},
        jurisdiction: {type: 'string', required: false},
        position: {type: 'string', required: false},
        gender: {type: 'string', required: false},
        idNumber: {type: 'string', required: false},
        passportNumber: {type: 'string', required: false},
        taxNumber: {type: 'string', required: false},
        registrationNumber: {type: 'string', required: false},
        leiCode: {type: 'string', required: false},
        address: {type: 'string', required: false},
        sourceUrl: {type: 'string', required: false},
        first_seen: {type: 'string', required: false},
        last_seen: {type: 'string', required: false},
        last_change: {type: 'string', required: false},
        url: {type: 'string', required: true}
      },
      detailsResponseFields: {
        caption: {type: 'string', required: true},
        schema: {type: 'string', required: true},
        target: {type: 'boolean', required: true},
        datasets: {type: 'string', required: false},
        topics: {type: 'string', required: false},
        alias: {type: 'string', required: false},
        previousName: {type: 'string', required: false},
        weakAlias: {type: 'string', required: false},
        birthDate: {type: 'string', required: false},
        birthPlace: {type: 'string', required: false},
        deathDate: {type: 'string', required: false},
        nationality: {type: 'string', required: false},
        citizenship: {type: 'string', required: false},
        country: {type: 'string', required: false},
        jurisdiction: {type: 'string', required: false},
        position: {type: 'string', required: false},
        gender: {type: 'string', required: false},
        idNumber: {type: 'string', required: false},
        passportNumber: {type: 'string', required: false},
        taxNumber: {type: 'string', required: false},
        registrationNumber: {type: 'string', required: false},
        leiCode: {type: 'string', required: false},
        address: {type: 'string', required: false},
        email: {type: 'string', required: false},
        phone: {type: 'string', required: false},
        website: {type: 'string', required: false},
        notes: {type: 'string', required: false},
        summary: {type: 'string', required: false},
        wikidataId: {type: 'string', required: false},
        sourceUrl: {type: 'string', required: false},
        sanctions_count: {type: 'number', required: false},
        first_seen: {type: 'string', required: false},
        last_seen: {type: 'string', required: false},
        last_change: {type: 'string', required: false},
        url: {type: 'string', required: true}
      }
    });
  }
}

export type OpenSanctionsSearchQuery = {
  schema?: string;
  name: string;
  birthDate?: string;
  nationality?: string;
  country?: string;
  jurisdiction?: string;
  idNumber?: string;
  taxNumber?: string;
  registrationNumber?: string;
  leiCode?: string;
};

export type OpenSanctionsSearchResponse = {
  caption: string;
  schema: string;
  score: number;
  match: boolean;
  target: boolean;
  datasets?: string;
  topics?: string;
  alias?: string;
  birthDate?: string;
  birthPlace?: string;
  deathDate?: string;
  nationality?: string;
  citizenship?: string;
  country?: string;
  jurisdiction?: string;
  position?: string;
  gender?: string;
  idNumber?: string;
  passportNumber?: string;
  taxNumber?: string;
  registrationNumber?: string;
  leiCode?: string;
  address?: string;
  sourceUrl?: string;
  first_seen?: string;
  last_seen?: string;
  last_change?: string;
  url: string;
};

export type OpenSanctionsDetailsResponse = {
  caption: string;
  schema: string;
  target: boolean;
  datasets?: string;
  topics?: string;
  alias?: string;
  previousName?: string;
  weakAlias?: string;
  birthDate?: string;
  birthPlace?: string;
  deathDate?: string;
  nationality?: string;
  citizenship?: string;
  country?: string;
  jurisdiction?: string;
  position?: string;
  gender?: string;
  idNumber?: string;
  passportNumber?: string;
  taxNumber?: string;
  registrationNumber?: string;
  leiCode?: string;
  address?: string;
  email?: string;
  phone?: string;
  website?: string;
  notes?: string;
  summary?: string;
  wikidataId?: string;
  sourceUrl?: string;
  sanctions_count?: number;
  first_seen?: string;
  last_seen?: string;
  last_change?: string;
  url: string;
};
