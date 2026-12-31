import { Router, Response } from "express";
import { authenticateToken, AuthenticatedRequest } from "../middleware/auth.js";
import { createRateLimiter, sanitizeErrorDetail } from "../middleware/security.js";
import {
  createCheckoutSession,
  createSubscriptionIntent,
  createCustomerPortalSession,
  getUserSubscriptionDetails,
  verifyAndActivateSession,
  syncUserSubscription,
  cancelSubscriptionImmediately,
  handleWebhookEvent,
  stripe,
} from "../services/stripe.service.js";

const router = Router();

const billingRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: "billing",
});

// 1. Get Current Subscription Status
router.get(
  "/subscription/status",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ detail: "Not authenticated" });
    }
    try {
      const details = await getUserSubscriptionDetails(req.user.userId);
      return res.json(details);
    } catch (err: any) {
      console.error("Subscription status error:", err);
      return res.status(500).json({ detail: "Failed to retrieve subscription" });
    }
  }
);

// 2. Create Checkout Session for Upgrade
router.post(
  "/subscription/intent",
  billingRateLimiter,
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ detail: "Not authenticated" });
    }
    try {
      const result = await createSubscriptionIntent(
        req.user.userId,
        req.user.email,
        req.user.name || undefined
      );
      return res.json(result);
    } catch (err: any) {
      console.error("Subscription intent error:", err);
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(err, "Failed to initialize subscription") });
    }
  }
);

router.post(
  "/subscription/checkout",
  billingRateLimiter,
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ detail: "Not authenticated" });
    }
    try {
      const { embedded } = req.body || {};
      const session = await createCheckoutSession(
        req.user.userId,
        req.user.email,
        req.user.name || undefined,
        embedded !== false
      );
      return res.json(session);
    } catch (err: any) {
      console.error("Checkout session error:", err);
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(err, "Failed to create checkout session") });
    }
  }
);

// 3. Create Customer Portal Session for Self-Service Cancellation/Billing
router.post(
  "/subscription/portal",
  billingRateLimiter,
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ detail: "Not authenticated" });
    }
    try {
      const portal = await createCustomerPortalSession(
        req.user.userId,
        req.user.email
      );
      return res.json(portal);
    } catch (err: any) {
      console.error("Portal session error:", err);
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(err, "Failed to create portal session") });
    }
  }
);

// 4. Verify/Sync Session immediately after payment redirect or manual refresh
router.post(
  "/subscription/sync",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ detail: "Not authenticated" });
    }
    try {
      const { sessionId, stripe_session_id } = req.body || {};
      const sid = stripe_session_id || sessionId;

      if (sid) {
        const result = await verifyAndActivateSession(sid, req.user.userId);
        return res.json(result);
      }

      // If no session ID provided, sync active subscription from Stripe customer account
      const syncResult = await syncUserSubscription(req.user.userId);
      return res.json(syncResult);
    } catch (err: any) {
      console.error("Sync session error:", err);
      return res.status(500).json({ detail: "Failed to verify session" });
    }
  }
);

// 5. Cancel Subscription Immediately
router.post(
  "/subscription/cancel-now",
  billingRateLimiter,
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      return res.status(401).json({ detail: "Not authenticated" });
    }
    try {
      const result = await cancelSubscriptionImmediately(req.user.userId);
      return res.json(result);
    } catch (err: any) {
      console.error("Cancel now error:", err);
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(err, "Failed to cancel subscription") });
    }
  }
);

// 6. Stripe Webhook Listener
router.post("/subscription/webhook", async (req: any, res: Response) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event: any;
  try {
    if (webhookSecret) {
      if (!sig) {
        return res.status(400).json({ detail: "Missing stripe-signature header" });
      }
      event = stripe.webhooks.constructEvent(
        req.rawBody || req.body,
        sig,
        webhookSecret
      );
    } else if (process.env.NODE_ENV !== "production") {
      // Only in local development without STRIPE_WEBHOOK_SECRET configured
      event = req.body;
    } else {
      return res.status(500).json({ detail: "Webhook secret not configured" });
    }

    if (event) {
      await handleWebhookEvent(event);
    }
    return res.json({ received: true });
  } catch (err: any) {
    console.warn("Webhook processing notice:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }
});

export default router;
