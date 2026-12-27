import { app, ipcMain, net, protocol } from "electron";
import { EnvironmentInfo, getEnvironmentInfo } from "./lib/env";
import {
  CapturedError,
  TrackErrorOptions,
  captureError,
  truncate,
} from "./lib/error";
import { ErrorDispatcher, MAX_ERROR_QUEUE_SIZE } from "./lib/error-dispatcher";
import { newSessionId } from "./lib/session";

export type { TrackErrorOptions };

export type AptabaseOptions = {
  host?: string;
};

// Session expires after 1 hour of inactivity
const SESSION_TIMEOUT = 1 * 60 * 60;

// Error reports are sent one at a time, so a stuck request can't hold the others
const ERROR_REQUEST_TIMEOUT = 10 * 1000;

let _sessionId = newSessionId();
let _lastTouched = new Date();
let _appKey = "";
let _apiUrl = "";
let _env: EnvironmentInfo | undefined;
let _errorDispatcher: ErrorDispatcher | undefined;

const _hosts: { [region: string]: string } = {
  US: "https://us.aptabase.com",
  EU: "https://eu.aptabase.com",
  DEV: "http://localhost:3000",
  SH: "",
};

export async function initialize(
  appKey: string,
  options?: AptabaseOptions
): Promise<void> {
  if (app.isReady()) {
    console.warn(
      "Aptabase: `initialize` must be invoked before the app is ready. Tracking will be disabled."
    );
    return;
  }

  const parts = appKey.split("-");
  if (parts.length !== 3 || _hosts[parts[1]] === undefined) {
    console.warn(
      `Aptabase: App Key "${appKey}" is invalid. Tracking will be disabled.`
    );
    return;
  }

  registerAptabaseProtocol();
  await app.whenReady();

  registerEventHandler();

  const baseUrl = getBaseUrl(parts[1], options);
  _apiUrl = `${baseUrl}/api/v0/event`;
  _env = await getEnvironmentInfo(app);
  _appKey = appKey;

  if (baseUrl) {
    const errorUrl = `${baseUrl}/api/v0/error`;
    _errorDispatcher = new ErrorDispatcher((report) =>
      postError(errorUrl, report)
    );
  }

  // some events might be emitted before the initialization is complete
  // so we drain the buffer here
  drainBuffer();
}

const buffer: {
  eventName: string;
  props?: Record<string, string | number | boolean>;
}[] = [];
const errorBuffer: CapturedError[] = [];

export function trackEvent(
  eventName: string,
  props?: Record<string, string | number | boolean>
): Promise<void> {
  if (!_appKey || !_env) {
    buffer.push({ eventName, props });
    return Promise.resolve();
  }

  const body = {
    timestamp: new Date().toISOString(),
    sessionId: evalSessionId(),
    eventName: eventName,
    systemProps: {
      isDebug: _env.isDebug,
      locale: _env.locale,
      osName: _env.osName,
      osVersion: _env.osVersion,
      engineName: _env.engineName,
      engineVersion: _env.engineVersion,
      appVersion: _env.appVersion,
      sdkVersion: _env.sdkVersion,
    },
    props: props,
  };

  return new Promise((resolve) => {
    const onReject = (err: Error) => {
      console.error(`Aptabase: Failed to send event`, err);
      resolve();
    };

    const req = net.request({
      method: "POST",
      url: _apiUrl,
      credentials: "omit",
    });

    req.setHeader("Content-Type", "application/json");
    req.setHeader("App-Key", _appKey);

    req.on("error", onReject);
    req.on("abort", onReject);
    req.on("response", (res) => {
      // A response that fails halfway emits its own error, which is thrown
      // as an uncaught exception of the app when nothing listens to it
      res.on("error", onReject);

      if (res.statusCode >= 300) {
        console.warn(
          `Aptabase: Failed to send event "${eventName}": ${res.statusCode} ${res.statusMessage}`
        );
      }
      resolve();
    });

    req.write(JSON.stringify(body));
    req.end();
  });
}

