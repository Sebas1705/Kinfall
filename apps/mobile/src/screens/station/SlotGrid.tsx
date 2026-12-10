// The station's 5x4 slot grid (slot = row * 5 + column, like the state's slots). A cell is a framed button whose
// face is the compact one of the web's small console: the module's name (soft-hyphenated, two lines that shrink to
// fit) or the word of an empty or locked slot, plus a mark in the corner for trouble: × offline, ! damaged,
// ○ short of crew (the legend is in the Details sheet). Level, health and crew are in its spoken name (the model's
// `label`) and in the Details sheet. The state is never colour alone: a locked cell is the flat disabled frame, the
// selected one wears the ornate plate and is `selected` for screen readers, an offline name is struck through.
//
// In the console the rows share the grid's height (each at least planMetrics.cellMinHeight); in the fallback the
// cells grow with their text.
import { softBreaks } from '@kinfall/core/models/softBreaks';
import type { SlotCell } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { fitText } from '../../ui/fitText';
import { FramePressable } from '../../ui/PixelFrame';
import { CELL_PAD_X, CELL_PAD_Y, GRID_COLUMNS, GRID_GAP, GRID_ROWS, MARK_BAND, MARK_RIGHT, MARK_SIZE, MARK_TOP, NAME_LINES, NAME_MIN_SCALE, NAME_SIZE } from './planMetrics';

/** The trouble mark of a cell, as on the web: × offline, else ! damaged and ○ short of crew (or nothing). */
export function cellMark(cell: SlotCell): string {
  if (cell.state !== 'module') return '';
  if (cell.offline) return '×';
  return `${cell.health! < 100 ? '!' : ''}${cell.crew! < cell.crewNeeded! ? '○' : ''}`;
}

/** The visible name of a cell: the module's, or the word of an empty or locked slot. */
export function cellName(cell: SlotCell): string {
  if (cell.state === 'module') return t(`station.module.${cell.moduleId}.name` as StationStringKey);
  return t(cell.state === 'empty' ? 'station.grid.empty' : 'station.grid.locked');
}

interface CellProps {
  cell: SlotCell;
  selected: boolean;
  onPress: (slot: number) => void;
  fixed: boolean;
  minHeight: number;
  ref?: Ref<ComponentRef<typeof View>>;
}

function Cell({ cell, selected, onPress, fixed, minHeight, ref }: CellProps) {
  const theme = useTheme();
  const locked = cell.state === 'locked';
  const mark = cellMark(cell);
  return (
    <FramePressable
      ref={ref}
      onPress={() => onPress(cell.slot)}
      disabled={locked}
      kind={selected ? 'plate' : 'button'}
      accessibilityLabel={cell.label}
      accessibilityState={{ disabled: locked, selected }}
      testID={`station-slot-${cell.slot}`}
      style={[styles.cell, { minHeight }]}
      padX={CELL_PAD_X}
      padY={CELL_PAD_Y}
    >
      {({ textColor, bodyColor }) => (
        <>
          {/* Hidden from readers: the cell's accessible name already says it. */}
          <AppText
            style={[
              styles.name,
              { color: cell.state === 'empty' ? theme.muted : textColor },
              cell.offline ? styles.struck : null,
              cell.state === 'module' ? styles.module : null,
              mark ? styles.underMark : null,
            ]}
            {...fitText(fixed, NAME_LINES, NAME_MIN_SCALE)}
            android_hyphenationFrequency="normal"
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {softBreaks(cellName(cell))}
          </AppText>
          {mark ? (
            <Text
              style={[styles.mark, { color: textColor, backgroundColor: bodyColor }]}
              allowFontScaling={false}
              importantForAccessibility="no"
              accessibilityElementsHidden
              testID={`station-slot-${cell.slot}-mark`}
            >
              {mark}
            </Text>
          ) : null}
        </>
      )}
    </FramePressable>
  );
}

export interface SlotGridProps {
  slots: SlotCell[];
  selected: number | null;
  onPress: (slot: number) => void;
  /** Console layout: the rows share the grid's height and the names keep to two lines. */
  fixed: boolean;
  /** Least height of a cell (planMetrics.cellMinHeight in the console, 48 dp in the fallback). */
  cellMinHeight: number;
  /** Ref of the selected cell, which gets the focus back when the build sheet closes. */
  selectedRef?: Ref<ComponentRef<typeof View>>;
}

export function SlotGrid({ slots, selected, onPress, fixed, cellMinHeight, selectedRef }: SlotGridProps) {
  const rows: SlotCell[][] = [];
  for (let r = 0; r < GRID_ROWS; r++) rows.push(slots.slice(r * GRID_COLUMNS, (r + 1) * GRID_COLUMNS));
  return (
    <View style={[styles.grid, fixed ? styles.gridFill : null]} testID="station-grid">
      {rows.map((row, r) => (
        <View key={r} style={[styles.row, fixed ? styles.rowFill : null, { minHeight: cellMinHeight }]}>
          {row.map((c) => (
            <Cell key={c.slot} ref={selected === c.slot ? selectedRef : undefined} cell={c} selected={selected === c.slot} onPress={onPress} fixed={fixed} minHeight={cellMinHeight} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: GRID_GAP },
  gridFill: { flex: 1 },
  row: { flexDirection: 'row', gap: GRID_GAP },
  rowFill: { flex: 1 },
  // The name stretches across the cell so the mark sits in its corner.
  cell: { flex: 1, alignItems: 'stretch', justifyContent: 'center' },
  name: { fontSize: NAME_SIZE, textAlign: 'center' },
  module: { fontWeight: '600' },
  struck: { textDecorationLine: 'line-through' },
  // The mark can lie on the frame's top border in the tightest cells (48 dp, 360x640 at text 130%), so it is
  // backed by the frame's body colour: its text colour keeps its contrast pair over the border's lines.
  mark: { position: 'absolute', top: MARK_TOP, right: MARK_RIGHT, fontSize: MARK_SIZE, lineHeight: MARK_SIZE, fontWeight: '700' },
  // Centred below the mark's band (see planMetrics.MARK_BAND).
  underMark: { marginTop: MARK_BAND },
});
