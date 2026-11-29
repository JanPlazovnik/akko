import { computed, ref, type Ref } from 'vue';
import { useRoute } from 'vue-router';
import { usePlayerStore } from '../stores/player';
import { useSettingsStore } from '../stores/settings';
import { now } from './clock';

export type Holiday = 'HALLOWEEN' | 'WINTER' | 'NEW_YEAR';

export const HOLIDAY_LABELS: Record<Holiday, string> = {
    HALLOWEEN: 'Halloween',
    WINTER: 'Winter',
    NEW_YEAR: 'New Year',
};

// Inclusive [month, day] ranges, months counted from 1; ranges may wrap around the year end
type DayRange = { from: [number, number]; to: [number, number] };

// Snow keeps falling through New Year, which takes over the other effects for its two days
const SNOW: DayRange = { from: [12, 1], to: [1, 6] };

const WINDOWS: (DayRange & { holiday: Holiday })[] = [
    { holiday: 'HALLOWEEN', from: [10, 24], to: [11, 1] },
    { holiday: 'NEW_YEAR', from: [12, 31], to: [1, 1] },
    { holiday: 'WINTER', ...SNOW },
];

export const PRESET_DATES = [
    { label: 'Halloween', month: 10, day: 31 },
    { label: 'Christmas Eve', month: 12, day: 24 },
    { label: "New Year's Eve", month: 12, day: 31 },
    { label: 'Ordinary day', month: 6, day: 15 },
];

function inRange(date: Date, { from, to }: DayRange) {
    const today = (date.getMonth() + 1) * 100 + date.getDate();
    const start = from[0] * 100 + from[1];
    const end = to[0] * 100 + to[1];
    return start <= end ? today >= start && today <= end : today >= start || today <= end;
}

export function holidayOn(date: Date): Holiday | null {
    return WINDOWS.find((range) => inRange(date, range))?.holiday ?? null;
}

export const snowOn = (date: Date) => inRange(date, SNOW);

// The Playground sets this to preview a date; it isn't saved
export const dateOverride = ref<Date | null>(null);

function useEffectsDate() {
    const settings = useSettingsStore();
    return computed(() => {
        if (dateOverride.value) return dateOverride.value;
        if (settings.settings?.holidayEffects === false) return null;
        return new Date(now.value);
    });
}

export function useHoliday() {
    const date = useEffectsDate();
    return computed(() => (date.value ? holidayOn(date.value) : null));
}

export function useSnow() {
    const date = useEffectsDate();
    return computed(() => (date.value ? snowOn(date.value) : false));
}

const focused = ref(document.hasFocus());
window.addEventListener('focus', () => (focused.value = true));
window.addEventListener('blur', () => (focused.value = false));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Ambient effects stay out of the way of playback and stop while the window is in the background
function useAmbient<T>(source: Ref<T>) {
    const route = useRoute();
    const player = usePlayerStore();
    return computed(() =>
        route.path !== '/player' && !player.isPlaying && focused.value && !reducedMotion.matches
            ? source.value
            : null
    );
}

export const useAmbientEffects = () => useAmbient(useHoliday());
export const useAmbientSnow = () => useAmbient(useSnow());
