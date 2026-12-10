/**
 * Integer money in MongoDB (ACCOUNT_AND_PAYMENTS_ARCHITECTURE.md §1 rule 2): amounts are written as
 * BSON int64 (the driver serializes a `bigint` as one), so `$sum` adds integers. Reads may meet a
 * `bigint` (with `useBigInt64`), a `number` (an int32, or an int64 promoted by default), or a `Long`.
 */

/** An integer amount as the int64 the collection stores. */
export function int64Of(value: number | bigint): bigint {
    if (typeof value === "bigint") return value;
    if (!Number.isSafeInteger(value)) throw new RangeError(`Not a safe integer amount: ${value}`);
    return BigInt(value);
}

/** Whatever the driver returned for an integer amount, as a bigint. */
export function toBigIntAmount(value: unknown): bigint {
    if (typeof value === "bigint") return value;
    if (typeof value === "number") {
        if (!Number.isSafeInteger(value)) throw new RangeError(`Not an exact integer amount: ${value}`);
        return BigInt(value);
    }
    if (value && typeof value === "object" && typeof (value as { toBigInt?: unknown }).toBigInt === "function") {
        return (value as { toBigInt(): bigint }).toBigInt();
    }
    if (value === null || value === undefined) return 0n;
    throw new TypeError(`Not an integer amount: ${String(value)}`);
}
