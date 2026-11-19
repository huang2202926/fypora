export async function attemptDocumentOpen({
  currentState,
  recoveryId,
  openDocument,
  onLoaded,
  onError = () => {}
}) {
  try {
    const loadedDocument = await openDocument();
    if (!loadedDocument) {
      return {
        opened: false,
        cancelled: true,
        state: currentState,
        recoveryId
      };
    }

    const loaded = await onLoaded(loadedDocument);
    if (loaded === false) {
      return {
        opened: false,
        cancelled: true,
        state: currentState,
        recoveryId
      };
    }
    return {
      opened: true,
      cancelled: false,
      state: currentState,
      recoveryId
    };
  } catch (error) {
    onError(error);
    return {
      opened: false,
      cancelled: false,
      state: currentState,
      recoveryId,
      error
    };
  }
}
