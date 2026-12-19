import {Response} from 'superagent';

import {VendorResult} from '../../../../../shared/api/response';
import {BaseSearchDriver} from '../baseSearchDriver';
import {VendorIntegration} from '../../../../../shared/integration/vendorIntegration';
import {
  OsintIndustries,
  OsintIndustriesSearchQuery,
  OsintIndustriesSearchResponse
} from '../../../../../shared/vendor/vendors/osintIndustries';
import {VendorContext} from '../../../../../shared/vendor/vendorContext';

const SEARCH_URL = 'https://api.osint.industries/v2/request';
const DEFAULT_TIMEOUT_SECONDS = 55;
const MAX_TIMEOUT_SECONDS = 85;
/** margin added to the search timeout for the HTTP client timeouts (the API answers at the end) */
const HTTP_MARGIN_SECONDS = 20;
const MAX_ERROR_LENGTH = 500;

/** display data of a record: they are not data about the person */
const DISPLAY_KEYS = new Set(['map_data', 'timeline_data', 'widgets']);

type SearchType = 'email' | 'phone' | 'username' | 'name';
/** the identifiers are tried in this order: the first valid one is searched (one search = one credit) */
const SEARCH_TYPES: SearchType[] = ['email', 'phone', 'username', 'name'];

export class OsintIndustriesDriver extends BaseSearchDriver<
  OsintIndustriesSearchQuery,
  OsintIndustriesSearchResponse
> {
  constructor() {
    super(new OsintIndustries());
  }

  /**
   * POST /v2/request (all the results in one answer, after at most `timeout` seconds)
   * https://api.osint.industries/misc/docs
   */
  async search(
    searchQuery: OsintIndustriesSearchQuery,
    integration: VendorIntegration,
    maxResults: number,
    _context: VendorContext
  ): Promise<VendorResult<OsintIndustriesSearchResponse>[]> {
    const apiKey = readString(integration.getAdminSettings('apiKey'));
    if (apiKey === undefined) {
      throw new Error('OSINT Industries: the API key is missing');
    }
    const timeout = parseTimeout(integration.getAdminSettings('timeout'));
    const body = buildSearchBody(searchQuery, {
      timeout: timeout,
      premium: integration.getAdminSettings('premium') === true,
      exactMatch: integration.getAdminSettings('exactMatch') === true
    });

    const response = await this.request(new URL(SEARCH_URL), 'post')
      .set('api-key', apiKey)
      .set('accept', 'application/json')
      // the API answers only when all the sources have answered: wait for it
      .timeout({
        response: (timeout + HTTP_MARGIN_SECONDS) * 1000,
        deadline: (timeout + 2 * HTTP_MARGIN_SECONDS) * 1000
      })
      .send(body);
    checkResponse(response);

    const results = parseSearchResponse(response.body);
    return Number.isFinite(maxResults) && maxResults > 0
      ? results.slice(0, Math.floor(maxResults))
      : results;
  }
}

/**
 * The search is made with a single identifier: the first valid one, in the order of SEARCH_TYPES.
 * (Searching every identifier would multiply the cost.)
 */
export function selectIdentifier(searchQuery: OsintIndustriesSearchQuery): {
  type: SearchType;
  query: string;
} {
  const rejected: string[] = [];
  for (const type of SEARCH_TYPES) {
    const raw = readString(searchQuery[type]);
    if (raw === undefined) {
      continue;
    }
    const query = normalizeIdentifier(type, raw);
    if (query !== undefined) {
      return {type: type, query: query};
    }
    rejected.push(type);
  }
  throw new Error(
    rejected.length > 0
      ? `OSINT Industries: the value of the ${rejected.join(', ')} is not valid`
      : 'OSINT Industries: an email, phone, username or name is required to search'
  );
}

function normalizeIdentifier(type: SearchType, value: string): string | undefined {
  switch (type) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : undefined;
    case 'phone': {
      // remove the separators, keep the leading "+"
      const phone = value.replace(/[\s\-.()]/g, '');
      return /^\+?\d{5,}$/.test(phone) ? phone : undefined;
    }
    case 'username':
      return /\s/.test(value) ? undefined : value;
    case 'name':
      return value.replace(/\s+/g, ' ');
  }
}

