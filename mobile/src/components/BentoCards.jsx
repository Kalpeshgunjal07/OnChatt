import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { FONTS } from '../theme/fonts';

export function getGreetingSubtitle() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function GreetingHeader({
  profile,
  subtitle,
  title,
  theme,
  apiUrl,
  onPressAvatar,
  rightAction,
}) {
  const firstName = (profile?.name || 'Friend').split(' ')[0];
  const displayTitle = title || `Hi, ${firstName}`;
  const displaySubtitle = subtitle || getGreetingSubtitle();

  return (
    <View style={styles.headerRow}>
      <Pressable
        onPress={onPressAvatar}
        disabled={!onPressAvatar}
        style={styles.identityGroup}
        accessibilityLabel={profile?.name || 'Profile'}
      >
        <Avatar
          person={{
            avatar: profile?.avatar || firstName[0] || 'U',
            avatar_url: profile?.avatar_url,
            color: profile?.color || theme.accent,
            name: profile?.name,
          }}
          size={42}
          theme={theme}
          apiUrl={apiUrl}
        />
        <View style={styles.copyCol}>
          <Text style={[styles.subtitle, { color: theme.muted }]} numberOfLines={1}>
            {displaySubtitle}
          </Text>
          <Text style={[styles.title, { color: theme.ink }]} numberOfLines={1}>
            {displayTitle}
          </Text>
        </View>
      </Pressable>

      {rightAction ? (
        <View style={styles.rightActions}>{rightAction}</View>
      ) : null}
    </View>
  );
}

export function CircleOutlineButton({
  icon,
  onPress,
  theme,
  accessibilityLabel,
  badgeCount = 0,
}) {
  const isDark = theme?.mode === 'dark';
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.circleBtn,
        {
          backgroundColor: isDark ? '#1D1F24' : theme.surface,
          borderColor: isDark ? 'rgba(255,255,255,0.14)' : theme.line,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
      accessibilityLabel={accessibilityLabel}
    >
      <Ionicons name={icon} size={19} color={theme.ink} />
      {badgeCount > 0 && (
        <View style={[styles.circleDot, { backgroundColor: theme.accent }]} />
      )}
    </Pressable>
  );
}

