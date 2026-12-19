import {describe, it} from 'node:test';
import * as assert from 'node:assert';

import {SuperAgentRequest} from 'superagent';

import {VendorIntegration} from '../../../shared/integration/vendorIntegration';
import {VendorContext} from '../../../shared/vendor/vendorContext';
import {OpenSanctions} from '../../../shared/vendor/vendors/openSanctions';
import {DetailsOptions} from '../models/detailsOptions';
import {
  buildMatchBody,
  buildMatchUrl,
  EntityBody,
  getBaseUrl,
  OpenSanctionsDriver,
  toDetailsProperties,
  toSanctionNeighbors,
  toSearchProperties
} from '../services/vendor/driver/openSanctionsDriver';

function integration(
  settings: Record<string, string | boolean | undefined> = {}
): VendorIntegration {
  return {getAdminSettings: (key: string) => settings[key]} as unknown as VendorIntegration;
}

const CONTEXT: VendorContext = {requestedAt: new Date('2026-01-01T00:00:00Z')};

const SANCTION: EntityBody = {
  id: 'ofac-123',
  caption: 'Sanction',
  schema: 'Sanction',
  properties: {
    authority: ['Office of Foreign Assets Control'],
    program: ['RUSSIA-EO14024'],
    startDate: ['2022-02-24'],
    entity: ['NK-abc'],
    country: ['us']
  }
};

const ENTITY: EntityBody = {
  id: 'NK-abc',
  caption: 'Jane Doe',
  schema: 'Person',
  datasets: ['us_ofac_sdn', 'eu_fsf'],
  target: true,
  first_seen: '2022-03-01T10:00:00',
  last_seen: '2026-01-01T10:00:00',
  last_change: '2025-06-01T10:00:00',
  properties: {
    name: ['Jane Doe'],
    topics: ['sanction', 'role.pep'],
    alias: ['J. Doe', 'Жан Доу'],
    birthDate: ['1970-01-02'],
    // nested entities are ignored in the flat properties
    sanctions: [SANCTION],
    ownershipOwner: [{id: 'own-1', properties: {}}]
  }
};

/**
 * Replaces the HTTP layer: records the request and replies with a canned response.
 */
class FakeHttpDriver extends OpenSanctionsDriver {
  public readonly calls: {
    url: string;
    verb: string;
    headers: Record<string, string>;
    body?: unknown;
  }[] = [];

  constructor(private readonly reply: {status: number; body: unknown}) {
    super();
  }

  protected override request(url: URL, verb: 'get' | 'post' = 'get'): SuperAgentRequest {
    const call: (typeof this.calls)[number] = {url: url.toString(), verb: verb, headers: {}};
    this.calls.push(call);
    const reply = this.reply;
    const fake = {
      set: (key: string, value: string) => {
        call.headers[key] = value;
        return fake;
      },
      send: (body: unknown) => {
        call.body = body;
        return fake;
      },
      then: (resolve: (r: unknown) => void) =>
        resolve({status: reply.status, body: reply.body, text: JSON.stringify(reply.body)})
    };
    return fake as unknown as SuperAgentRequest;
  }
}