export function parseTimeout(value: string | boolean | undefined): number {
  const raw = readString(value);
  if (raw === undefined) {
    return DEFAULT_TIMEOUT_SECONDS;
  }
  const timeout = Number(raw);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_TIMEOUT_SECONDS) {
    throw new Error(
      `OSINT Industries: the timeout must be a whole number of seconds from 1 to ${MAX_TIMEOUT_SECONDS} (got "${raw}")`
    );
  }
  return timeout;
}

export function buildSearchBody(
  searchQuery: OsintIndustriesSearchQuery,
  options: {timeout: number; premium: boolean; exactMatch: boolean}
): SearchRequestBody {
  const {type, query} = selectIdentifier(searchQuery);
  const body: SearchRequestBody = {query: query, type: type, timeout: options.timeout};
  if (options.premium) {
    body.premium = true;
  }
  // "exact_match" is only for the name searches
  if (options.exactMatch && type === 'name') {
    body.exact_match = true;
  }
  return body;
}

/**
 * Throws a readable error for the error responses of the API.
 */
function checkResponse(response: Response): void {
  if (response.status === 200) {
    return;
  }
  const details = describeError(response);
  switch (response.status) {
    case 401:
      throw new Error(`OSINT Industries: authentication failed (HTTP 401), check the API key`);
    case 402:
      throw new Error(`OSINT Industries: insufficient credits (HTTP 402)`);
    case 403:
    case 429:
      // licence of the organisation: {error, err_code, retry_at, rule}
      throw new Error(
        `OSINT Industries: refused by the organisation licence (HTTP ${response.status}): ${details}`
      );
    default:
      throw new Error(`OSINT Industries: HTTP status ${response.status}: ${details}`);
  }
}

function describeError(response: Response): string {
  const body = response.body as unknown;
  let text: string;
  if (typeof body === 'object' && body !== null && Object.keys(body).length > 0) {
    text = JSON.stringify(body);
  } else {
    text = response.text ?? '';
  }
  return text.length > MAX_ERROR_LENGTH ? text.slice(0, MAX_ERROR_LENGTH) + '...' : text;
}

/**
 * The response is a list of sources, each with its records ("spec_format").
 * Only the sources that found something are kept (status "found"), other items (like "info"
 * events) are ignored. Every record is a result: a source can have several records (several
 * accounts, or several persons for a name search).
 * Results are sorted: sources that confirm the account first, then the richest records.
 */
export function parseSearchResponse(body: unknown): VendorResult<OsintIndustriesSearchResponse>[] {
  if (!Array.isArray(body)) {
    throw new Error('OSINT Industries: unexpected response (a list of sources was expected)');
  }
  const results: VendorResult<OsintIndustriesSearchResponse>[] = [];
  const ids = new Set<string>();
  for (const source of body as SourceBody[]) {
    if (!isObject(source) || source.status !== 'found' || !Array.isArray(source.spec_format)) {
      continue;
    }
    source.spec_format.forEach((record, index) => {
      if (!isObject(record)) {
        return;
      }
      const properties = toProperties(source, record, index);
      let id = `${properties.module}:${properties.account_id ?? properties.username ?? properties.profile_url ?? properties.email ?? index}`;
      // ids must be unique in the list of results
      if (ids.has(id)) {
        id = `${id}#${results.length}`;
      }
      ids.add(id);
      results.push({id: id, properties: properties});
    });
  }
  return results.sort(
    (a, b) =>
      Number(b.properties.reliable_source) - Number(a.properties.reliable_source) ||
      Object.keys(b.properties).length - Object.keys(a.properties).length ||
      a.properties.module.localeCompare(b.properties.module) ||
      a.id.localeCompare(b.id)
  );
}

