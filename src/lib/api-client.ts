export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Typed JSON fetch helper for client workspaces.
 * Throws ApiError with the server's error message on non-2xx responses.
 */
export async function apiJson<T>(
  url: string,
  options?: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    formData?: FormData;
    fallbackError?: string;
  }
): Promise<T> {
  const init: RequestInit = {
    method: options?.method ?? (options?.body !== undefined || options?.formData ? "POST" : "GET"),
  };
  if (options?.formData) {
    init.body = options.formData;
  } else if (options?.body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(options.body);
  }

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError("Could not reach the server. Please try again.", 0);
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(
      data?.error || options?.fallbackError || "Something went wrong. Please try again.",
      res.status
    );
  }
  return data;
}
