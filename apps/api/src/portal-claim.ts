import rateLimit from "express-rate-limit";
import { Router, type Express, type Request, type Response } from "express";
import { claimPortalAccessInput } from "@repo/contracts";
import { CLAIM_MISMATCH, portalAccessService, portalCredentialState } from "@repo/services";
import { env } from "./env";
import { answerPublicError } from "./public-error";

/**
 * PUBLIC claim endpoint (ADR-037) — the only credential-shaped route that
 * runs without a session, so it cannot live in packages/trpc (whose
 * routers/ must stay gated; see scripts/check-builders.ts).
 *
 * One shape for first claim and forgot-reset: no credential yet → sets the
 * first password and activates the trio-matching pending links; credential
 * exists → the same trio re-sets it (sessions revoked). Every mismatch —
 * unknown phone, no link, wrong admission number, wrong DOB — gets the same
 * 400 and the same sentence, so no response tells which half missed.
 *
 * Abuse control is rate-limit only (owner call): per-IP hourly cap here on
 * top of the global limiter, plus the service never enumerates.
 */
const claimLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

/**
 * Reads are cheaper and every login attempt makes exactly one, so the
 * status check gets its own roomier bucket. Same fail-closed contract as
 * the claim: unknown digits read as `setup`, never as an error.
 */
const statusLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

export const portalClaimRouter: Router = Router();

async function handleClaim(req: Request, res: Response) {
  const parsed = claimPortalAccessInput.safeParse(req.body);
  if (!parsed.success) {
    // Validation shape failures get the uniform refusal too — a missing
    // field must not read differently from a wrong one.
    res.status(400).json({
      error:
        "Those details do not match our records. Check the phone number, admission number, and date of birth.",
    });
    return;
  }
  try {
    const result = await portalAccessService.claim(parsed.data);
    res.json({ ok: true, students: result.activatedStudentIds.length });
  } catch (error) {
    // The uniform mismatch and setUserPassword's length refusal are safe to
    // surface (they name no record); anything else is logged, not echoed.
    answerPublicError(res, "portal/claim", error, [CLAIM_MISMATCH]);
  }
}

export function mountPortalClaim(app: Express) {
  if (env.DISABLE_RATE_LIMIT !== "true") {
    portalClaimRouter.use("/portal/claim", claimLimiter);
    portalClaimRouter.use("/portal/account-status", statusLimiter);
  }
  portalClaimRouter.post("/portal/claim", handleClaim);
  portalClaimRouter.post("/portal/account-status", async (req: Request, res: Response) => {
    try {
      const phone = typeof req.body?.phone === "string" ? req.body.phone : "";
      res.json({ state: await portalCredentialState(phone) });
    } catch (error) {
      answerPublicError(res, "portal/account-status", error, []);
    }
  });
  app.use("/api", portalClaimRouter);
}