function toProperties(
  source: SourceBody,
  record: Record<string, unknown>,
  index: number
): OsintIndustriesSearchResponse {
  const properties: OsintIndustriesSearchResponse = {
    module: `${source.module ?? 'unknown'}`,
    reliable_source: source.reliable_source === true
  };

  const sourceName = toText(source.front_schemas?.[index]?.module);
  if (sourceName !== undefined) {
    properties.source_name = sourceName;
  }
  const category = toText(source.category?.name);
  if (category !== undefined) {
    properties.category = category;
  }

  for (const key of TEXT_FIELDS) {
    const value = toText(readValue(record, key));
    if (value !== undefined) {
      properties[key] = value;
    }
  }
  const accountId = toText(readValue(record, 'id'));
  if (accountId !== undefined) {
    properties.account_id = accountId;
  }
  for (const key of NUMBER_FIELDS) {
    const value = toNumber(readValue(record, key));
    if (value !== undefined) {
      properties[key] = value;
    }
  }
  for (const key of BOOLEAN_FIELDS) {
    const value = readValue(record, key);
    if (typeof value === 'boolean') {
      properties[key] = value;
    }
  }
  const variables = formatPlatformVariables(record['platform_variables']);
  if (variables !== undefined) {
    properties.platform_variables = variables;
  }
  return properties;
}

const TEXT_FIELDS = [
  'name',
  'first_name',
  'last_name',
  'username',
  'email',
  'phone',
  'email_hint',
  'phone_hint',
  'gender',
  'birthday',
  'language',
  'location',
  'website',
  'bio',
  'profile_url',
  'picture_url',
  'banner_url',
  'devices',
  'creation_date',
  'last_seen'
] as const;
const NUMBER_FIELDS = ['age', 'followers', 'following'] as const;
const BOOLEAN_FIELDS = ['registered', 'breach', 'verified', 'premium', 'private'] as const;

/**
 * Each field of a record is an object {value, type, proper_key}.
 */
function readValue(record: Record<string, unknown>, key: string): unknown {
  const field = record[key];
  return isObject(field) ? field['value'] : undefined;
}

/**
 * The values that only this source has, as one "key: value" per paragraph.
 * The values are not controlled: they can be text, numbers, lists or objects.
 */
function formatPlatformVariables(variables: unknown): string | undefined {
  if (!Array.isArray(variables)) {
    return undefined;
  }
  const lines: string[] = [];
  for (const variable of variables as unknown[]) {
    if (!isObject(variable) || typeof variable['key'] !== 'string') {
      continue;
    }
    if (DISPLAY_KEYS.has(variable['key'])) {
      continue;
    }
    const value = variable['value'];
    if (value === null || value === undefined || value === '') {
      continue;
    }
    const text = typeof value === 'object' ? JSON.stringify(value) : `${value as string | number}`;
    lines.push(`${variable['key']}: ${text}`);
  }
  return lines.length > 0 ? lines.join('\n\n') : undefined;
}

/** text, number or list of texts, as a non-empty text */
function toText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value.trim() === '' ? undefined : value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value}`;
  }
  if (Array.isArray(value)) {
    const texts = (value as unknown[]).map(toText).filter((t): t is string => t !== undefined);
    return texts.length > 0 ? texts.join(', ') : undefined;
  }
  return undefined;
}

/** the docs are not consistent on the types of some fields: accept numbers written as text */
function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface SearchRequestBody {
  query: string;
  type: SearchType;
  timeout: number;
  premium?: boolean;
  exact_match?: boolean;
}

/**
 * @example one item of the response (a source), as documented. The values are censored
 * {
 *   "module": "sportstracker",
 *   "category": {"type": "Activity", "name": "Productivity", "description": "..."},
 *   "front_schemas": [{"module": "Sports Tracker", "body": {}, "tags": [], "timeline": {}}],
 *   "spec_format": [
 *     {
 *       "registered": {"type": "bool", "proper_key": "Registered", "value": true},
 *       "id": {"type": "str", "proper_key": "Id", "value": "d***"},
 *       "username": {"type": "str", "proper_key": "Username", "value": "j***"},
 *       "followers": {"type": "int", "proper_key": "Followers", "value": 0},
 *       "creation_date": {"type": "datetime", "proper_key": "Creation Date", "value": "2013-08-12T13:29:22Z"},
 *       "platform_variables": [
 *         {"key": "number_of_workouts", "proper_key": "Number Of Workouts", "value": 3, "type": "int"}
 *       ]
 *     }
 *   ],
 *   "data": {"data": true},
 *   "status": "found",
 *   "query": "j***",
 *   "from": "U***",
 *   "reliable_source": true
 * }
 */
interface SourceBody {
  module?: unknown;
  status?: unknown;
  reliable_source?: unknown;
  category?: {name?: unknown};
  front_schemas?: {module?: unknown}[];
  spec_format?: unknown;
}
