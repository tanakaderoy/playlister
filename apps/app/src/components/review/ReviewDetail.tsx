import type { ProviderId, ReviewDecision } from '@playlister/core';
import {
  Button,
  Card,
  MatchReviewRow,
  SectionHeading,
  space,
  Text,
  TrackRow,
} from '@playlister/ui';
import type { ComponentRef, Ref } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { serviceName } from '../job/phaseLabels';
import { AlternativesList, type Scored, useAlternatives } from './AlternativesSheet';
import type { RowAction } from './ReviewList';
import {
  artistsOf,
  type ReviewItem,
  subtitleOf,
  toCandidate,
  toRowProps,
  trackStatus,
} from './toRowProps';

/** The right column of the wide layout: the comparison, with the alternatives inline. */
export function ReviewDetail({
  item,
  decision,
  target,
  readOnly,
  cardRef,
  onAction,
  onPick,
}: {
  item: ReviewItem;
  decision: ReviewDecision | undefined;
  target: ProviderId;
  readOnly: boolean;
  cardRef: Ref<ComponentRef<typeof View>>;
  onAction: (id: string, action: RowAction) => void;
  onPick: (id: string, entry: Scored) => void;
}) {
  const { match, source } = item;
  const editable = !readOnly && !!match && match.reason !== 'unplayable';

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View ref={cardRef} collapsable={false}>
        {editable && item.review ? (
          <MatchReviewRow
            {...toRowProps(match, decision, target)}
            layout="detail"
            onAccept={() => onAction(item.id, 'accept')}
            onSkip={() => onAction(item.id, 'skip')}
            onUndo={() => onAction(item.id, 'undo')}
            onPickAlternative={() => onAction(item.id, 'other')}
          />
        ) : (
          <Summary item={item} decision={decision} target={target} onAction={onAction} />
        )}
      </View>
      {editable ? (
        <Picker
          key={source.id}
          item={item}
          target={target}
          onPick={(entry) => onPick(item.id, entry)}
        />
      ) : null}
    </ScrollView>
  );
}

/** A track that is not up for review: what it was matched with, if anything. */
function Summary({
  item,
  decision,
  target,
  onAction,
}: {
  item: ReviewItem;
  decision: ReviewDecision | undefined;
  target: ProviderId;
  onAction: (id: string, action: RowAction) => void;
}) {
  const { source, match } = item;
  const chosen =
    decision?.kind === 'pick'
      ? toCandidate(decision.track, decision.score ?? 1)
      : decision?.kind !== 'skip' && match?.target
        ? toCandidate(match.target, match.score)
        : undefined;

  return (
    <Card padding="none">
      <TrackRow
        title={source.title}
        artist={artistsOf(source)}
        durationMs={source.durationMs}
        {...trackStatus(item, decision)}
        showConfidence
      />
      <View style={styles.summary}>
        <Text variant="overline" color="textMuted">
          {`ON ${serviceName(target).toUpperCase()}`}
        </Text>
        {chosen ? (
          <Text>
            {chosen.title}
            {chosen.artist ? ` · ${chosen.artist}` : ''}
          </Text>
        ) : (
          <Text color="textMuted">
            {match?.reason === 'unplayable'
              ? `${subtitleOf(item)}. No other version was copied.`
              : decision?.kind === 'skip' || match?.skipped
                ? 'Skipped'
                : match
                  ? 'No match found.'
                  : 'Not matched yet.'}
          </Text>
        )}
        {decision ? (
          <View style={styles.undo}>
            <Button
              label="Undo"
              variant="ghost"
              size="sm"
              onPress={() => onAction(item.id, 'undo')}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

function Picker({
  item,
  target,
  onPick,
}: {
  item: ReviewItem;
  target: ProviderId;
  onPick: (entry: Scored) => void;
}) {
  const picker = useAlternatives(item, target);
  const { selected } = picker;

  return (
    <View>
      <SectionHeading title="Other matches" />
      <AlternativesList target={target} picker={picker} />
      <View style={styles.use}>
        <Button
          label="Use selected"
          variant="secondary"
          disabled={!selected}
          onPress={() => selected && onPick({ track: selected.track, score: selected.score })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, minWidth: 0 },
  content: { padding: space.xs, gap: space.lg },
  summary: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.xs },
  undo: { alignSelf: 'flex-start' },
  use: { alignSelf: 'flex-end', marginTop: space.md },
});
