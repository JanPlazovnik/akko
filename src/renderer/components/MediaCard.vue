<script setup lang="ts">
import { ref, computed, inject, watch } from 'vue';
import { ArrowRight, Bookmark, Check, Star } from '@lucide/vue';
import type { Media } from '@shared/graphql/queries';
import { useMediaStore } from '../stores/media';
import { useListStore } from '../stores/list';
import { useAccountsStore } from '../stores/accounts';
import { accentStyle } from '../lib/accent';
import {
    formatLabel,
    genreLabel,
    listStatusLabel,
    mediaMeta,
    seasonLabel,
    stripHtml,
} from '../lib/media-labels';

const isScrolling = inject<ReturnType<typeof ref<boolean>>>('rowScrolling', ref(false));

const props = defineProps<{
    item: Media;
    label?: string;
}>();
const mediaStore = useMediaStore();
const list = useListStore();
const accounts = useAccountsStore();
const listEntry = computed(() => list.entryFor(props.item.id));
const episodeTotal = computed(
    () => listEntry.value?.media?.episodes ?? mediaStore.episodeTotal(props.item.id)
);

const title = computed(() => accounts.titleOf(props.item));

// Finished and planned shows get a quiet corner mark; the rest name their status, and shows in
// progress add the count and a bar along the bottom
const listStatus = computed(() => listEntry.value?.status ?? null);
const cornerMark = computed(() =>
    listStatus.value === 'COMPLETED' || listStatus.value === 'PLANNING' ? listStatus.value : null
);
const inProgress = computed(
    () =>
        (listStatus.value === 'CURRENT' || listStatus.value === 'REPEATING') &&
        !!listEntry.value?.progress
);
const progressCount = computed(() =>
    inProgress.value ? `${listEntry.value!.progress}/${episodeTotal.value ?? '?'}` : null
);
const progressFraction = computed(() =>
    inProgress.value && episodeTotal.value
        ? Math.min(1, listEntry.value!.progress! / episodeTotal.value)
        : null
);
const coverImage = computed(() => props.item.coverImage?.large ?? null);
const synopsis = computed(() => stripHtml(props.item.description));
const meta = computed(() => mediaMeta(props.item));
const accent = computed(() => accentStyle(props.item.coverImage?.color));

const hovered = ref(false);
const pressing = ref(false);
let hoverTimer: ReturnType<typeof setTimeout> | null = null;

const triggerRef = ref<HTMLElement | null>(null);
const floatingStyle = ref<Record<string, string>>({});

function updatePosition() {
    if (!triggerRef.value) return;

    const rect = triggerRef.value.getBoundingClientRect();
    const width = 320;

    let left = rect.left + rect.width / 2 - width / 2;
    const padding = 12;

    if (left < padding) left = padding;
    if (left + width > window.innerWidth - padding) {
        left = window.innerWidth - width - padding;
    }

    const verticalOffset = 20;

    floatingStyle.value = {
        left: `${left}px`,
        top: `${rect.top - verticalOffset}px`,
    };
}

watch(isScrolling, (scrolling) => {
    if (scrolling) onLeave();
});

function onEnter() {
    void mediaStore.preloadMedia(props.item.id).catch(() => undefined);
    hoverTimer = setTimeout(() => {
        if (isScrolling.value) return;
        hovered.value = true;
        requestAnimationFrame(updatePosition);
    }, 200);
}

function onLeave() {
    if (hoverTimer) clearTimeout(hoverTimer);
    hovered.value = false;
}

function forwardWheel(e: WheelEvent) {
    onLeave();
    const scrollEl = triggerRef.value?.closest('main');
    if (!scrollEl) return;
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 20;
    else if (e.deltaMode === 2) dy *= (scrollEl as HTMLElement).clientHeight;
    (scrollEl as HTMLElement).scrollBy({ top: dy });
}

function navigate() {
    pressing.value = true;
    setTimeout(() => {
        pressing.value = false;
        mediaStore.viewMedia(props.item);
    }, 120);
}
</script>

