import Stripe from "stripe";
import { db } from "../db/index.js";
import { users, subscriptions } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";

const secretKey =
  process.env.STRIPE_SECRET_KEY ||
  "rk_test_51URqluATvXCOF872h1Vwnmjne6hMZ0oodFsGcisqAQmB9Kzkdg8SIGk4L4WzXpH6OD9y1Jb4fWXLeN0rWm2ByXVj00HSQaQLoj";

export const stripe = new Stripe(secretKey, {
  apiVersion: "2025-01-27.acacia" as any,
});

export const STRIPE_PUBLISHABLE_KEY =
  process.env.STRIPE_PUBLISHABLE_KEY ||
  "pk_test_51URqluATvXCOF872rlMfafzSU7nrg11lSXGaQlVHSpboTbC48UUe7SFv84a44xdlQBwlhVRoSRbGh0cxu42HliyV002r7kJtZ2";

export const STRIPE_PRICE_ID =
  process.env.STRIPE_PRICE_ID || "price_1UTelwATvXCOF872dhhjOEj9";

export const CLIENT_URL =
  process.env.CLIENT_URL || "http://localhost:3000";

/**
 * Get or create a Stripe Customer for the given user
 */
export async function getOrCreateStripeCustomer(
  userId: string,
  email: string,
  name?: string
): Promise<string> {
  const user = await db.query.users.findFirst({
    where: eq(users.userId, userId),
  });

  if (user?.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  const existingCustomers = await stripe.customers.list({
    email,
    limit: 1,
  });

  let customerId: string;
  if (existingCustomers.data.length > 0) {
    customerId = existingCustomers.data[0].id;
  } else {
    const customer = await stripe.customers.create({
      email,
      name: name || user?.name || "Auravibe Listener",
      metadata: {
        userId,
      },
    });
    customerId = customer.id;
  }

  await db
    .update(users)
    .set({ stripeCustomerId: customerId, updatedAt: new Date() })
    .where(eq(users.userId, userId));

  return customerId;
}

/**
 * Create a Stripe Checkout Session for Subscription (Embedded in-app by default)
 */
export async function createCheckoutSession(
  userId: string,
  email: string,
  name?: string,
  embedded = true
) {
  const customerId = await getOrCreateStripeCustomer(userId, email, name);

  if (embedded) {
    const session = await stripe.checkout.sessions.create({
      ui_mode: "embedded",
      customer: customerId,
      line_items: [
        {
          price: STRIPE_PRICE_ID,
          quantity: 1,
        },
      ],
      mode: "subscription",
      return_url: `${CLIENT_URL}/settings?payment=success&stripe_session_id={CHECKOUT_SESSION_ID}`,
      metadata: {
        userId,
      },
      subscription_data: {
        metadata: {
          userId,
        },
      },
      allow_promotion_codes: true,
    });

    return {
      clientSecret: session.client_secret,
      sessionId: session.id,
      url: session.url,
    };
  }

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    line_items: [
      {
        price: STRIPE_PRICE_ID,
        quantity: 1,
      },
    ],
    mode: "subscription",
    success_url: `${CLIENT_URL}/settings?payment=success&stripe_session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${CLIENT_URL}/settings?payment=cancelled`,
    metadata: {
      userId,
    },
    subscription_data: {
      metadata: {
        userId,
      },
    },
    allow_promotion_codes: true,
  });

  return {
    url: session.url,
    sessionId: session.id,
  };
}

/**
 * Create a one-time Stripe Checkout Session for a $1+ Support Donation (no recurring charges)
 */
