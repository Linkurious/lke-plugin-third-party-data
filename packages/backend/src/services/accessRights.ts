import {User} from '@linkurious/rest-client';

import {IntegrationModel} from '../../../shared/integration/IntegrationModel';
import {Vendors} from '../../../shared/vendor/vendors';

export class AccessRights {
  /**
   * Check whether the user can create nodes/edges for the given integration.
   *
   * `user.accessRights` is indexed by data-source key, the special key `"*"` holding rights
   * granted on all data-sources (e.g. admin). Within a right list, `"*"` means "any type".
   */
  static canWriteItemTypes(user: User | undefined, integration: IntegrationModel): boolean {
    if (!user) {
      return false;
    }
    const rights = [user.accessRights?.[integration.sourceKey], user.accessRights?.['*']].filter(
      (r) => r !== undefined
    );
    const writableNodes = new Set(rights.flatMap((r) => r.nodes?.write ?? []));
    const writableEdges = new Set(rights.flatMap((r) => r.edges?.write ?? []));
    const isWritable = (writable: Set<string>, type: string): boolean =>
      writable.has('*') || writable.has(type);

    const neighborTypes = Vendors.getVendorByKey(integration.vendorKey).getEnabledNeighborTypes(
      integration.adminSettings
    );
    const nodeCategories = [
      integration.outputNodeCategory,
      ...neighborTypes.map((n) => n.nodeCategory)
    ];
    const edgeTypes = [integration.outputEdgeType, ...neighborTypes.map((n) => n.edgeType)];

    return (
      nodeCategories.every((c) => isWritable(writableNodes, c)) &&
      edgeTypes.every((t) => isWritable(writableEdges, t))
    );
  }
}
