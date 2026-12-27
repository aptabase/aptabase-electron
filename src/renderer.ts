import { TrackErrorOptions, captureError } from "./lib/error";

export type { TrackErrorOptions };

declare global {
  interface Window {
    aptabase?: {
      trackEvent: (
        eventName: string,
        props?: Record<string, string | number | boolean>
      ) => Promise<void>;
    };
  }
}

export async function trackEvent(
  eventName: string,
  props?: Record<string, string | number | boolean>
) {
  if (typeof window === "undefined") {
    console.error(
      "Aptabase: to track events in the main process you must import 'trackEvent' from '@aptabase/electron/main'."
    );
    return;
  }

  try {
    await fetch("aptabase-ipc://trackEvent", {
      method: "POST",
      body: JSON.stringify({ eventName, props }),
    });
  } catch (err) {
    console.error("Aptabase: Failed to send event", err);
  }
}

/** Reports an error to the Errors page of the dashboard. It never rejects. */
export async function trackError(
  error: unknown,
  options?: TrackErrorOptions
): Promise<void> {
  if (typeof window === "undefined") {
    console.error(
      "Aptabase: to track errors in the main process you must import 'trackError' from '@aptabase/electron/main'."
    );
    return;
  }

  try {
    await fetch("aptabase-ipc://trackError", {
      method: "POST",
      body: JSON.stringify(captureError(error, options)),
    });
  } catch (err) {
    console.error("Aptabase: Failed to send error report", err);
  }
}
