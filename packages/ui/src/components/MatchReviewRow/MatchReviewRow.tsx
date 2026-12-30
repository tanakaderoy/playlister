import { useRef } from 'react';
import { LayoutAnimation, StyleSheet, useWindowDimensions, View } from 'react-native';
import { formatTrackDuration } from '../../format';
import {
  chosenCandidate,
  diffFields,
  type MatchCandidate,
  type MatchDecision,
  reviewLabel,
} from '../../review';
import { SERVICE_META, type ServiceId } from '../../status';
import { useTheme } from '../../theme/ThemeProvider';
import { useReducedMotion } from '../../theme/useReducedMotion';
import { breakpoints, duration, layout, radii, space, typography } from '../../tokens';
import { Button } from '../Button';
import { Card } from '../Card';
import { Icon } from '../Icon';
import { IconButton } from '../IconButton';
import { Artwork } from '../internal/artwork';
import { MatchStatusChip } from '../MatchStatusChip';
import { ServiceBadge } from '../ServiceBadge';
import { Text } from '../Text';

export interface MatchReviewRowProps {
  source: {
    title: string;
    artist: string;
    album?: string;
    durationMs?: number;
    artworkUrl?: string;
    service: ServiceId;
  };
  target: ServiceId;
  candidate?: MatchCandidate; // undefined => not found
  alternatives?: MatchCandidate[]; // up to 5, shown in Sheet
  decision?: MatchDecision;
  onAccept: () => void;
  onPickAlternative: () => void; // opens Sheet listing alternatives + search field
  onSkip: () => void;
  onUndo?: () => void;
  index?: number; // with `total`: "Track 3 of 14" in the accessibility label
  total?: number;
  /**
   * For the detail pane of a list/detail layout, whose width the window's says nothing about:
   * always a card, with the two tracks side by side where there is room.
   */
  layout?: 'detail';
  testID?: string;
}

const DECIDED_HEIGHT = 56;
const WIDE_MIN_HEIGHT = 88;
const ARROW_WIDTH = 24;
/** Below this each track of the detail layout takes a line of its own. */
const DETAIL_BLOCK_WIDTH = 240;

const SKIP_LABEL = 'Skip this track';
const OTHER_LABEL = 'Other match for this track';
const ACCEPT_LABEL = 'Use this match';
const SEARCH_LABEL = 'Search for a match';

/** "Other match…" when there is something to choose from, "Search…" when there is nothing. */
function findAction({ candidate, alternatives }: MatchReviewRowProps) {
  return candidate || alternatives?.length
    ? { label: 'Other match…', accessibilityLabel: OTHER_LABEL }
    : { label: 'Search…', accessibilityLabel: SEARCH_LABEL };
}

export function MatchReviewRow(props: MatchReviewRowProps) {
  const { source, candidate, decision, index, total, testID } = props;
  // The window width picks the layout: stacked card, row with icons, row with buttons.
  const { width } = useWindowDimensions();
  const wide = props.layout !== 'detail' && width >= breakpoints.md;
  useCollapseAnimation(decision !== undefined);

  let content = wide ? (
    <WideRow {...props} textActions={width >= layout.wideMaxWidth} />
  ) : (
    <StackedCard {...props} />
  );
  if (decision !== undefined) {
    const row = <DecidedRow {...props} decision={decision} />;
    content = wide ? row : <Card padding="none">{row}</Card>;
  }

  return (
    // Not `accessible`: that would merge the buttons into the group on native.
    <View role="group" aria-label={reviewLabel(source, candidate, index, total)} testID={testID}>
      {content}
    </View>
  );
}

/** Animates the height change into and out of the decided state (native only). */
function useCollapseAnimation(collapsed: boolean) {
  const reducedMotion = useReducedMotion();
  const previous = useRef(collapsed);

  // LayoutAnimation has to be configured before the new layout is committed, so not in an effect.
  if (previous.current !== collapsed) {
    previous.current = collapsed;
    if (!reducedMotion) {
      LayoutAnimation.configureNext(
        LayoutAnimation.create(duration.base, 'easeInEaseOut', 'opacity'),
      );
    }
  }
}

