import {Response} from 'superagent';

import {NeighborResult, VendorResult} from '../../../../../shared/api/response';
import {BaseDetailsSearchDriver} from '../baseSearchDriver';
import {VendorIntegration} from '../../../../../shared/integration/vendorIntegration';
import {
  OPEN_SANCTIONS_SANCTION_NEIGHBOR,
  OpenSanctions,
  OpenSanctionsDetailsResponse,
  OpenSanctionsSearchQuery,
  OpenSanctionsSearchResponse
} from '../../../../../shared/vendor/vendors/openSanctions';
import {DetailsOptions} from '../../../models/detailsOptions';
import {VendorFieldType} from '../../../../../shared/vendor/vendorModel';
import {VendorContext} from '../../../../../shared/vendor/vendorContext';

const DEFAULT_BASE_URL = 'https://api.opensanctions.org';
const DEFAULT_DATASET = 'default';
const DEFAULT_THRESHOLD = 0.7;
/** maximum value accepted by the API for the `limit` parameter of /match */
const MAX_LIMIT = 500;
/** the key of our (single) query in the /match request and response */
const QUERY_KEY = 'q';
const WEBSITE_ENTITY_URL = 'https://www.opensanctions.org/entities';

/** the schemas the matching API documents, see https://www.opensanctions.org/docs/api/request/ */
const SCHEMAS = ['Person', 'Company', 'Organization', 'Vessel', 'Vehicle', 'LegalEntity'];
const DEFAULT_SCHEMA = 'LegalEntity';

/**
 * Follow the Money (FtM) properties copied from an entity to the properties of the result.
 * Must stay in sync with `detailsResponseFields` (and `searchResponseFields`) of the vendor
 * (this is enforced by a unit test).
 */
const ENTITY_PROPERTIES = [
  'topics',
  'alias',
  'previousName',
  'weakAlias',
  'birthDate',
  'birthPlace',
  'deathDate',
  'nationality',
  'citizenship',
  'country',
  'jurisdiction',
  'position',
  'gender',
  'idNumber',
  'passportNumber',
  'taxNumber',
  'registrationNumber',
  'leiCode',
  'address',
  'email',
  'phone',
  'website',
  'notes',
  'summary',
  'wikidataId',
  'sourceUrl'
];

export class OpenSanctionsDriver extends BaseDetailsSearchDriver<
  OpenSanctionsSearchQuery,
  OpenSanctionsSearchResponse,
  OpenSanctionsDetailsResponse
> {
  constructor() {
    super(new OpenSanctions());
  }

  /**
   * POST /match/{dataset}
   * https://www.opensanctions.org/docs/api/matching/
   */
  async search(
    searchQuery: OpenSanctionsSearchQuery,
    integration: VendorIntegration,
    maxResults: number,
    _context: VendorContext
  ): Promise<VendorResult<OpenSanctionsSearchResponse>[]> {
    const url = buildMatchUrl(integration, maxResults);
    const response = await this.call(integration, url, 'post', buildMatchBody(searchQuery));

    const queryResult = (response.body as MatchResponseBody).responses?.[QUERY_KEY];
    if (!queryResult) {
      throw new Error(
        `OpenSanctions: unexpected response from ${url.pathname} (no "responses.${QUERY_KEY}")`
      );
    }
    if (queryResult.status !== undefined && queryResult.status !== 200) {
      throw new Error(
        `OpenSanctions: the query failed with status ${queryResult.status}: ${JSON.stringify(queryResult)}`
      );
    }
    // keep the order of the API: results are sorted by descending score
    return (queryResult.results ?? []).map((entity) => ({
      id: entity.id,
      properties: toSearchProperties(entity)
    }));
  }

  /**
   * GET /entities/{entity_id}
   * https://www.opensanctions.org/docs/api/entities/
   */
  async getDetails(
    integration: VendorIntegration,
    detailsOptions: DetailsOptions,
    _context: VendorContext
  ): Promise<VendorResult<OpenSanctionsDetailsResponse>> {
    const loadSanctions = integration.getAdminSettings('sanctions') === true;
    const url = new URL(
      `${getBaseUrl(integration)}/entities/${encodeURIComponent(detailsOptions.searchResultId)}`
    );
    // nested entities (like sanctions) are only needed to create the neighbors
    url.searchParams.set('nested', `${loadSanctions}`);

    const response = await this.call(integration, url, 'get');
    const entity = response.body as EntityBody;
    return {
      // the API redirects merged entities: use the canonical id
      id: entity.id ?? detailsOptions.searchResultId,
      properties: toDetailsProperties(entity, loadSanctions),
      neighbors: loadSanctions ? toSanctionNeighbors(entity) : []
    };
  }

  private async call(
    integration: VendorIntegration,
    url: URL,
    verb: 'get' | 'post',
    body?: unknown
  ): Promise<Response> {
    let request = this.request(url, verb).set('accept', 'application/json');
    // the API key is optional to support self-hosted yente servers without authentication
    const apiKey = integration.getAdminSettings('apiKey');
    if (typeof apiKey === 'string' && apiKey.trim() !== '') {
      request = request.set('Authorization', `ApiKey ${apiKey.trim()}`);
    }
    const response = body === undefined ? await request : await request.send(body as object);

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `OpenSanctions: authentication failed (HTTP ${response.status}), check the API key: ${this.serializeBody(response)}`
      );
    }
    if (response.status === 404) {
      throw new Error(
        `OpenSanctions: not found (${url.pathname}). The entity may have been removed, or the dataset name is wrong.`
      );
    }
    if (response.status === 429) {
      throw new Error(`OpenSanctions: rate limit or quota exceeded (HTTP 429)`);
    }
    if (response.status !== 200) {
      throw new Error(
        `OpenSanctions: HTTP status ${response.status} for ${url.pathname}: ${this.serializeBody(response)}`
      );
    }
    return response;
  }
}

