import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";

interface PlayingBarsProps {
  playing?: boolean;
  color?: string;
}

export const PlayingBars = React.memo(function PlayingBars({
  playing = true,
  color = "#f43f5e",
}: PlayingBarsProps) {
  const b1 = useRef(new Animated.Value(0.45)).current;
  const b2 = useRef(new Animated.Value(0.9)).current;
  const b3 = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    if (!playing) {
      b1.setValue(0.35);
      b2.setValue(0.65);
      b3.setValue(0.45);
      return;
    }

    const anim = (val: Animated.Value, dur: number, low: number, high: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, { toValue: high, duration: dur, useNativeDriver: true }),
          Animated.timing(val, { toValue: low, duration: dur, useNativeDriver: true }),
        ])
      );

    const a1 = anim(b1, 340, 0.28, 1.0);
    const a2 = anim(b2, 260, 0.35, 1.0);
    const a3 = anim(b3, 410, 0.25, 0.92);

    a1.start();
    a2.start();
    a3.start();

    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [playing, b1, b2, b3]);

  return (
    <View style={styles.wrap}>
      {[b1, b2, b3].map((val, i) => (
        <Animated.View
          key={i}
          style={[
            styles.bar,
            {
              backgroundColor: color,
              transform: [{ scaleY: val }],
            },
          ]}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    width: 20,
    height: 16,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 2.5,
  },
  bar: {
    width: 3,
    height: 14,
    borderRadius: 2,
  },
});
