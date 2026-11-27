import { z } from "zod";
export declare const GetNotificationsRequestSchema: z.ZodObject<{
    limit: z.ZodOptional<z.ZodNumber>;
}, "strict", z.ZodTypeAny, {
    limit?: number | undefined;
}, {
    limit?: number | undefined;
}>;
export type GetNotificationsRequest = z.infer<typeof GetNotificationsRequestSchema>;
export declare const MarkNotificationReadRequestSchema: z.ZodObject<{
    notificationId: z.ZodString;
}, "strict", z.ZodTypeAny, {
    notificationId: string;
}, {
    notificationId: string;
}>;
export type MarkNotificationReadRequest = z.infer<typeof MarkNotificationReadRequestSchema>;
export declare const GetNotificationsResponseSchema: z.ZodObject<{
    notifications: z.ZodArray<z.ZodObject<{
        title: z.ZodString;
        body: z.ZodString;
        type: z.ZodEnum<["info", "success", "warning", "error"]>;
        linkTo: z.ZodNullable<z.ZodOptional<z.ZodString>>;
        read: z.ZodDefault<z.ZodBoolean>;
        createdAt: z.ZodEffects<z.ZodDate, Date, unknown>;
        readAt: z.ZodOptional<z.ZodEffects<z.ZodDate, Date, unknown>>;
    } & {
        id: z.ZodString;
    }, "strict", z.ZodTypeAny, {
        type: "success" | "info" | "warning" | "error";
        id: string;
        title: string;
        createdAt: Date;
        body: string;
        read: boolean;
        linkTo?: string | null | undefined;
        readAt?: Date | undefined;
    }, {
        type: "success" | "info" | "warning" | "error";
        id: string;
        title: string;
        body: string;
        createdAt?: unknown;
        linkTo?: string | null | undefined;
        read?: boolean | undefined;
        readAt?: unknown;
    }>, "many">;
}, "strip", z.ZodTypeAny, {
    notifications: {
        type: "success" | "info" | "warning" | "error";
        id: string;
        title: string;
        createdAt: Date;
        body: string;
        read: boolean;
        linkTo?: string | null | undefined;
        readAt?: Date | undefined;
    }[];
}, {
    notifications: {
        type: "success" | "info" | "warning" | "error";
        id: string;
        title: string;
        body: string;
        createdAt?: unknown;
        linkTo?: string | null | undefined;
        read?: boolean | undefined;
        readAt?: unknown;
    }[];
}>;
export type GetNotificationsResponse = z.infer<typeof GetNotificationsResponseSchema>;
export declare const MarkNotificationReadResponseSchema: z.ZodObject<{
    success: z.ZodBoolean;
}, "strip", z.ZodTypeAny, {
    success: boolean;
}, {
    success: boolean;
}>;
export type MarkNotificationReadResponse = z.infer<typeof MarkNotificationReadResponseSchema>;
export declare const CreateNotificationResponseSchema: z.ZodObject<{
    success: z.ZodBoolean;
    notificationId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    success: boolean;
    notificationId: string;
}, {
    success: boolean;
    notificationId: string;
}>;
export type CreateNotificationResponse = z.infer<typeof CreateNotificationResponseSchema>;
export declare const NotifyStreakBrokenResponseSchema: z.ZodObject<{
    success: z.ZodBoolean;
}, "strip", z.ZodTypeAny, {
    success: boolean;
}, {
    success: boolean;
}>;
export type NotifyStreakBrokenResponse = z.infer<typeof NotifyStreakBrokenResponseSchema>;
export declare const NotifySeasonEndResponseSchema: z.ZodObject<{
    success: z.ZodBoolean;
}, "strip", z.ZodTypeAny, {
    success: boolean;
}, {
    success: boolean;
}>;
export type NotifySeasonEndResponse = z.infer<typeof NotifySeasonEndResponseSchema>;
