// Client-safe notification summaries. Provider keys and email payloads stay on the server.
export type NotificationStatusResponse = {
  configured: boolean;
  recipient: string | null;
  missingConfig: string[];
  counts: { pending: number; accepted: number; failed: number; needsReview: number };
  canRetry: boolean;
};

export type NotificationRetryResponse = NotificationStatusResponse & {
  processed: number;
  accepted: number;
  failed: number;
  needsReview: number;
};
