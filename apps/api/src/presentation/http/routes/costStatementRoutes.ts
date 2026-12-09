/**
 * Monthly cost statements (MONTHLY_BILLING_SPEC.md B1).
 *
 * Route map:
 *   GET /v1/users/me/cost-statements                              → the account's months (total, bozza/chiuso)
 *   GET /v1/users/me/cost-statements/:period                      → one month, JSON
 *   GET /v1/users/me/cost-statements/:period/export.csv|.xlsx     → the same month as a file
 *   GET /v1/admin/cost-statements?period=YYYY-MM                  → every account's month (superadmin)
 *   GET /v1/admin/cost-statements/:userId/:period[/export.csv|.xlsx]
 *
 * The account routes always read the JWT subject's own statements; only the superadmin routes take
 * an account id. JSON answers are canonical (keys sorted), so the same statement is the same bytes.
 */
import { Router, type Response } from "express";
import rateLimit from "express-rate-limit";
import { canonicalJson } from "@andy-code-cat/contracts";
import { composeCostStatements } from "../../../composition/composeCostStatements";
import { CostStatementError, type CostStatements } from "../../../application/cost/statements/CostStatements";
import { periodOf } from "../../../application/cost/statements/costStatementPeriod";
import { authMiddleware } from "../middlewares/authMiddleware";
import { requireSuperAdmin } from "../middlewares/requireSuperAdmin";
import type { RequestWithContext } from "../types";

const ACCOUNT_ID = /^[0-9a-f]{24}$/;

function sendCanonical(res: Response, body: unknown): void {
    res.setHeader("Cache-Control", "no-store");
    res.type("application/json").send(canonicalJson(body));
}

async function sendFile(res: Response, statements: CostStatements, accountId: string, period: string, format: "csv" | "xlsx"): Promise<void> {
    const file = await statements.exportFile(accountId, period, format);
    res.setHeader("Content-Type", file.contentType);
    // The filename is built server-side from [A-Za-z0-9.-] only, so it needs no escaping.
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.status(200).send(file.body);
}

function accountParam(value: unknown): string {
    if (typeof value !== "string" || !ACCOUNT_ID.test(value)) throw new CostStatementError("INVALID_ACCOUNT_ID", 400, "Invalid account id");
    return value;
}

export function createCostStatementRoutes(statements: CostStatements = composeCostStatements()): Router {
    const router = Router();
    // Same limits as the usage view (reads) and the project data export (files).
    const readLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
    const exportLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

    // ── The signed-in account ────────────────────────────────────────────────────────────────────
    router.get("/users/me/cost-statements", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            sendCanonical(res, { statements: await statements.listForAccount(req.auth!.userId) });
        } catch (error) {
            next(error);
        }
    });

    router.get("/users/me/cost-statements/:period", readLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
        try {
            sendCanonical(res, await statements.statement(req.auth!.userId, req.params.period));
        } catch (error) {
            next(error);
        }
    });

    for (const format of ["csv", "xlsx"] as const) {
        router.get(`/users/me/cost-statements/:period/export.${format}`, exportLimiter, authMiddleware, async (req: RequestWithContext, res, next) => {
            try {
                await sendFile(res, statements, req.auth!.userId, String(req.params.period), format);
            } catch (error) {
                next(error);
            }
        });
    }

    // ── Superadmin: every account ────────────────────────────────────────────────────────────────
    router.get("/admin/cost-statements", readLimiter, authMiddleware, requireSuperAdmin, async (req: RequestWithContext, res, next) => {
        try {
            const period = typeof req.query.period === "string" && req.query.period ? req.query.period : periodOf(new Date());
            sendCanonical(res, await statements.listForPeriod(period));
        } catch (error) {
            next(error);
        }
    });

    router.get("/admin/cost-statements/:userId/:period", readLimiter, authMiddleware, requireSuperAdmin, async (req: RequestWithContext, res, next) => {
        try {
            sendCanonical(res, await statements.statement(accountParam(req.params.userId), req.params.period));
        } catch (error) {
            next(error);
        }
    });

    for (const format of ["csv", "xlsx"] as const) {
        router.get(`/admin/cost-statements/:userId/:period/export.${format}`, exportLimiter, authMiddleware, requireSuperAdmin, async (req: RequestWithContext, res, next) => {
            try {
                await sendFile(res, statements, accountParam(req.params.userId), String(req.params.period), format);
            } catch (error) {
                next(error);
            }
        });
    }

    return router;
}
