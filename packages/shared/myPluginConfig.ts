import {PluginConfig} from '@linkurious/rest-client';

import {IntegrationModel, IntegrationModelUser} from './integration/IntegrationModel';

export interface MyPluginConfig extends PluginConfig {
  integrations?: IntegrationModel[];
}

export interface MyPluginConfigPublic extends PluginConfig {
  integrations?: IntegrationModelUser[];
}
