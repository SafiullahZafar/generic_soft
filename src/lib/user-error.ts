/** A problem the user can solve; its text is shown to them. `spoken` is the same in Urdu. */
export class UserError extends Error {
  constructor(message: string, readonly status = 409, readonly spoken?: string) {
    super(message);
    this.name = "UserError";
  }
}
