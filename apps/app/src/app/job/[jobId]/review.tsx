import { ProviderError, type SyncJob } from '@playlister/core';
import {
  Banner,
  BottomBar,
  Button,
  EmptyState,
  layout,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonRow,
  space,
  Text,
  TextField,
  useBreakpoint,
  useToast,
} from '@playlister/ui';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlternativesSheet, type Scored } from '../../../components/review/AlternativesSheet';
import { ReviewDetail } from '../../../components/review/ReviewDetail';
import {
  CompactList,
  type FocusRequest,
  focusFirstControl,
  MatchList,
  type RowAction,
  TrackList,
} from '../../../components/review/ReviewList';
import {
  acceptDecision,
  artistsOf,
  type ReviewItem,
  reviewItems,
  wasApplied,
} from '../../../components/review/toRowProps';
import { useJobs } from '../../../state/jobs';
import { type Decisions, useReview } from '../../../state/review';
import { runner } from '../../../sync/runner';
import { useJob } from '../../../sync/useJob';

type Filter = 'all' | 'review' | 'notFound';

const LIST_WIDTH = 380;
const NO_DECISIONS: Decisions = {};
const CLOSED = 'Review is closed for this transfer.';
const NOT_YET = 'You can review once matching finishes.';
const SHORTCUTS = 'j / ↓ next · k / ↑ previous · a use this · s skip · o other matches';

export default function MatchingReviewScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  // Keyed, so that nothing about one job carries over to another.
  return <ReviewScreen key={jobId} jobId={jobId} />;
}

/** Why nothing can be decided now, or undefined when the job is at the review. */
function closedReason(job: SyncJob): string | undefined {
  if (job.phase === 'awaiting_review') return undefined;
  if (job.reviewDone || job.phase === 'completed' || job.phase === 'cancelled') {
    return CLOSED;
  }
  if (!job.options.reviewBeforeApply) return 'This transfer runs without a review.';
  return NOT_YET;
}

