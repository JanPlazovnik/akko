import { ref } from 'vue';

const TICK_MS = 60_000;

// Reading this inside a computed makes it re-run as time passes, so airing times flip on schedule
export const now = ref(Date.now());
setInterval(() => (now.value = Date.now()), TICK_MS);