<template>
    <!-- The overlay can appear between press and release, which sends the click here rather than
         to the card or the overlay, so this handles it for both -->
    <div
        ref="triggerRef"
        class="relative rounded-xl"
        :style="accent"
        @mouseenter="onEnter"
        @mouseleave="onLeave"
        @click="navigate()"
        tabindex="0"
        role="link"
        :aria-label="title"
        @keydown.enter.self.prevent="navigate()"
        @keydown.space.self.prevent="navigate()"
    >
        <Transition name="card-expand">
            <div
                v-if="hovered"
                :style="floatingStyle"
                :class="[
                    'fixed z-100 w-80 cursor-pointer overflow-hidden rounded-2xl bg-raised shadow-[0_24px_70px_rgba(0,0,0,0.9)] ring-1 ring-white/10 transition-transform duration-100 will-change-transform',
                    pressing ? 'scale-[0.97]' : 'scale-100',
                ]"
                @wheel.prevent="forwardWheel"
            >
                <div class="relative h-36">
                    <img
                        v-if="item.bannerImage ?? coverImage"
                        :src="item.bannerImage ?? coverImage ?? undefined"
                        class="absolute inset-0 size-full object-cover"
                    />
                    <div
                        class="absolute inset-0 bg-linear-to-t from-raised via-raised/30 to-transparent"
                    />
                </div>

                <div class="-mt-6 relative px-4 pb-4">
                    <p class="font-display text-lg leading-tight font-semibold">{{ title }}</p>

                    <div class="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                        <span
                            v-if="item.averageScore"
                            class="flex items-center gap-1 font-semibold text-white/90"
                        >
                            <Star :size="11" class="fill-accent text-accent" />
                            {{ item.averageScore }}%
                        </span>
                        <template v-for="part in meta" :key="part">
                            <span class="text-white/20">•</span>
                            <span>{{ part }}</span>
                        </template>
                    </div>

                    <p class="mt-2.5 line-clamp-3 text-xs leading-relaxed text-muted">
                        {{ synopsis }}
                    </p>

                    <div class="mt-3 flex items-center gap-2">
                        <button
                            class="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap text-black transition hover:brightness-110"
                            @click.stop="navigate()"
                        >
                            {{ $t('common.viewShow') }}
                            <ArrowRight :size="12" />
                        </button>
                        <!-- Tags that don't fit wrap onto a hidden second line -->
                        <div class="flex h-6 min-w-0 flex-wrap gap-2 overflow-hidden">
                            <span
                                v-for="genre in (item.genres ?? []).filter(Boolean).slice(0, 2)"
                                :key="genre!"
                                class="rounded-full bg-white/6 px-2.5 py-1 text-[11px] whitespace-nowrap text-muted"
                            >
                                {{ genreLabel(genre!) }}
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </Transition>

        <div :class="['transition-opacity duration-200', hovered ? 'opacity-40' : 'opacity-100']">
            <div
                :class="[
                    'relative aspect-2/3 cursor-pointer overflow-hidden rounded-xl bg-raised ring-1 ring-white/5 transition duration-200 hover:-translate-y-1 hover:ring-accent/60',
                    pressing ? 'scale-[0.96]' : 'scale-100',
                ]"
            >
                <img
                    v-if="coverImage"
                    :src="coverImage"
                    class="absolute inset-0 size-full object-cover"
                />
                <span
                    v-if="item.averageScore"
                    class="absolute top-2 left-2 flex items-center gap-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold"
                >
                    <Star :size="10" class="fill-accent text-accent" />
                    {{ item.averageScore }}
                </span>
                <span
                    v-if="cornerMark"
                    :class="[
                        'absolute top-2 right-2 grid size-[22px] place-items-center rounded-full bg-black/80',
                        cornerMark === 'COMPLETED' ? 'text-accent' : 'text-white/80',
                    ]"
                    :title="listStatusLabel(cornerMark)"
                    :aria-label="listStatusLabel(cornerMark)"
                >
                    <Check v-if="cornerMark === 'COMPLETED'" :size="12" :stroke-width="3" />
                    <!-- The notch in its base makes it look high when centred exactly -->
                    <Bookmark v-else :size="12" class="translate-y-[0.5px] fill-current" />
                </span>
                <!-- One line of inline text, so the count sits on the same baseline as the status -->
                <span
                    v-else-if="listStatus"
                    class="absolute bottom-2.5 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-medium"
                >
                    {{ listStatusLabel(listStatus) }}
                    <span v-if="progressCount" class="ml-0.5 text-white/55 tabular-nums">{{
                        progressCount
                    }}</span>
                </span>
                <span
                    v-if="progressFraction !== null"
                    class="absolute inset-x-0 bottom-0 h-1 bg-white/20"
                >
                    <span
                        class="block h-full bg-accent"
                        :style="{ width: `${progressFraction * 100}%` }"
                    />
                </span>
            </div>

            <div class="mt-2.5 px-0.5">
                <p class="truncate text-[13px] font-medium leading-snug">{{ title }}</p>
                <p class="mt-0.5 flex justify-between gap-2 text-[11px] text-faint">
                    <span class="truncate">{{ label ?? seasonLabel(item) }}</span>
                    <span class="shrink-0">{{ formatLabel(item) }}</span>
                </p>
            </div>
        </div>
    </div>
</template>

<style scoped>
.card-expand-enter-active {
    transition:
        opacity 0.2s cubic-bezier(0.2, 0.8, 0.2, 1),
        transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.card-expand-leave-active {
    transition:
        opacity 0.14s ease,
        transform 0.14s ease;
}

.card-expand-enter-from,
.card-expand-leave-to {
    opacity: 0;
    transform: translateY(16px) scale(0.94);
}
</style>
