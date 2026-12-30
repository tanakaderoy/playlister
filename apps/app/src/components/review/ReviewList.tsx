import type { ProviderId, ReviewDecision } from '@playlister/core';
import {
  duration,
  interactionStyle,
  layout,
  MatchReviewRow,
  MatchStatusChip,
  radii,
  space,
  Text,
  TRACK_ROW_HEIGHT,
  TrackRow,
  useBreakpoint,
  useTheme,
} from '@playlister/ui';
import { type ComponentRef, memo, useCallback, useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  findNodeHandle,
  type ListRenderItem,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import type { Decisions } from '../../state/review';
import { artistsOf, type ReviewItem, toRowProps, trackStatus } from './toRowProps';

export type RowAction = 'accept' | 'skip' | 'undo' | 'other';

/** Where focus should go next. A new object is a new request. */
export interface FocusRequest {
  id: string;
  /** A sheet is closing: it takes focus back until its exit motion is over. */
  afterSheet?: boolean;
}

/** Web: the first button. Native: the card, for the screen reader. */
export function focusFirstControl(node: ComponentRef<typeof View>) {
  if (Platform.OS === 'web') {
    (node as unknown as HTMLElement).querySelector<HTMLElement>('button, [role="button"]')?.focus();
    return;
  }
  const handle = findNodeHandle(node);
  if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
}

const keyOf = (item: ReviewItem) => item.id;

const CardRow = memo(function CardRow({
  item,
  decision,
  target,
  index,
  total,
  grouped,
  register,
  onAction,
}: {
  item: ReviewItem;
  decision: ReviewDecision | undefined;
  target: ProviderId;
  index: number;
  total: number;
  grouped: boolean;
  register: (id: string, node: ComponentRef<typeof View> | null) => void;
  onAction: (id: string, action: RowAction) => void;
}) {
  const { colors } = useTheme();
  const ref = useCallback(
    (node: ComponentRef<typeof View> | null) => register(item.id, node),
    [register, item.id],
  );
  if (!item.match) return null;

  return (
    <View
      ref={ref}
      collapsable={false}
      style={
        grouped
          ? [
              styles.grouped,
              { backgroundColor: colors.surface, borderColor: colors.border },
              index === 0 && styles.first,
              index === total - 1 && styles.last,
            ]
          : styles.card
      }
    >
      <MatchReviewRow
        {...toRowProps(item.match, decision, target)}
        index={index + 1}
        total={total}
        onAccept={() => onAction(item.id, 'accept')}
        onSkip={() => onAction(item.id, 'skip')}
        onUndo={() => onAction(item.id, 'undo')}
        onPickAlternative={() => onAction(item.id, 'other')}
      />
    </View>
  );
});

/** The "Needs review" and "Not found" lists below `lg`. */
export function MatchList({
  items,
  decisions,
  target,
  focus,
  onAction,
}: {
  items: ReviewItem[];
  decisions: Decisions;
  target: ProviderId;
  focus: FocusRequest | undefined;
  onAction: (id: string, action: RowAction) => void;
}) {
  const grouped = useBreakpoint() !== 'sm';
  const list = useRef<FlatList<ReviewItem>>(null);
  const nodes = useRef(new Map<string, ComponentRef<typeof View>>());
  /** A row to focus as soon as the list has rendered it. */
  const awaited = useRef<string>(undefined);
  const latest = useRef(items);
  latest.current = items;

  const register = useCallback((id: string, node: ComponentRef<typeof View> | null) => {
    if (!node) {
      nodes.current.delete(id);
      return;
    }
    nodes.current.set(id, node);
    if (awaited.current !== id) return;
    awaited.current = undefined;
    // The row's buttons are not there until it has been laid out.
    requestAnimationFrame(() => focusFirstControl(node));
  }, []);

  useEffect(() => {
    if (!focus) return;
    const go = () => {
      const node = nodes.current.get(focus.id);
      if (node) {
        focusFirstControl(node);
        return;
      }
      const index = latest.current.findIndex((item) => item.id === focus.id);
      if (index < 0) return;
      awaited.current = focus.id;
      list.current?.scrollToIndex({ index });
    };
    const timer = setTimeout(go, focus.afterSheet ? duration.slow * 2 : 0);
    return () => clearTimeout(timer);
  }, [focus]);

  const renderItem: ListRenderItem<ReviewItem> = ({ item, index }) => (
    <CardRow
      item={item}
      decision={decisions[item.id]}
      target={target}
      index={index}
      total={items.length}
      grouped={grouped}
      register={register}
      onAction={onAction}
    />
  );

  return (
    <FlatList
      ref={list}
      data={items}
      keyExtractor={keyOf}
      renderItem={renderItem}
      extraData={decisions}
      initialNumToRender={8}
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        // Rows differ in height, so get close first and then ask again.
        list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
        setTimeout(() => list.current?.scrollToIndex({ index, animated: false }), 100);
      }}
      style={styles.fill}
    />
  );
}