export async function createDonationCheckoutSession(
  amountCents = 100,
  user?: { userId: string; email: string; name?: string }
) {
  const safeAmount = Math.max(100, Math.min(50000, Math.round(Number(amountCents) || 100)));
  let customerId: string | undefined;
  if (user?.userId && user?.email) {
    customerId = await getOrCreateStripeCustomer(user.userId, user.email, user.name);
  }

  const session = await stripe.checkout.sessions.create({
    ...(customerId ? { customer: customerId } : {}),
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: safeAmount,
          product_data: {
            name: "Support Auravibe",
            description: "One-time donation to help keep Auravibe free, fast, and ad-free.",
          },
        },
        quantity: 1,
      },
    ],
    mode: "payment",
    submit_type: "donate",
    success_url: `${CLIENT_URL}/settings?tab=support&donation=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${CLIENT_URL}/settings?tab=support&donation=cancelled`,
    metadata: {
      type: "donation",
      userId: user?.userId || "guest",
      amountCents: String(safeAmount),
    },
  });

  return {
    url: session.url,
    sessionId: session.id,
  };
}

/**
 * Create a Stripe PaymentIntent + EphemeralKey for the native mobile half-screen PaymentSheet
 * (supports Google Pay, Visa, Mastercard, Maya — one-time $1 donation, no recurring charges)
 */
export async function createDonationPaymentSheet(
  amountCents = 100,
  user?: { userId: string; email: string; name?: string }
) {
  const safeAmount = Math.max(100, Math.min(50000, Math.round(Number(amountCents) || 100)));
  let customerId: string | undefined;
  let ephemeralKeySecret: string | undefined;

  if (user?.userId && user?.email) {
    customerId = await getOrCreateStripeCustomer(user.userId, user.email, user.name);
    const ephemeralKey = await stripe.ephemeralKeys.create(
      { customer: customerId },
      { apiVersion: "2025-01-27.acacia" as any }
    );
    ephemeralKeySecret = ephemeralKey.secret;
  }

  const paymentIntent = await stripe.paymentIntents.create({
    amount: safeAmount,
    currency: "usd",
    ...(customerId ? { customer: customerId } : {}),
    automatic_payment_methods: { enabled: true },
    description: "Support Auravibe — $1 One-Time Donation",
    metadata: {
      type: "donation",
      userId: user?.userId || "guest",
      amountCents: String(safeAmount),
    },
  });

  return {
    paymentIntent: paymentIntent.client_secret,
    customer: customerId || null,
    ephemeralKey: ephemeralKeySecret || null,
    publishableKey: STRIPE_PUBLISHABLE_KEY,
    isLive: STRIPE_PUBLISHABLE_KEY.startsWith("pk_live_"),
  };
}

/**
 * Create a Stripe Subscription with incomplete payment status for Elements (PaymentElement)
 */
