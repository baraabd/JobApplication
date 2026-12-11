import { AsyncLocalStorage } from "node:async_hooks";

type RequestExecutionContext = Pick<ExecutionContext, "waitUntil">;

// Keep the real Workers context scoped to its request before the framework
// derives a narrower context. Never reuse one request's lifetime for another.
const contexts = new AsyncLocalStorage<RequestExecutionContext>();

export function runWithRequestExecutionContext<T>(context: RequestExecutionContext, run: () => T): T {
  return contexts.run(context, run);
}

// Callers handle task errors so a completed application never becomes a failed
// submission because its optional notification could not be dispatched.
export async function runRequestBackgroundTask(task: () => Promise<void>): Promise<void> {
  const pending = task();
  const context = contexts.getStore();
  if (context) {
    try {
      // Call the method on its receiver; destructuring waitUntil loses its
      // Workers binding. Registered work survives the HTTP response.
      context.waitUntil(pending);
      return;
    } catch {
      // A context that cannot register work must not leave an untracked task.
    }
  }
  // Non-Workers execution (including direct handler tests) still waits safely.
  await pending;
}