function StackedCard(props: MatchReviewRowProps) {
  const { source, target, candidate, onAccept, onPickAlternative, onSkip, layout: variant } = props;
  const detail = variant === 'detail';
  const actionStyle = [styles.action, candidate && styles.fittedAction];
  return (
    <Card padding="lg">
      {/* The badge aligns itself to the start of its parent. */}
      <View style={styles.header}>
        <StatusChip candidate={candidate} />
        <View>
          <ServiceBadge service={target} size="sm" />
        </View>
      </View>

      <View style={[styles.blocks, detail && styles.sideBySide]}>
        <View style={detail && styles.block}>
          <SourceBlock source={source} />
        </View>
        <View style={detail && styles.block}>
          <CandidateBlock source={source} target={target} candidate={candidate} />
        </View>
      </View>

      <View style={styles.actions}>
        <View style={actionStyle}>
          <Button
            label="Skip"
            accessibilityLabel={SKIP_LABEL}
            variant="secondary"
            size="sm"
            fullWidth
            onPress={onSkip}
          />
        </View>
        {candidate ? (
          <>
            <View style={actionStyle}>
              <Button
                label="Other match…"
                accessibilityLabel={OTHER_LABEL}
                variant="secondary"
                size="sm"
                fullWidth
                onPress={onPickAlternative}
              />
            </View>
            <View style={actionStyle}>
              <Button
                label="Use this"
                accessibilityLabel={ACCEPT_LABEL}
                size="sm"
                fullWidth
                onPress={onAccept}
              />
            </View>
          </>
        ) : (
          <View style={styles.action}>
            <Button {...findAction(props)} size="sm" fullWidth onPress={onPickAlternative} />
          </View>
        )}
      </View>
    </Card>
  );
}

function WideRow(props: MatchReviewRowProps & { textActions: boolean }) {
  const { source, target, candidate, onAccept, onPickAlternative, onSkip, textActions } = props;
  return (
    <View style={styles.wide}>
      <View style={styles.column}>
        <SourceBlock source={source} />
      </View>
      <View style={styles.arrow} aria-hidden>
        <Icon name="arrow-right" size={20} color="textMuted" />
      </View>
      <View style={styles.column}>
        <CandidateBlock source={source} target={target} candidate={candidate} />
      </View>
      <StatusChip candidate={candidate} />
      <View style={styles.wideActions}>
        {textActions ? (
          <>
            {candidate ? (
              <>
                <Button
                  label="Use this"
                  accessibilityLabel={ACCEPT_LABEL}
                  size="sm"
                  onPress={onAccept}
                />
                <Button
                  label="Other match…"
                  accessibilityLabel={OTHER_LABEL}
                  variant="secondary"
                  size="sm"
                  onPress={onPickAlternative}
                />
              </>
            ) : (
              <Button {...findAction(props)} size="sm" onPress={onPickAlternative} />
            )}
            <Button
              label="Skip"
              accessibilityLabel={SKIP_LABEL}
              variant="secondary"
              size="sm"
              onPress={onSkip}
            />
          </>
        ) : (
          <>
            {candidate ? (
              <IconButton
                icon="check"
                accessibilityLabel={ACCEPT_LABEL}
                variant="primary"
                onPress={onAccept}
              />
            ) : null}
            <IconButton
              icon="search"
              accessibilityLabel={findAction(props).accessibilityLabel}
              onPress={onPickAlternative}
            />
            <IconButton icon="skip-forward" accessibilityLabel={SKIP_LABEL} onPress={onSkip} />
          </>
        )}
      </View>
    </View>
  );
}

/** In a View of its own, because the chip aligns itself to the start of its parent. */
function StatusChip({ candidate }: Pick<MatchReviewRowProps, 'candidate'>) {
  return (
    <View>
      {candidate ? (
        <MatchStatusChip status="low" confidence={candidate.confidence} />
      ) : (
        <MatchStatusChip status="notFound" />
      )}
    </View>
  );
}

