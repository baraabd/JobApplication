import { getAdminNotifications, retryAdminNotifications } from "@/lib/admin-notification-server";
export const dynamic = "force-dynamic";
export const GET = getAdminNotifications;
export const POST = retryAdminNotifications;
