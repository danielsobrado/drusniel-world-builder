/** A fault of a lab, with a `code` that callers may rely on. Taking a job back stays an `AbortError`. */
export class LabError extends Error {
  /**
   * @param {import('./contract.d.ts').LabErrorCode} code
   * @param {import('./contract.d.ts').LabId} lab
   */
  constructor(code, lab, message, options) {
    super(message, options);
    this.name = 'LabError';
    this.code = code;
    this.lab = lab;
  }
}
