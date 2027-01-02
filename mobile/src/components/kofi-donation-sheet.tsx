import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/context/theme-context";
import { Tap as Pressable } from "@/components/tap";

const KOFI_EMBED_URL =
  "https://ko-fi.com/lyshandave/?hidefeed=true&widget=true&embed=true";

const KOFI_DARK_CSS = `
  :root { color-scheme: dark !important; }
  html, body {
    background-color: #111111 !important;
    color: #ffffff !important;
  }
  body > *, main, section, article, header, footer,
  .panel, .panel-body, .card, .card-body,
  .kfds-c-card, .kfds-c-panel, .kfds-c-form-card,
  .donation-box, .checkout-box, .payment-panel,
  .modal-content, .well, .box,
  [class*="bg-white"], [class*="bg-light"], [class*="surface"] {
    background-color: #111111 !important;
    color: #ffffff !important;
    border-color: rgba(255, 255, 255, 0.08) !important;
    box-shadow: none !important;
  }
  h1, h2, h3, h4, h5, h6, p, label, span, div, li, small {
    color: #ffffff !important;
  }
  .text-muted, .muted, [class*="text-secondary"], [class*="subtext"],
  .powered-by, footer, footer * {
    color: #a1a1aa !important;
  }
  /* Segmented One-time / Monthly switcher */
  .nav-pills, .nav-tabs, .btn-group, .segmented-control,
  [role="tablist"], [class*="toggle-group"], [class*="tab-container"],
  [class*="switch-container"], [class*="pill-container"] {
    background-color: #1a1a1a !important;
    border-color: rgba(255, 255, 255, 0.08) !important;
  }
  .nav-pills .active, .nav-pills .active > a,
  .nav-tabs .active, [role="tab"][aria-selected="true"],
  [aria-pressed="true"], button.active, a.active {
    background-color: #262626 !important;
    color: #ffffff !important;
    border-color: rgba(255, 255, 255, 0.12) !important;
    box-shadow: none !important;
  }
  /* Inputs, currency box, textarea */
  input[type="text"], input[type="number"], input[type="email"],
  input[type="tel"], input[type="search"], textarea, select,
  .form-control, .input-group, .input-group-addon, .input-group-text,
  [class*="input-wrapper"], [class*="amount-input"] {
    background-color: #1a1a1a !important;
    color: #ffffff !important;
    border-color: rgba(255, 255, 255, 0.10) !important;
    caret-color: #f43f5e !important;
  }
  input::placeholder, textarea::placeholder {
    color: #8b8b95 !important;
    opacity: 1 !important;
  }
  input[type="checkbox"], input[type="radio"] {
    accent-color: #f43f5e !important;
    background-color: #1a1a1a !important;
    border-color: rgba(255, 255, 255, 0.25) !important;
  }
  /* Primary Tip / Donate button */
  button[type="submit"], input[type="submit"],
  .btn-primary, .kofi-button, .kfds-c-btn-primary,
  [class*="submit-btn"], [class*="donate-btn"], [class*="tip-btn"] {
    background-color: #f43f5e !important;
    background-image: none !important;
    border-color: #f43f5e !important;
    color: #ffffff !important;
  }
  button[type="submit"] *, .btn-primary *, .kfds-c-btn-primary * {
    color: #ffffff !important;
    background-color: transparent !important;
  }
  hr {
    border-color: rgba(255, 255, 255, 0.10) !important;
  }
  img, svg {
    background-color: transparent !important;
  }
`;

function buildDarkModeScript(css: string): string {
  const escaped = JSON.stringify(css);
  return `
    (function() {
      try {
        var host = (window.location && window.location.hostname || '').toLowerCase();
        if (host.indexOf('ko-fi.com') === -1) return;
        function applyDark() {
          var existing = document.getElementById('av-kofi-dark');
          if (!existing) {
            var style = document.createElement('style');
            style.id = 'av-kofi-dark';
            style.type = 'text/css';
            style.appendChild(document.createTextNode(${escaped}));
            (document.head || document.documentElement).appendChild(style);
          }
          if (document.documentElement) {
            document.documentElement.style.backgroundColor = '#111111';
          }
          if (document.body) {
            document.body.style.backgroundColor = '#111111';
          }
        }
        applyDark();
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', applyDark);
        }
      } catch (e) {}
    })();
    true;
  `;
}

const DARK_MODE_INJECT_SCRIPT = buildDarkModeScript(KOFI_DARK_CSS);

interface KofiDonationSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function KofiDonationSheet({ visible, onClose }: KofiDonationSheetProps) {
  const { colors, mode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [webLoading, setWebLoading] = useState(true);
  const isDark = mode === "dark";

  useEffect(() => {
    if (visible) {
      setWebLoading(true);
    }
  }, [visible]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.sheetBackdrop}>
        <Pressable style={styles.backdropDismiss} onPress={onClose} />
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 8),
            },
          ]}
        >
          <View style={styles.sheetHandleWrap}>
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
          </View>
          <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="heart" size={16} color={colors.accent} />
              <Text style={[styles.sheetTitle, { color: colors.fg }]}>
                Support Auravibe · $1
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.fg} />
            </Pressable>
          </View>
          <View style={[styles.webWrap, { backgroundColor: colors.surface }]}>
            {visible && (
              <WebView
                key={mode}
                source={{ uri: KOFI_EMBED_URL }}
                style={{ flex: 1, backgroundColor: colors.surface }}
                containerStyle={{ backgroundColor: colors.surface }}
                javaScriptEnabled
                domStorageEnabled
                thirdPartyCookiesEnabled
                sharedCookiesEnabled
                setSupportMultipleWindows={false}
                injectedJavaScriptBeforeContentLoaded={
                  isDark ? DARK_MODE_INJECT_SCRIPT : undefined
                }
                injectedJavaScript={isDark ? DARK_MODE_INJECT_SCRIPT : undefined}
                onLoadStart={() => setWebLoading(true)}
                onLoadEnd={() => setWebLoading(false)}
              />
            )}
            {webLoading && (
              <View style={[styles.webLoader, { backgroundColor: colors.surface }]}>
                <ActivityIndicator size="small" color={colors.accent} />
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  backdropDismiss: { flex: 1 },
  sheetContainer: {
    height: "82%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  sheetHandleWrap: { alignItems: "center", paddingTop: 10, paddingBottom: 4 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2 },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  sheetTitle: { fontSize: 15, fontWeight: "800" },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  webWrap: { flex: 1, position: "relative" },
  webLoader: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