export async function createSubscriptionIntent(
  userId: string,
  email: string,
  name?: string
) {
  const customerId = await getOrCreateStripeCustomer(userId, email, name);

  // Check if there is an active subscription already
  const existingSubs = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 5,
  });

  const activeSub = existingSubs.data.find(
    (s: any) => s.status === "active" || s.status === "trialing"
  );
  if (activeSub) {
    return {
      alreadyActive: true,
      subscriptionId: activeSub.id,
      clientSecret: null,
    };
  }

  // 2. Reuse existing open incomplete subscription if still valid (instant, zero delay)
  const existingIncomplete = existingSubs.data.find(
    (s: any) => s.status === "incomplete"
  );

  if (existingIncomplete && existingIncomplete.latest_invoice) {
    try {
      const invId =
        typeof existingIncomplete.latest_invoice === "string"
          ? existingIncomplete.latest_invoice
          : (existingIncomplete.latest_invoice as any).id;

      const invoice = await stripe.invoices.retrieve(invId, {
        expand: ["payments.data.payment.payment_intent", "payment_intent"],
      });

      const pi =
        (invoice as any).payments?.data?.[0]?.payment?.payment_intent ||
        (invoice as any).payment_intent;

      if (pi?.client_secret && pi?.status === "requires_payment_method") {
        return {
          clientSecret: pi.client_secret,
          subscriptionId: existingIncomplete.id,
          customerId,
        };
      }
    } catch (e) {
      console.warn("Could not reuse existing incomplete sub, creating new:", e);
    }
  }

  // Cancel any old expired or dead incomplete subscriptions
  const oldSubs = existingSubs.data.filter(
    (s: any) => s.status === "incomplete_expired"
  );
  for (const s of oldSubs) {
    try {
      await stripe.subscriptions.cancel(s.id);
    } catch {}
  }

  // Create new subscription in incomplete status
  const subscription = await stripe.subscriptions.create({
    customer: customerId,
    items: [{ price: STRIPE_PRICE_ID }],
    payment_behavior: "default_incomplete",
    payment_settings: { save_default_payment_method: "on_subscription" },
    metadata: { userId },
  });

  // Retrieve invoice with payment intent
  const invoice = await stripe.invoices.retrieve(subscription.latest_invoice as string, {
    expand: ["payments.data.payment.payment_intent", "payment_intent"],
  });

  let clientSecret: string | null = null;
  const piFromPayments = (invoice as any).payments?.data?.[0]?.payment?.payment_intent;
  if (piFromPayments && piFromPayments.client_secret) {
    clientSecret = piFromPayments.client_secret;
  } else if ((invoice as any).payment_intent && (invoice as any).payment_intent.client_secret) {
    clientSecret = (invoice as any).payment_intent.client_secret;
  }

  return {
    clientSecret,
    subscriptionId: subscription.id,
    customerId,
  };
}

/**
 * Create a Stripe Billing Customer Portal session for managing subscriptions
 */
