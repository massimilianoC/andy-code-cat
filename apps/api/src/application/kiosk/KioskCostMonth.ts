import type { KioskCostMonthDto } from "@andy-code-cat/contracts";
import type { Kiosk } from "../../domain/entities/Kiosk";
import { kioskUsageMonth } from "../../domain/entities/Kiosk";
import type { ICostTransactionRepository } from "../../domain/repositories/ICostTransactionRepository";
import { kioskMonthStart } from "./KioskGuestCreation";

/**
 * A kiosk's month to date for its Costi section (KIOSK_MODE.md §12.4), read as the guest caps read
 * it (KioskGuestCreation.assertSpendCap): the same ledger scope, `kioskId` and `kioskGuest` since
 * the first of the UTC month. One reading, two views.
 */
export async function readKioskCostMonth(
    deps: { costs: Pick<ICostTransactionRepository, "sumCost"> },
    kiosk: Pick<Kiosk, "id" | "settings" | "guestUsage">,
    now: Date = new Date(),
): Promise<KioskCostMonthDto> {
    const since = kioskMonthStart(now);
    const month = kioskUsageMonth(now);
    const [totalEur, guestEur] = await Promise.all([
        deps.costs.sumCost({ kioskId: kiosk.id, since }),
        deps.costs.sumCost({ kioskId: kiosk.id, kioskGuest: true, since }),
    ]);
    return {
        month,
        totalEur,
        guestEur,
        ownerEur: Math.max(0, totalEur - guestEur),
        guestMonthlySpendCapEur: kiosk.settings.guestMonthlySpendCapEur,
        guestMonthlyCreations: kiosk.settings.guestMonthlyCreations,
        guestCreationsUsed: kiosk.guestUsage?.month === month ? kiosk.guestUsage.creations : 0,
    };
}
