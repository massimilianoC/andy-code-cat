"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { useAdminV2 } from "./AdminV2Context";

/**
 * Drop-in for `AdminPageHeader`. Classic interface: the same header as before, unchanged. New
 * interface: the frame already shows the section title and hint in its sticky header, so the page
 * only contributes its actions, which move to the right side of that header.
 */
export function AdminHeader(props: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
    const { beta, actionsSlot } = useAdminV2();
    if (!beta) return <AdminPageHeader {...props} />;
    if (!props.actions || !actionsSlot) return null;
    return createPortal(props.actions, actionsSlot);
}
