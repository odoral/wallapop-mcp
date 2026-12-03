/** Errores tipados del cliente de Wallapop. */

export class WallapopError extends Error {
  constructor(message, code = "WALLAPOP_ERROR", options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = "WallapopError";
    this.code = code;
  }
}

export class ApiError extends WallapopError {
  constructor(message, { status = 0, url, body, code = "API_ERROR", cause } = {}) {
    super(message, code, { cause });
    this.name = "ApiError";
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

export class AuthError extends WallapopError {
  constructor(message, code = "AUTH_REQUIRED", options = {}) {
    super(message, code, options);
    this.name = "AuthError";
  }
}

export class BlockedError extends ApiError {
  constructor(message, details = {}) {
    super(message, { ...details, code: details.code ?? "BLOCKED" });
    this.name = "BlockedError";
  }
}

export class NotFoundError extends ApiError {
  constructor(message, details = {}) {
    super(message, { ...details, status: details.status ?? 404, code: "NOT_FOUND" });
    this.name = "NotFoundError";
  }
}

/** Convierte cualquier error en un mensaje útil y sin datos sensibles. */
export function describeError(error) {
  if (error instanceof AuthError) {
    return [
      error.message,
      "",
      "Configura la autenticación con WALLAPOP_SESSION_COOKIE (cookie __Secure-next-auth.session-token),",
      "WALLAPOP_ACCESS_TOKEN o WALLAPOP_COOKIES_FILE. Consulta el README para obtener la cookie.",
    ].join("\n");
  }

  if (error instanceof BlockedError) {
    return [
      error.message,
      "",
      "Wallapop puede estar aplicando limitación de peticiones o protección anti-bot.",
      "Espera unos minutos, reduce el volumen de peticiones y evita automatizaciones agresivas.",
    ].join("\n");
  }

  if (error instanceof ApiError) {
    const status = error.status
      ? `HTTP ${error.status}`
      : error.code === "NETWORK_ERROR"
        ? "error de red"
        : "error de validación";
    const body = error.body ? `\n${truncate(String(error.body), 400)}` : "";
    return `Error de la API de Wallapop (${status}): ${error.message}${body}`;
  }

  if (error instanceof WallapopError) {
    return `${error.message} (${error.code})`;
  }

  return error instanceof Error ? error.message : String(error);
}

function truncate(value, max) {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