/**
 * The base URL (without trailing slash) of the OpenSanctions API (or of a self-hosted yente server).
 */
export function getBaseUrl(integration: VendorIntegration): string {
  const configured = integration.getAdminSettings('baseUrl');
  const baseUrl =
    typeof configured === 'string' && configured.trim() !== ''
      ? configured.trim()
      : DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error(`OpenSanctions: invalid API base URL "${baseUrl}"`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`OpenSanctions: the API base URL must be an http(s) URL (got "${baseUrl}")`);
  }
  return baseUrl.replace(/\/+$/, '');
}

/**
 * Build the URL of the /match endpoint, with the options configured by the admin.
 */
export function buildMatchUrl(integration: VendorIntegration, maxResults: number): URL {
  const dataset = readString(integration.getAdminSettings('dataset')) ?? DEFAULT_DATASET;
  const url = new URL(`${getBaseUrl(integration)}/match/${encodeURIComponent(dataset)}`);

  const limit = Math.min(Math.max(Math.floor(maxResults) || 1, 1), MAX_LIMIT);
  url.searchParams.set('limit', `${limit}`);
  url.searchParams.set('threshold', `${parseThreshold(integration.getAdminSettings('threshold'))}`);

  const topics = (readString(integration.getAdminSettings('topics')) ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '');
  for (const topic of topics) {
    url.searchParams.append('topics', topic);
  }
  return url;
}

function parseThreshold(value: string | boolean | undefined): number {
  const raw = readString(value);
  if (raw === undefined) {
    return DEFAULT_THRESHOLD;
  }
  const threshold = Number(raw);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error(`OpenSanctions: the threshold must be a number between 0 and 1 (got "${raw}")`);
  }
  return threshold;
}

function readString(value: string | boolean | undefined): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * Build the request body of the /match endpoint: all the values are lists of strings.
 */
export function buildMatchBody(searchQuery: OpenSanctionsSearchQuery): MatchRequestBody {
  const {schema, ...rawProperties} = searchQuery;
  const properties: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(rawProperties)) {
    const text = value === undefined || value === null ? '' : `${value as string}`.trim();
    if (text === '') {
      continue;
    }
    properties[key] = [key === 'birthDate' ? normalizeDate(text) : text];
  }
  if (properties['name'] === undefined) {
    throw new Error('OpenSanctions: a name is required to search');
  }
  return {queries: {[QUERY_KEY]: {schema: normalizeSchema(schema), properties: properties}}};
}

function normalizeSchema(schema: string | undefined): string {
  const requested = schema?.trim();
  if (!requested) {
    return DEFAULT_SCHEMA;
  }
  const known = SCHEMAS.find((s) => s.toLowerCase() === requested.toLowerCase());
  if (!known) {
    throw new Error(
      `OpenSanctions: unsupported schema "${requested}" (expected one of: ${SCHEMAS.join(', ')})`
    );
  }
  return known;
}

/**
 * Date-time values (e.g. "1951-03-05T00:00:00.000Z") are reduced to their date part.
 * Other formats (e.g. "1951" or "1951-03") are valid as they are.
 */
function normalizeDate(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T/.exec(value);
  return match ? match[1] : value;
}

/**
 * Properties common to the search and the details results.
 */
