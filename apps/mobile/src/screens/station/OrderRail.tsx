// The plan's rail. Pinned on top: Orders left, the live message (the latest announcement, two lines, a polite live
// region) and End shift. Below, scrolling (in the console; the fallback's footer already scrolls): the selected
// slot and its orders (or Build here on an empty slot), the new-campaign hint, the event waiting for a response
// (what happens if nothing is done, or the response given, then the responses) and the station orders. Build
// orders are not listed: the build sheet offers them.
//
// An order is a framed button named by its label. A disabled one stays pressable (the session then announces its
// reason) but is disabled for screen readers, with the reason as its hint and as text under it; its label is muted.
// testIDs follow the index of the order in the snapshot's `actions`.
import type { SlotAction, StationModel } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';

import { useAnnounce } from '../../platform/announce';
import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { fitText } from '../../ui/fitText';
import { FramePressable } from '../../ui/PixelFrame';
import {
  GROUP_SIZE,
  MESSAGE_BORDER,
  MESSAGE_LINES,
  MESSAGE_MIN_SCALE,
  MESSAGE_SIZE,
  NOTE_SIZE,
  ORDER_SIZE,
  ORDERS_MIN_SCALE,
  ORDERS_SIZE,
  RAIL_GAP,
  RAIL_PAD,
  REASON_SIZE,
  messageBoxHeight,
} from './planMetrics';

/** Orders that belong to a slot (the rest are station-wide), as on the web. */
const SLOT_ORDERS = new Set(['upgrade', 'repair', 'assign', 'mode']);

export interface OrderRailProps {
  /** Opens the daily panel from the campaign, or returns to the campaign from a daily. */
  onSwitch: () => void;
  model: StationModel;
  actions: SlotAction[];
  selected: number | null;
  announcement: { n: number; text: string } | null;
  /** True while a sheet hides the plan from screen readers: the message line waits (see useWhenReadable). */
  covered: boolean;
  /** Ref of Build here, which gets the focus back when the build sheet it opened closes unbuilt. */
  buildRef?: Ref<ComponentRef<typeof View>>;
  /** Console layout: the pinned part keeps its planned size and the list scrolls inside the rail. */
  fixed: boolean;
  scale: number;
  onAct: (action: SlotAction) => void;
  onEndPlan: () => void;
  onBuild: (slot: number) => void;
}

/**
 * Announcements already spoken on iOS. Snapshot announcements are immutable, so the object itself is the
 * identity; kept outside the component so a re-mount (a console/fallback layout flip) does not speak it again.
 */
const spoken = new WeakSet<object>();

/** How long after a sheet closes the message line takes a new message. */
export const ANNOUNCE_SETTLE_MS = 500;

/**
 * The announcement to draw. Android speaks a live region when its content changes while it is in the accessibility
 * tree, so while a sheet covers the plan, and until ANNOUNCE_SETTLE_MS after it closed, the line keeps what it had:
 * the order that closed the sheet (a build) is then a change of a readable line, made after the focus has moved back.
 * An emptied line is applied at once (removing text says nothing).
 */
