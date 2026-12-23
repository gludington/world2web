/**
 * Remembers which published pages were deleted in Foundry, so the next Publish to Web can remove
 * them from the site. No Foundry globals: main.js passes in how to read and write the setting.
 *
 * One save at a time, each covering everything noted so far. Deleting a journal reports all its
 * pages at once, and saving each separately had every save start from the same old list, so only
 * the last page was kept.
 *
 * @param {{read: () => Record<string, {ownership: object}>, write: (pending: object) => Promise<unknown>}} store
 * @returns {(pages: {uuid: string}[], ownership?: object) => Promise<void>} Resolves once `pages`
 *   are saved; rejects if saving failed, in which case the next call tries them again.
 */
export function createDeletionTracker({ read, write }) {
  const unsaved = {};
  let queue = Promise.resolve();

  async function save() {
    const batch = { ...unsaved };
    if (!Object.keys(batch).length) return;
    // What's already stored wins: a page's first record is the one made
    // while its journal was certainly intact.
    await write({ ...batch, ...read() });
    for (const uuid of Object.keys(batch)) delete unsaved[uuid];
  }

  return (pages, ownership = {}) => {
    for (const { uuid } of pages) unsaved[uuid] ??= { ownership };
    const saved = queue.then(save);
    queue = saved.catch(() => {}); // one failure mustn't block later saves
    return saved;
  };
}