/**
 * Reports an error to the Errors page of the dashboard. It never rejects, and
 * resolves once delivery was attempted.
 */
export function trackError(
  error: unknown,
  options?: TrackErrorOptions
): Promise<void> {
  return trackCapturedError(captureError(error, options));
}

function trackCapturedError(error: CapturedError): Promise<void> {
  if (!_env) {
    if (errorBuffer.length < MAX_ERROR_QUEUE_SIZE) errorBuffer.push(error);
    return Promise.resolve();
  }

  if (!_errorDispatcher) return Promise.resolve();

  return _errorDispatcher.add({
    errorType: error.errorType,
    errorMessage: error.errorMessage,
    stackTrace: error.stackTrace,
    timestamp: error.timestamp,
    sessionId: evalSessionId(),
    platform: "Electron",
    osName: truncate(`${_env.osName}`, 30),
    osVersion: truncate(`${_env.osVersion}`, 100),
    appVersion: truncate(_env.appVersion, 50),
    sdkVersion: _env.sdkVersion,
    severity: error.fatal ? "fatal" : "error",
    kind: error.fatal ? "crash" : "handled",
    isDebug: _env.isDebug,
  });
}

function postError(url: string, report: object): Promise<number | undefined> {
  return new Promise((resolve) => {
    const req = net.request({ method: "POST", url, credentials: "omit" });
    const timeout = setTimeout(() => req.abort(), ERROR_REQUEST_TIMEOUT);

    const settle = (statusCode?: number) => {
      clearTimeout(timeout);
      resolve(statusCode);
    };

    req.setHeader("Content-Type", "application/json");
    req.setHeader("App-Key", _appKey);

    req.on("error", () => settle());
    req.on("abort", () => settle());
    req.on("response", (res) => {
      res.on("error", () => undefined);
      settle(res.statusCode);
    });

    req.write(JSON.stringify(report));
    req.end();
  });
}

function evalSessionId(): string {
  const now = new Date();
  const diffInMs = now.getTime() - _lastTouched.getTime();
  const diffInSec = Math.floor(diffInMs / 1000);
  if (diffInSec > SESSION_TIMEOUT) {
    _sessionId = newSessionId();
  }
  _lastTouched = now;

  return _sessionId;
}

function drainBuffer() {
  errorBuffer.splice(0).forEach(trackCapturedError);

  while (buffer.length > 0) {
    const data = buffer.shift();
    if (data) {
      trackEvent(data.eventName, data.props);
    }
  }
}

function registerAptabaseProtocol() {
  if (!protocol.registerSchemesAsPrivileged) return;

  protocol.registerSchemesAsPrivileged([
    {
      scheme: "aptabase-ipc",
      privileges: {
        bypassCSP: true,
        corsEnabled: true,
        supportFetchAPI: true,
        secure: true,
      },
    },
  ]);
}

function registerEventHandler() {
  ipcMain.on(
    "aptabase:trackEvent",
    (
      _event,
      eventName: string,
      props?: Record<string, string | number | boolean>
    ) => {
      trackEvent(eventName, props).catch((err) => {
        console.error("Aptabase: Failed to send event", err);
      });
    }
  );

  if (!protocol.registerStringProtocol) return;
  protocol.registerStringProtocol("aptabase-ipc", (request, callback) => {
    try {
      const data = request.uploadData?.[0]?.bytes;
      const body = JSON.parse(data?.toString() ?? "{}");
      if (request.url.toLowerCase().startsWith("aptabase-ipc://trackerror")) {
        trackCapturedError(body);
      } else {
        trackEvent(body.eventName, body.props);
      }
    } catch (err) {
      console.error("Aptabase: Failed to send event", err);
    }

    callback("");
  });
}

function getBaseUrl(
  region: string,
  options?: AptabaseOptions
): string | undefined {
  if (region === "SH") {
    if (!options?.host) {
      console.warn(
        `Aptabase: Host parameter must be defined when using Self-Hosted App Key. Tracking will be disabled.`
      );
      return;
    }
    return options.host;
  }

  return _hosts[region];
}
