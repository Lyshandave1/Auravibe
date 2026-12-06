import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/index.css";
import App from "@/App";

// Suppress unhandled errors and rejections originating from browser extensions (e.g., chrome-extension://)
if (typeof window !== "undefined") {
  const isExtensionError = (error: any, source?: any) => {
    const errorStr = String(error?.stack || error?.message || error || "");
    const sourceStr = String(source || "");
    return (
      errorStr.includes("chrome-extension://") ||
      errorStr.includes("moz-extension://") ||
      errorStr.includes("safari-extension://") ||
      errorStr.includes("M_ID") ||
      sourceStr.includes("chrome-extension://") ||
      sourceStr.includes("moz-extension://")
    );
  };

  window.addEventListener(
    "error",
    (event) => {
      if (isExtensionError(event.error, event.filename)) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );

  window.addEventListener(
    "unhandledrejection",
    (event) => {
      if (isExtensionError(event.reason)) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

const rootElement = document.getElementById("root");
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </React.StrictMode>
  );
}
