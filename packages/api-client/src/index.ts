import type {
  ApiResponse,
  HealthLiveResponse,
  HealthReadyResponse,
  PlantivoErrorCode,
  PublicBrandingResponse,
  SystemStatusResponse,
  VerificationJobRequest,
  VerificationJobResponse,
} from "@plantivo/contracts";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: PlantivoErrorCode | "NETWORK_ERROR";
  readonly requestId: string | undefined;

  constructor(params: {
    status: number;
    code: PlantivoErrorCode | "NETWORK_ERROR";
    message: string;
    requestId?: string | undefined;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  headers?: Record<string, string>;
}

export class PlantivoApiClient {
  private readonly baseUrl: string;
  private readonly defaultHeaders: Record<string, string>;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.defaultHeaders = options.headers ?? {};
  }

  private async request<T>(
    path: string,
    init?: RequestInit & { extraHeaders?: Record<string, string> },
  ): Promise<{ data: T; requestId: string; timestamp: string }> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          "content-type": "application/json",
          ...this.defaultHeaders,
          ...(init?.extraHeaders ?? {}),
          ...(init?.headers as Record<string, string> | undefined),
        },
        cache: "no-store",
      });
    } catch (err: unknown) {
      throw new ApiClientError({
        status: 0,
        code: "NETWORK_ERROR",
        message: err instanceof Error ? err.message : "Backend API is unreachable.",
      });
    }

    let payload: ApiResponse<T> | null = null;
    try {
      payload = (await response.json()) as ApiResponse<T>;
    } catch {
      throw new ApiClientError({
        status: response.status,
        code: "INTERNAL_ERROR",
        message: `Unexpected non-JSON response (HTTP ${response.status}).`,
      });
    }

    if (!response.ok || !payload.success) {
      const errorCode = payload && !payload.success ? payload.error.code : "INTERNAL_ERROR";
      const errorMsg =
        payload && !payload.success
          ? payload.error.message
          : `Request failed with HTTP ${response.status}.`;
      throw new ApiClientError({
        status: response.status,
        code: errorCode,
        message: errorMsg,
        requestId: payload?.meta?.requestId,
      });
    }

    return {
      data: payload.data,
      requestId: payload.meta.requestId,
      timestamp: payload.meta.timestamp,
    };
  }

  getHealthLive(extraHeaders?: Record<string, string>) {
    return this.request<HealthLiveResponse>("/health/live", { extraHeaders: extraHeaders ?? {} });
  }

  getHealthReady(extraHeaders?: Record<string, string>) {
    return this.request<HealthReadyResponse>("/health/ready", { extraHeaders: extraHeaders ?? {} });
  }

  getVersion(extraHeaders?: Record<string, string>) {
    return this.request<{ name: string; version: string; environment: string; timezone: string }>(
      "/version",
      { extraHeaders: extraHeaders ?? {} },
    );
  }

  getPublicBranding(extraHeaders?: Record<string, string>) {
    return this.request<PublicBrandingResponse>("/public/branding", {
      extraHeaders: extraHeaders ?? {},
    });
  }

  getSystemStatus(extraHeaders?: Record<string, string>) {
    return this.request<SystemStatusResponse>("/system/status", {
      extraHeaders: extraHeaders ?? {},
    });
  }

  triggerVerificationJob(body: VerificationJobRequest, extraHeaders?: Record<string, string>) {
    return this.request<VerificationJobResponse>("/system/verification-job", {
      method: "POST",
      body: JSON.stringify(body),
      extraHeaders: extraHeaders ?? {},
    });
  }
}
