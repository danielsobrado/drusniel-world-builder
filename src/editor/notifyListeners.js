/** Tell every listener, so that one that throws cannot silence the rest. */
export function notifyListeners(listeners, payload, label) {
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error(`${label} listener failed.`, error);
    }
  }
}
