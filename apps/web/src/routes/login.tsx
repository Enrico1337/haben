import { tabTitel } from "../lib/tab-titel.ts";
import { PASSKEY_ERROR_CODES } from "@better-auth/passkey/client";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { TwoFactorChallenge } from "../components/TwoFactorChallenge.tsx";
import { SsoSignIn } from "../components/SsoSignIn.tsx";
import { authClient } from "../lib/auth-client.ts";
import { authFehlertext } from "../lib/auth-fehler.ts";
import { errorMessage } from "../lib/format.ts";
import { getAuthState } from "../server/functions/setup.ts";
import { AuthKarte } from "../components/AuthKarte.tsx";
import { BetreiberAngaben } from "../components/BetreiberAngaben.tsx";
import { Field } from "../components/Field.tsx";
import { emailFehler, useSubmitCheck } from "../lib/use-submit-check.ts";
import { modeForRedirect } from "../lib/theme.ts";
import { weiterNachAnmeldung } from "../lib/weiter.ts";

export const Route = createFileRoute("/login")({
  beforeLoad: async ({ location }) => {
    const state = await getAuthState();
    // Den Hinweis eines abgewiesenen SSO-Callbacks (?sso=…) mitnehmen
    if (!state.initialized) throw redirect({ href: `/setup${location.searchStr}` });
    // Ein abgewiesener Popup-Callback muss seinen Grund auch dann melden, wenn noch eine andere gültige Sitzung besteht.
    // Ein übergebener Modus geht mit, die Startseite übernimmt ihn (#3394)
    if (state.user && !new URLSearchParams(location.searchStr).has("sso")) throw redirect({ href: `/${modeForRedirect(location.searchStr)}` });
    // Nach „Nur mit Passkey anmelden“ (#2280) führt NurPasskey hierher; schon beim Server, damit nichts nachrückt
    return { oidc: state.oidc, betreiber: state.betreiber, nurPasskeyHinweis: new URLSearchParams(location.searchStr).get("hinweis") === "nur-passkey" };
  },
  head: () => ({ meta: [{ title: tabTitel("Anmelden") }] }),
  component: LoginPage,
});

function LoginPage() {
  const router = useRouter();
  const { oidc, betreiber, nurPasskeyHinweis } = Route.useRouteContext();
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const {
    form,
    error: fieldError,
    check,
  } = useSubmitCheck({
    email: email.trim() === "" ? "Gib deine E-Mail-Adresse ein." : emailFehler(email),
    password: password === "" ? "Gib dein Passwort ein." : null,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: Autofill nur einmal beim Öffnen des Formulars anbieten
  useEffect(() => {
    // Passkey-Autofill braucht ein Feld mit autocomplete="webauthn", das gibt es erst im Passwort-Formular
    if (oidc.only || !showPassword) return;
    if (typeof PublicKeyCredential !== "undefined" && PublicKeyCredential.isConditionalMediationAvailable) {
      void PublicKeyCredential.isConditionalMediationAvailable().then((available) => {
        if (!available) return;
        // Ein Abbruch ist kein Fehler: Das Autofill läuft im Hintergrund, und der Passkey-Knopf beendet es selbst.
        // Lehnt der Server einen gewählten Passkey ab, soll man das aber sehen. @better-auth/passkey meldet jeden
        // Abbruch im Browser mit dieser Meldung, der Server mit seiner eigenen (z. B. PASSKEY_NOT_FOUND)
        void authClient.signIn.passkey({ autoFill: true }).then((result) => {
          if (result?.error?.message !== PASSKEY_ERROR_CODES.AUTH_CANCELLED.message) void onResult(result);
        });
      });
    }
  }, [showPassword]);

  async function onResult(result: { data?: unknown; error?: { code?: string; message?: string; status?: number } | null } | undefined) {
    if (result?.error) setError(authFehlertext(result.error, "Anmeldung fehlgeschlagen."));
    else if (result?.data && typeof result.data === "object" && "twoFactorRedirect" in result.data && result.data.twoFactorRedirect) {
      setPassword("");
      setShowPassword(false);
      setError(null);
      setChallenge(true);
    } else {
      // Zurück zur Zustimmungsseite eines KI-Assistenten, roh und mit vollem Laden, damit state unverändert bleibt
      const weiter = weiterNachAnmeldung(window.location.search);
      if (weiter) window.location.assign(weiter);
      else await router.navigate({ to: "/" });
    }
  }

  async function withPasskey() {
    setBusy(true);
    setError(null);
    try {
      await onResult(await authClient.signIn.passkey());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function withPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    setBusy(true);
    setError(null);
    try {
      await onResult(await authClient.signIn.email({ email: email.trim(), password }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthKarte titel={challenge ? "Anmeldung bestätigen" : "Anmelden"}>
      {challenge ? (
        <TwoFactorChallenge
          onSuccess={() => onResult(undefined)}
          onBack={() => {
            setChallenge(false);
            setError(null);
          }}
        />
      ) : oidc.only ? (
        <>
          <p className="muted">
            Haben nutzt ausschließlich {oidc.name}. Deine Berechtigung wird bei jeder Anmeldung und spätestens nach 15 Minuten neu bestätigt.
          </p>
          <SsoSignIn name={oidc.name} weiter autoStart />
        </>
      ) : (
        <>
          {nurPasskeyHinweis && (
            <div className="banner banner-info" role="status">
              Die Anmeldung mit Passwort ist für deinen Zugang abgeschaltet, du bist überall abgemeldet. Melde dich mit einem Passkey wieder an.
            </div>
          )}
          <button type="button" className="btn btn-primary" onClick={withPasskey} disabled={busy}>
            Mit Passkey anmelden
          </button>
          {showPassword ? (
            <form ref={form} className="stack" onSubmit={withPassword} noValidate>
              <Credentials email={email} password={password} setEmail={setEmail} setPassword={setPassword} error={fieldError} />
              <button type="submit" className="btn" disabled={busy}>
                Mit Passwort anmelden
              </button>
            </form>
          ) : (
            <button type="button" className="btn" onClick={() => setShowPassword(true)}>
              Passwort verwenden
            </button>
          )}
        </>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <BetreiberAngaben betreiber={betreiber} ort="anmeldung" />
    </AuthKarte>
  );
}

function Credentials({
  email,
  password,
  setEmail,
  setPassword,
  error,
}: {
  email: string;
  password: string;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  error: (name: "email" | "password") => string | undefined;
}) {
  return (
    <>
      <Field label="E-Mail" error={error("email")}>
        {(control) => (
          <input
            {...control}
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username webauthn"
            autoFocus
          />
        )}
      </Field>
      <Field label="Passwort" error={error("password")}>
        {(control) => (
          <input
            {...control}
            name="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        )}
      </Field>
    </>
  );
}
