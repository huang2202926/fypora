export function createRecoveryCoordinator() {
  let pending = null;

  return {
    track(id, promise) {
      const task = { id, promise: Promise.resolve(promise) };
      pending = task;
      void task.promise
        .finally(() => {
          if (pending === task) pending = null;
        })
        .catch(() => {});
      return task.promise;
    },

    async waitFor(id) {
      while (pending?.id === id) {
        const task = pending;
        try {
          await task.promise;
        } catch {
          // A failed recovery write must not block cleanup of its stale record.
        }
        if (pending === task) pending = null;
      }
    },

    async clear(id, clearFn) {
      await this.waitFor(id);
      return clearFn(id);
    },

    get pendingId() {
      return pending?.id ?? null;
    }
  };
}
