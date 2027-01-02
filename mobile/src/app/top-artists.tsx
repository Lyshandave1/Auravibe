import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { api, resolveUrl } from "@/lib/api";
import { getMemCache, readCache, writeCache } from "@/lib/cache";
import { useAppTheme } from "@/context/theme-context";
import { usePlayer } from "@/context/player-context";
import { MiniPlayer } from "@/components/mini-player";
import { Tap as Pressable } from "@/components/tap";
import { Artist } from "@/types/api";

export default function TopArtistsScreen() {
  const { colors } = useAppTheme();
  const { currentSong } = usePlayer();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [artists, setArtists] = useState<Artist[]>(
    () => getMemCache<Artist[]>("top_artists") || []
  );
  const [loading, setLoading] = useState(() => !(getMemCache<Artist[]>("top_artists")?.length));

  useEffect(() => {
    readCache<Artist[]>("top_artists").then((cached) => {
      if (cached?.length) {
        setArtists(cached);
        setLoading(false);
      }
    });
    api
      .get<Artist[]>("/music/top-artists")
      .then((res) => {
        if (Array.isArray(res.data)) {
          setArtists(res.data);
          writeCache("top_artists", res.data);
          // Silently prefetch top 8 artists so tapping any artist opens in 0ms!
          res.data.slice(0, 8).forEach((art) => {
            if (!art?.name) return;
            const aKey = `artist_${art.name.toLowerCase()}`;
            if (getMemCache(aKey)) return;
            api
              .get(`/music/artist/${encodeURIComponent(art.name)}`)
              .then((r) => {
                if (r.data) writeCache(aKey, r.data);
              })
              .catch(() => {});
          });
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: insets.top + 10,
        paddingHorizontal: 16,
        paddingBottom: insets.bottom + (currentSong ? 84 : 24),
      }}
      showsVerticalScrollIndicator={false}
      overScrollMode="never"
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Ionicons name="arrow-back" size={18} color={colors.fg} />
        </Pressable>
        <Text style={[styles.heading, { color: colors.fg }]}>Top Artists</Text>
      </View>

      {loading ? (
        <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 40 }} />
      ) : (
        <View style={styles.grid}>
          {artists.map((artist, idx) => {
            const pic = resolveUrl(
              artist.image || artist.imageUrl || artist.picture || artist.coverUrl
            );
            return (
              <Pressable
                key={`${artist.name}-${idx}`}
                onPress={() =>
                  router.push({ pathname: "/artist/[name]", params: { name: artist.name, image: pic } })
                }
                style={styles.card}
              >
                <View style={{ position: "relative" }}>
                  {pic ? (
                    <Image source={{ uri: pic }} style={[styles.avatar, { backgroundColor: colors.surfaceAlt }]} contentFit="cover" cachePolicy="memory-disk" transition={0} />
                  ) : (
                    <View
                      style={[
                        styles.avatar,
                        { backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" },
                      ]}
                    >
                      <Text style={{ color: colors.fg, fontSize: 18, fontWeight: "800" }}>
                        {artist.name.slice(0, 2).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={[styles.rankBadge, { backgroundColor: colors.accent }]}>
                    <Text style={styles.rankText}>#{idx + 1}</Text>
                  </View>
                </View>
                <Text numberOfLines={1} style={[styles.name, { color: colors.fg }]}>
                  {artist.name}
                </Text>
                {artist.listeners ? (
                  <Text numberOfLines={1} style={[styles.sub, { color: colors.muted }]}>
                    {artist.listeners}
                  </Text>
                ) : (
                  <Text style={[styles.sub, { color: colors.muted }]}>Artist</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
      <MiniPlayer docked />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 24, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  card: { width: "47.6%", alignItems: "center", paddingVertical: 8 },
  avatar: { width: 118, height: 118, borderRadius: 59, marginBottom: 8 },
  rankBadge: {
    position: "absolute",
    bottom: 8,
    right: 2,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  rankText: { color: "#ffffff", fontSize: 11, fontWeight: "800", fontVariant: ["tabular-nums"] },
  name: { fontSize: 13, fontWeight: "700", textAlign: "center" },
  sub: { fontSize: 12, marginTop: 2, fontVariant: ["tabular-nums"] },
});
