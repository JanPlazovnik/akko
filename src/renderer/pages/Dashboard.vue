<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRevalidate } from '../lib/clock';
import { toast } from '../lib/toast';
import { useMediaStore, getCurrentSeason } from '../stores/media';
import { useLoadingStore } from '../stores/loading';
import { useProgressStore, type ContinueItem } from '../stores/progress';
import type { PickerContext } from '../stores/player';
import HeroBanner from '../components/HeroBanner.vue';
import MediaRow from '../components/MediaRow.vue';
import TorrentPickerDialog from '../components/TorrentPickerDialog.vue';

const DASHBOARD_REFRESH_MS = 15 * 60_000;

const mediaStore = useMediaStore();
const loadingBar = useLoadingStore();
const progress = useProgressStore();

async function load() {
    loadingBar.start();
    await mediaStore.fetchDashboard();
    loadingBar.finish();
}
onMounted(load);
useRevalidate(mediaStore.fetchDashboard, DASHBOARD_REFRESH_MS);

// With nothing cached the page shows the error itself
watch(
    () => mediaStore.dashboardError,
    (err) => err && trending.value.length && toast.error(err.message)
);

const nonNull = <T,>(arr: (T | null)[] | null | undefined) =>
    (arr ?? []).filter((x): x is T => x !== null);

const trending = computed(() => nonNull(mediaStore.dashboard?.trending?.media));
const season = computed(() => nonNull(mediaStore.dashboard?.season?.media));
const popular = computed(() => nonNull(mediaStore.dashboard?.popular?.media));
const browse = (query: { sort: string; season?: string | null; seasonYear?: number | null }) => ({
    path: '/search',
    query: {
        sort: query.sort,
        season: query.season ?? undefined,
        year: query.seasonYear ?? undefined,
    },
});
const continueById = computed(
    () => new Map(progress.continueItems.map((item) => [item.media.id, item]))
);
const continueWatching = computed(() => progress.continueItems.map((item) => item.media));

const picker = ref<PickerContext | null>(null);
const pickerOpen = ref(false);

// Resumes the release that was playing, or searches for the next episode
async function play(item: ContinueItem) {
    if (item.record) return progress.resume(item.media, item.record);
    const context = await progress.contextFor(item.media, item.episode);
    if (!context) return mediaStore.viewMedia(item.media);
    picker.value = context;
    pickerOpen.value = true;
}
</script>

<template>
    <div class="min-h-full pb-16">
        <template v-if="mediaStore.dashboardLoading && !trending.length">
            <div class="h-[min(68vh,620px)] min-h-[440px] animate-pulse bg-raised/60" />
            <div v-for="row in 2" :key="row" class="px-8 pt-8">
                <div class="mb-3 h-5 w-36 animate-pulse rounded bg-raised" />
                <div class="flex gap-4 overflow-hidden">
                    <div
                        v-for="i in 8"
                        :key="i"
                        class="aspect-2/3 w-[168px] shrink-0 animate-pulse rounded-xl bg-raised"
                    />
                </div>
            </div>
        </template>
        <template v-else-if="mediaStore.dashboardError && !trending.length">
            <div class="flex flex-col items-center px-10 pt-32 pb-16 text-center">
                <p class="font-display text-xl font-semibold">{{ $t('dashboard.offline') }}</p>
                <p class="mt-1 max-w-md text-sm text-muted">{{ $t('dashboard.offlineHint') }}</p>
                <button
                    class="mt-6 h-9 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-black transition hover:brightness-110"
                    @click="load"
                >
                    {{ $t('search.tryAgain') }}
                </button>
            </div>
            <MediaRow
                v-if="continueWatching.length"
                :title="$t('dashboard.continue')"
                :items="continueWatching"
                :continue-items="continueById"
                @play="play"
            />
        </template>
        <template v-else>
            <HeroBanner :items="trending.slice(0, 6)" />
            <MediaRow
                v-if="continueWatching.length"
                :title="$t('dashboard.continue')"
                :items="continueWatching"
                :continue-items="continueById"
                @play="play"
            />
            <MediaRow
                :title="$t('dashboard.trending')"
                :items="trending"
                :to="browse({ sort: 'TRENDING_DESC' })"
            />
            <MediaRow
                :title="$t('dashboard.season')"
                :items="season"
                :to="browse({ sort: 'POPULARITY_DESC', ...getCurrentSeason() })"
                featured
            />
            <MediaRow
                :title="$t('dashboard.popular')"
                :items="popular"
                :to="browse({ sort: 'POPULARITY_DESC' })"
            />
        </template>
    </div>
    <TorrentPickerDialog v-if="picker" v-model:open="pickerOpen" v-bind="picker" />
</template>
