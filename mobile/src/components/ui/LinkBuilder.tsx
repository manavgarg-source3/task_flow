import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Plus, Trash2 } from 'lucide-react-native';
import { colors, radius, spacing, touchTarget } from '../../theme';
import { validateExternalUrl } from '../../utils/urlValidator';
import { AppButton } from './AppButton';
import { AppInput } from './AppInput';
import { AppText } from './AppText';

export interface DraftLink {
  id: string;
  url: string;
  label: string;
}

export interface LinkBuilderProps {
  links: DraftLink[];
  onChange: (nextLinks: DraftLink[]) => void;
  title?: string;
  maxLinks?: number;
  allowLocalhostHttpInDev?: boolean;
}

export const LinkBuilder: React.FC<LinkBuilderProps> = ({
  links,
  onChange,
  title = 'Links',
  maxLinks = 10,
  allowLocalhostHttpInDev = false,
}) => {
  const handleAdd = () => {
    if (links.length >= maxLinks) {
      return;
    }
    onChange([
      ...links,
      { id: `${Date.now()}-${Math.random()}`, url: '', label: '' },
    ]);
  };

  const handleRemove = (id: string) => {
    onChange(links.filter(item => item.id !== id));
  };

  const handleUpdate = (id: string, field: 'url' | 'label', value: string) => {
    onChange(
      links.map(item => (item.id === id ? { ...item, [field]: value } : item)),
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <AppText
          variant="caption"
          color="textPrimary"
          style={styles.headerLabel}
          numberOfLines={2}>
          {title}
        </AppText>
        <AppText variant="micro" color="textSecondary" style={styles.counterLabel}>
          HTTPS only · {links.length}/{maxLinks}
        </AppText>
      </View>

      {links.map((item, index) => {
        const validation =
          item.url.trim().length > 0
            ? validateExternalUrl(item.url, { allowLocalhostHttpInDev })
            : { isValid: true };

        return (
          <View key={item.id} style={styles.linkGroup}>
            <View style={styles.linkGroupHeader}>
              <AppText variant="micro" color="textSecondary">
                Link {index + 1}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove link ${index + 1}`}
                onPress={() => handleRemove(item.id)}
                hitSlop={8}
                style={styles.removeButton}>
                <Trash2 size={16} color={colors.error} strokeWidth={1.75} />
              </Pressable>
            </View>

            <AppInput
              placeholder="https://drive.google.com/..."
              value={item.url}
              onChangeText={val => handleUpdate(item.id, 'url', val)}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              error={validation.isValid ? undefined : validation.error}
              containerStyle={styles.urlInput}
            />

            <AppInput
              placeholder="Optional label (e.g., Figma Prototype)"
              value={item.label}
              onChangeText={val => handleUpdate(item.id, 'label', val)}
              maxLength={120}
            />
          </View>
        );
      })}

      {links.length < maxLinks ? (
        <AppButton
          label="Add Link"
          variant="ghost"
          fullWidth={false}
          onPress={handleAdd}
          leftIcon={<Plus size={16} color={colors.accentPrimary} strokeWidth={2} />}
          style={styles.addButton}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  headerLabel: {
    fontWeight: '500',
    flex: 1,
    marginRight: spacing.xs,
  },
  counterLabel: {
    flexShrink: 0,
  },
  linkGroup: {
    backgroundColor: colors.bgSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  linkGroupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  removeButton: {
    minWidth: touchTarget.minHeight / 2,
    minHeight: touchTarget.minHeight / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urlInput: {
    marginBottom: spacing.xs,
  },
  addButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.xs,
  },
});