const fixedLayout = (_data: unknown, index: number) => ({
  length: TRACK_ROW_HEIGHT,
  offset: TRACK_ROW_HEIGHT * index,
  index,
});

/** Every track as a TrackRow. Without `onOpen` the rows are read-only. */
export function TrackList({
  items,
  decisions,
  onOpen,
}: {
  items: ReviewItem[];
  decisions: Decisions;
  onOpen?: (id: string) => void;
}) {
  const { colors } = useTheme();

  const renderItem: ListRenderItem<ReviewItem> = ({ item }) => {
    const decision = decisions[item.id];
    const track = decision?.kind === 'pick' ? decision.track : item.source;
    // A local file or an unavailable track cannot be matched by hand either.
    const open = onOpen && item.match && item.match.reason !== 'unplayable';
    return (
      <View style={[styles.fixed, { backgroundColor: colors.surface }]}>
        <TrackRow
          title={item.source.title}
          artist={artistsOf(item.source)}
          durationMs={track.durationMs}
          {...trackStatus(item, decision)}
          showConfidence
          onPress={open ? () => onOpen(item.id) : undefined}
        />
      </View>
    );
  };

  return (
    <FlatList
      data={items}
      keyExtractor={keyOf}
      renderItem={renderItem}
      extraData={decisions}
      getItemLayout={fixedLayout}
      keyboardShouldPersistTaps="handled"
      style={styles.fill}
    />
  );
}

/** The left column of the wide layout. */
export function CompactList({
  items,
  decisions,
  selectedId,
  onSelect,
}: {
  items: ReviewItem[];
  decisions: Decisions;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const theme = useTheme();
  const { colors } = theme;
  const list = useRef<FlatList<ReviewItem>>(null);
  const nodes = useRef(new Map<string, ComponentRef<typeof View>>());
  const latest = useRef(items);
  latest.current = items;

  // The selection moves by keyboard too, and has to stay in view.
  useEffect(() => {
    if (!selectedId) return;
    const node = Platform.OS === 'web' ? nodes.current.get(selectedId) : undefined;
    if (node) {
      (node as unknown as HTMLElement).scrollIntoView({ block: 'nearest' });
      return;
    }
    const index = latest.current.findIndex((item) => item.id === selectedId);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0.5 });
  }, [selectedId]);

  const renderItem: ListRenderItem<ReviewItem> = ({ item }) => {
    const selected = item.id === selectedId;
    const status = trackStatus(item, decisions[item.id]);
    return (
      <Pressable
        ref={(node) => {
          if (node) nodes.current.set(item.id, node);
          else nodes.current.delete(item.id);
        }}
        role="button"
        aria-current={selected}
        accessibilityState={{ selected }}
        onPress={() => onSelect(item.id)}
        style={(state) => [
          styles.compact,
          interactionStyle(state, theme, { radius: radii.md }),
          selected && { backgroundColor: colors.primarySoft },
        ]}
      >
        <View style={styles.compactChip}>
          <MatchStatusChip {...status} />
        </View>
        <View style={styles.fill}>
          <Text numberOfLines={1}>{item.source.title}</Text>
          <Text variant="footnote" color="textMuted" numberOfLines={1}>
            {artistsOf(item.source)}
          </Text>
        </View>
      </Pressable>
    );
  };

  return (
    <FlatList
      ref={list}
      data={items}
      keyExtractor={keyOf}
      renderItem={renderItem}
      extraData={[decisions, selectedId]}
      getItemLayout={fixedLayout}
      style={styles.fill}
      contentContainerStyle={styles.compactContent}
    />
  );
}

const CHIP_COLUMN = 128;

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0, minHeight: 0 },
  card: { paddingBottom: space.md },
  grouped: { borderWidth: layout.borderWidth, borderTopWidth: 0 },
  first: {
    borderTopWidth: layout.borderWidth,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
  },
  last: { borderBottomLeftRadius: radii.lg, borderBottomRightRadius: radii.lg },
  fixed: { height: TRACK_ROW_HEIGHT, justifyContent: 'center' },
  compact: {
    height: TRACK_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
  },
  compactChip: { width: CHIP_COLUMN },
  // Room for the focus ring of the rows.
  compactContent: { padding: space.xs },
});
