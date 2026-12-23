import test from "node:test";
import assert from "node:assert/strict";
import { createDeletionTracker } from "./deletions.js";

/** A setting whose saves take a moment, like Foundry's. */
function slowStore(initial = {}) {
  const store = { value: initial, writes: 0, fail: false };
  store.read = () => store.value;
  store.write = async (next) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (store.fail) throw new Error("no permission");
    store.writes += 1;
    store.value = next;
  };
  return store;
}

const pages = (...ids) => ids.map((uuid) => ({ uuid }));

test("every page of a deleted journal is remembered, however the deletions are reported", async () => {
  const together = slowStore();
  await createDeletionTracker(together)(pages("a", "b", "c"), { gm: 3 });
  assert.deepEqual(Object.keys(together.value), ["a", "b", "c"]);
  assert.deepEqual(together.value.b, { ownership: { gm: 3 } });
  assert.equal(together.writes, 1);

  const oneByOne = slowStore({ old: { ownership: {} } });
  const track = createDeletionTracker(oneByOne);
  await Promise.all(["a", "b", "c"].map((id) => track(pages(id))));
  assert.deepEqual(Object.keys(oneByOne.value).sort(), ["a", "b", "c", "old"]);
});

test("a page reported again while saving, or already stored, keeps its first record", async () => {
  const store = slowStore({ a: { ownership: { p1: 3 } } });
  const track = createDeletionTracker(store);
  await Promise.all([track(pages("a", "b"), { p2: 3 }), track(pages("b"), {})]);
  assert.deepEqual(store.value, { a: { ownership: { p1: 3 } }, b: { ownership: { p2: 3 } } });
});

test("a failed save is reported, and retried with the next deletion", async () => {
  const store = slowStore();
  const track = createDeletionTracker(store);
  store.fail = true;
  await assert.rejects(track(pages("a")), /no permission/);
  store.fail = false;
  await track(pages("b"));
  assert.deepEqual(Object.keys(store.value).sort(), ["a", "b"]);
});
