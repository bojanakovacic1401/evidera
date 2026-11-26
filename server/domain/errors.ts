import { LocalizedError } from "../../shared/language.ts";
import type { LocalizedText } from "../../shared/language.ts";

export class InputError extends LocalizedError {
  constructor(message: LocalizedText, readonly status = 400) {
    super(message);
    this.name = "InputError";
  }
}
