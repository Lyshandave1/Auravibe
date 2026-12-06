// craco.config.js
const path = require("path");
require("dotenv").config();

// Check if we're in development/preview mode (not production build)
// Craco sets NODE_ENV=development for start, NODE_ENV=production for build
const isDevServer = process.env.NODE_ENV !== "production";

// When running dev server in background/non-interactive shell, set CI=true
// so react-scripts skips registering process.stdin.on('end', () => process.exit())
if (isDevServer) {
  process.env.CI = "true";
}

// Disable source maps so src/ files and folder structure are hidden in browser DevTools
process.env.GENERATE_SOURCEMAP = "false";

// Prevent react-scripts from killing dev server when stdin closes in non-interactive/daemon mode
try {
  process.stdin.resume();
} catch (_) {}

try {
  const origStdinOn = process.stdin.on.bind(process.stdin);
  process.stdin.on = function (event, listener) {
    if (event === "end" || event === "close") {
      return process.stdin;
    }
    return origStdinOn(event, listener);
  };
  process.stdin.addListener = process.stdin.on;
} catch (_) {}

// Intercept premature process.exit during dev server mode
const origExit = process.exit.bind(process);
process.exit = function (code) {
  try {
    if (isDevServer && (code === 0 || code === 1)) {
      console.warn("Prevented premature dev server exit (" + code + ")");
      return undefined;
    }
  } catch (_) {}
  return origExit(code);
};


function makeDevServerV5Compatible(devServerConfig) {
  const {
    https,
    onAfterSetupMiddleware,
    onBeforeSetupMiddleware,
    onListening,
    setupMiddlewares,
    ...compatibleConfig
  } = devServerConfig;

  compatibleConfig.server =
    typeof https === "object"
      ? { type: "https", options: https }
      : https
        ? "https"
        : "http";
  compatibleConfig.headers = {
    ...compatibleConfig.headers,
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };

  if (onBeforeSetupMiddleware || setupMiddlewares) {
    compatibleConfig.setupMiddlewares = (middlewares, devServer) => {
      if (onBeforeSetupMiddleware) {
        onBeforeSetupMiddleware(devServer);
      }

      return setupMiddlewares
        ? setupMiddlewares(middlewares, devServer)
        : middlewares;
    };
  }

  compatibleConfig.onListening = (devServer) => {
    devServer.close ??= (callback) => devServer.stopCallback(callback);

    if (onListening) {
      onListening(devServer);
    }
    if (onAfterSetupMiddleware) {
      onAfterSetupMiddleware(devServer);
    }
  };

  return compatibleConfig;
}

let webpackConfig = {
  eslint: {
    configure: {
      extends: ["plugin:react-hooks/recommended"],
      rules: {
        "react-hooks/rules-of-hooks": "error",
        "react-hooks/exhaustive-deps": "warn",
      },
    },
  },
  webpack: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
    configure: (webpackConfig) => {
      // Hide original source files and folder structure from Browser DevTools (Sources tab)
      webpackConfig.devtool = false;

      // Add ignored patterns to reduce watched directories
      webpackConfig.watchOptions = {
        ...webpackConfig.watchOptions,
        ignored: [
          '**/node_modules/**',
          '**/.git/**',
          '**/build/**',
          '**/dist/**',
          '**/coverage/**',
          '**/public/**',
        ],
      };
      return webpackConfig;
    },
  },
};

const configureDevServer = webpackConfig.devServer || ((c) => c);
webpackConfig.devServer = (devServerConfig) =>
  makeDevServerV5Compatible(configureDevServer(devServerConfig));

module.exports = webpackConfig;

