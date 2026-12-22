import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Edit3, Lock, Plus, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppButton,
  AppCard,
  AppHeader,
  AppInput,
  AppText,
  ConfirmModal,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../components';
import { normalizeApiError } from '../../../services/apiClient';
import {
  useCreatePersonalCategoryMutation,
  useDeletePersonalCategoryMutation,
  usePersonalCategories,
  useUpdatePersonalCategoryMutation,
} from '../../../services/hooks';
import { colors, radius, spacing, touchTarget } from '../../../theme';
import { PersonalTaskCategoryRecord } from '../../../types/domain';

const COLOR_SWATCHES = [
  '#75816B',
  '#A66B52',
  '#B68A49',
  '#64816A',
  '#55614C',
  '#8E543B',
  '#77766E',
];

const ICON_OPTIONS = [
  'folder',
  'book-open',
  'heart',
  'lightbulb',
  'calendar',
  'repeat',
  'briefcase',
  'user',
];

export const PersonalCategoriesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const {
    data: categories,
    isLoading,
    error,
    refetch,
  } = usePersonalCategories();

  const createMutation = useCreatePersonalCategoryMutation();
  const updateMutation = useUpdatePersonalCategoryMutation();
  const deleteMutation = useDeletePersonalCategoryMutation();

  const [editingCat, setEditingCat] =
    useState<PersonalTaskCategoryRecord | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLOR_SWATCHES[0]);
  const [icon, setIcon] = useState(ICON_OPTIONS[0]);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<PersonalTaskCategoryRecord | null>(null);

  const resetForm = () => {
    setEditingCat(null);
    setName('');
    setColor(COLOR_SWATCHES[0]);
    setIcon(ICON_OPTIONS[0]);
    setFormError(null);
  };

  const startEdit = (cat: PersonalTaskCategoryRecord) => {
    setEditingCat(cat);
    setName(cat.name);
    setColor(cat.color);
    setIcon(cat.icon);
    setFormError(null);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Category name is required.');
      return;
    }
    setFormError(null);

    try {
      if (editingCat) {
        await updateMutation.mutateAsync({
          id: editingCat.id,
          payload: { name: trimmed, color, icon },
        });
      } else {
        await createMutation.mutateAsync({ name: trimmed, color, icon });
      }
      resetForm();
    } catch (err) {
      setFormError(normalizeApiError(err).message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    setDeleteTarget(null);
    setFormError(null);
    try {
      await deleteMutation.mutateAsync(targetId);
      if (editingCat?.id === targetId) {
        resetForm();
      }
    } catch (err) {
      setFormError(normalizeApiError(err).message);
    }
  };

  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <AppHeader
        title="Personal Categories"
        subtitle="Organize your personal work"
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.lg },
          ]}>
        <AppCard variant="surface" style={styles.formCard}>
          <AppText variant="h2" style={styles.formHeading}>
            {editingCat ? `Edit "${editingCat.name}"` : 'New Category'}
          </AppText>

          <AppInput
            label="Category Name"
            placeholder="e.g. Research, Fitness"
            value={name}
            onChangeText={val => {
              setName(val);
              setFormError(null);
            }}
            maxLength={60}
            error={formError ?? undefined}
          />

          <AppText variant="caption" style={styles.label}>
            Accent Color
          </AppText>
          <View style={styles.swatchesRow}>
            {COLOR_SWATCHES.map(hex => (
              <Pressable
                key={hex}
                onPress={() => setColor(hex)}
                style={[
                  styles.swatch,
                  { backgroundColor: hex },
                  color === hex && styles.swatchSelected,
                ]}
              />
            ))}
          </View>

          <AppText variant="caption" style={styles.label}>
            Icon Tag
          </AppText>
          <View style={styles.iconRow}>
            {ICON_OPTIONS.map(ic => (
              <Pressable
                key={ic}
                onPress={() => setIcon(ic)}
                style={[
                  styles.iconChip,
                  icon === ic && styles.iconChipSelected,
                ]}>
                <AppText
                  variant="micro"
                  color={icon === ic ? 'accentPrimary' : 'textSecondary'}>
                  {ic}
                </AppText>
              </Pressable>
            ))}
          </View>

          <View style={styles.formActions}>
            {editingCat ? (
              <AppButton
                label="Cancel Edit"
                variant="secondary"
                onPress={resetForm}
                style={styles.halfBtn}
              />
            ) : null}
            <AppButton
              label={editingCat ? 'Save Category' : 'Add Category'}
              loading={createMutation.isPending || updateMutation.isPending}
              leftIcon={
                !editingCat ? (
                  <Plus size={16} color={colors.surface} strokeWidth={2} />
                ) : undefined
              }
              onPress={handleSave}
              style={editingCat ? styles.halfBtn : undefined}
            />
          </View>
        </AppCard>

        <AppText variant="h2" style={styles.listHeading}>
          Your Categories ({categories?.length ?? 0})
        </AppText>

        {isLoading ? (
          <LoadingState rows={3} />
        ) : error ? (
          <ErrorState
            title="Could not load categories"
            message="Tap retry to reload your personal categories."
            onRetry={refetch}
          />
        ) : (categories ?? []).length === 0 ? (
          <EmptyState
            title="No categories yet"
            description="Create a category above to organize your personal tasks."
          />
        ) : (
          <View style={styles.list}>
            {(categories ?? []).map(cat => (
              <View key={cat.id} style={styles.row}>
                <View style={[styles.colorDot, { backgroundColor: cat.color }]} />
                <View style={styles.rowMain}>
                  <View style={styles.rowTitle}>
                    <AppText variant="bodyMedium">{cat.name}</AppText>
                    {cat.isDefault ? (
                      <View style={styles.defaultBadge}>
                        <Lock
                          size={10}
                          color={colors.textSecondary}
                          strokeWidth={2}
                        />
                        <AppText
                          variant="micro"
                          color="textSecondary"
                          style={styles.defaultText}>
                          Default
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <AppText variant="micro" color="textSecondary">
                    Icon: {cat.icon}
                  </AppText>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${cat.name}`}
                  onPress={() => startEdit(cat)}
                  style={styles.rowIconBtn}>
                  <Edit3 size={16} color={colors.textPrimary} strokeWidth={1.75} />
                </Pressable>

                {!cat.isDefault ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${cat.name}`}
                    onPress={() => setDeleteTarget(cat)}
                    style={styles.rowIconBtn}>
                    <Trash2 size={16} color={colors.error} strokeWidth={1.75} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        )}
        </ScrollView>
      </KeyboardAvoidingView>

      <ConfirmModal
        visible={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.name ?? ''}"?`}
        message="Existing personal tasks using this category will stay intact as Uncategorized."
        confirmLabel="Delete Category"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  content: { padding: spacing.lg },
  formCard: { marginBottom: spacing.lg },
  formHeading: { marginBottom: spacing.sm },
  label: { marginTop: spacing.sm, marginBottom: spacing.xs },
  swatchesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: colors.transparent,
  },
  swatchSelected: {
    borderColor: colors.textPrimary,
    transform: [{ scale: 1.1 }],
  },
  iconRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  iconChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSecondary,
  },
  iconChipSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentSoft,
  },
  formActions: { flexDirection: 'row', gap: spacing.sm },
  halfBtn: { flex: 1 },
  listHeading: { marginBottom: spacing.sm },
  list: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  colorDot: {
    width: 14,
    height: 14,
    borderRadius: radius.full,
    marginRight: spacing.sm,
  },
  rowMain: { flex: 1 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  defaultBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: colors.bgSecondary,
  },
  defaultText: { marginLeft: 3 },
  rowIconBtn: {
    minWidth: touchTarget.minHeight,
    minHeight: touchTarget.minHeight,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
