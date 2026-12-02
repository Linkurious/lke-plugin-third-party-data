import {User} from '@linkurious/rest-client';

/**
 * Check whether the user can create nodes/edges of the given categories/types in the data-source.
 *
 * `user.accessRights` is indexed by data-source key, the special key `"*"` holding rights
 * granted on all data-sources (e.g. admin). Within a right list, `"*"` means "any type".
 *
 * This is a UX check only: the server remains the source of truth (e.g. hidden categories
 * are not writable even with a `"*"` write right).
 */
export function canWrite(
  user: User | undefined,
  sourceKey: string,
  nodeCategories: string[],
  edgeTypes: string[]
): boolean {
  if (!user) {
    return false;
  }
  const rights = [user.accessRights?.[sourceKey], user.accessRights?.['*']].filter(
    (r) => r !== undefined
  );
  const writableNodes = new Set(rights.flatMap((r) => r.nodes?.write ?? []));
  const writableEdges = new Set(rights.flatMap((r) => r.edges?.write ?? []));
  const isWritable = (writable: Set<string>, type: string): boolean =>
    writable.has('*') || writable.has(type);

  return (
    nodeCategories.every((c) => isWritable(writableNodes, c)) &&
    edgeTypes.every((t) => isWritable(writableEdges, t))
  );
}
