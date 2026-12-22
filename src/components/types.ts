export interface SwallowResult {
  freed: number;
  /** The part of `freed` sent to the trash, which still takes disk space until it is emptied. */
  trashed: number;
  failed: number;
  reason?: string;
}

export type Swallow = (
  keys: Iterable<string>,
  action: () => Promise<SwallowResult>,
  after: () => void | Promise<void>,
) => Promise<void>;
