import {Vendor} from '../vendor';

export class OsintIndustries extends Vendor<
  OsintIndustriesSearchQuery,
  OsintIndustriesSearchResponse
> {
  constructor() {
    super({
      key: 'osint-industries',
      name: 'OSINT Industries',
      strategy: 'search',
      description: `Find the online accounts and breach records linked to an email address, phone number, username or name, using the OSINT Industries API, see <a target="_blank" rel="noopener noreferrer" href="https://api.osint.industries/misc/docs">details</a>. Each search consumes credits. A single identifier is searched, the first available in this order: email, phone, username, name.`,
      adminFields: [
        {type: 'password', key: 'apiKey', name: 'API Key', required: true},
        {
          type: 'boolean',
          key: 'premium',
          name: 'Include premium sources (4 credits per search instead of 1)'
        },
        {
          type: 'boolean',
          key: 'exactMatch',
          name: 'For name searches, only return records with exactly the same name'
        },
        {
          type: 'string',
          key: 'timeout',
          name: 'Maximum search time in seconds, from 1 to 85 (default: 55)'
        }
      ],
      searchQueryFields: {
        email: {type: 'string', required: false},
        phone: {type: 'string', required: false},
        username: {type: 'string', required: false},
        name: {type: 'string', required: false}
      },
      searchResponseFields: {
        module: {type: 'string', required: true},
        source_name: {type: 'string', required: false},
        category: {type: 'string', required: false},
        reliable_source: {type: 'boolean', required: true},
        registered: {type: 'boolean', required: false},
        breach: {type: 'boolean', required: false},
        account_id: {type: 'string', required: false},
        name: {type: 'string', required: false},
        first_name: {type: 'string', required: false},
        last_name: {type: 'string', required: false},
        username: {type: 'string', required: false},
        email: {type: 'string', required: false},
        phone: {type: 'string', required: false},
        email_hint: {type: 'string', required: false},
        phone_hint: {type: 'string', required: false},
        gender: {type: 'string', required: false},
        age: {type: 'number', required: false},
        birthday: {type: 'string', required: false},
        language: {type: 'string', required: false},
        location: {type: 'string', required: false},
        website: {type: 'string', required: false},
        bio: {type: 'string', required: false},
        profile_url: {type: 'string', required: false},
        picture_url: {type: 'string', required: false},
        banner_url: {type: 'string', required: false},
        followers: {type: 'number', required: false},
        following: {type: 'number', required: false},
        verified: {type: 'boolean', required: false},
        premium: {type: 'boolean', required: false},
        private: {type: 'boolean', required: false},
        devices: {type: 'string', required: false},
        creation_date: {type: 'string', required: false},
        last_seen: {type: 'string', required: false},
        platform_variables: {type: 'string', required: false}
      }
    });
  }
}

export type OsintIndustriesSearchQuery = {
  email?: string;
  phone?: string;
  username?: string;
  name?: string;
};

export type OsintIndustriesSearchResponse = {
  /** the ID of the source (e.g. "duolingo") */
  module: string;
  /** the display name of the source (e.g. "Sports Tracker") */
  source_name?: string;
  category?: string;
  /** true if the source confirms the account */
  reliable_source: boolean;
  registered?: boolean;
  breach?: boolean;
  /** the ID of the account on the source */
  account_id?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
  email?: string;
  phone?: string;
  email_hint?: string;
  phone_hint?: string;
  gender?: string;
  age?: number;
  birthday?: string;
  language?: string;
  location?: string;
  website?: string;
  bio?: string;
  profile_url?: string;
  picture_url?: string;
  banner_url?: string;
  followers?: number;
  following?: number;
  verified?: boolean;
  premium?: boolean;
  private?: boolean;
  devices?: string;
  creation_date?: string;
  last_seen?: string;
  /** the data that only this source has, one "key: value" per paragraph */
  platform_variables?: string;
};
