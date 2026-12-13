/* next-auth/react's signIn, as the email form calls it. */
type CredentialsSignIn = (
  provider: "credentials",
  options: { email: string; password: string; redirect: false },
) => Promise<{ error: string | undefined } | undefined>;

/*
 * "refused" is every refusal about the account: a wrong password, an unknown,
 * deactivated or Google-only email, a spent budget. The form keeps all of
 * those on one message (D-15-1). "expired" is only Auth.js's CSRF check,
 * which it makes before it reads the credentials, so telling it apart says
 * nothing about accounts.
 * "unfinished" is the connection, not the account: a request that failed or
 * had no answer, or none sent offline.
 */
export type PasswordSignIn = "signed-in" | "refused" | "expired" | "unfinished";

export const PAGE_EXPIRED = "This page expired. Reload it and try again.";
export const SIGN_IN_UNFINISHED = "Sign-in didn't finish. Check your connection and try again.";

async function attempt(
  signIn: CredentialsSignIn,
  email: string,
  password: string,
): Promise<PasswordSignIn> {
  let answer: Awaited<ReturnType<CredentialsSignIn>>;
  try {
    answer = await signIn("credentials", { email, password, redirect: false });
  } catch {
    return "unfinished";
  }
  // next-auth answers nothing when it could not read the providers: it has
  // already sent the page to /api/auth/error.
  if (answer === undefined) return "unfinished";
  if (answer.error === undefined) return "signed-in";
  return answer.error === "MissingCSRF" ? "expired" : "refused";
}

/*
 * A CSRF refusal is sent again once, silently (#151). signIn fetches a fresh
 * token for whatever cookie the phone holds by then, so a cookie swapped
 * since the first token was fetched (by another tab, or WebKit's worker
 * check) passes the second time. The refusal never reaches the credentials
 * check, so it costs no sign-in budget: with the retry, a tap still charges
 * at most one attempt. Only once, so it cannot loop: a phone that keeps no
 * cookie at all would be refused a third time too, and is told to reload.
 *
 * A throw is never sent again: fetch cannot tell a request that never left
 * from a lost answer, and one that reached the credentials check was already
 * charged (D-74-43). Offline, nothing is sent: next-auth's first request
 * would fail and take the page away, losing what was typed. `online` is
 * passed in because Node has no navigator.onLine.
 */
export async function signInWithPassword(
  signIn: CredentialsSignIn,
  email: string,
  password: string,
  online: boolean,
): Promise<PasswordSignIn> {
  if (!online) return "unfinished";
  const first = await attempt(signIn, email, password);
  return first === "expired" ? attempt(signIn, email, password) : first;
}
