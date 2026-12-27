import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ErrorDispatcher,
  MAX_ERROR_QUEUE_SIZE,
  RETRY_DELAY,
} from "./error-dispatcher";

describe("ErrorDispatcher", () => {
  let statuses: (number | undefined)[];
  let sent: object[];
  let dispatcher: ErrorDispatcher;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    statuses = [];
    sent = [];
    dispatcher = new ErrorDispatcher(async (report) => {
      sent.push(report);
      return statuses.length > 0 ? statuses.shift() : 202;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([undefined, 408, 429, 500, 503])(
    "should retry in order after %s",
    async (status) => {
      statuses = [status];
      await dispatcher.add({ id: 1 });
      expect(sent).toEqual([{ id: 1 }]);

      await vi.advanceTimersByTimeAsync(RETRY_DELAY);
      await dispatcher.add({ id: 2 });
      await vi.advanceTimersByTimeAsync(RETRY_DELAY * 2);
      expect(sent).toEqual([{ id: 1 }, { id: 1 }, { id: 2 }]);
    }
  );

  it.each([400, 401, 403])("should not retry after %s", async (status) => {
    statuses = [status];
    await dispatcher.add({ id: 1 });
    await vi.advanceTimersByTimeAsync(RETRY_DELAY * 2);
    expect(sent).toEqual([{ id: 1 }]);
  });

  it("should send each report once and cap the queue", async () => {
    const pending = [];
    for (let id = 0; id < 30; id++) pending.push(dispatcher.add({ id }));
    await Promise.all(pending);

    expect(sent).toEqual(
      Array.from({ length: MAX_ERROR_QUEUE_SIZE }, (_, id) => ({ id }))
    );
  });
});
