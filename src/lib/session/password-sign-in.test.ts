import { describe, expect, it, vi } from "vitest";
import { signInWithPassword } from "@/lib/session/password-sign-in";

/* What next-auth/react's signIn hands back with redirect: false. */
const signedIn = { error: undefined };
const refusedFor = (error: string) => ({ error });
const csrfRefused = refusedFor("MissingCSRF");

type Answer = { error: string | undefined } | undefined | Error;

function signInAnswering(...answers: Answer[]) {
  const signIn =
    vi.fn<
      (
        provider: "credentials",
        options: { email: string; password: string; redirect: false },
      ) => Promise<{ error: string | undefined } | undefined>
    >();
  for (const answer of answers) {
    if (answer instanceof Error) signIn.mockRejectedValueOnce(answer);
    else signIn.mockResolvedValueOnce(answer);
  }
  return signIn;
}

describe("signInWithPassword", () => {
  it("signs in with one attempt when nothing is refused", async () => {
    const signIn = signInAnswering(signedIn);

    await expect(signInWithPassword(signIn, "ann@example.com", "password123", true)).resolves.toBe(
      "signed-in",
    );
    expect(signIn).toHaveBeenCalledExactlyOnceWith("credentials", {
      email: "ann@example.com",
      password: "password123",
      redirect: false,
    });
  });

  /* Auth.js's type for what the credentials check refuses, and the one it
     answers with when anything else went wrong on the server. */
  it.each(["CredentialsSignin", "Configuration"])(
    "gives up after one attempt when it is refused as %s, never trying the password again",
    async (error) => {
      const signIn = signInAnswering(refusedFor(error));

      await expect(signInWithPassword(signIn, "ann@example.com", "wrong", true)).resolves.toBe(
        "refused",
      );
      expect(signIn).toHaveBeenCalledOnce();
    },
  );

  it("sends a CSRF refusal again, silently, and signs in on the second go", async () => {
    const signIn = signInAnswering(csrfRefused, signedIn);

    await expect(signInWithPassword(signIn, "ann@example.com", "password123", true)).resolves.toBe(
      "signed-in",
    );
    expect(signIn).toHaveBeenCalledTimes(2);
    expect(signIn.mock.calls[1]).toEqual(signIn.mock.calls[0]);
  });

  it("keeps a refusal about the account generic when the retry reaches the credentials", async () => {
    const signIn = signInAnswering(csrfRefused, refusedFor("CredentialsSignin"));

    await expect(signInWithPassword(signIn, "ann@example.com", "wrong", true)).resolves.toBe(
      "refused",
    );
  });

  it("says the page expired when the retry is refused for CSRF too, and stops there", async () => {
    const signIn = signInAnswering(csrfRefused, csrfRefused, signedIn);

    await expect(signInWithPassword(signIn, "ann@example.com", "password123", true)).resolves.toBe(
      "expired",
    );
    expect(signIn).toHaveBeenCalledTimes(2);
  });

  describe("when the request does not finish (#333)", () => {
    const dropped = new TypeError("Failed to fetch");

    it("says unfinished when the first go throws, and never sends it again", async () => {
      const signIn = signInAnswering(dropped, signedIn);

      await expect(signInWithPassword(signIn, "ann@example.com", "pw", true)).resolves.toBe(
        "unfinished",
      );
      expect(signIn).toHaveBeenCalledOnce();
    });

    it("says unfinished when next-auth answers nothing on the first go", async () => {
      const signIn = signInAnswering(undefined, signedIn);

      await expect(signInWithPassword(signIn, "ann@example.com", "pw", true)).resolves.toBe(
        "unfinished",
      );
      expect(signIn).toHaveBeenCalledOnce();
    });

    it("says unfinished when the CSRF resend throws", async () => {
      const signIn = signInAnswering(csrfRefused, dropped);

      await expect(signInWithPassword(signIn, "ann@example.com", "pw", true)).resolves.toBe(
        "unfinished",
      );
      expect(signIn).toHaveBeenCalledTimes(2);
    });

    it("says unfinished when next-auth answers nothing on the CSRF resend", async () => {
      const signIn = signInAnswering(csrfRefused, undefined);

      await expect(signInWithPassword(signIn, "ann@example.com", "pw", true)).resolves.toBe(
        "unfinished",
      );
      expect(signIn).toHaveBeenCalledTimes(2);
    });

    it("sends nothing when the phone is offline", async () => {
      const signIn = signInAnswering(signedIn);

      await expect(signInWithPassword(signIn, "ann@example.com", "pw", false)).resolves.toBe(
        "unfinished",
      );
      expect(signIn).not.toHaveBeenCalled();
    });
  });
});
