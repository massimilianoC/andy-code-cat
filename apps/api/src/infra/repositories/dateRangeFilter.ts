/** A Mongo condition on one date field for an inclusive range; undefined when both sides are open. */
export function dateRangeCondition(range: { from?: Date; to?: Date }): { $gte?: Date; $lte?: Date } | undefined {
    if (!range.from && !range.to) return undefined;
    return { ...(range.from ? { $gte: range.from } : {}), ...(range.to ? { $lte: range.to } : {}) };
}
