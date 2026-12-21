import rateLimit from "express-rate-limit";
import { Router, type Express, type Request, type Response } from "express";
import { joinFamilyInput } from "@repo/contracts";
import { FAMILY_JOIN_MISMATCH, portalAccessService, portalCredentialState } from "@repo/services";
import { env } from "./env";
import { answerPublicError } from "./public-error";

/**
 * PUBLIC family sign-in routes (ADR-097, global phone identity per ADR-037).
 * They run without a session, so they cannot live in packages/trpc, whose
 * routers must stay gated (see scripts/check-builders.ts).
 *
 * - `POST /api/portal/account-status` { phone } → { state: "password" | "code" }.
 *   Unknown numbers answer "code", so it reveals only "has joined".
 * - `POST /api/portal/join` { phone, code, password } sets the password (the
 *   first join or a forgotten one) with the code the school sent. Every miss
 *   is the same 400 and sentence.
 *
 * Abuse control: per-IP hourly caps on top of the global limiter, plus the
 * 5-wrong-tries limit on each code. Only FAILED joins count toward the IP cap,
 * as for staff: many parents join on one school Wi-Fi on a parents' day.
 */
const joinLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

/** Every sign-in makes one status read first, so its bucket is wide. */
const statusLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." },
});

export const portalJoinRouter: Router = Router();

async function handleJoin(req: Request, res: Response) {
  const parsed = joinFamilyInput.safeParse(req.body);
  if (!parsed.success) {
    // A missing field reads like a wrong one; only the password rule is named.
    const passwordIssue = parsed.error.issues.find((issue) => issue.path[0] === "password");
    res.status(400).json({ error: passwordIssue ? passwordIssue.message : FAMILY_JOIN_MISMATCH });
    return;
  }
  try {
    const result = await portalAccessService.join(parsed.data);
    res.json({ ok: true, firstJoin: result.firstJoin, students: result.students });
  } catch (error) {
    // The uniform miss and setUserPassword's length refusal name no record;
    // anything else is logged, not echoed.
    answerPublicError(res, "portal/join", error, [FAMILY_JOIN_MISMATCH]);
  }
}

export function mountPortalJoin(app: Express) {
  if (env.DISABLE_RATE_LIMIT !== "true") {
    portalJoinRouter.use("/portal/join", joinLimiter);
    portalJoinRouter.use("/portal/account-status", statusLimiter);
  }
  portalJoinRouter.post("/portal/join", handleJoin);
  portalJoinRouter.post("/portal/account-status", async (req: Request, res: Response) => {
    try {
      const phone = typeof req.body?.phone === "string" ? req.body.phone : "";
      res.json({ state: await portalCredentialState(phone) });
    } catch (error) {
      answerPublicError(res, "portal/account-status", error, []);
    }
  });
  app.use("/api", portalJoinRouter);
}
