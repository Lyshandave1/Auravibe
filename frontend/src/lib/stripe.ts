export const STRIPE_PUBLISHABLE_KEY =
  process.env.REACT_APP_STRIPE_PUBLISHABLE_KEY ||
  "pk_test_51URqluATvXCOF872rlMfafzSU7nrg11lSXGaQlVHSpboTbC48UUe7SFv84a44xdlQBwlhVRoSRbGh0cxu42HliyV002r7kJtZ2";

let stripePromise: Promise<any> | null = null;
let intentPromise: Promise<{ clientSecret: string; subscriptionId: string } | null> | null = null;
let cachedIntent: { clientSecret: string; subscriptionId: string } | null = null;

/**
 * Preloads Stripe.js script and subscription intent in the background
 */
export function preloadCheckout(apiInstance: any) {
  getStripe();
  if (!intentPromise && apiInstance) {
    intentPromise = apiInstance
      .post("/subscription/intent")
      .then((res: any) => {
        if (res.data?.clientSecret) {
          cachedIntent = {
            clientSecret: res.data.clientSecret,
            subscriptionId: res.data.subscriptionId,
          };
          return cachedIntent;
        }
        return null;
      })
      .catch(() => null);
  }
}

export function getCachedIntent() {
  return cachedIntent;
}

export function clearCachedIntent() {
  cachedIntent = null;
  intentPromise = null;
}

/**
 * Loads Stripe.js safely from official Stripe CDN for embedded checkout
 */
export function getStripe(): Promise<any> {
  if (stripePromise) return stripePromise;

  stripePromise = new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      resolve(null);
      return;
    }

    if ((window as any).Stripe) {
      try {
        resolve((window as any).Stripe(STRIPE_PUBLISHABLE_KEY));
      } catch (err) {
        reject(err);
      }
      return;
    }

    const script = document.createElement("script");
    script.src = "https://js.stripe.com/v3/";
    script.async = true;
    script.onload = () => {
      if ((window as any).Stripe) {
        try {
          resolve((window as any).Stripe(STRIPE_PUBLISHABLE_KEY));
        } catch (err) {
          reject(err);
        }
      } else {
        reject(new Error("Stripe.js failed to initialize"));
      }
    };
    script.onerror = () => {
      stripePromise = null;
      reject(new Error("Failed to load Stripe.js"));
    };
    document.head.appendChild(script);
  });

  return stripePromise;
}

