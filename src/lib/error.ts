export type TrackErrorOptions = {
  // Marks the error as one the app can't recover from.
  fatal?: boolean;
};

// The parts of an error that are read when it's tracked. It only holds plain
// values, so it can be queued or sent from the renderer to the main process.
export type CapturedError = {
  errorType: string;
  errorMessage: string;
  stackTrace?: string;
  timestamp: string;
  fatal: boolean;
};

// The server rejects reports with fields longer than these
const MAX_ERROR_MESSAGE = 5000;
const MAX_ERROR_TYPE = 100;
const MAX_STACK_TRACE = 10000;

// Never throws, no matter what was thrown by the app
export function captureError(
  error: unknown,
  options?: TrackErrorOptions
): CapturedError {
  const { name, message, stack } = readError(error);
  const fatal = options?.fatal === true;

  return {
    errorType: truncate(name, MAX_ERROR_TYPE),
    errorMessage: truncate(
      `${fatal ? "Fatal " : ""}${name}: ${message}`,
      MAX_ERROR_MESSAGE
    ),
    stackTrace: stack ? truncate(stack, MAX_STACK_TRACE) : undefined,
    timestamp: new Date().toISOString(),
    fatal,
  };
}

function readError(error: unknown): {
  name: string;
  message: string;
  stack?: string;
} {
  try {
    // Not `instanceof Error`, which is false for errors from other realms
    if (typeof error === "object" && error !== null && "message" in error) {
      const { name, message, stack } = error as Error;
      return {
        name: name ? String(name) : "Error",
        message: String(message),
        stack: typeof stack === "string" ? stack : undefined,
      };
    }

    return { name: "Error", message: String(error) };
  } catch {
    return { name: "Error", message: "[unserializable error]" };
  }
}

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;

  // Don't cut a surrogate pair in half, the server can't parse unpaired ones
  const lastChar = value.charCodeAt(maxLength - 1);
  const isHighSurrogate = lastChar >= 0xd800 && lastChar <= 0xdbff;
  return value.slice(0, isHighSurrogate ? maxLength - 1 : maxLength);
}
