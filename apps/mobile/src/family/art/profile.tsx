import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { useFamilyTheme } from "../theme";

/** Drawings for Profile, Notifications and signing in. Decorative: the words beside them say the same. */

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

function Gold({ id, stops }: { id: string; stops: readonly [string, string, string] }) {
  return (
    <Defs>
      <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        <Stop offset="0" stopColor={stops[0]} />
        <Stop offset="0.5" stopColor={stops[1]} />
        <Stop offset="1" stopColor={stops[2]} />
      </LinearGradient>
    </Defs>
  );
}

/** The ribbon an ID card hangs from, with its clip at the foot. */
export function Ribbon({ height }: { height: number }) {
  const { ribbon: c } = useFamilyTheme().sky.profile;
  const end = height - 24;
  return (
    <Svg width={48} height={height} viewBox={`0 0 48 ${height}`} {...hidden}>
      <Path d={`M8 0h12l10 ${end}H18Z`} fill={c.dark} />
      <Path d={`M40 0H28L18 ${end}h12Z`} fill={c.main} />
      <Path d={`M32 0h2.500L23.500 ${end}H21Z`} fill={c.light} opacity={0.7} />
      <Rect x={15} y={end - 5} width={18} height={11} rx={3.5} fill={c.clipShade} />
      <Rect x={15} y={end - 6} width={18} height={9} rx={3.5} fill={c.clip} />
      <Path d={`M20 ${end + 4}v9a4 4 0 0 0 8 0v-9`} fill="none" stroke={c.clip} strokeWidth={3.6} strokeLinecap="round" />
    </Svg>
  );
}

/** A bell, ringing when something came. */
export function BellArt({ ringing, size = 104 }: { ringing: boolean; size?: number }) {
  const { bell: c } = useFamilyTheme().sky.profile;
  return (
    <Svg width={size} height={size} viewBox="0 0 104 104" {...hidden}>
      <Gold id="bell-gold" stops={c.body} />
      {ringing ? <Path d="M14 40q-5 12 0 24M25 45q-3 7 0 14M90 40q5 12 0 24M79 45q3 7 0 14" transform="rotate(12 52 52)" stroke={c.wave} strokeWidth={4.5} strokeLinecap="round" fill="none" /> : null}
      <G transform={ringing ? "rotate(12 52 20)" : undefined}>
        <Path d="M45 20q0-8 7-8t7 8" fill="none" stroke={c.dark} strokeWidth={5} />
        <Circle cx={52} cy={84} r={9} fill={c.dark} />
        <Path d="M52 19c15 0 23 11 23 27 0 16 5 22 9 27 2 3 0 7-4 7H24c-4 0-6-4-4-7 4-5 9-11 9-27 0-16 8-27 23-27Z" fill="url(#bell-gold)" />
        <Path d="M39 34q-4 6-4 16" stroke={c.shine} strokeWidth={5} strokeLinecap="round" fill="none" />
      </G>
    </Svg>
  );
}

/** Beside "phone number". */
export function PhoneArt({ size = 104 }: { size?: number }) {
  const { sky } = useFamilyTheme();
  const c = sky.profile.phone;
  return (
    <Svg width={size} height={size} viewBox="0 0 104 104" {...hidden}>
      <Defs>
        <LinearGradient id="phone-screen" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c.screen[0]} />
          <Stop offset="1" stopColor={c.screen[1]} />
        </LinearGradient>
      </Defs>
      <G transform="rotate(8 52 52)">
        <Rect x={27} y={5} width={50} height={94} rx={13} fill={c.body} />
        <Rect x={31.5} y={9.5} width={41} height={85} rx={9} fill="url(#phone-screen)" />
        <Rect x={44} y={13} width={16} height={4.500} rx={2.250} fill={c.body} />
        <Rect x={38} y={27} width={28} height={11} rx={5.500} fill={c.line} />
        {[0, 1, 2].map((row) => [0, 1, 2].map((col) => <Circle key={`${row}${col}`} cx={41 + col * 11} cy={50 + row * 11} r={3.4} fill={c.dot} />))}
      </G>
      <Circle cx={80} cy={80} r={19} fill={sky.white} />
      <Circle cx={80} cy={80} r={15.5} fill={c.call} />
      <Path d="m73.500 80.500 4.500 4.500 9-9.500" stroke={sky.white} strokeWidth={3.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Beside a password. `open`: a new one is being set. */
export function LockArt({ open = false, size = 104 }: { open?: boolean; size?: number }) {
  const { lock: c } = useFamilyTheme().sky.profile;
  return (
    <Svg width={size} height={size} viewBox="0 0 104 104" {...hidden}>
      <Gold id="lock-gold" stops={c.body} />
      <Defs>
        <LinearGradient id="lock-arm" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={c.arm[0]} />
          <Stop offset="1" stopColor={c.arm[1]} />
        </LinearGradient>
      </Defs>
      <Path d={open ? "M68 44V28a16 16 0 0 1 31 0v5" : "M33 48V31a19 19 0 0 1 38 0v17"} transform={open ? "translate(-3 0)" : undefined} fill="none" stroke="url(#lock-arm)" strokeWidth={10} strokeLinecap="round" />
      <Rect x={18} y={43} width={68} height={54} rx={18} fill="url(#lock-gold)" />
      <Path d="M27 60q1-8 9-9" stroke={c.shine} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Circle cx={52} cy={66} r={7} fill={c.hole} />
      <Path d="M52 68v11" stroke={c.hole} strokeWidth={6} strokeLinecap="round" />
    </Svg>
  );
}
