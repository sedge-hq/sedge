// A select: a button showing what's chosen, which opens the shared chooser (chooseOption): type to
// search, ↑↓ to move, Return to pick, Esc to close. Every list to pick one from uses it, so they all
// search and take the keyboard the same way.
import { Text, View } from 'nsh';
import { Icon } from './glyphs';
import { chooseOption, type Option } from './modelpicker';
import { C, R, S, T, z } from './theme';

export function PickerButton(props: {
    /** The chooser's title: "Choose a signal". */
    title: string;
    options: () => Option[];
    value: string | undefined;
    /** Shown when nothing is chosen. */
    placeholder?: string;
    onPick: (value: string) => void;
}) {
    const shown = () => props.options().find((o) => o.value === props.value)?.label ?? props.value;
    return (
        <View
            role="button"
            accessibilityLabel={`${props.title}: ${shown() ?? props.placeholder ?? 'none'}`}
            onPress={() =>
                chooseOption(props.title, props.options(), props.value ?? null, props.onPick)
            }
            hoverStyle={{ borderColor: C().fg3 }}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                paddingHorizontal: S.sm,
                paddingVertical: z(6),
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.sm,
                backgroundColor: C().sunken,
            }}
        >
            <Text
                style={{
                    flex: 1,
                    fontSize: T.ui,
                    color: shown() ? C().fg : C().fg3,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                }}
            >
                {shown() ?? props.placeholder ?? 'Choose…'}
            </Text>
            <Icon name="chevronDown" size={12} />
        </View>
    );
}
