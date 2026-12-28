const PROBLEMS: Record<string, string> = {
  expired: "That sign-in took too long or was already used. Try again.",
  cancelled: "You cancelled signing in. Nothing was changed.",
  failed: "Signing in did not work. Try again.",
  unavailable: "Could not reach the sign-in service. Try again in a minute.",
  taken:
    "That account already belongs to someone else on Arcanum. If it is yours, sign in with it instead.",
  deleted: "Your account and everything in it were deleted.",
};

/** What to say about a `problem` in the address. Unknown ones are ignored. */
export const problemText = (problem: string | undefined) =>
  problem && Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem] : undefined;
