<script setup lang="ts">
import { X } from '@lucide/vue';

// The fill sweeps across over the duration in seconds; without one it's a plain button. A
// cancel label adds an X at the end, under the same fill, that stops the countdown.
defineProps<{ duration?: number | null; disabled?: boolean; cancelLabel?: string }>();
defineEmits<{ click: [event: MouseEvent]; cancel: [] }>();
</script>

<template>
    <div class="relative flex overflow-hidden" :data-disabled="disabled || undefined">
        <span
            v-if="duration"
            class="countdown-fill absolute inset-y-0 left-0 bg-white"
            :style="{ '--countdown': `${duration}s` }"
        />
        <button
            class="relative flex flex-1 cursor-pointer items-center justify-center gap-2 px-5 transition-colors hover:bg-black/10 disabled:cursor-default disabled:hover:bg-transparent"
            :disabled="disabled"
            @click="$emit('click', $event)"
        >
            <slot />
        </button>
        <button
            v-if="duration && cancelLabel"
            class="relative grid w-10 shrink-0 cursor-pointer place-items-center border-l pr-1 border-black/15 transition-colors hover:bg-black/15"
            :aria-label="cancelLabel"
            :title="cancelLabel"
            @pointerdown.stop
            @click="$emit('cancel')"
        >
            <X :size="14" :stroke-width="2.5" />
        </button>
    </div>
</template>

<style>
.countdown-fill {
    animation: countdown-fill var(--countdown) linear forwards;
}

@keyframes countdown-fill {
    from {
        width: 0;
    }
    to {
        width: 100%;
    }
}
</style>
