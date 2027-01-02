import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/context/theme-context";
import { Tap as Pressable } from "@/components/tap";

const KOFI_EMBED_URL =
  "https://ko-fi.com/lyshandave/?hidefeed=true&widget=true&embed=true";

// Only ensures the page canvas behind Ko-fi's card is solid opaque white (prevents Android WebView bleed-through)
const SOLID_BG_SCRIPT = `
  (function() {
    try {
      var h = (window.location && window.location.hostname || '').toLowerCase();
      if (h.indexOf('ko-fi.com') === -1) return;
      if (document.documentElement) document.documentElement.style.backgroundColor = '#ffffff';
      if (document.body) document.body.style.backgroundColor = '#ffffff';
    } catch (e) {}
  })();
  true;
`;

interface KofiDonationSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function KofiDonationSheet({ visible, onClose }: KofiDonationSheetProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const [webLoading, setWebLoading] = useState(true);

  const sheetHeight = Math.min(Math.round(screenH * 0.7), 565) + Math.max(insets.bottom, 8);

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
              height: sheetHeight,
              paddingBottom: Math.max(insets.bottom, 8),
            },
          ]}
        >
          <View style={styles.webWrap}>
            {visible && (
              <WebView
                source={{ uri: KOFI_EMBED_URL }}
                style={styles.webView}
                containerStyle={styles.webView}
                javaScriptEnabled
                domStorageEnabled
                thirdPartyCookiesEnabled
                sharedCookiesEnabled
                setSupportMultipleWindows={false}
                injectedJavaScriptBeforeContentLoaded={SOLID_BG_SCRIPT}
                injectedJavaScript={SOLID_BG_SCRIPT}
                onLoadStart={() => setWebLoading(true)}
                onLoadEnd={() => setWebLoading(false)}
              />
            )}
            {webLoading && (
              <View style={styles.webLoader}>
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
    backgroundColor: "rgba(0,0,0,0.62)",
    justifyContent: "flex-end",
  },
  backdropDismiss: { flex: 1 },
  sheetContainer: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  webWrap: { flex: 1, position: "relative", backgroundColor: "#ffffff" },
  webView: { flex: 1, backgroundColor: "#ffffff", opacity: 1 },
  webLoader: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
  },
});
