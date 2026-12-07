import { z } from "zod";
import { requireReviewer } from "./admin-assessment-server";
import { body, endpoint, json } from "./server";
import { notificationStatus, retryAssessmentNotifications } from "./assessment-notifications";

export function getAdminNotifications(): Promise<Response> {
  return endpoint(async () => {
    await requireReviewer();
    return json(await notificationStatus());
  });
}

export function retryAdminNotifications(request: Request): Promise<Response> {
  return endpoint(async () => {
    await requireReviewer();
    await body(request, z.object({}).strict());
    return json(await retryAssessmentNotifications());
  });
}
