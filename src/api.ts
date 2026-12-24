import {
  sourceKey,
  launchMode,
  publicSeconds,
  utcDay,
  type LaunchSummary,
  type Find,
} from "../shared/archive.ts";
export type Member = { id: string; name: string; curator?: true };
export type Listing = {
  items: Find[];
  me: Member | null;
  more?: boolean;
  launch?: LaunchSummary;
  offline?: boolean;
};
export class ApiError extends Error {
  existing?: string;
  status?: number;
  constructor(message: string, existing?: string, status?: number) {
    super(message);
    this.existing = existing;
    this.status = status;
  }
}
export async function api<T = unknown>(
  endpoint: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  let response;
  try {
    response = await fetch("/api/" + endpoint, {
      method: body ? "POST" : "GET",
      mode: "same-origin",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch {
    throw new ApiError("No connection. Reconnect and try again.");
  }
  const data = await response
    .json<
      T & {
        error?: string;
        existing?: string;
      }
    >()
    .catch(() => null);
  if (!data || !response.ok)
    throw new ApiError(
      data?.error || "The live archive is unavailable. Try again later.",
      data?.existing,
      response.status,
    );
  return data;
}
export async function list(
  params: URLSearchParams,
  { review, signal }: { review: boolean; signal?: AbortSignal },
): Promise<Listing> {
  try {
    return await api<Listing>(
      (review ? "review?" : "finds?") + params,
      undefined,
      signal,
    );
  } catch (error) {
    if (
      signal?.aborted ||
      review ||
      params.has("offset") ||
      ["mine", "seconded"].includes(params.get("view") || "")
    )
      throw error;
    const opening: Find[] = await fetch("/opening.json", { signal }).then(
      (res) => res.json(),
    );
    const term = params.get("q")?.trim() || "";
    const source = sourceKey(term);
    const items = opening.filter(
      (i) =>
        (!params.has("id") || params.get("id") === i.id) &&
        (!params.has("board") || params.get("board") === i.platform) &&
        (!params.has("collector") || params.get("collector") === i.collector) &&
        (params.get("view") !== "hall" || i.award) &&
        (source
          ? sourceKey(i.url) === source
          : [i.title, i.creator, i.name, i.platform, i.published, i.award]
              .join(" ")
              .toLowerCase()
              .includes(term.toLowerCase())),
    );
    if (params.get("sort") === "old")
      items.sort((a, b) => a.published!.localeCompare(b.published!));
    let launch: LaunchSummary | undefined;
    if (launchMode && params.has("board")) {
      const day = utcDay();
      const picks = items
        .filter((i) => i.featured > 0)
        .map((i) => i.id)
        .sort();
      const dailyId = picks.length ? picks[day % picks.length] : null;
      launch = { day, dailyId, total: opening.length };
      if (dailyId && params.get("sort") === "featured") {
        items.sort(
          (a, b) => Number(b.id === dailyId) - Number(a.id === dailyId),
        );
      }
    }
    return {
      items: items.map((item) => ({
        ...item,
        seconds: publicSeconds(item.seconds),
      })),
      launch,
      me: null,
      offline: true,
    };
  }
}
export const dateLabel = (date: string | null) =>
  date
    ? new Date(date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Date unknown";
