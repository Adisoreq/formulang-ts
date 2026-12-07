import type { IEnvironment } from "../../abstractions/structures.js";

/**
 * @internal The revision of the functions of an environment: it changes every time a function is added or extended
 * ({@link IEnvironment.functionsRevision}). An environment without a revision gives the number of its functions.
 */
export function functionsRevision(environment: IEnvironment): number {
  return environment.functionsRevision ?? environment.functions.length;
}