function useWhenReadable(announcement: OrderRailProps['announcement'], covered: boolean): OrderRailProps['announcement'] {
  const [settled, setSettled] = useState(!covered);
  useEffect(() => {
    if (covered) {
      setSettled(false);
      return undefined;
    }
    const timer = setTimeout(() => setSettled(true), ANNOUNCE_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [covered]);
  const drawn = useRef(announcement);
  if ((!covered && settled) || announcement === null) drawn.current = announcement;
  return drawn.current;
}

/** The latest announcement as a polite live region (a new `n` re-mounts the text, so a repeat is read again). */
function Message({ announcement, covered, fixed, scale }: { announcement: OrderRailProps['announcement']; covered: boolean; fixed: boolean; scale: number }) {
  const theme = useTheme();
  const text = announcement?.text ?? '';
  const drawn = useWhenReadable(announcement, covered);
  // iOS has no live regions: each announcement is spoken once.
  useAnnounce(announcement && !spoken.has(announcement) ? announcement.n : null, text);
  useEffect(() => {
    if (announcement) spoken.add(announcement);
  }, [announcement]);
  return (
    <View
      style={[styles.message, { borderColor: theme.border, backgroundColor: theme.surface }, fixed ? { height: messageBoxHeight(scale) } : null]}
      accessibilityLiveRegion="polite"
      testID="station-message"
    >
      {drawn ? (
        <AppText key={drawn.n} style={[styles.messageText, { color: theme.text }]} {...fitText(fixed, MESSAGE_LINES, MESSAGE_MIN_SCALE)}>
          {drawn.text}
        </AppText>
      ) : null}
    </View>
  );
}

function OrderItem({ action, index, onAct }: { action: SlotAction; index: number; onAct: (a: SlotAction) => void }) {
  const theme = useTheme();
  const off = !action.enabled;
  return (
    <View style={styles.item}>
      <FramePressable
        onPress={() => onAct(action)}
        accessibilityLabel={action.label}
        accessibilityHint={off ? (action.reason ?? undefined) : undefined}
        // Disabled for screen readers only: a press still announces the reason.
        accessibilityState={{ disabled: off }}
        testID={`station-order-${index}`}
        padX={4}
      >
        {({ textColor }) => <AppText style={[styles.order, { color: off ? theme.muted : textColor }]}>{action.label}</AppText>}
      </FramePressable>
      {off && action.reason ? (
        // Read as the button's hint; shown for everyone.
        <AppText
          style={[styles.reason, { color: theme.muted }]}
          importantForAccessibility="no"
          accessibilityElementsHidden
          testID={`station-order-${index}-reason`}
        >
          {action.reason}
        </AppText>
      ) : null}
    </View>
  );
}

function Group({ title, children, testID }: { title: string; children: ReactNode; testID: string }) {
  const theme = useTheme();
  return (
    <View style={styles.group} testID={testID}>
      <AppText style={[styles.groupTitle, { color: theme.text }]} accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

export function OrderRail({ model, actions, selected, announcement, covered, buildRef, fixed, scale, onAct, onEndPlan, onBuild, onSwitch }: OrderRailProps) {
  const theme = useTheme();
  const list = useRef<ScrollViewInstance>(null);
  // A new selection shows its orders from the top.
  useEffect(() => {
    list.current?.scrollTo({ y: 0, animated: false });
  }, [selected]);

  const indexed = actions.map((a, i) => [a, i] as const);
  const slotOrders = indexed.filter(([a]) => SLOT_ORDERS.has(a.order.type));
  const stationOrders = indexed.filter(([a]) => a.order.type === 'hull' || a.order.type === 'recruit');
  const responses = indexed.filter(([a]) => a.order.type === 'respond');
  const item = ([a, i]: readonly [SlotAction, number]) => <OrderItem key={i} action={a} index={i} onAct={onAct} />;
  const cell = selected === null ? undefined : model.slots[selected];

  const r = model.response;
  const chosen = r && r.chosen !== null ? r.options.find((o) => o.id === r.chosen)?.label : undefined;
  const note =
    chosen !== undefined
      ? t('station.response.chosen', { name: chosen })
      : r && responses.length > 0 && r.defaultOutcome !== null
        ? t('station.response.default', { name: r.defaultOutcome })
        : null;

  const body = (
    <View style={styles.list}>
      {cell ? (
        <AppText style={[styles.selected, { color: theme.text }]} testID="station-selected">
          {cell.label}
        </AppText>
      ) : null}
      {cell?.state === 'empty' ? <Button ref={buildRef} label={t('station.build.open')} onPress={() => onBuild(cell.slot)} testID="station-build-open" /> : null}
      {slotOrders.length > 0 ? (
        <Group title={t('station.actions.slot')} testID="station-slot-orders">
          {slotOrders.map(item)}
        </Group>
      ) : null}
      {model.hint !== null ? (
        <AppText style={[styles.note, { color: theme.text }]} testID="station-hint">
          {model.hint}
        </AppText>
      ) : null}
      {r ? (
        <Group title={t('station.response.heading', { event: r.event.name, n: r.event.severity })} testID="station-response">
          {note !== null ? <AppText style={[styles.note, { color: theme.text }]}>{note}</AppText> : null}
          {responses.map(item)}
        </Group>
      ) : null}
      {stationOrders.length > 0 ? (
        <Group title={t('station.actions.global')} testID="station-global-orders">
          {stationOrders.map(item)}
        </Group>
      ) : null}
      {/* Under the orders: the campaign leads to the daily challenge, a daily back to the campaign. */}
      <Button label={t(model.daily ? 'station.daily.back' : 'station.daily.title')} onPress={onSwitch} testID={model.daily ? 'station-daily-back' : 'station-daily-open'} />
    </View>
  );

  return (
    <View style={[styles.rail, fixed ? styles.railFill : null]} testID="station-rail">
      <AppText style={[styles.ordersLeft, { color: theme.text }]} {...fitText(fixed, 1, ORDERS_MIN_SCALE)} testID="station-orders-left">
        {t('station.orders', { n: model.orders })}
      </AppText>
      <Message announcement={announcement} covered={covered} fixed={fixed} scale={scale} />
      <Button
        label={t('station.order.endPlan')}
        onPress={onEndPlan}
        variant="primary"
        disabled={!model.canEndPlan}
        accessibilityHint={model.canEndPlan ? undefined : t('station.order.endPlanBlocked')}
        fit={fixed}
        testID="station-end-shift"
      />
      {fixed ? (
        <ScrollView ref={list} style={styles.scroll} contentContainerStyle={styles.scrollContent} testID="station-rail-scroll">
          {body}
        </ScrollView>
      ) : (
        body
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { padding: RAIL_PAD, gap: RAIL_GAP },
  railFill: { flex: 1, minHeight: 0 },
  ordersLeft: { fontSize: ORDERS_SIZE, fontWeight: '700' },
  message: { borderTopWidth: MESSAGE_BORDER, overflow: 'hidden', paddingHorizontal: 4 },
  messageText: { fontSize: MESSAGE_SIZE },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: RAIL_PAD },
  list: { gap: 8 },
  selected: { fontSize: NOTE_SIZE, fontWeight: '600' },
  note: { fontSize: NOTE_SIZE },
  group: { gap: 4 },
  groupTitle: { fontSize: GROUP_SIZE, fontWeight: '700' },
  item: { gap: 2 },
  order: { fontSize: ORDER_SIZE, fontWeight: '600' },
  reason: { fontSize: REASON_SIZE },
});
