"use client";

import { createContext, useContext, type ReactNode } from "react";

interface AdminV2State {
    /** True when the console renders in the new interface (beta switch on). */
    beta: boolean;
    /** Where a page puts its actions: the right side of the section header of the new frame. */
    actionsSlot: HTMLElement | null;
}

const AdminV2Context = createContext<AdminV2State>({ beta: false, actionsSlot: null });

export function AdminV2Provider({ value, children }: { value: AdminV2State; children: ReactNode }) {
    return <AdminV2Context.Provider value={value}>{children}</AdminV2Context.Provider>;
}

/** The admin pages read the switch from the layout, so the frame and the pages never disagree. */
export function useAdminV2(): AdminV2State {
    return useContext(AdminV2Context);
}