export async function createCustomerPortalSession(
  userId: string,
  email: string
) {
  const customerId = await getOrCreateStripeCustomer(userId, email);

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${CLIENT_URL}/settings?tab=subscription`,
  });

  return {
    url: portalSession.url,
  };
}

/**
 * Verify and activate a checkout session (Immediate fallback without webhooks)
 */
export async function verifyAndActivateSession(sessionId: string, fallbackUserId?: string) {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["subscription"],
    });

    const sessionUserId = session.metadata?.userId;
    if (sessionUserId && fallbackUserId && sessionUserId !== fallbackUserId) {
      console.warn("Stripe session userId mismatch:", sessionUserId, fallbackUserId);
      return { success: false, detail: "Session does not belong to current user" };
    }
    const targetUserId = sessionUserId || fallbackUserId;
    if (!targetUserId) {
      console.warn("No userId found for Stripe session:", sessionId);
      return { success: false, detail: "No user found" };
    }

    if (session.payment_status === "paid" || session.status === "complete") {
      const sub = session.subscription as any;
      const subId = sub?.id || (typeof session.subscription === "string" ? session.subscription : null);
      const customerId = typeof session.customer === "string" ? session.customer : (session.customer as any)?.id;

      // Update user plan
      await db
        .update(users)
        .set({
          plan: "premium",
          stripeCustomerId: customerId || undefined,
          stripeSubscriptionId: subId || undefined,
          updatedAt: new Date(),
        })
        .where(eq(users.userId, targetUserId));

      // Update or insert into subscriptions table
      const existingSub = await db.query.subscriptions.findFirst({
        where: eq(subscriptions.userId, targetUserId),
      });

      const periodStart = sub?.current_period_start
        ? new Date(sub.current_period_start * 1000)
        : new Date();
      const periodEnd = sub?.current_period_end
        ? new Date(sub.current_period_end * 1000)
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      if (existingSub) {
        await db
          .update(subscriptions)
          .set({
            stripeCustomerId: customerId || existingSub.stripeCustomerId,
            stripeSubscriptionId: subId || existingSub.stripeSubscriptionId,
            stripePriceId: STRIPE_PRICE_ID,
            status: "active",
            plan: "premium",
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: sub?.cancel_at_period_end || false,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.userId, targetUserId));
      } else if (customerId) {
        await db.insert(subscriptions).values({
          id: uuidv4(),
          userId: targetUserId,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subId,
          stripePriceId: STRIPE_PRICE_ID,
          status: "active",
          plan: "premium",
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: sub?.cancel_at_period_end || false,
        });
      }

      return { success: true, plan: "premium", userId: targetUserId };
    }
  } catch (err: any) {
    console.error("Error verifying Stripe session:", err.message);
  }
  return { success: false };
}

/**
 * Sync active subscriptions directly from Stripe for a given user
 */
export async function syncUserSubscription(userId: string) {
  try {
    const user = await db.query.users.findFirst({
      where: eq(users.userId, userId),
    });
    if (!user || !user.stripeCustomerId) {
      return { success: false, plan: user?.plan || "free", detail: "No Stripe customer found" };
    }

    const subs = await stripe.subscriptions.list({
      customer: user.stripeCustomerId,
      status: "all",
      limit: 5,
    });

    const activeSub = subs.data.find(
      (s: any) => s.status === "active" || s.status === "trialing"
    ) as any;

    if (activeSub) {
      const cancelAtPeriodEnd = !!activeSub.cancel_at_period_end;
      const periodStart = activeSub.current_period_start
        ? new Date(activeSub.current_period_start * 1000)
        : new Date();
      const periodEnd = activeSub.current_period_end
        ? new Date(activeSub.current_period_end * 1000)
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await db
        .update(users)
        .set({
          plan: "premium",
          stripeSubscriptionId: activeSub.id,
          updatedAt: new Date(),
        })
        .where(eq(users.userId, userId));

      const existingSub = await db.query.subscriptions.findFirst({
        where: eq(subscriptions.userId, userId),
      });

      if (existingSub) {
        await db
          .update(subscriptions)
          .set({
            stripeCustomerId: user.stripeCustomerId,
            stripeSubscriptionId: activeSub.id,
            stripePriceId: activeSub.items?.data?.[0]?.price?.id || STRIPE_PRICE_ID,
            status: "active",
            plan: "premium",
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.userId, userId));
      } else {
        await db.insert(subscriptions).values({
          id: uuidv4(),
          userId,
          stripeCustomerId: user.stripeCustomerId,
          stripeSubscriptionId: activeSub.id,
          stripePriceId: activeSub.items?.data?.[0]?.price?.id || STRIPE_PRICE_ID,
          status: "active",
          plan: "premium",
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd,
        });
      }
      return {
        success: true,
        plan: "premium",
        cancelAtPeriodEnd,
        periodEnd,
      };
    } else {
      // No active subscription exists in Stripe
      await db
        .update(users)
        .set({
          plan: "free",
          updatedAt: new Date(),
        })
        .where(eq(users.userId, userId));

      await db
        .update(subscriptions)
        .set({
          status: "canceled",
          plan: "free",
          cancelAtPeriodEnd: false,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.userId, userId));

      return { success: true, plan: "free", cancelAtPeriodEnd: false };
    }
  } catch (err: any) {
    console.error("Error syncing user subscription:", err);
    return { success: false, detail: err.message };
  }
}

/**
 * Cancel subscription immediately (revokes access now instead of at period end)
 */
export async function cancelSubscriptionImmediately(userId: string) {
  const user = await db.query.users.findFirst({
    where: eq(users.userId, userId),
  });

  const sub = await db.query.subscriptions.findFirst({
    where: eq(subscriptions.userId, userId),
  });

  const subId = user?.stripeSubscriptionId || sub?.stripeSubscriptionId;
  if (subId) {
    try {
      await stripe.subscriptions.cancel(subId);
    } catch (e: any) {
      console.warn("Stripe cancel notice:", e.message);
    }
  }

  await db
    .update(users)
    .set({ plan: "free", updatedAt: new Date() })
    .where(eq(users.userId, userId));

  await db
    .update(subscriptions)
    .set({
      status: "canceled",
      plan: "free",
      cancelAtPeriodEnd: false,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.userId, userId));

  return { success: true, plan: "free" };
}

/**
 * Handle Stripe Webhook Events
 */
export async function handleWebhookEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.metadata?.userId;
      if (userId && session.id) {
        await verifyAndActivateSession(session.id, userId);
      }
      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const sub = event.data.object as any;
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
      const userId = sub.metadata?.userId;

      let targetUser = userId
        ? await db.query.users.findFirst({ where: eq(users.userId, userId) })
        : await db.query.users.findFirst({ where: eq(users.stripeCustomerId, customerId) });

      if (targetUser) {
        const isPro = sub.status === "active" || sub.status === "trialing";
        const newPlan = isPro ? "premium" : "free";

        await db
          .update(users)
          .set({
            plan: newPlan,
            stripeSubscriptionId: sub.id,
            updatedAt: new Date(),
          })
          .where(eq(users.userId, targetUser.userId));

        const existingSub = await db.query.subscriptions.findFirst({
          where: eq(subscriptions.userId, targetUser.userId),
        });

        const periodStart = sub.current_period_start
          ? new Date(sub.current_period_start * 1000)
          : new Date();
        const periodEnd = sub.current_period_end
          ? new Date(sub.current_period_end * 1000)
          : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

        if (existingSub) {
          await db
            .update(subscriptions)
            .set({
              stripeSubscriptionId: sub.id,
              stripePriceId: sub.items?.data?.[0]?.price?.id || STRIPE_PRICE_ID,
              status: sub.status,
              plan: newPlan,
              currentPeriodStart: periodStart,
              currentPeriodEnd: periodEnd,
              cancelAtPeriodEnd: !!sub.cancel_at_period_end,
              updatedAt: new Date(),
            })
            .where(eq(subscriptions.userId, targetUser.userId));
        } else {
          await db.insert(subscriptions).values({
            id: uuidv4(),
            userId: targetUser.userId,
            stripeCustomerId: customerId,
            stripeSubscriptionId: sub.id,
            stripePriceId: sub.items?.data?.[0]?.price?.id || STRIPE_PRICE_ID,
            status: sub.status,
            plan: newPlan,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: !!sub.cancel_at_period_end,
          });
        }
      }
      break;
    }

    case "customer.subscription.deleted": {
      const sub = event.data.object as any;
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
      const targetUser = await db.query.users.findFirst({
        where: eq(users.stripeCustomerId, customerId),
      });

      if (targetUser) {
        await db
          .update(users)
          .set({
            plan: "free",
            updatedAt: new Date(),
          })
          .where(eq(users.userId, targetUser.userId));

        await db
          .update(subscriptions)
          .set({
            status: "canceled",
            plan: "free",
            cancelAtPeriodEnd: false,
            updatedAt: new Date(),
          })
          .where(eq(subscriptions.userId, targetUser.userId));
      }
      break;
    }

    default:
      break;
  }
}

/**
 * Get subscription details for user
 */
export async function getUserSubscriptionDetails(userId: string) {
  // Always live sync with Stripe to catch recent cancellations or changes in portal
  await syncUserSubscription(userId);

  const user = await db.query.users.findFirst({
    where: eq(users.userId, userId),
  });

  const sub = await db.query.subscriptions.findFirst({
    where: eq(subscriptions.userId, userId),
  });

  return {
    plan: user?.plan || "free",
    isPro:
      user?.plan === "premium" &&
      (!sub || sub.status === "active" || sub.status === "trialing"),
    status: sub?.status || (user?.plan === "premium" ? "active" : "free"),
    currentPeriodEnd: sub?.currentPeriodEnd || null,
    cancelAtPeriodEnd: !!sub?.cancelAtPeriodEnd,
    stripeCustomerId: user?.stripeCustomerId || sub?.stripeCustomerId || null,
  };
}