export function HeroBentoCard({
  eyebrow,
  title,
  subtitle,
  ctaLabel,
  onPressCta,
  progressCurrent,
  progressTotal,
  tiles = [],
  theme,
}) {
  const hasProgress =
    typeof progressCurrent === 'number' && typeof progressTotal === 'number' && progressTotal > 0;
  const pct = hasProgress ? Math.min(1, Math.max(0, progressCurrent / progressTotal)) : 0;

  return (
    <View
      style={[
        styles.heroCard,
        {
          backgroundColor: theme.heroBg || theme.surface,
          borderWidth: 1,
          borderColor: theme.line,
        },
      ]}
    >
      <View style={styles.heroTopRow}>
        <View style={{ flex: 1 }}>
          {Boolean(eyebrow) && (
            <Text style={[styles.heroEyebrow, { color: theme.heroMuted || theme.muted }]}>
              {eyebrow}
            </Text>
          )}
          <Text style={[styles.heroTitle, { color: theme.heroInk || theme.ink }]}>
            {title}
          </Text>
          {Boolean(subtitle) && (
            <Text style={[styles.heroSub, { color: theme.heroMuted || theme.muted }]}>
              {subtitle}
            </Text>
          )}
        </View>

        {hasProgress ? (
          <View
            style={[
              styles.progressBadge,
              {
                borderColor: pct >= 0.5 ? theme.heroAccent || theme.accent : theme.line,
                backgroundColor: theme.heroSurface || theme.surface2,
              },
            ]}
          >
            <Text style={[styles.progressText, { color: theme.heroInk || theme.ink }]}>
              {progressCurrent}/{progressTotal}
            </Text>
          </View>
        ) : Boolean(ctaLabel) ? (
          <Pressable
            onPress={onPressCta}
            style={({ pressed }) => [
              styles.heroCtaBtn,
              {
                backgroundColor: 'transparent',
                borderWidth: 1,
                borderColor: theme.lineStrong || theme.line,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Ionicons name="checkmark" size={14} color={theme.ink} />
            <Text style={[styles.heroCtaText, { color: theme.ink }]}>
              {ctaLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {tiles.length > 0 && (
        <View style={styles.heroTilesRow}>
          {tiles.map((tile) => {
            const active = Boolean(tile.active);
            return (
              <Pressable
                key={tile.key}
                onPress={tile.onPress}
                style={[
                  styles.heroTile,
                  {
                    backgroundColor: active
                      ? theme.accentSoft
                      : theme.heroSurface || theme.surface2,
                    borderWidth: 1,
                    borderColor: active ? theme.accentBorder : 'transparent',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.heroTileValue,
                    { color: active ? theme.accentInk : theme.heroInk || theme.ink },
                  ]}
                  numberOfLines={1}
                >
                  {tile.value}
                </Text>
                <Text
                  style={[
                    styles.heroTileLabel,
                    { color: active ? theme.accentInk : theme.heroMuted || theme.muted },
                  ]}
                  numberOfLines={1}
                >
                  {tile.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

export function MintSpotlightCard({
  title,
  subtitle,
  ctaLabel,
  icon = 'sparkles',
  onPressCta,
  theme,
}) {
  return (
    <View style={[styles.mintCard, { backgroundColor: theme.mintBg || theme.accentSoft }]}>
      <View style={styles.mintCopy}>
        <Text style={[styles.mintTitle, { color: theme.mintInk || theme.ink }]}>
          {title}
        </Text>
        {Boolean(subtitle) && (
          <Text style={[styles.mintSub, { color: theme.accentInk || theme.inkSecondary }]}>
            {subtitle}
          </Text>
        )}
        {Boolean(ctaLabel) && (
          <Pressable
            onPress={onPressCta}
            style={({ pressed }) => [
              styles.mintCtaBtn,
              { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={styles.mintCtaText}>{ctaLabel}</Text>
          </Pressable>
        )}
      </View>

      <View
        style={[
          styles.mintIconBadge,
          { backgroundColor: theme.surface, borderColor: theme.accentBorder },
        ]}
      >
        <Ionicons name={icon} size={26} color={theme.accent} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 12,
  },
  identityGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  copyCol: {
    flex: 1,
    gap: 1,
  },
  subtitle: {
    fontSize: 12,
    fontFamily: FONTS.medium,
  },
  title: {
    fontSize: 19,
    fontFamily: FONTS.displayExtrabold,
    letterSpacing: -0.45,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  circleDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  heroCard: {
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 22,
    padding: 16,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  heroEyebrow: {
    fontSize: 11.5,
    fontFamily: FONTS.medium,
    marginBottom: 3,
  },
  heroTitle: {
    fontSize: 18,
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.35,
  },
  heroSub: {
    fontSize: 12.5,
    fontFamily: FONTS.regular,
    marginTop: 2,
  },
  heroCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
  },
  heroCtaText: {
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  progressBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressText: {
    fontSize: 13.5,
    fontFamily: FONTS.displayBold,
  },
  heroTilesRow: {
    flexDirection: 'row',
    gap: 8,
  },
  heroTile: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  heroTileValue: {
    fontSize: 14,
    fontFamily: FONTS.displayBold,
  },
  heroTileLabel: {
    fontSize: 11,
    fontFamily: FONTS.medium,
  },
  mintCard: {
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 20,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  mintCopy: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  mintTitle: {
    fontSize: 16.5,
    fontFamily: FONTS.displayBold,
    letterSpacing: -0.3,
  },
  mintSub: {
    fontSize: 12.5,
    fontFamily: FONTS.medium,
    lineHeight: 17,
  },
  mintCtaBtn: {
    marginTop: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  mintCtaText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: FONTS.bold,
  },
  mintIconBadge: {
    width: 58,
    height: 58,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
