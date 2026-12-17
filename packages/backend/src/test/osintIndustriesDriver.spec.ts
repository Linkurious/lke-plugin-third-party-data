import {describe, it} from 'node:test';
import * as assert from 'node:assert';

import {SuperAgentRequest} from 'superagent';

import {VendorIntegration} from '../../../shared/integration/vendorIntegration';
import {VendorContext} from '../../../shared/vendor/vendorContext';
import {OsintIndustries} from '../../../shared/vendor/vendors/osintIndustries';
import {
  buildSearchBody,
  OsintIndustriesDriver,
  parseSearchResponse,
  parseTimeout,
  selectIdentifier
} from '../services/vendor/driver/osintIndustriesDriver';

function integration(
  settings: Record<string, string | boolean | undefined> = {apiKey: 'key'}
): VendorIntegration {
  return {getAdminSettings: (key: string) => settings[key]} as unknown as VendorIntegration;
}

const CONTEXT: VendorContext = {requestedAt: new Date('2026-01-01T00:00:00Z')};

const field = (
  type: string,
  value: unknown
): {type: string; proper_key: string; value: unknown} => ({
  type: type,
  proper_key: 'Label',
  value: value
});

/** the (censored) example of the documentation */
const SPORTSTRACKER = {
  module: 'sportstracker',
  category: {type: 'Activity', name: 'Productivity', description: 'Tools to enhance productivity.'},
  front_schemas: [{module: 'Sports Tracker', body: {}, tags: [{tag: 'F***'}], timeline: {}}],
  spec_format: [
    {
      registered: field('bool', true),
      id: field('str', 'd***'),
      name: field('str', 'J***'),
      gender: field('str', 'M***'),
      username: field('str', 'j***'),
      profile_url: field('str', 'https://sports-tracker.com/***'),
      followers: field('int', 0),
      following: field('int', 0),
      last_seen: field('datetime', '2013-09-24T13:58:05.653000Z'),
      creation_date: field('datetime', '2013-08-12T13:29:22Z'),
      platform_variables: [
        {key: 'blocked', proper_key: 'Blocked', value: false, type: 'bool'},
        {key: 'number_of_workouts', proper_key: 'Number Of Workouts', value: 3, type: 'int'},
        {key: 'total_distance_km', proper_key: 'Total Distance Km', value: 10.92, type: 'float'},
        {key: 'map_data', proper_key: 'Map', value: [{lat: 1}], type: 'list'}
      ]
    }
  ],
  data: {data: true},
  status: 'found',
  query: 'j***',
  from: 'U***',
  reliable_source: true
};

/**
 * Replaces the HTTP layer: records the request and replies with a canned response.
 */
class FakeHttpDriver extends OsintIndustriesDriver {
  public readonly calls: {
    url: string;
    verb: string;
    headers: Record<string, string>;
    body?: unknown;
    timeout?: {response: number; deadline: number};
  }[] = [];

  constructor(private readonly reply: {status: number; body: unknown; text?: string}) {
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
      timeout: (t: {response: number; deadline: number}) => {
        call.timeout = t;
        return fake;
      },
      send: (body: unknown) => {
        call.body = body;
        return fake;
      },
      then: (resolve: (r: unknown) => void) =>
        resolve({status: reply.status, body: reply.body, text: reply.text ?? ''})
    };
    return fake as unknown as SuperAgentRequest;
  }
}

