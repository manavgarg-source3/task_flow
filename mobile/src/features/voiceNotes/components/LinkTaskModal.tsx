import React, { useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, Link2, X } from 'lucide-react-native';
import {
  AppButton,
  AppCard,
  AppInput,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
  SearchInput,
  StatusPill,
} from '../../../components';
import { useLinkableTasks } from '../../../services/hooks';
import { colors, radius, shadows, spacing } from '../../../theme';
import { VoiceNoteLinkableTask } from '../../../types/domain';

export interface LinkTaskModalProps {
  visible: boolean;
  voiceNoteId: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirmLink: (payload: {
    task: VoiceNoteLinkableTask;
    contextNote?: string;
  }) => void;
}

export const LinkTaskModal: React.FC<LinkTaskModalProps> = ({
  visible,
  voiceNoteId,
  isSubmitting = false,
  onClose,
  onConfirmLink,
}) => {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [selectedTask, setSelectedTask] =
    useState<VoiceNoteLinkableTask | null>(null);
  const [contextNote, setContextNote] = useState('');

  const {
    data: tasks = [],
    isLoading,
    error,
    refetch,
  } = useLinkableTasks(voiceNoteId, search, visible);

  const handleClose = () => {
    setSelectedTask(null);
    setContextNote('');
    setSearch('');
    onClose();
  };

  const handleConfirm = () => {
    if (!selectedTask || selectedTask.alreadyLinked) return;
    const cleanContext = contextNote.trim();
    onConfirmLink({
      task: selectedTask,
      contextNote: cleanContext.length > 0 ? cleanContext : undefined,
    });
    setSelectedTask(null);
    setContextNote('');
    setSearch('');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            shadows.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) },
          ]}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Link2 size={18} color={colors.accentPrimary} strokeWidth={1.75} />
              <AppText variant="h2">Link Voice Note to Task</AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Link Task modal"
              onPress={handleClose}
              hitSlop={8}>
              <X size={20} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
          </View>

          <AppText variant="caption" color="textSecondary">
            Linking remains private to you by default until you explicitly
            choose to share.
          </AppText>

          <SearchInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search authorized tasks by title or team..."
          />

          <View style={styles.listWrap}>
            {isLoading ? (
              <LoadingState rows={3} />
            ) : error ? (
              <ErrorState
                title="Unable to Load Tasks"
                message={
                  error instanceof Error
                    ? error.message
                    : 'Could not load authorized tasks.'
                }
                onRetry={() => refetch()}
              />
            ) : (
              <FlatList
                data={tasks}
                keyExtractor={item => item.id}
                contentContainerStyle={styles.listContent}
                renderItem={({ item }) => {
                  const isSelected = selectedTask?.id === item.id;
                  return (
                    <AppCard
                      variant={isSelected ? 'sand' : 'surface'}
                      onPress={
                        item.alreadyLinked
                          ? undefined
                          : () => setSelectedTask(item)
                      }
                      style={{
                        ...styles.taskItem,
                        ...(isSelected ? styles.taskItemSelected : {}),
                        ...(item.alreadyLinked ? styles.taskItemDisabled : {}),
                      }}>
                      <View style={styles.taskRowTop}>
                        <AppText
                          variant="bodyMedium"
                          numberOfLines={1}
                          style={styles.flexOne}>
                          {item.title}
                        </AppText>
                        <StatusPill status={item.status} />
                      </View>
                      <View style={styles.taskMetaRow}>
                        <AppText variant="micro" color="textSecondary">
                          Ref #{item.id.slice(0, 8)}
                          {item.sourceTeamName
                            ? ` · ${item.sourceTeamName}`
                            : ''}
                        </AppText>
                        {item.alreadyLinked ? (
                          <AppText variant="micro" color="accentSage">
                            Already linked
                          </AppText>
                        ) : isSelected ? (
                          <CheckCircle2
                            size={16}
                            color={colors.accentPrimary}
                            strokeWidth={2}
                          />
                        ) : null}
                      </View>
                    </AppCard>
                  );
                }}
                ListEmptyComponent={
                  <EmptyState
                    title="No Authorized Tasks Found"
                    description={
                      search.trim()
                        ? 'Try a different task title or clear your search.'
                        : 'You have no active tasks available to link.'
                    }
                  />
                }
              />
            )}
          </View>

          <AppInput
            label="Context Note (Optional)"
            value={contextNote}
            onChangeText={setContextNote}
            placeholder="e.g., Client requirement discussion"
            maxLength={300}
            containerStyle={styles.contextInput}
          />

          <View style={styles.footerActions}>
            <AppButton
              label="Cancel"
              variant="secondary"
              fullWidth={false}
              onPress={handleClose}
              style={styles.footerBtn}
            />
            <AppButton
              label="Link Task"
              loading={isSubmitting}
              disabled={!selectedTask || selectedTask.alreadyLinked || isSubmitting}
              fullWidth={false}
              onPress={handleConfirm}
              style={styles.footerBtn}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.backdrop,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '88%',
    backgroundColor: colors.bgPrimary,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  listWrap: {
    maxHeight: 260,
    minHeight: 140,
  },
  listContent: {
    gap: spacing.xs,
    paddingVertical: spacing.xxs,
  },
  taskItem: {
    padding: spacing.sm,
    gap: 4,
  },
  taskItemSelected: {
    borderColor: colors.accentPrimary,
    borderWidth: 1.5,
  },
  taskItemDisabled: {
    opacity: 0.6,
  },
  taskRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  taskMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  contextInput: {
    marginBottom: 0,
  },
  footerActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  footerBtn: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
});
