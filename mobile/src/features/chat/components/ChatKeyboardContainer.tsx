import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface ChatKeyboardContainerProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Keeps the chat composer directly above the soft keyboard on both iOS and Android
 * (including Android 15/16 edge-to-edge devices where `adjustResize` no longer
 * shrinks the React root window, while avoiding double-padding on older Androids
 * where `adjustResize` still resizes the window).
 */
export const ChatKeyboardContainer: React.FC<ChatKeyboardContainerProps> = ({
  children,
  style,
}) => {
  const insets = useSafeAreaInsets();
  const [androidExtraPadding, setAndroidExtraPadding] = useState(0);
  const maxHeightRef = useRef(0);
  const currentHeightRef = useRef(0);
  const keyboardHeightRef = useRef(0);

  const recomputeAndroidPadding = useCallback(() => {
    const kbHeight = keyboardHeightRef.current;
    if (kbHeight <= 0) {
      setAndroidExtraPadding(0);
      return;
    }
    const alreadyShrunk = Math.max(
      0,
      maxHeightRef.current - currentHeightRef.current,
    );
    const needed = Math.max(0, kbHeight - alreadyShrunk - insets.bottom);
    setAndroidExtraPadding(needed);
  }, [insets.bottom]);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    const showSub = Keyboard.addListener('keyboardDidShow', event => {
      keyboardHeightRef.current = event.endCoordinates?.height ?? 0;
      recomputeAndroidPadding();
    });

    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      keyboardHeightRef.current = 0;
      setAndroidExtraPadding(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [recomputeAndroidPadding]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (Platform.OS !== 'android') {
        return;
      }
      const nextHeight = event.nativeEvent.layout.height;
      currentHeightRef.current = nextHeight;
      if (keyboardHeightRef.current === 0 && nextHeight > maxHeightRef.current) {
        maxHeightRef.current = nextHeight;
      }
      if (keyboardHeightRef.current > 0) {
        recomputeAndroidPadding();
      }
    },
    [recomputeAndroidPadding],
  );

  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView style={[styles.root, style]} behavior="padding">
        {children}
      </KeyboardAvoidingView>
    );
  }

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.root,
        style,
        androidExtraPadding > 0 ? { paddingBottom: androidExtraPadding } : null,
      ]}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
