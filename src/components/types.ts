export type Swallow = (
  keys: Iterable<string>,
  /** `trashed`: the part of `freed` sent to the trash, which still takes disk space until it is emptied. */
  action: () => Promise<{ freed: number; trashed: number; failed: number; reason?: string }>,
  after: () => void | Promise<void>,
) => Promise<void>;
