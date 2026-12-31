import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { FONTS } from '../theme/fonts';

export function StoriesBar({
  profile,
  ownGroup,
  otherGroups = [],
  theme,
  onOpenAddStory,
  onOpenStoryGroup,
}) {
  const hasOwnStories = Boolean(ownGroup && ownGroup.stories.length > 0);
  const allGroups = ownGroup ? [ownGroup, ...otherGroups] : otherGroups;

  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator={false}
      style={styles.bar}
      contentContainerStyle={styles.barContent}
    >
      {/* Your Story */}
      <View style={styles.storyItem}>
        <Pressable
          onPress={() =>
            hasOwnStories ? onOpenStoryGroup(ownGroup, allGroups) : onOpenAddStory()
          }
          style={[
            styles.ringOuter,
            {
              borderColor: hasOwnStories ? theme.accent : theme.lineStrong,
              borderStyle: hasOwnStories ? 'solid' : 'dashed',
            },
          ]}
          accessibilityLabel={hasOwnStories ? 'View your story' : 'Add story'}
        >
          <Avatar
            person={{
              avatar: profile.avatar,
              avatar_url: profile.avatar_url,
              color: profile.color,
              name: profile.name,
            }}
            size={48}
            theme={theme}
          />
          <Pressable
            onPress={onOpenAddStory}
            hitSlop={6}
            style={[
              styles.addBadge,
              { backgroundColor: theme.accent, borderColor: theme.surface },
            ]}
            accessibilityLabel="Add to your story"
          >
            <Ionicons name="add" size={12} color="#ffffff" />
          </Pressable>
        </Pressable>
        <Text
          style={[styles.storyName, { color: theme.inkSecondary }]}
          numberOfLines={1}
        >
          Your story
        </Text>
      </View>

      {/* Community / Friends Stories */}
      {otherGroups.map((group) => {
        const ringColor = group.hasUnviewed ? theme.accent : theme.lineStrong;
        return (
          <Pressable
            key={group.author_id}
            onPress={() => onOpenStoryGroup(group, allGroups)}
            style={styles.storyItem}
            accessibilityLabel={`Open ${group.author_name}'s story`}
          >
            <View
              style={[
                styles.ringOuter,
                {
                  borderColor: ringColor,
                  borderWidth: group.hasUnviewed ? 2.5 : 1.5,
                },
              ]}
            >
              <Avatar
                person={{
                  avatar: group.author_avatar,
                  color: group.author_color,
                  name: group.author_name,
                }}
                size={48}
                theme={theme}
              />
            </View>
            <Text
              style={[
                styles.storyName,
                {
                  color: group.hasUnviewed ? theme.ink : theme.muted,
                  fontFamily: group.hasUnviewed ? FONTS.semibold : FONTS.medium,
                },
              ]}
              numberOfLines={1}
            >
              {group.author_name.split(' ')[0]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexGrow: 0,
    flexShrink: 0,
    minHeight: 96,
    marginTop: 8,
  },
  barContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 8,
    gap: 13,
  },
  storyItem: {
    alignItems: 'center',
    gap: 5,
    width: 60,
  },
  ringOuter: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  addBadge: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyName: {
    fontSize: 11,
    fontFamily: FONTS.medium,
  },
});
