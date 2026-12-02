import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

interface Props {
  firstName?: string;
  lastName?: string;
  size?: number;
}

/** Initials in an orange-tinted circle. Falls back to a single "?" for an unnamed account. */
export function Avatar({ firstName = '', lastName = '', size = 40 }: Props) {
  const { colors } = useTheme();
  const initials = `${firstName.trim()[0] ?? ''}${lastName.trim()[0] ?? ''}`.toUpperCase() || '?';
  return (
    <View
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.orangeTint },
      ]}
    >
      <Text style={[styles.text, { color: colors.orangeDark, fontSize: size * 0.38 }]}>
        {initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '800' },
});
