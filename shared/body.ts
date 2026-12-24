// Count the bytes delivered by fetch, including when a length is missing,
// understated, or describes compressed data. Do not buffer whole HTML pages.
export const metadataJsonLimit = 256 * 1024;
export const metadataHtmlLimit = 2 * 1024 * 1024;
export const formLimit = 8192;

export class BodyTooLarge extends Error {
  constructor() {
    super("Body exceeds the size limit.");
  }
}

export async function readBounded<T>(
  input: Request | Response,
  limit: number,
  parse: (response: Response) => Promise<T>,
): Promise<T> {
  const { body, headers } = input;
  if (Number(headers.get("Content-Length")) > limit) {
    void body?.cancel().catch(() => {});
    throw new BodyTooLarge();
  }
  if (!body) return parse(new Response(null));
  const reader = body.getReader();
  let remaining = limit;
  let overflow: BodyTooLarge | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (value.byteLength > remaining) {
        overflow = new BodyTooLarge();
        controller.error(overflow);
        void reader.cancel().catch(() => {});
        return;
      }
      remaining -= value.byteLength;
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  // Don't carry the upstream encoding or length onto the decoded stream.
  const type = headers.get("Content-Type");
  const response = new Response(
    stream,
    type ? { headers: { "Content-Type": type } } : {},
  );
  // Workers can turn a stream error into a generic Error at a native
  // parser boundary. Preserve the limit decision and discard partial output.
  const parsed = await parse(response).catch((error) => {
    throw overflow ?? error;
  });
  if (overflow) throw overflow;
  return parsed;
}

export function readJson<T>(
  input: Request | Response,
  limit = metadataJsonLimit,
) {
  return readBounded(input, limit, (response) => response.json<T>());
}
