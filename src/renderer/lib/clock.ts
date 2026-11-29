import { onScopeDispose, ref } from 'vue';

const TICK_MS = 60_000;

// Reading this inside a computed makes it re-run as time passes, so airing times flip on schedule
export const now = ref(Date.now());
setInterval(() => (now.value = Date.now()), TICK_MS);

// Runs `refresh` every `ms` and whenever the window regains focus, until the scope is disposed
export function useRevalidate(refresh: () => unknown, ms: number) {
    const timer = setInterval(refresh, ms);
    window.addEventListener('focus', refresh);
    onScopeDispose(() => {
        clearInterval(timer);
        window.removeEventListener('focus', refresh);
    });
}
