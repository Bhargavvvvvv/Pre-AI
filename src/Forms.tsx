import {
  useState,
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";
import { X, ArrowUpRight, Check, Link2, Send, Search } from "lucide-react";
import {
  boards,
  parseSource,
  checkDate,
  secondsNeeded,
  themes,
  type Find,
} from "../shared/archive";
import { api, ApiError, dateLabel, type Member, type Listing } from "./api";
import { Platform } from "./Art";
import { InlinePost } from "./InlinePost";
export function Dialog({
  children,
  close,
  title,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>("input")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialogBody">
        <button className="icon close" aria-label="Close" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function SearchForm({
  go,
  initial = "",
}: {
  go: (path: string) => void;
  initial?: string;
}) {
  return (
    <form
      className="searchForm"
      onSubmit={(e) => {
        e.preventDefault();
        const q = String(new FormData(e.currentTarget).get("q")).trim();
        go("/search?q=" + encodeURIComponent(q));
      }}
    >
      <input
        name="q"
        defaultValue={initial}
        placeholder="Post, creator, year or link"
        aria-label="Search the archive"
        maxLength={1000}
        autoFocus
      />
      <button className="btn pink" aria-label="Search">
        <Search size={20} />
      </button>
    </form>
  );
}
type Props = {
  me: Member | null;
  expired: () => void;
  go: (path: string) => void;
  done: () => void;
};
export function SendForm({
  me,
  expired,
  go,
  done,
  mode,
  item,
}: { mode: "submit" | "profile" | "report"; item?: Find } & Props) {
  const [url, setUrl] = useState(""),
    [duplicate, setDuplicate] = useState<string>(),
    [error, setError] = useState<ApiError>(),
    [busy, setBusy] = useState(false),
    [success, setSuccess] = useState(false);
  const submit = mode === "submit",
    profile = mode === "profile";
  let source, issue: string | undefined;
  if (url)
    try {
      source = parseSource(url);
      if (source.timestamp) checkDate(source.timestamp);
    } catch (e) {
      issue = (e as Error).message;
    }
  const canonical = !issue && source?.url;
  useEffect(() => {
    if (!canonical) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api<Listing>(
          "finds?" + new URLSearchParams({ q: canonical }),
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted) setDuplicate(result.items[0]?.id);
      } catch {
        // The atomic insert still checks duplicates if this preview fails.
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [canonical, url]);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || issue || duplicate) return;
    setError(undefined);
    setBusy(true);
    try {
      const data = Object.fromEntries(new FormData(e.currentTarget));
      if (mode === "report") {
        data.detail = [data.kind, data.detail].filter(Boolean).join(" — ");
      }
      await api(mode, submit ? { url } : { ...data, id: item?.id });
      if (profile) done();
      else setSuccess(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  if (success)
    return (
      <div className="stack">
        <Check size={32} />
        <h2>{submit ? "Find submitted!" : "Report received"}</h2>
        <p>
          {submit
            ? "We’ll check the link and publication date before a curator reviews the post. Track it in your profile."
            : "A curator will check the original and your report."}
        </p>
        <button
          className="btn pink"
          onClick={() => (submit ? go("/profile") : done())}
        >
          {submit ? "View my nominations" : "Done"}
        </button>
      </div>
    );
  return (
    <form onSubmit={send} className="stack">
      <h2>
        {submit
          ? "Submit a find"
          : profile
            ? "Collector name"
            : "Report this find"}
      </h2>
      {submit ? (
        <>
          <p>
            Paste a link to a post or comment from before ChatGPT launched on
            November 30, 2022.
          </p>
          <label>
            Original post link
            <input
              placeholder="https://"
              type="url"
              autoCapitalize="none"
              spellCheck={false}
              name="url"
              value={url}
              onChange={(e) => {
                const next = e.target.value.trim();
                if (url === next) return;
                setUrl(next);
                setError(undefined);
                setDuplicate(undefined);
              }}
              required
              maxLength={1000}
            />
          </label>
          {issue ? (
            <small className="error">{issue}</small>
          ) : source ? (
            <div className="line">
              <Platform name={source.platform} />
            </div>
          ) : (
            <small>{boards.slice(0, -1).join(", ")} or Stack Exchange</small>
          )}
          {duplicate && (
            <div className="stack duplicate" role="status">
              <b>This post is already in the museum.</b>
              <button
                type="button"
                className="btn pink"
                onClick={() => go("/find/" + duplicate)}
              >
                View existing find <ArrowUpRight size={17} />
              </button>
            </div>
          )}
          {me && !duplicate && <small>Submitted as {me.name}</small>}
        </>
      ) : profile ? (
        <>
          <p>
            Your public name appears next to the finds you submit. You can use a
            pseudonym.
          </p>
          <label>
            Collector name
            <input
              name="name"
              defaultValue={me?.name}
              required
              pattern="[a-zA-Z0-9_]{3,24}"
              maxLength={24}
              minLength={3}
            />
          </label>
          <small>Use letters, numbers or underscores.</small>
        </>
      ) : (
        <>
          <p>{item?.title || item?.creator}</p>
          <label>
            What needs attention?
            <select name="kind">
              {[
                "Broken link",
                "Attribution or date",
                "Removal request",
                "Other",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Report for curators
            <textarea
              name="detail"
              rows={3}
              maxLength={550}
              placeholder="Optional details or evidence"
            />
          </label>
        </>
      )}
      {error && (
        <div role="alert" className="error">
          {error.message}{" "}
          {error.existing && (
            <button
              type="button"
              className="textlink"
              onClick={() => go("/find/" + error.existing)}
            >
              View existing find
            </button>
          )}
        </div>
      )}
      {!duplicate && (
        <button disabled={busy || !!issue} className="btn pink">
          {submit ? <Send size={17} /> : <Check size={18} />}
          {busy
            ? "Saving…"
            : submit
              ? "Submit for review"
              : profile
                ? "Save name"
                : "Send report"}
        </button>
      )}
    </form>
  );
}
export function Original({ item }: { item: Find }) {
  return (
    <>
      <div className="line">
        <a
          href={item.url}
          className="btn pink"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open original <ArrowUpRight size={17} />
        </a>
      </div>
    </>
  );
}
function ReviewFields({
  item,
  onMusic,
}: {
  item: Find;
  onMusic?: (checked: boolean) => void;
}) {
  return (
    <div className="stack">
      <label>
        Verified creator
        <input
          name="creator"
          placeholder="Check the original for the creator"
          defaultValue={item.creator}
          maxLength={80}
        />
      </label>
      <label>
        Original wording, if available
        <textarea
          name="original"
          rows={3}
          maxLength={400}
          defaultValue={item.title}
          placeholder="Copy only the creator’s own words."
        />
      </label>
      <label>
        Verified UTC publication date or timestamp
        <input
          name="published"
          placeholder="YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss.sssZ"
          defaultValue={item.published || ""}
          readOnly={!!parseSource(item.url).timestamp}
        />
      </label>
      <label>
        {item.screening === "ready" && item.status === "pending"
          ? "Evidence if changing the creator or date"
          : item.status === "pending"
            ? "Verification note (optional)"
            : "How did you verify the source and date?"}
        <input name="evidence" maxLength={300} />
      </label>
      <label className="line">
        <input
          type="checkbox"
          name="featured"
          defaultChecked={!!item.featured}
        />{" "}
        Include in curator’s picks
      </label>
      {parseSource(item.url).embed && (
        <label className="line">
          <input
            type="checkbox"
            name="protected_music"
            defaultChecked={!!item.protected_music}
            onChange={(e) => onMusic?.(e.target.checked)}
            disabled={!!item.protected_music}
          />{" "}
          Contains protected music (no player)
        </label>
      )}
    </div>
  );
}

export function Review({
  item,
  view,
  done,
}: {
  item: Find;
  view: string;
  done: () => void;
}) {
  const [error, setError] = useState(""),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false);
  const [music, setMusic] = useState(!!item.protected_music);
  const ready = item.screening === "ready";
  const checking = item.screening === "checking";
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      const action = (
        (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
      )?.value;
      if (!action) return;
      await api("review", {
        id: item.id,
        check_started: item.check_started,
        ...fields,
        action,
        confirmed: action === "approve" && item.screening === "verify",
      });
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (item.status === "pending") {
    const details = <ReviewFields item={item} onMusic={setMusic} />;
    return (
      <article className="review stack nomination">
        <div className="row">
          <Platform name={item.platform} />
          <span className="screening" data-check={item.screening} role="status">
            {checking
              ? "Checking source…"
              : ready
                ? "Ready for review"
                : "Needs verification"}
          </span>
        </div>
        {!checking && (
          <>
            <InlinePost item={music ? { ...item, protected_music: 1 } : item}>
              <div className="reviewExcerpt">
                {item.title || "Open the original to review this post."}
              </div>
            </InlinePost>
            <div className="checkFacts">
              <strong>{item.creator || "Creator unconfirmed"}</strong>
              <span>{dateLabel(item.published)}</span>
              <span>{music ? "Player disabled" : item.embed_check}</span>
            </div>
            <p className={ready ? "checkPass" : "checkIssue"}>
              {item.check_note}
            </p>
          </>
        )}
        <div className="row">
          <small>Submitted by {item.name}</small>
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="textlink"
          >
            Open original <ArrowUpRight size={15} />
          </a>
        </div>
        {!checking && (
          <form className="stack" onSubmit={save}>
            <button type="submit" disabled hidden aria-hidden="true" />
            {ready ? (
              <details>
                <summary>Edit details and display options</summary>
                {details}
              </details>
            ) : (
              details
            )}
            <details>
              <summary>Add a rejection reason</summary>
              <input
                name="reason"
                aria-label="Rejection reason"
                placeholder="Optional message for the collector"
                maxLength={300}
              />
            </details>
            {!ready && (
              <small>
                Confirm the creator and date against the original before
                approving.
              </small>
            )}
            <div className="line decisions">
              <button disabled={busy} className="btn pink" value="approve">
                {ready ? "Approve" : "Confirm and approve"}
              </button>
              <button
                disabled={busy}
                className="btn"
                value="reject"
                formNoValidate
              >
                Reject
              </button>
              {ready ? (
                <button
                  disabled={busy}
                  className="textlink"
                  value="verify"
                  formNoValidate
                >
                  Needs verification
                </button>
              ) : (
                <button
                  disabled={busy}
                  className="textlink"
                  value="recheck"
                  formNoValidate
                >
                  Run checks again
                </button>
              )}
            </div>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
          </form>
        )}
      </article>
    );
  }
  return (
    <form className="stack review" onSubmit={save}>
      <div className="line">
        <Platform name={item.platform} />
        {item.creator || "Creator unconfirmed"} · {dateLabel(item.published)} ·{" "}
        {item.seconds} seconds
      </div>
      {item.title && <h3>{item.title}</h3>}
      <small>Submitted by {item.name}</small>
      <a href={item.url} target="_blank" rel="noreferrer" className="textlink">
        <Link2 size={16} /> Verify original
      </a>
      {view === "eligible" ? (
        <>
          <p>
            Requires {secondsNeeded} seconds. Each trophy gets its own coloring
            and engraving.
          </p>
          <label>
            Award title
            <input required name="award" minLength={3} maxLength={80} />
          </label>
          <label>
            Trophy
            <select name="trophy">
              {themes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button disabled={busy} className="btn pink" value="award">
            Induct into Hall of Fame
          </button>
        </>
      ) : (
        <>
          {view === "reports" && (
            <>
              <p className="error">{item.reports}</p>
              <button
                type="button"
                className="detailLink"
                aria-expanded={editing}
                onClick={() => {
                  setEditing(!editing);
                  setError("");
                }}
              >
                {editing ? "Cancel correction" : "Correct this find"}
              </button>
            </>
          )}
          {editing && <ReviewFields item={item} />}
          {editing ? (
            <button className="btn pink" disabled={busy} value="correct">
              Save correction and close reports
            </button>
          ) : (
            <>
              <label>
                Reason for removal
                <input name="reason" maxLength={300} />
              </label>
              <div className="line">
                <button disabled={busy} className="btn pink" value="dismiss">
                  Dismiss reports
                </button>
                <button disabled={busy} className="btn" value="remove">
                  Remove from display
                </button>
              </div>
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </form>
  );
}
