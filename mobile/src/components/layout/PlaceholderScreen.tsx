import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, spacing } from '../../theme';
import { AppHeader } from './AppHeader';
import { EmptyState } from '../ui/EmptyState';
import { AppButton } from '../ui/AppButton';
import { useAppDispatch, useAppSelector } from '../../app/store';
import { signOut } from '../../features/auth/authSlice';

export interface PlaceholderScreenProps {
  title: string;
  subtitle?: string;
  description?: string;
  showSignOut?: boolean;
}

export const PlaceholderScreen: React.FC<PlaceholderScreenProps> = ({
  title,
  subtitle,
  description = 'This workspace screen is scaffolded for Phase 3.2 implementation.',
  showSignOut = false,
}) => {
  const dispatch = useAppDispatch();
  const user = useAppSelector(state => state.auth.user);

  return (
    <View style={styles.screen}>
      <AppHeader title={title} subtitle={subtitle ?? user?.fullName} />
      <View style={styles.body}>
        <EmptyState title={title} description={description} />
        {showSignOut ? (
          <View style={styles.signOutWrapper}>
            <AppButton
              label="Exit Preview Session"
              variant="secondary"
              onPress={() => dispatch(signOut())}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bgPrimary,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  signOutWrapper: {
    marginTop: spacing.md,
  },
});
