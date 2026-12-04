// Modal sheet of the console layout: a bottom sheet in portrait and a side drawer (right) in
// landscape, chosen by the orientation of `useLayoutSpec`. It is an absolutely positioned view above
// the screen, not a RN `Modal`: a Modal is its own window, which would cut the screen (and its polite
// live region) off from the announcements while the sheet is open.
//
// HARD REQUIREMENTS FOR THE CALLER (Android has no real focus trap, so this is enforced by the caller):
//  (a) spread `useSheetBackdropProps(visible)` on the screen's root view, which must be a SIBLING of
//      the Sheet, never its parent (the sheet itself would be hidden otherwise);
//  (b) any polite live region that must keep announcing while the sheet is open (the battle log
//      line) must sit OUTSIDE that hidden root, because `no-hide-descendants` silences it.
// A tap outside closes it, except within `scrimArmMs` of opening (the build sheet, which opens under the finger).
// Android back closes it, focus moves to the title on open and back to
// `openerRef` on close, and there is no slide when reduce motion is on.
import { t } from '@kinfall/core/platform/i18n';
import type { ScreenId } from '@kinfall/core/layout/spec';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLang } from '../platform/LangContext';
import { useReducedMotion } from '../platform/motionSetting';
import { useTheme } from '../theme';
import { AppText } from './AppText';
import { Button } from './Button';
import { useLayoutSpec } from './useLayoutSpec';

/** The tallest the bottom sheet gets, as a share of the window height. */
export const SHEET_MAX_SHARE = 0.8;
/** Width of the side drawer as a share of the window width, capped at DRAWER_MAX dp. */
export const DRAWER_SHARE = 0.5;
export const DRAWER_MAX = 480;
const SLIDE_MS = 200;

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Pinned under the scrolling body, over Close (the build sheet's live line). */
  footer?: ReactNode;
  /** Only used to read the orientation from the layout contract; 'battle' when omitted. */
  screen?: ScreenId;
  /** The control that opened the sheet; it gets the focus back on close. */
  openerRef?: RefObject<unknown>;
  /**
   * A tap outside within this many ms of opening is ignored (a sheet that opens under the finger: the second tap of a
   * double tap lands on the scrim). Close and Android back always work at once. 0 (the default): no wait.
   */
  scrimArmMs?: number;
  testID?: string;
}

/** Props for the screen's root view: hides everything behind the sheet from screen readers while it is open. */
export function useSheetBackdropProps(visible: boolean): {
  importantForAccessibility: 'auto' | 'no-hide-descendants';
  accessibilityElementsHidden: boolean;
} {
  return {
    importantForAccessibility: visible ? 'no-hide-descendants' : 'auto',
    accessibilityElementsHidden: visible,
  };
}

function focusOn(target: unknown): void {
  if (target) AccessibilityInfo.sendAccessibilityEvent(target as never, 'focus');
}

export function Sheet({ visible, onClose, title, children, footer, screen = 'battle', openerRef, scrimArmMs = 0, testID = 'sheet' }: SheetProps) {
  useLang();
  const theme = useTheme();
  const { orientation } = useLayoutSpec(screen);
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const titleRef = useRef<ComponentRef<typeof AppText>>(null);
  const slide = useRef(new Animated.Value(0)).current;
  const wasVisible = useRef(false);
  const insets = useSafeAreaInsets();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [mounted, setMounted] = useState(visible);
  /** When this opening happened (performance.now), for scrimArmMs; null while closed. */
  const openedAt = useRef<number | null>(null);
  if (!visible) openedAt.current = null;
  else if (openedAt.current === null) openedAt.current = performance.now();
  const onScrim = () => {
    if (scrimArmMs > 0 && openedAt.current !== null && performance.now() - openedAt.current < scrimArmMs) return;
    onClose();
  };

  // Hardware back only while open.
  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  // A mid-slide unmount must not set state afterwards.
  useEffect(() => () => slide.stopAnimation(), [slide]);

  // Open: mount, slide in (or appear at once), focus the title. Close: slide out, then unmount.
  useEffect(() => {
    if (visible) {
      setMounted(true);
      slide.stopAnimation();
      if (reduceMotion) slide.setValue(1);
      else Animated.timing(slide, { toValue: 1, duration: SLIDE_MS, useNativeDriver: true }).start();
      focusOn(titleRef.current);
    } else if (wasVisible.current) {
      slide.stopAnimation();
      if (reduceMotion) {
        slide.setValue(0);
        setMounted(false);
      } else {
        Animated.timing(slide, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }).start(({ finished }) => {
          if (finished) setMounted(false);
        });
      }
      focusOn(openerRef?.current);
    }
    wasVisible.current = visible;
    // Deliberately only [visible]: reduceMotion changing mid-open must not replay the slide.
  }, [visible]);

  if (!visible && !mounted) return null;

  const landscape = orientation === 'landscape';
  const drawerWidth = Math.min(DRAWER_MAX, Math.round(width * DRAWER_SHARE));
  const offscreen = landscape ? drawerWidth : height;
  const translate = slide.interpolate({ inputRange: [0, 1], outputRange: [offscreen, 0] });
  const panelStyle = landscape
    ? [styles.drawer, { width: drawerWidth, paddingRight: 16 + insets.right, paddingBottom: insets.bottom, transform: [{ translateX: translate }] }]
    : [styles.bottom, { paddingBottom: 16 + insets.bottom, maxHeight: Math.round(height * SHEET_MAX_SHARE), transform: [{ translateY: translate }] }];

  return (
    <View
      style={[StyleSheet.absoluteFill, landscape ? styles.rowEnd : styles.colEnd]}
      pointerEvents="box-none"
      testID={`${testID}-root`}
      {...(Platform.OS === 'ios' ? { accessibilityViewIsModal: true } : {})}
    >
      {/* Tap outside closes (after scrimArmMs); the Close button is the accessible way, so the scrim is hidden from readers. */}
      <Pressable
        style={[StyleSheet.absoluteFill, styles.scrim]}
        onPress={onScrim}
        accessible={false}
        importantForAccessibility="no"
        testID={`${testID}-scrim`}
      />
      <Animated.View
        style={[panelStyle, { backgroundColor: theme.surface, borderColor: theme.border }]}
        accessibilityViewIsModal
        importantForAccessibility="yes"
        testID={testID}
      >
        <AppText ref={titleRef} accessible accessibilityRole="header" style={[styles.title, { color: theme.text }]} testID={`${testID}-title`}>
          {title}
        </AppText>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} testID={`${testID}-body`}>
          {children}
        </ScrollView>
        {footer}
        <Button label={t('sheet.close')} onPress={onClose} testID={`${testID}-close`} style={styles.close} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0,0,0,0.55)' },
  colEnd: { justifyContent: 'flex-end' },
  rowEnd: { flexDirection: 'row', justifyContent: 'flex-end' },
  bottom: { borderTopWidth: 2, padding: 16, gap: 12 },
  drawer: { borderLeftWidth: 2, padding: 16, gap: 12 },
  title: { fontSize: 18, fontWeight: '700' },
  body: { flexShrink: 1 },
  bodyContent: { gap: 8 },
  close: { minHeight: 48, alignSelf: 'stretch' },
});