function DecidedRow({
  candidate,
  alternatives,
  decision,
  onUndo,
}: MatchReviewRowProps & { decision: MatchDecision }) {
  const skipped = decision === 'skipped';
  const chosen = skipped ? undefined : chosenCandidate(decision, candidate, alternatives);

  return (
    <View style={styles.decided}>
      <Icon
        name={skipped ? 'minus-circle' : 'check-circle'}
        size={20}
        color={skipped ? 'textMuted' : 'success'}
      />
      <View style={styles.column}>
        <Text numberOfLines={1}>
          {skipped ? (
            'Skipped'
          ) : chosen && !chosen.artist ? (
            'Using the match from an earlier transfer'
          ) : chosen ? (
            <>
              Using <Text style={styles.italic}>{chosen.title}</Text> by {chosen.artist}
            </>
          ) : (
            // A pick from the Sheet's search is in neither `candidate` nor `alternatives`.
            'Using your pick'
          )}
        </Text>
      </View>
      {onUndo ? <Button label="Undo" variant="ghost" size="sm" onPress={onUndo} /> : null}
    </View>
  );
}

function SourceBlock({ source }: Pick<MatchReviewRowProps, 'source'>) {
  return (
    <TrackBlock
      heading={`FROM ${SERVICE_META[source.service].name.toUpperCase()}`}
      track={source}
    />
  );
}

function CandidateBlock({
  source,
  target,
  candidate,
}: Pick<MatchReviewRowProps, 'source' | 'target' | 'candidate'>) {
  const { colors } = useTheme();
  const { name } = SERVICE_META[target];

  return (
    <View style={[styles.candidate, { backgroundColor: colors.surfaceSunken }]}>
      {candidate ? (
        <TrackBlock
          heading={`BEST MATCH ON ${name.toUpperCase()}`}
          track={candidate}
          differs={diffFields(source, candidate)}
        />
      ) : (
        <Text variant="footnote" color="textMuted">{`No match on ${name}.`}</Text>
      )}
    </View>
  );
}

/** Text wraps instead of truncating: the difference between two tracks is often at the end. */
function TrackBlock({
  heading,
  track,
  differs,
}: {
  heading: string;
  track: {
    title: string;
    artist: string;
    album?: string;
    durationMs?: number;
    artworkUrl?: string;
  };
  differs?: { artist: boolean; duration: boolean };
}) {
  const time = formatTrackDuration(track.durationMs);

  return (
    <View style={styles.track}>
      <Artwork size="sm" url={track.artworkUrl} />
      <View style={styles.column}>
        <Text variant="overline" color="textMuted">
          {heading}
        </Text>
        <Text variant="bodyStrong">{track.title}</Text>
        {track.artist ? (
          <Text variant="footnote" color="textMuted">
            <MetaPart differs={differs?.artist}>{track.artist}</MetaPart>
            {track.album ? ` · ${track.album}` : null}
            {time ? (
              <>
                {' · '}
                <MetaPart differs={differs?.duration}>{time}</MetaPart>
              </>
            ) : null}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function MetaPart({ differs, children }: { differs?: boolean; children: string }) {
  if (!differs) return children;
  return (
    <Text variant="footnote" color="warning" style={styles.differs}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  blocks: { marginTop: space.md, gap: space.sm },
  sideBySide: { flexDirection: 'row', flexWrap: 'wrap' },
  block: { flexGrow: 1, flexBasis: DETAIL_BLOCK_WIDTH },
  track: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  candidate: { borderRadius: radii.md, padding: space.md },
  actions: { flexDirection: 'row', marginTop: space.md, gap: space.sm },
  action: { flex: 1, minWidth: 0 },
  // Three equal widths truncate "Other match…" on a phone, so these start from their label.
  fittedAction: { flexBasis: 'auto' },
  wide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: WIDE_MIN_HEIGHT,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  column: { flex: 1, minWidth: 0 },
  arrow: { width: ARROW_WIDTH, alignItems: 'center' },
  wideActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  decided: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    height: DECIDED_HEIGHT,
    paddingHorizontal: space.lg,
  },
  italic: { fontStyle: 'italic' },
  differs: { fontWeight: typography.bodyStrong.fontWeight },
});
