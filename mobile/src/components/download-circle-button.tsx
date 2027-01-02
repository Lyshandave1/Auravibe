import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Tap as Pressable } from "@/components/tap";

interface DownloadCircleButtonProps {
  allDownloaded: boolean;
  isDownloading: boolean;
  disabled?: boolean;
  size?: number;
  accentColor: string;
  fgColor: string;
  surfaceColor: string;
  borderColor: string;
  onPress: () => void;
}

export const DownloadCircleButton = React.memo(function DownloadCircleButton({
  allDownloaded,
  isDownloading,
  disabled = false,
  size = 44,
  accentColor,
  fgColor,
  surfaceColor,
  borderColor,
  onPress,
}: DownloadCircleButtonProps) {
  const spinAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const arrowAnim = useRef(new Animated.Value(0)).current;
  const popAnim = useRef(new Animated.Value(1)).current;
  const prevDoneRef = useRef(allDownloaded);

  useEffect(() => {
    if (allDownloaded && !prevDoneRef.current) {
      popAnim.setValue(0.72);
      Animated.spring(popAnim, {
        toValue: 1,
        friction: 5,
        tension: 180,
        useNativeDriver: true,
      }).start();
    }
    prevDoneRef.current = allDownloaded;
  }, [allDownloaded, popAnim]);

  useEffect(() => {
    if (!isDownloading || allDownloaded) {
      spinAnim.stopAnimation();
      pulseAnim.stopAnimation();
      arrowAnim.stopAnimation();
      spinAnim.setValue(0);
      pulseAnim.setValue(0);
      arrowAnim.setValue(0);
      return;
    }
    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: 1450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      })
    );
    const arrowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(arrowAnim, {
          toValue: 1,
          duration: 550,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(arrowAnim, {
          toValue: 0,
          duration: 550,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    spinLoop.start();
    pulseLoop.start();
    arrowLoop.start();
    return () => {
      spinLoop.stop();
      pulseLoop.stop();
      arrowLoop.stop();
      spinAnim.setValue(0);
      pulseAnim.setValue(0);
      arrowAnim.setValue(0);
    };
  }, [isDownloading, allDownloaded, spinAnim, pulseAnim, arrowAnim]);

  const radius = size / 2;

  return (
    <Pressable
      disabled={disabled || isDownloading}
      onPress={onPress}
      hitSlop={10}
      activeOpacity={0.6}
      accessibilityLabel={allDownloaded ? "Downloaded" : "Download"}
      style={[
        styles.btn,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: allDownloaded ? "rgba(132, 103, 242, 0.16)" : surfaceColor,
          borderColor: allDownloaded
            ? accentColor
            : isDownloading
              ? "rgba(132, 103, 242, 0.25)"
              : borderColor,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      {isDownloading && !allDownloaded && (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.sonarHalo,
              {
                borderRadius: radius + 1,
                borderColor: accentColor,
                opacity: pulseAnim.interpolate({
                  inputRange: [0, 0.7, 1],
                  outputRange: [0.55, 0.18, 0],
                }),
                transform: [
                  {
                    scale: pulseAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 1.38],
                    }),
                  },
                ],
              },
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ringOverlay,
              {
                borderRadius: radius + 1,
                borderTopColor: accentColor,
                borderRightColor: accentColor,
                transform: [
                  {
                    rotate: spinAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ["0deg", "360deg"],
                    }),
                  },
                ],
              },
            ]}
          />
        </>
      )}
      <Animated.View
        style={{
          transform: [
            { scale: popAnim },
            {
              translateY:
                isDownloading && !allDownloaded
                  ? arrowAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-2.2, 2.2],
                    })
                  : 0,
            },
          ],
        }}
      >
        <Ionicons
          name={allDownloaded ? "cloud-done" : "cloud-download-outline"}
          size={allDownloaded ? 21 : 20}
          color={allDownloaded || isDownloading ? accentColor : fgColor}
        />
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  btn: {
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  ringOverlay: {
    position: "absolute",
    top: -1,
    left: -1,
    right: -1,
    bottom: -1,
    borderWidth: 2.2,
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
  },
  sonarHalo: {
    position: "absolute",
    top: -1,
    left: -1,
    right: -1,
    bottom: -1,
    borderWidth: 1.5,
  },
});
