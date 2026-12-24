import { useEffect, useRef, useState } from "react";
import { Pixel } from "./Art";
import { api, type Member } from "./api";

export type Intent = "submit" | "report" | "vote" | "account";
const headings = {
  submit: "Sign in to submit a find",
  report: "Sign in to report a find",
  vote: "Sign in to second this find",
  account: "Sign in to the museum",
};
type Identity = {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback: (result: { credential: string }) => void;
    auto_select: boolean;
    ux_mode: string;
  }): void;
  renderButton(
    element: HTMLElement,
    options: Record<string, string | number>,
  ): void;
  disableAutoSelect(): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: Identity } };
  }
}
let library: Promise<Identity> | undefined;

function google() {
  if (window.google?.accounts?.id)
    return Promise.resolve(window.google.accounts.id);
  if (library) return library;
  library = new Promise<Identity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client?hl=en";
    script.async = true;
    const failed = () => {
      clearTimeout(timer);
      script.remove();
      library = undefined;
      reject(
        new Error(
          "Google sign-in couldn’t load. Check your connection or browser settings.",
        ),
      );
    };
    const timer = window.setTimeout(failed, 12000);
    script.onerror = failed;
    script.onload = () => {
      clearTimeout(timer);
      window.google?.accounts?.id
        ? resolve(window.google.accounts.id)
        : failed();
    };
    document.head.appendChild(script);
  });
  return library;
}

export function GoogleSignIn({
  intent,
  done,
}: {
  intent: Intent;
  done: (member: Member) => void;
}) {
  const button = useRef<HTMLDivElement>(null);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState("Loading Google sign-in…");
  const [error, setError] = useState("");
  const complete = useRef(done);
  complete.current = done;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const target = button.current!;
    setError("");
    setStatus("Loading Google sign-in…");
    let submitting = false;
    const fail = (e: unknown) => {
      if (signal.aborted) return;
      setStatus("");
      setError((e as Error).message);
      target.replaceChildren();
    };
    async function prepare() {
      const { clientId, nonce } = await api<{
        clientId: string;
        nonce: string;
      }>("auth/start", {}, signal);
      if (signal.aborted) return;
      const id = await google();
      if (signal.aborted) return;
      id.initialize({
        client_id: clientId,
        nonce,
        auto_select: false,
        ux_mode: "popup",
        callback: async ({ credential }) => {
          if (signal.aborted || submitting) return;
          submitting = true;
          setStatus("Signing you in…");
          try {
            const { me } = await api<{ me: Member }>(
              "auth/google",
              { credential },
              signal,
            );
            if (!signal.aborted) complete.current(me);
          } catch (e) {
            fail(e);
          }
        },
      });
      setStatus("");
      id.renderButton(target, {
        type: "standard",
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "continue_with",
        locale: "en",
        width: Math.min(target.clientWidth, 320),
      });
    }
    prepare().catch(fail);
    return () => {
      controller.abort();
      target.replaceChildren();
    };
  }, [attempt]);
  return (
    <div className="stack signIn">
      <Pixel kind="Brain" size={54} />
      <h2>{headings[intent]}</h2>
      <p>
        {intent === "vote"
          ? "Continuing will add your second. Each account gets one second per find."
          : "Your Google account keeps your collection together across devices."}
      </p>
      <div className="googleButton" ref={button} />
      {status && <span role="status">{status}</span>}
      {error && (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <button className="btn" onClick={() => retry((i) => i + 1)}>
            Try again
          </button>
        </>
      )}
      <small>
        Your collector name is public. Your Google name and email stay private.
      </small>
    </div>
  );
}
