import { PROVIDERS, type ProviderId } from "../auth/config.ts";

/** One button for each kind of account. */
export function ProviderButtons({
  providers,
  verb,
  action,
  next,
}: {
  providers: readonly ProviderId[];
  verb: "Continue with" | "Connect";
  action: (form: FormData) => Promise<void>;
  /** The page to show after signing in. */
  next?: string;
}) {
  return (
    <form action={action} className="providers">
      {next && <input type="hidden" name="next" value={next} />}
      {providers.map((id) => (
        <button
          key={id}
          type="submit"
          name="provider"
          value={id}
          className={verb === "Connect" ? undefined : "primary"}
        >
          {verb} {PROVIDERS[id].name}
        </button>
      ))}
    </form>
  );
}
