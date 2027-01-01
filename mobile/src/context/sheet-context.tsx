import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Easing, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "./theme-context";
import { Tap } from "@/components/tap";

export interface SheetAction {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: "default" | "accent" | "destructive";
  onPress?: () => void | Promise<void>;
}

export interface SheetConfig {
  title: string;
  subtitle?: string;
  actions?: SheetAction[];
  cancelLabel?: string;
}

type SheetListener = (cfg: SheetConfig | null) => void;
let activeListener: SheetListener | null = null;

export function showGlobalSheet(config: SheetConfig) {
  Keyboard.dismiss();
  activeListener?.(config);
}

export function closeGlobalSheet() {
  activeListener?.(null);
}

interface SheetContextValue {
  showSheet: (config: SheetConfig) => void;
  closeSheet: () => void;
}

const STATIC_CTX: SheetContextValue = {
  showSheet: showGlobalSheet,
  closeSheet: closeGlobalSheet,
};

const SheetContext = createContext<SheetContextValue>(STATIC_CTX);

/**
 * Zero-rerender provider: holds no React state so opening/closing a sheet
 * NEVER re-renders the app tree.
 */
export function AppSheetProvider({ children }: { children: React.ReactNode }) {
  return <SheetContext.Provider value={STATIC_CTX}>{children}</SheetContext.Provider>;
}

/**
 * Lightweight GPU-composited leaf overlay (no heavy Android DialogWindow creation).
 * Opens in <16ms at 60fps.
 */
export function AppSheetHost() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [config, setConfig] = useState<SheetConfig | null>(null);
  const slideY = useRef(new Animated.Value(260)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    activeListener = (next) => {
      setConfig(next);
    };
    return () => {
      if (activeListener) activeListener = null;
    };
  }, []);

  useEffect(() => {
    if (!config) return;
    slideY.setValue(220);
    backdropOpacity.setValue(0);
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 140,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      dismissSmooth();
      return true;
    });
    return () => sub.remove();
  }, [config]);

  const dismissSmooth = () => {
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 110,
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 220,
        duration: 130,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => setConfig(null));
  };

  const handleAction = (action: SheetAction) => {
    setConfig(null);
    if (action.onPress) {
      requestAnimationFrame(() => {
        action.onPress?.();
      });
    }
  };

  if (!config) return null;

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.backdrop,
          { opacity: backdropOpacity },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={dismissSmooth} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            paddingBottom: Math.max(24, insets.bottom + 14),
            transform: [{ translateY: slideY }],
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.muted }]} />

        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text numberOfLines={1} style={[styles.title, { color: colors.fg }]}>
            {config.title}
          </Text>
          {config.subtitle ? (
            <Text style={[styles.subtitle, { color: colors.muted }]}>
              {config.subtitle}
            </Text>
          ) : null}
        </View>

        {config.actions && config.actions.length > 0 && (
          <View style={styles.actions}>
            {config.actions.map((act, idx) => {
              const isDestructive = act.tone === "destructive";
              const isAccent = act.tone === "accent";
              const iconColor = isDestructive
                ? colors.danger
                : isAccent
                  ? colors.accent
                  : colors.fg;
              const labelColor = isDestructive
                ? colors.danger
                : isAccent
                  ? colors.accent
                  : colors.fg;
              return (
                <Tap
                  key={`${act.label}-${idx}`}
                  activeScale={1}
                  onPress={() => handleAction(act)}
                  style={styles.row}
                >
                  {act.icon ? (
                    <View style={styles.iconWrap}>
                      <Ionicons name={act.icon} size={20} color={iconColor} />
                    </View>
                  ) : null}
                  <Text style={[styles.rowLabel, { color: labelColor }]}>
                    {act.label}
                  </Text>
                </Tap>
              );
            })}
          </View>
        )}

        {(!config.actions || config.actions.length === 0) && (
          <View style={[styles.cancelWrap, { borderTopColor: colors.border }]}>
            <Tap activeScale={1} onPress={dismissSmooth} style={styles.cancelBtn}>
              <Text style={[styles.cancelText, { color: colors.accent }]}>
                {config.cancelLabel || "Got it"}
              </Text>
            </Tap>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

export function useAppSheet() {
  return useContext(SheetContext);
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    elevation: 40,
    justifyContent: "flex-end",
  },
  backdrop: {
    backgroundColor: "rgba(0, 0, 0, 0.56)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    opacity: 0.32,
    alignSelf: "center",
    marginBottom: 12,
  },
  header: {
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 2,
  },
  actions: {
    paddingVertical: 4,
  },
  row: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 2,
  },
  iconWrap: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: "600",
  },
  cancelWrap: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cancelBtn: {
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "700",
  },
});