void describe('OSINT Industries', () => {
  void describe('vendor model and driver output', () => {
    void it('should return exactly the declared response fields for a complete record', () => {
      const declared = new OsintIndustries().outputFields;
      const record: Record<string, unknown> = {};
      for (const f of declared) {
        const special = [
          'module',
          'source_name',
          'category',
          'reliable_source',
          'account_id',
          'platform_variables'
        ];
        if (special.includes(f.key)) {
          continue;
        }
        record[f.key] = field(
          f.type,
          f.type === 'number' ? 3 : f.type === 'boolean' ? true : `${f.key}-value`
        );
      }
      record['id'] = field('str', 'account-1');
      record['platform_variables'] = [{key: 'k', value: 'v'}];

      const results = parseSearchResponse([
        {...SPORTSTRACKER, spec_format: [record], front_schemas: [{module: 'Sports Tracker'}]}
      ]);
      assert.strictEqual(results.length, 1);
      assert.deepStrictEqual(
        Object.keys(results[0].properties).sort(),
        declared.map((f) => f.key).sort()
      );
    });

    void it('should not require any search query field (an identifier is chosen at search time)', () => {
      const required = new OsintIndustries().searchQueryFields.filter((f) => f.required);
      assert.deepStrictEqual(required, []);
    });
  });

  void describe('selectIdentifier', () => {
    void it('should prefer the email, then the phone, then the username, then the name', () => {
      const all = {name: 'Jack Dorsey', username: 'jack', phone: '+14155550100', email: 'a@b.co'};
      assert.deepStrictEqual(selectIdentifier(all), {type: 'email', query: 'a@b.co'});
      delete (all as {email?: string}).email;
      assert.strictEqual(selectIdentifier(all).type, 'phone');
      delete (all as {phone?: string}).phone;
      assert.strictEqual(selectIdentifier(all).type, 'username');
      delete (all as {username?: string}).username;
      assert.strictEqual(selectIdentifier(all).type, 'name');
    });
    void it('should skip an invalid identifier in favour of the next one', () => {
      assert.deepStrictEqual(selectIdentifier({email: 'jack@', name: 'Jack Dorsey'}), {
        type: 'name',
        query: 'Jack Dorsey'
      });
    });
    void it('should clean the phone numbers and the names', () => {
      assert.strictEqual(selectIdentifier({phone: '+33 (0)6-12.34 56 78'}).query, '+330612345678');
      assert.strictEqual(selectIdentifier({name: '  Jack    Dorsey '}).query, 'Jack Dorsey');
    });
    void it('should throw when there is nothing valid to search', () => {
      assert.throws(() => selectIdentifier({}), /is required to search/);
      assert.throws(
        () => selectIdentifier({email: 'nope', phone: 'abc'}),
        /email, phone is not valid/
      );
    });
  });

  void describe('parseTimeout and buildSearchBody', () => {
    void it('should default to 55 seconds and accept 1 to 85', () => {
      assert.strictEqual(parseTimeout(undefined), 55);
      assert.strictEqual(parseTimeout(' 85 '), 85);
      assert.strictEqual(parseTimeout('1'), 1);
    });
    void it('should reject an invalid timeout', () => {
      for (const bad of ['0', '86', '12.5', 'long']) {
        assert.throws(() => parseTimeout(bad), /timeout must be a whole number/);
      }
    });
    void it('should only send the options that are enabled', () => {
      const plain = buildSearchBody(
        {email: 'a@b.co'},
        {timeout: 55, premium: false, exactMatch: true}
      );
      assert.deepStrictEqual(plain, {query: 'a@b.co', type: 'email', timeout: 55});
      const premium = buildSearchBody(
        {name: 'Jack Dorsey'},
        {timeout: 30, premium: true, exactMatch: true}
      );
      assert.deepStrictEqual(premium, {
        query: 'Jack Dorsey',
        type: 'name',
        timeout: 30,
        premium: true,
        exact_match: true
      });
    });
  });

  void describe('parseSearchResponse', () => {
    void it('should make a result of each record, with typed properties', () => {
      const results = parseSearchResponse([SPORTSTRACKER]);
      assert.deepStrictEqual(results, [
        {
          id: 'sportstracker:d***',
          properties: {
            module: 'sportstracker',
            source_name: 'Sports Tracker',
            category: 'Productivity',
            reliable_source: true,
            registered: true,
            account_id: 'd***',
            name: 'J***',
            gender: 'M***',
            username: 'j***',
            profile_url: 'https://sports-tracker.com/***',
            followers: 0,
            following: 0,
            last_seen: '2013-09-24T13:58:05.653000Z',
            creation_date: '2013-08-12T13:29:22Z',
            // the display data (map_data) is not data about the person
            platform_variables:
              'blocked: false\n\nnumber_of_workouts: 3\n\ntotal_distance_km: 10.92'
          }
        }
      ]);
    });

    void it('should keep each record of a source, with unique ids', () => {
      const source = {
        ...SPORTSTRACKER,
        spec_format: [
          {name: field('str', 'Jack A'), registered: field('bool', true)},
          {name: field('str', 'Jack B'), registered: field('bool', true)},
          {name: field('str', 'Jack C'), id: field('str', 'same'), registered: field('bool', true)},
          {name: field('str', 'Jack D'), id: field('str', 'same'), registered: field('bool', true)}
        ]
      };
      const results = parseSearchResponse([source]);
      assert.strictEqual(results.length, 4);
      assert.strictEqual(new Set(results.map((r) => r.id)).size, 4);
    });

    void it('should ignore the info events and the sources without data', () => {
      const results = parseSearchResponse([
        {type: 'info', status: 'finished'},
        {module: 'x', status: 'not_found', spec_format: []},
        {module: 'y', status: 'found'},
        null,
        'finished',
        SPORTSTRACKER
      ]);
      assert.deepStrictEqual(
        results.map((r) => r.properties.module),
        ['sportstracker']
      );
    });

    void it('should accept the numbers and lists written in the other documented formats', () => {
      const [result] = parseSearchResponse([
        {
          module: 'm',
          status: 'found',
          reliable_source: false,
          spec_format: [
            {
              age: field('str', '42'),
              followers: field('str', 'many'),
              language: field('list', ['en', 'fr']),
              verified: field('str', 'yes')
            }
          ]
        }
      ]);
      assert.strictEqual(result.properties.age, 42);
      assert.strictEqual(result.properties.followers, undefined);
      assert.strictEqual(result.properties.language, 'en, fr');
      assert.strictEqual(result.properties.verified, undefined);
      assert.strictEqual(result.properties.reliable_source, false);
    });

    void it('should list the confirmed sources first, then the richest records', () => {
      const record = (n: number): Record<string, unknown> => {
        const r: Record<string, unknown> = {registered: field('bool', true)};
        for (let i = 0; i < n; i++) {
          r[['name', 'username', 'email'][i]] = field('str', `v${i}`);
        }
        return r;
      };
      const source = (module: string, reliable: boolean, fields: number): unknown => ({
        module: module,
        status: 'found',
        reliable_source: reliable,
        spec_format: [record(fields)]
      });
      const results = parseSearchResponse([
        source('a-poor-unconfirmed', false, 0),
        source('b-rich-unconfirmed', false, 3),
        source('c-poor-confirmed', true, 0),
        source('d-rich-confirmed', true, 3)
      ]);
      assert.deepStrictEqual(
        results.map((r) => r.properties.module),
        ['d-rich-confirmed', 'c-poor-confirmed', 'b-rich-unconfirmed', 'a-poor-unconfirmed']
      );
    });

    void it('should reject a response that is not a list', () => {
      assert.throws(() => parseSearchResponse({error: 'x'}), /list of sources was expected/);
    });
  });

  void describe('OsintIndustriesDriver', () => {
    void it('should search with the API key and the configured options', async () => {
      const driver = new FakeHttpDriver({status: 200, body: [SPORTSTRACKER]});
      const results = await driver.search(
        {name: 'Jack Dorsey'},
        integration({apiKey: ' secret ', premium: true, exactMatch: true, timeout: '30'}),
        10,
        CONTEXT
      );
      assert.strictEqual(driver.calls.length, 1);
      assert.strictEqual(driver.calls[0].verb, 'post');
      assert.strictEqual(driver.calls[0].url, 'https://api.osint.industries/v2/request');
      assert.strictEqual(driver.calls[0].headers['api-key'], 'secret');
      assert.deepStrictEqual(driver.calls[0].body, {
        query: 'Jack Dorsey',
        type: 'name',
        timeout: 30,
        premium: true,
        exact_match: true
      });
      // the HTTP client waits longer than the search
      assert.ok(driver.calls[0].timeout!.response > 30_000);
      assert.ok(driver.calls[0].timeout!.deadline >= driver.calls[0].timeout!.response);
      assert.strictEqual(results.length, 1);
    });

    void it('should keep at most maxResults results', async () => {
      const sources = ['a', 'b', 'c'].map((module) => ({...SPORTSTRACKER, module: module}));
      const driver = new FakeHttpDriver({status: 200, body: sources});
      const results = await driver.search({email: 'a@b.co'}, integration(), 2, CONTEXT);
      assert.strictEqual(results.length, 2);
    });

    void it('should return no result when nothing was found', async () => {
      const driver = new FakeHttpDriver({status: 200, body: []});
      assert.deepStrictEqual(
        await driver.search({email: 'a@b.co'}, integration(), 10, CONTEXT),
        []
      );
    });

    void it('should not call the API without an API key or a valid identifier', async () => {
      const driver = new FakeHttpDriver({status: 200, body: []});
      await assert.rejects(
        driver.search({email: 'a@b.co'}, integration({}), 10, CONTEXT),
        /API key is missing/
      );
      await assert.rejects(driver.search({}, integration(), 10, CONTEXT), /is required to search/);
      assert.strictEqual(driver.calls.length, 0);
    });

    void it('should report the errors of the API', async () => {
      const cases: [number, unknown, RegExp][] = [
        [401, {error: 'Unauthorized.'}, /authentication failed \(HTTP 401\)/],
        [402, {error: 'Insufficient credits.'}, /insufficient credits \(HTTP 402\)/],
        [
          429,
          {error: 'limit', err_code: 'licence_limit', retry_at: '2026-01-02T00:00:00Z'},
          /licence \(HTTP 429\).*retry_at/
        ],
        [400, {error: 'Invalid query.'}, /HTTP status 400: .*Invalid query/],
        [500, {error: 'Failed to execute request.'}, /HTTP status 500: .*Failed to execute/]
      ];
      for (const [status, body, expected] of cases) {
        const driver = new FakeHttpDriver({status: status, body: body});
        await assert.rejects(
          driver.search({email: 'a@b.co'}, integration(), 10, CONTEXT),
          expected
        );
      }
    });

    void it('should never put the API key in an error message', async () => {
      const driver = new FakeHttpDriver({status: 401, body: {error: 'Unauthorized.'}});
      await assert.rejects(
        driver.search({email: 'a@b.co'}, integration({apiKey: 'super-secret'}), 10, CONTEXT),
        (e: Error) => !e.message.includes('super-secret')
      );
    });
  });
});