function ReviewScreen({ jobId }: { jobId: string }) {
  const router = useRouter();
  const toast = useToast();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const bp = useBreakpoint();
  const wide = bp === 'lg' || bp === 'xl';
  const { job } = useJob(jobId);
  const loaded = useReview((state) => state.loaded);
  const decisions = useReview((state) => state.byJob[jobId]) ?? NO_DECISIONS;

  const [filter, setFilter] = useState<Filter>('review');
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState(false);
  const [sheetId, setSheetId] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [focus, setFocus] = useState<FocusRequest>();
  const [confirming, setConfirming] = useState(false);
  const detail = useRef<ComponentRef<typeof View>>(null);

  const items = useMemo(() => (job ? reviewItems(job) : { all: [], review: [] }), [job]);
  const notFound = useMemo(
    () => items.review.filter((item) => item.review === 'notFound'),
    [items],
  );
  const searched = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return items.all;
    return items.all.filter(({ source }) =>
      `${source.title} ${artistsOf(source)}`.toLowerCase().includes(text),
    );
  }, [items, query]);
  const visible = filter === 'all' ? searched : filter === 'review' ? items.review : notFound;
  const selected = visible.find((item) => item.id === selectedId) ?? visible[0];

  const closed = job ? closedReason(job) : undefined;
  const readOnly = closed !== undefined;
  const undecided = items.review.filter((item) => !decisions[item.id]);
  const decided = items.review.length - undecided.length;
  // What "Done reviewing" leaves out. Core adds the undecided low-confidence matches.
  const left = undecided.filter((item) => item.review === 'notFound').length;
  const assumed = undecided.length - left;

  // Once a job is past its review, the choices can no longer be applied.
  const over = closed === CLOSED;
  useEffect(() => {
    if (loaded && over && !confirming) useReview.getState().clear(jobId);
  }, [loaded, over, confirming, jobId]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/job/${jobId}`);
  }, [router, jobId]);

  // Read by callbacks that must stay the same between renders, so that rows are not re-rendered.
  const state = { visible, items, decisions, readOnly, confirming, wide, focused };
  const current = useRef(state);
  current.current = state;

  /** Stores a choice and moves on to the next track that still needs one. */
  const decide = useCallback(
    (item: ReviewItem, decision: Decisions[string], afterSheet?: boolean) => {
      useReview.getState().decide(jobId, { [item.id]: decision });
      const { visible: list, decisions: before, wide: split } = current.current;
      const at = list.findIndex((entry) => entry.id === item.id);
      const next = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].find(
        (entry) => entry.review && entry.id !== item.id && !before[entry.id],
      );
      if (!next) return;
      if (split) setSelectedId(next.id);
      setFocus({ id: next.id, afterSheet });
    },
    [jobId],
  );

  const onAction = useCallback(
    (id: string, action: RowAction) => {
      const { items: all, readOnly: locked, confirming: busy, wide: split } = current.current;
      const item = all.all.find((entry) => entry.id === id);
      if (!item || locked || busy) return;
      if (action === 'other') {
        if (!split) setSheetId(id);
        else {
          const node = detail.current?.parentNode as unknown as HTMLElement | null | undefined;
          node?.querySelector<HTMLElement>('[role="radio"], input')?.focus();
        }
      } else if (action === 'undo') {
        useReview.getState().undo(jobId, id);
        setFocus({ id });
      } else {
        const decision = action === 'skip' ? { kind: 'skip' as const } : acceptDecision(item.match);
        if (decision) decide(item, decision);
      }
    },
    [jobId, decide],
  );

  const pick = useCallback(
    (id: string, { track, score }: Scored, afterSheet?: boolean) => {
      const item = current.current.items.all.find((entry) => entry.id === id);
      if (item && !current.current.confirming) {
        decide(item, { kind: 'pick', track, score }, afterSheet);
      }
    },
    [decide],
  );

  // Wide: focus follows the decision into the detail column.
  useEffect(() => {
    if (wide && focus && detail.current) focusFirstControl(detail.current);
  }, [wide, focus]);

  // Keyboard shortcuts (web, wide).
  const selection = useRef(selected);
  selection.current = selected;
  useEffect(() => {
    if (Platform.OS !== 'web' || !wide) return;
    function onKeyDown(event: KeyboardEvent) {
      if (!current.current.focused || event.metaKey || event.ctrlKey || event.altKey) return;
      const element = event.target as HTMLElement;
      if (element.closest('[role="dialog"]')) return;
      if (element.closest('input, textarea')) {
        if (event.key === 'Escape') element.blur();
        return;
      }
      const item = selection.current;
      if (!item) return;
      const { visible: list, decisions: made } = current.current;
      const step =
        event.key === 'j' || event.key === 'ArrowDown'
          ? 1
          : event.key === 'k' || event.key === 'ArrowUp'
            ? -1
            : 0;
      if (step) {
        event.preventDefault();
        const at = list.findIndex((entry) => entry.id === item.id);
        const next = list[at + step];
        if (next) setSelectedId(next.id);
      } else if (event.key === 'o') {
        event.preventDefault();
        onAction(item.id, 'other');
      } else if ((event.key === 'a' || event.key === 's') && !event.repeat) {
        // A decision that was made is changed with Undo, not by a stray key.
        if (!item.review || made[item.id]) return;
        event.preventDefault();
        setSelectedId(item.id);
        onAction(item.id, event.key === 'a' ? 'accept' : 'skip');
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [wide, onAction]);

  function bulk(kind: 'skip' | 'accept') {
    setMenu(false);
    const chosen: Decisions = {};
    for (const item of undecided) {
      if (kind === 'skip') chosen[item.id] = { kind };
      else if (item.review === 'low') chosen[item.id] = { kind };
    }
    useReview.getState().decide(jobId, chosen);
  }

  /**
   * The runner's call resolves when the whole run ends, so this watches the job instead: it has
   * been confirmed once it leaves the review.
   */
  function confirm() {
    const sent = decisions;
    const skipped = left;
    let settled = false;
    const settle = () => {
      if (settled) return false;
      settled = true;
      unsubscribe();
      setConfirming(false);
      return true;
    };
    const notApplied = () =>
      toast.show({ message: "Your choices weren't applied.", tone: 'danger', durationMs: 6000 });
    const check = () => {
      const latest = useJobs.getState().jobs[jobId];
      if (!latest || latest.phase === 'awaiting_review' || !settle()) return;
      // Another tab, or "Finish without them", may have got there first.
      if (!wasApplied(latest, sent)) return notApplied();
      useReview.getState().clear(jobId);
      if (skipped > 0) {
        const tracks = skipped === 1 ? '1 track' : `${skipped} tracks`;
        toast.show({ message: `${tracks} skipped. You can review them from the result.` });
      }
      if (current.current.focused && mounted.current) goBack();
    };
    const unsubscribe = useJobs.subscribe(check);
    setConfirming(true);
    runner.confirmReview(jobId, sent).then(
      () => {
        check();
        if (settle()) notApplied();
      },
      (error: unknown) => {
        settle();
        const message =
          error instanceof ProviderError ? error.message : 'Something went wrong on our side.';
        toast.show({ message, tone: 'danger', durationMs: 6000 });
      },
    );
  }

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const bar =
    job && !readOnly && loaded ? (
      <BottomBar>
        <Button
          label={left > 0 ? `Done reviewing (${left} left skip)` : 'Done'}
          loading={confirming}
          onPress={confirm}
        />
      </BottomBar>
    ) : null;

  let content: React.ReactNode;
  if (job === undefined || !loaded) {
    content = (
      <View style={styles.stack}>
        <SkeletonRow variant="card" />
        <SkeletonRow variant="card" />
        <SkeletonRow variant="card" />
      </View>
    );
  } else if (job === null) {
    content = (
      <EmptyState
        icon="alert-circle"
        title="This transfer isn't on this device"
        action={{ label: 'Go home', onPress: () => router.replace('/') }}
      />
    );
  } else {
    const target = job.target.provider;
    const sheetItem = sheetId ? items.all.find((item) => item.id === sheetId) : undefined;
    let list: React.ReactNode;
    if (visible.length === 0) {
      list =
        filter === 'all' ? (
          <Text variant="footnote" color="textMuted" align="center">
            {query.trim() ? 'No tracks match your search.' : 'No tracks yet.'}
          </Text>
        ) : closed === NOT_YET ? (
          <Text variant="footnote" color="textMuted" align="center">
            Nothing to review so far.
          </Text>
        ) : (
          <EmptyState
            icon="check-circle"
            title="Nothing to review"
            body={
              items.review.length === 0
                ? 'Every track matched with high confidence.'
                : 'Every track has a match.'
            }
            action={{ label: 'Back to progress', onPress: goBack }}
          />
        );
    } else if (wide) {
      list = (
        <View style={styles.columns}>
          <View style={styles.aside}>
            <CompactList
              key={filter}
              items={visible}
              decisions={decisions}
              selectedId={selected?.id}
              onSelect={setSelectedId}
            />
          </View>
          {selected ? (
            <ReviewDetail
              item={selected}
              decision={decisions[selected.id]}
              target={target}
              readOnly={readOnly}
              cardRef={detail}
              onAction={onAction}
              onPick={pick}
            />
          ) : null}
        </View>
      );
    } else if (filter === 'all' || readOnly) {
      list = (
        <TrackList
          items={visible}
          decisions={decisions}
          onOpen={readOnly ? undefined : setSheetId}
        />
      );
    } else {
      list = (
        <MatchList
          key={filter}
          items={visible}
          decisions={decisions}
          target={target}
          focus={focus}
          onAction={onAction}
        />
      );
    }

    content = (
      <View
        style={[
          styles.page,
          // The list runs down to the bottom bar: the screen leaves more room than that needs.
          !wide && { marginBottom: -space.xxxl + insets.bottom },
        ]}
      >
        {closed ? <Banner tone="info" title={closed} /> : null}
        {readOnly ? null : (
          <View>
            <Text variant="subhead" color="textMuted" numeric>
              {`${decided} of ${items.review.length} decided`}
            </Text>
            {assumed > 0 ? (
              <Text variant="footnote" color="textMuted">
                {assumed === 1
                  ? '1 undecided match will be added as suggested.'
                  : `${assumed} undecided matches will be added as suggested.`}
              </Text>
            ) : null}
            {wide && Platform.OS === 'web' ? (
              <Text variant="footnote" color="textMuted">
                {SHORTCUTS}
              </Text>
            ) : null}
          </View>
        )}
        <SegmentedControl<Filter>
          accessibilityLabel="Filter tracks"
          value={filter}
          onChange={(next) => {
            setFilter(next);
            // Otherwise the list that comes back would take the focus again.
            setFocus(undefined);
          }}
          options={[
            { value: 'all', label: 'All', count: items.all.length },
            { value: 'review', label: 'Needs review', count: items.review.length },
            { value: 'notFound', label: 'Not found', count: notFound.length },
          ]}
        />
        {filter === 'all' ? (
          <TextField
            label="Search tracks"
            leadingIcon="search"
            value={query}
            onChangeText={setQuery}
          />
        ) : null}
        <View style={styles.list}>{list}</View>
        {/* From `lg` up the bar is part of the page, above the screen's own bottom padding. */}
        {wide ? bar : null}
        {sheetItem && !readOnly && !wide ? (
          <AlternativesSheet
            key={sheetItem.id}
            item={sheetItem}
            target={target}
            onClose={() => setSheetId(undefined)}
            onPick={(entry) => {
              setSheetId(undefined);
              pick(sheetItem.id, entry, true);
            }}
          />
        ) : null}
      </View>
    );
  }

  return (
    <>
      {/* `Screen` draws its own header. */}
      <Stack.Screen options={{ headerShown: false }} />
      <Screen
        title="Review matches"
        header={{
          title: 'Review matches',
          back: true,
          onBack: goBack,
          actions:
            job && !readOnly
              ? [
                  {
                    icon: 'more-horizontal',
                    accessibilityLabel: 'More',
                    onPress: () => setMenu(true),
                  },
                ]
              : undefined,
        }}
        width={wide ? 'wide' : 'content'}
        scroll={false}
        bottomBar={wide ? undefined : bar}
      >
        {content}
      </Screen>
      <Sheet visible={menu && !readOnly} onClose={() => setMenu(false)} title="More">
        <View style={styles.stack}>
          <Button
            variant="secondary"
            label="Accept all ≥ 70%"
            fullWidth
            disabled={assumed === 0 || confirming}
            onPress={() => bulk('accept')}
          />
          <Button
            variant="secondary"
            label="Skip all remaining"
            fullWidth
            disabled={undecided.length === 0 || confirming}
            onPress={() => bulk('skip')}
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  page: { flex: 1, minHeight: 0, gap: space.md },
  list: { flex: 1, minHeight: 0 },
  columns: { flex: 1, minHeight: 0, flexDirection: 'row', gap: space.xl },
  aside: { width: LIST_WIDTH, maxWidth: layout.contentMaxWidth, flexShrink: 1 },
});
