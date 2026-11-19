export function createRecoveryCoordinator() {
  const pendingById = new Map();
  const clearOperations = new Map();

  function pendingFor(id) {
    return pendingById.get(id) ?? null;
  }

  async function waitFor(id) {
    while (true) {
      const pending = pendingFor(id);
      if (!pending?.size) return;
      await Promise.allSettled([...pending]);
    }
  }

  async function performClear(id, clearFn) {
    while (true) {
      await waitFor(id);
      await clearFn(id);
      if (!pendingFor(id)?.size) return;
    }
  }

  return {
    track(id, promise) {
      const task = Promise.resolve(promise);
      const pending = pendingFor(id) ?? new Set();
      pending.add(task);
      pendingById.set(id, pending);
      const cleanup = () => {
        pending.delete(task);
        if (pending.size === 0 && pendingById.get(id) === pending) {
          pendingById.delete(id);
        }
      };
      task.then(cleanup, cleanup);
      return task;
    },

    waitFor,

    clear(id, clearFn) {
      const active = clearOperations.get(id);
      if (active) return active;

      const operation = performClear(id, clearFn).finally(() => {
        clearOperations.delete(id);
      });
      clearOperations.set(id, operation);
      return operation;
    },

    get pendingId() {
      for (const [id, pending] of pendingById) {
        if (pending.size) return id;
      }
      return null;
    }
  };
}
