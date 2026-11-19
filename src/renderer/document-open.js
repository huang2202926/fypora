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

    await onLoaded(loadedDocument);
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
