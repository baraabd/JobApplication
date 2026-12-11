export class ClientRequestError extends Error {
  constructor(message: string, public code = "", public status = 0) {
    super(message);
    this.name = "ClientRequestError";
  }
}

const REQUEST_TIMEOUT_MS = 20_000;

// Bound both the connection and response body. A timeout does not establish
// whether a mutation committed: callers retain local edits and retry explicitly.
export async function requestJson<T>(path: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const externalSignal = init.signal;
  if (externalSignal?.aborted) throw externalSignal.reason ?? new DOMException("Aborted", "AbortError");

  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => {
      const reason = externalSignal?.reason ?? new DOMException("Aborted", "AbortError");
      reject(reason);
      controller.abort(reason);
    };
    externalSignal?.addEventListener("abort", cancel, { once: true });
    timeout = setTimeout(() => {
      const error = new ClientRequestError("انتهت مهلة الاتصال بالخادم. أعد المحاولة؛ قد تكون العملية السابقة وصلت إلى الخادم.", "REQUEST_TIMEOUT");
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });

  try {
    const request = (async () => {
      let response: Response;
      try {
        response = await fetch(path, { ...init, signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted) throw error;
        throw new ClientRequestError("تعذر الاتصال بالخادم. تحقق من اتصالك وأعد المحاولة.", "NETWORK_ERROR");
      }
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const data = payload && typeof payload === "object" ? payload as { error?: unknown; code?: unknown } : null;
        const error = data?.error;
        const message = typeof error === "string" ? error
          : error && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message
          : "تعذر إتمام العملية الآن. أعد المحاولة.";
        const code = response.status === 401 ? "AUTH_REQUIRED" : typeof data?.code === "string" ? data.code : "REQUEST_FAILED";
        throw new ClientRequestError(message, code, response.status);
      }
      if (!payload || typeof payload !== "object") throw new ClientRequestError("تعذر قراءة استجابة الخادم. أعد المحاولة.", "INVALID_RESPONSE", response.status);
      return payload as T;
    })();
    return await Promise.race([request, cancelled]);
  } finally {
    clearTimeout(timeout);
    if (cancel) externalSignal?.removeEventListener("abort", cancel);
  }
}
