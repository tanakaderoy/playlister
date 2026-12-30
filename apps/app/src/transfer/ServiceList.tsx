import type { ProviderId } from '@playlister/core';
import { Card, Icon, ListRow, SERVICE_META, ServiceBadge } from '@playlister/ui';
import { View } from 'react-native';
import { toServiceId } from '../lib/services';

export interface ServiceOption {
  provider: ProviderId;
  subtitle?: string;
  disabled?: boolean;
}

/** The service radios of steps 1 and 3. Picking one moves on, so there is no Next button. */
export function ServiceList({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: ServiceOption[];
  selected?: ProviderId;
  onSelect: (provider: ProviderId) => void;
}) {
  return (
    <View role="radiogroup" aria-label={label}>
      <Card padding="none">
        {options.map(({ provider, subtitle, disabled }, index) => {
          const service = toServiceId(provider);
          const checked = provider === selected && !disabled;
          return (
            <ListRow
              key={provider}
              role="radio"
              selected={checked}
              title={SERVICE_META[service].name}
              subtitle={subtitle}
              leading={<ServiceBadge service={service} showName={false} />}
              trailing={checked ? <Icon name="check" size={20} color="primary" /> : undefined}
              showChevron={!disabled}
              divider={index < options.length - 1}
              disabled={disabled}
              onPress={() => onSelect(provider)}
              testID={`service-${provider}`}
            />
          );
        })}
      </Card>
    </View>
  );
}
