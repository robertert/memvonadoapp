/**
 * In-memory stand-in for @react-native-async-storage/async-storage.
 *
 * The real module is a native module and cannot load under the node test
 * environment. This keeps the same async contract so code under test does not
 * need a separate branch for tests.
 *
 * `__resetStore()` is exported for tests that need a clean slate between cases;
 * the mapper in jest.config.js makes this the module every test receives, so
 * state would otherwise leak across them.
 */

const store = new Map();

module.exports = {
  __esModule: true,
  __store: store,
  __resetStore: () => store.clear(),
  default: {
    getItem: async (key) => (store.has(key) ? store.get(key) : null),
    setItem: async (key, value) => {
      store.set(key, String(value));
    },
    removeItem: async (key) => {
      store.delete(key);
    },
    clear: async () => {
      store.clear();
    },
    getAllKeys: async () => [...store.keys()],
    multiGet: async (keys) => keys.map((k) => [k, store.get(k) ?? null]),
  },
};
