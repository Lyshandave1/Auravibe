import { Router, Response } from "express";
import { optionalAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { createRateLimiter, sanitizeErrorDetail } from "../middleware/security.js";
import {
  createDonationCheckoutSession,
  createDonationPaymentSheet,
} from "../services/stripe.service.js";

const router = Router();

const donationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: "donation",
});

// 1. Native Mobile Half-Screen Stripe PaymentSheet ($1 One-Time Donation — Google Pay + Cards)
router.post(
  "/donation/payment-sheet",
  donationRateLimiter,
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const amountCents = Number(req.body?.amountCents) || 100;
      const result = await createDonationPaymentSheet(
        amountCents,
        req.user
          ? {
              userId: req.user.userId,
              email: req.user.email,
              name: req.user.name || undefined,
            }
          : undefined
      );
      return res.json(result);
    } catch (err: any) {
      console.error("Donation payment-sheet error:", err);
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(err, "Failed to initialize payment sheet") });
    }
  }
);

// 2. Web / Fallback Stripe Checkout Session ($1 One-Time Donation)
router.post(
  ["/donation/checkout", "/subscription/donate"],
  donationRateLimiter,
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const amountCents = Number(req.body?.amountCents) || 100;
      const session = await createDonationCheckoutSession(
        amountCents,
        req.user
          ? {
              userId: req.user.userId,
              email: req.user.email,
              name: req.user.name || undefined,
            }
          : undefined
      );
      return res.json(session);
    } catch (err: any) {
      console.error("Donation checkout session error:", err);
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(err, "Failed to start donation checkout") });
    }
  }
);

export default router;
