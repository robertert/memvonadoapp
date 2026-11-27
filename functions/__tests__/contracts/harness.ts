/**
 * Shared harness for repository contract tests.
 *
 * A contract is written once and run twice: against the in-memory fake (unit
 * project, fast, no emulator) and against the real Firestore implementation
 * (integration project). Anything the fake gets wrong about Firestore semantics
 * shows up as the same contract passing on one side and failing on the other.
 *
 * Contract files must stay free of firebase-admin imports so the unit project
 * can load them without initialising an app.
 */

export interface ContractHarness<T, E = undefined> {
  /** A repository instance, isolated from other tests. */
  repo: T;
  /**
   * Capabilities the contract needs but the interface does not expose - seeding
   * prerequisite documents, or reading state the repository writes but never
   * reads back. Each side implements these in its own terms.
   */
  extras: E;
  /** Remove anything the test wrote. No-op for in-memory fakes. */
  cleanup?: () => Promise<void>;
}

export type MakeHarness<T, E = undefined> = () =>
  | ContractHarness<T, E>
  | Promise<ContractHarness<T, E>>;

let counter = 0;

/**
 * Unique id for a contract run. Firestore is shared between tests in a file,
 * so ids must not collide even within the same millisecond.
 */
export function contractId(prefix: string): string {
  counter += 1;
  return `ct-${prefix}-${Date.now()}-${counter}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}