void describe('OpenSanctions', () => {
  void describe('vendor model and driver output', () => {
    // guards against the driver and the vendor model (used by the UI) drifting apart
    const SPECIAL = new Set([
      'caption',
      'schema',
      'score',
      'match',
      'target',
      'datasets',
      'first_seen',
      'last_seen',
      'last_change',
      'url',
      'sanctions_count'
    ]);

    function fullEntity(keys: string[]): EntityBody {
      const properties: Record<string, string[]> = {};
      for (const key of keys) {
        if (!SPECIAL.has(key)) {
          properties[key] = [`${key}-value`];
        }
      }
      return {...ENTITY, properties: {...properties, sanctions: [SANCTION]}};
    }

    void it('should return exactly the declared search response fields', () => {
      const declared = new OpenSanctions().searchResponseFields.map((f) => f.key);
      const output = toSearchProperties({...fullEntity(declared), score: 0.9, match: true});
      assert.deepStrictEqual(Object.keys(output).sort(), [...declared].sort());
    });

    void it('should return exactly the declared details response fields', () => {
      // for a "searchAndDetails" vendor, the output fields are the details response fields
      const declared = new OpenSanctions().outputFields.map((f) => f.key);
      const output = toDetailsProperties(fullEntity(declared), true);
      assert.deepStrictEqual(Object.keys(output).sort(), [...declared].sort());
    });

    void it('should only require the name in the search query', () => {
      const required = new OpenSanctions().searchQueryFields.filter((f) => f.required);
      assert.deepStrictEqual(
        required.map((f) => f.key),
        ['name']
      );
    });
  });

  void describe('getBaseUrl', () => {
    void it('should default to the hosted API', () => {
      assert.strictEqual(getBaseUrl(integration()), 'https://api.opensanctions.org');
    });
    void it('should remove trailing slashes from a custom URL', () => {
      assert.strictEqual(
        getBaseUrl(integration({baseUrl: ' https://yente.internal:8000// '})),
        'https://yente.internal:8000'
      );
    });
    void it('should reject invalid URLs and non-http protocols', () => {
      assert.throws(() => getBaseUrl(integration({baseUrl: 'not a url'})), /invalid API base URL/);
      assert.throws(() => getBaseUrl(integration({baseUrl: 'file:///etc/passwd'})), /http\(s\)/);
    });
  });

  void describe('buildMatchUrl', () => {
    void it('should use the default dataset and threshold', () => {
      const url = buildMatchUrl(integration(), 10);
      assert.strictEqual(
        url.toString(),
        'https://api.opensanctions.org/match/default?limit=10&threshold=0.7'
      );
    });
    void it('should use the configured dataset, threshold and topics', () => {
      const url = buildMatchUrl(
        integration({dataset: 'sanctions', threshold: '0.85', topics: 'sanction, role.pep,'}),
        5
      );
      assert.strictEqual(url.pathname, '/match/sanctions');
      assert.strictEqual(url.searchParams.get('threshold'), '0.85');
      assert.deepStrictEqual(url.searchParams.getAll('topics'), ['sanction', 'role.pep']);
    });
    void it('should keep the limit within the range accepted by the API', () => {
      assert.strictEqual(buildMatchUrl(integration(), 100000).searchParams.get('limit'), '500');
      assert.strictEqual(buildMatchUrl(integration(), 0).searchParams.get('limit'), '1');
    });
    void it('should reject an invalid threshold', () => {
      assert.throws(() => buildMatchUrl(integration({threshold: '1.5'}), 5), /between 0 and 1/);
      assert.throws(() => buildMatchUrl(integration({threshold: 'high'}), 5), /between 0 and 1/);
    });
  });

  void describe('buildMatchBody', () => {
    void it('should wrap the properties in lists and default to LegalEntity', () => {
      assert.deepStrictEqual(buildMatchBody({name: ' ACME Corp ', country: 'fr'}), {
        queries: {
          q: {schema: 'LegalEntity', properties: {name: ['ACME Corp'], country: ['fr']}}
        }
      });
    });
    void it('should normalize the schema case and drop empty values', () => {
      const body = buildMatchBody({schema: 'person', name: 'Jane Doe', nationality: '  '});
      assert.deepStrictEqual(body.queries['q'], {
        schema: 'Person',
        properties: {name: ['Jane Doe']}
      });
    });
    void it('should reduce date-times to dates and keep partial dates', () => {
      assert.deepStrictEqual(
        buildMatchBody({name: 'a', birthDate: '1951-03-05T00:00:00.000Z'}).queries['q'].properties[
          'birthDate'
        ],
        ['1951-03-05']
      );
      assert.deepStrictEqual(
        buildMatchBody({name: 'a', birthDate: '1951-03'}).queries['q'].properties['birthDate'],
        ['1951-03']
      );
    });
    void it('should reject an unknown schema and a missing name', () => {
      assert.throws(() => buildMatchBody({schema: 'Alien', name: 'a'}), /unsupported schema/);
      assert.throws(() => buildMatchBody({name: '  '}), /name is required/);
    });
  });

  void describe('toSanctionNeighbors', () => {
    void it('should create one neighbor per nested sanction, without the entity reference', () => {
      const neighbors = toSanctionNeighbors(ENTITY);
      assert.deepStrictEqual(neighbors, [
        {
          edgeType: 'HAS_SANCTION',
          nodeCategory: 'Sanction',
          keyProperty: 'sanctionId',
          properties: {
            sanctionId: 'ofac-123',
            authority: 'Office of Foreign Assets Control',
            program: 'RUSSIA-EO14024',
            startDate: '2022-02-24',
            country: 'us'
          }
        }
      ]);
    });
    void it('should return nothing when the sanctions are not nested', () => {
      assert.deepStrictEqual(
        toSanctionNeighbors({...ENTITY, properties: {sanctions: ['ofac-123']}}),
        []
      );
    });
  });

  void describe('OpenSanctionsDriver', () => {
    void it('should search with the API key and map the scored results', async () => {
      const driver = new FakeHttpDriver({
        status: 200,
        body: {
          limit: 5,
          responses: {q: {status: 200, results: [{...ENTITY, score: 0.93, match: true}]}}
        }
      });
      const results = await driver.search(
        {schema: 'Person', name: 'Jane Doe'},
        integration({apiKey: ' secret '}),
        5,
        CONTEXT
      );

      assert.strictEqual(driver.calls.length, 1);
      assert.strictEqual(driver.calls[0].verb, 'post');
      assert.strictEqual(
        driver.calls[0].url,
        'https://api.opensanctions.org/match/default?limit=5&threshold=0.7'
      );
      assert.strictEqual(driver.calls[0].headers['Authorization'], 'ApiKey secret');
      assert.deepStrictEqual(driver.calls[0].body, {
        queries: {q: {schema: 'Person', properties: {name: ['Jane Doe']}}}
      });

      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].id, 'NK-abc');
      assert.strictEqual(results[0].properties.score, 0.93);
      assert.strictEqual(results[0].properties.match, true);
      assert.strictEqual(results[0].properties.topics, 'sanction, role.pep');
      assert.strictEqual(results[0].properties.alias, 'J. Doe, Жан Доу');
      assert.strictEqual(
        results[0].properties.url,
        'https://www.opensanctions.org/entities/NK-abc/'
      );
    });

    void it('should not send an Authorization header without an API key (self-hosted yente)', async () => {
      const driver = new FakeHttpDriver({
        status: 200,
        body: {responses: {q: {status: 200, results: []}}}
      });
      const results = await driver.search({name: 'x'}, integration(), 5, CONTEXT);
      assert.deepStrictEqual(results, []);
      assert.strictEqual(driver.calls[0].headers['Authorization'], undefined);
    });

    void it('should report authentication failures', async () => {
      const driver = new FakeHttpDriver({status: 401, body: {detail: 'Invalid API key'}});
      await assert.rejects(
        driver.search({name: 'x'}, integration({apiKey: 'bad'}), 5, CONTEXT),
        /authentication failed \(HTTP 401\)/
      );
    });

    void it('should report a failing query inside a successful response', async () => {
      const driver = new FakeHttpDriver({
        status: 200,
        body: {responses: {q: {status: 422, results: []}}}
      });
      await assert.rejects(
        driver.search({name: 'x'}, integration(), 5, CONTEXT),
        /query failed with status 422/
      );
    });

    void it('should get the details with nested sanctions as neighbors when enabled', async () => {
      const driver = new FakeHttpDriver({status: 200, body: ENTITY});
      const result = await driver.getDetails(
        integration({sanctions: true}),
        new DetailsOptions({integrationId: 'i', searchResultId: 'NK-old'}),
        CONTEXT
      );
      assert.strictEqual(driver.calls[0].verb, 'get');
      assert.strictEqual(
        driver.calls[0].url,
        'https://api.opensanctions.org/entities/NK-old?nested=true'
      );
      // the canonical id is returned (the entity was merged)
      assert.strictEqual(result.id, 'NK-abc');
      assert.strictEqual(result.properties.sanctions_count, 1);
      assert.strictEqual(result.neighbors?.length, 1);
    });

    void it('should not request nested entities when sanctions are disabled', async () => {
      const driver = new FakeHttpDriver({status: 200, body: ENTITY});
      const result = await driver.getDetails(
        integration(),
        new DetailsOptions({integrationId: 'i', searchResultId: 'NK-abc'}),
        CONTEXT
      );
      assert.ok(driver.calls[0].url.endsWith('/entities/NK-abc?nested=false'));
      assert.deepStrictEqual(result.neighbors, []);
      assert.strictEqual(result.properties.sanctions_count, undefined);
    });

    void it('should report an entity that does not exist anymore', async () => {
      const driver = new FakeHttpDriver({status: 404, body: {}});
      await assert.rejects(
        driver.getDetails(
          integration(),
          new DetailsOptions({integrationId: 'i', searchResultId: 'NK-gone'}),
          CONTEXT
        ),
        /not found/
      );
    });
  });
});