function toCommonProperties(entity: EntityBody): Record<string, VendorFieldType> {
  const properties: Record<string, VendorFieldType> = {
    caption: entity.caption ?? '',
    schema: entity.schema ?? '',
    target: entity.target === true,
    url: `${WEBSITE_ENTITY_URL}/${encodeURIComponent(entity.id)}/`
  };
  const datasets = entity.datasets?.join(', ');
  if (datasets) {
    properties['datasets'] = datasets;
  }
  for (const key of ENTITY_PROPERTIES) {
    const value = joinStrings(entity.properties?.[key]);
    if (value !== undefined) {
      properties[key] = value;
    }
  }
  for (const key of ['first_seen', 'last_seen', 'last_change'] as const) {
    if (entity[key]) {
      properties[key] = entity[key];
    }
  }
  return properties;
}

export function toSearchProperties(entity: ScoredEntityBody): OpenSanctionsSearchResponse {
  return {
    ...toCommonProperties(entity),
    score: entity.score ?? 0,
    match: entity.match === true
  } as OpenSanctionsSearchResponse;
}

export function toDetailsProperties(
  entity: EntityBody,
  nested: boolean
): OpenSanctionsDetailsResponse {
  const properties = toCommonProperties(entity);
  if (nested) {
    properties['sanctions_count'] = getNestedEntities(entity, 'sanctions').length;
  }
  return properties as OpenSanctionsDetailsResponse;
}

/**
 * The sanctions of the entity, as neighbor nodes.
 * Each sanction has its own properties (authority, program, dates, reason, source URL...).
 */
export function toSanctionNeighbors(entity: EntityBody): NeighborResult[] {
  return getNestedEntities(entity, 'sanctions').map((sanction) => {
    const properties: Record<string, VendorFieldType> = {sanctionId: sanction.id};
    for (const [key, values] of Object.entries(sanction.properties ?? {})) {
      // "entity" is a reference to the sanctioned entity: it is already represented by the edge
      if (key === 'entity') {
        continue;
      }
      const value = joinStrings(values);
      if (value !== undefined) {
        properties[key] = value;
      }
    }
    return {
      edgeType: OPEN_SANCTIONS_SANCTION_NEIGHBOR.edgeType,
      nodeCategory: OPEN_SANCTIONS_SANCTION_NEIGHBOR.nodeCategory,
      properties: properties,
      keyProperty: 'sanctionId'
    };
  });
}

/**
 * With `nested=true`, the values of some properties are entities (objects) instead of strings.
 */
function getNestedEntities(entity: EntityBody, propertyKey: string): EntityBody[] {
  return (entity.properties?.[propertyKey] ?? []).filter(
    (value): value is EntityBody => typeof value === 'object' && value !== null
  );
}

/**
 * Join the string values of a property, ignoring the nested entities.
 */
function joinStrings(values: (string | EntityBody)[] | undefined): string | undefined {
  const strings = (values ?? []).filter(
    (value): value is string => typeof value === 'string' && value !== ''
  );
  return strings.length > 0 ? strings.join(', ') : undefined;
}

export interface MatchRequestBody {
  queries: Record<string, {schema: string; properties: Record<string, string[]>}>;
}

/**
 * @example Response
 * {
 *   "responses": {
 *     "q": {
 *       "status": 200,
 *       "results": [
 *         {
 *           "id": "NK-...",
 *           "caption": "Vladimir Putin",
 *           "schema": "Person",
 *           "properties": {"name": ["Vladimir Putin"], "topics": ["role.pep", "sanction"]},
 *           "datasets": ["us_ofac_sdn", "eu_fsf"],
 *           "referents": [],
 *           "target": true,
 *           "first_seen": "2022-01-01T00:00:00",
 *           "last_seen": "2026-01-01T00:00:00",
 *           "last_change": "2025-01-01T00:00:00",
 *           "score": 0.99,
 *           "match": true,
 *           "explanations": {}
 *         }
 *       ],
 *       "total": {"value": 1, "relation": "eq"},
 *       "query": {"schema": "Person", "properties": {"name": ["Vladimir Putin"]}}
 *     }
 *   },
 *   "limit": 5
 * }
 */
interface MatchResponseBody {
  responses?: Record<string, {status?: number; results?: ScoredEntityBody[]}>;
  limit?: number;
}

export interface EntityBody {
  id: string;
  caption?: string;
  schema?: string;
  /** values are strings, or nested entities when `nested=true` was requested */
  properties?: Record<string, (string | EntityBody)[]>;
  datasets?: string[];
  referents?: string[];
  target?: boolean;
  first_seen?: string;
  last_seen?: string;
  last_change?: string;
}

export interface ScoredEntityBody extends EntityBody {
  score?: number;
  match?: boolean;
}
