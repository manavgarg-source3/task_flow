import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SmilePlus } from 'lucide-react-native';
import { AppText } from '../../../components';
import { colors, radius, spacing } from '../../../theme';
import { ChatMessageReactionGroup } from '../types/chatTypes';
import { ALLOWED_CHAT_REACTION_EMOJIS } from '../utils/chatHelpers';

export interface ReactionBarProps {
  reactions: ChatMessageReactionGroup[];
  currentUserId?: string;
  onToggleReaction: (emoji: string, currentlyReacted: boolean) => void;
  disabled?: boolean;
}

export function ReactionBar({
  reactions,
  currentUserId,
  onToggleReaction,
  disabled = false,
}: ReactionBarProps) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const hasReacted = (group: ChatMessageReactionGroup) =>
    Boolean(currentUserId && group.users.some(u => u.id === currentUserId));

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        {reactions.map(group => {
          const active = hasReacted(group);
          return (
            <Pressable
              key={group.emoji}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`Reaction ${group.emoji} ${group.count}`}
              onPress={() => onToggleReaction(group.emoji, active)}
              style={[styles.chip, active && styles.chipActive]}>
              <AppText variant="caption" color="textPrimary">
                {`${group.emoji} ${group.count}`}
              </AppText>
            </Pressable>
          );
        })}

        {!disabled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add reaction"
            onPress={() => setPickerOpen(v => !v)}
            style={styles.addBtn}>
            <SmilePlus size={14} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {pickerOpen && !disabled ? (
        <View style={styles.pickerRow}>
          {ALLOWED_CHAT_REACTION_EMOJIS.map(emoji => {
            const existing = reactions.find(r => r.emoji === emoji);
            const active = existing ? hasReacted(existing) : false;
            return (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={`React with ${emoji}`}
                onPress={() => {
                  onToggleReaction(emoji, active);
                  setPickerOpen(false);
                }}
                style={[styles.pickerItem, active && styles.chipActive]}>
                <AppText variant="body">{emoji}</AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: spacing.xxs,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  chip: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentPrimary,
  },
  addBtn: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xxs,
    marginTop: spacing.xs,
    padding: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pickerItem: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
});
