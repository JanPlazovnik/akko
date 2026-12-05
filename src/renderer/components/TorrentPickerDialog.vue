<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { AlertCircle, Circle, CircleCheck, Loader2, Play, RefreshCw, Sprout, X } from '@lucide/vue';
import {
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogOverlay,
    DialogPortal,
    DialogRoot,
    DialogTitle,
} from 'reka-ui';
import { usePlayerStore, type PickerContext } from '../stores/player';
import { useMediaStore } from '../stores/media';
import { useAccountsStore } from '../stores/accounts';
import { useProgressStore } from '../stores/progress';
import { useSettingsStore } from '../stores/settings';
import { useCountdown } from '../lib/countdown';
import CountdownButton from './ui/CountdownButton.vue';
import { createLogger } from '../lib/logger';
import { errorMessage, formatBytes, formatRelativeDate } from '../lib/format';
import {
    hasUnsupportedAudio,
    parseTitle,
    searchParams,
    selectionFor,
    topPick,
    torrentId,
} from '../lib/torrents';
import type { AniZipMappings, Episode } from '@shared/anizip/types';
import { mediaToSummary } from '@shared/media/types';
import type { TorrentResult } from '../../main/extensions/types';
import { ignoreWindowControls } from '../lib/dialog';
import { useFullscreenElement } from '../lib/fullscreen';
import { t, translateOr } from '../i18n';

type Source = {
    id: string;
    name: string;
    icon?: string;
    status: 'loading' | 'done' | 'error';
    results: TorrentResult[];
    error?: string;
};

const props = defineProps<{
    open: boolean;
    episode: Episode;
    anilistId: number;
    titles: string[];
    episodeCount: number | null;
    mappings: AniZipMappings | null;
}>();

const emit = defineEmits<{ 'update:open': [value: boolean] }>();

const log = createLogger('picker');
const fullscreenElement = useFullscreenElement();
const router = useRouter();
const player = usePlayerStore();
const mediaStore = useMediaStore();
const accounts = useAccountsStore();
const progress = useProgressStore();
const settingsStore = useSettingsStore();

const RESOLUTIONS = ['1080', '720', '480'] as const;
const AUTO_PICK_S = 6;
// Every result says how well it matches; only the icons of a sure or doubtful match get colour
const ACCURACY = {
    high: { icon: CircleCheck, class: 'text-faint', iconClass: 'text-emerald-400' },
    medium: { icon: Circle, class: 'text-faint', iconClass: '' },
    low: { icon: AlertCircle, class: 'text-amber-300', iconClass: '' },
} satisfies Record<TorrentResult['accuracy'], { icon: unknown; class: string; iconClass: string }>;
const CHIP = 'rounded bg-white/6 px-1.5 py-px font-medium text-white/55';

const sources = ref<Source[]>([]);
const listError = ref<string | null>(null);
const listed = ref(false);
const noSources = computed(() => listed.value && !sources.value.length);
const resolution = ref<(typeof RESOLUTIONS)[number]>('1080');
const selecting = ref(false);
let searchId = 0;

const episodeNumber = computed(() => props.episode.absoluteNumber ?? props.episode.number);
const episodeTitle = computed(() => props.episode.title);
const STATUS_RANK = (s: Source) =>
    s.results.length ? 0 : s.status === 'loading' ? 1 : s.status === 'done' ? 2 : 3;
const MATCH_RANK: Record<TorrentResult['accuracy'], number> = { high: 0, medium: 1, low: 2 };
const bestMatch = (s: Source) => Math.min(3, ...s.results.map((r) => MATCH_RANK[r.accuracy]));
// Sources with surer matches come first, then the better seeded
const orderedSources = computed(() =>
    [...sources.value].sort(
        (a, b) =>
            STATUS_RANK(a) - STATUS_RANK(b) ||
            bestMatch(a) - bestMatch(b) ||
            (b.results[0]?.seeders ?? 0) - (a.results[0]?.seeders ?? 0)
    )
);
const searching = computed(() => sources.value.some((s) => s.status === 'loading'));
const totalResults = computed(() => sources.value.reduce((n, s) => n + s.results.length, 0));

const accuracyLabel = (accuracy: string) => translateOr(`picker.match.${accuracy}`, accuracy);

// A source's own error text is for the log; the list says what went wrong in plain words
function sourceError(message: string): string {
    if (/timed out|timeout/i.test(message)) return t('picker.errors.timeout');
    if (/fetch failed|network|ENOTFOUND|ECONN|EAI_AGAIN|ETIMEDOUT/i.test(message))
        return t('picker.errors.unreachable');
    const status = /\b([45]\d\d)\b/.exec(message)?.[1];
    if (status) return t('picker.errors.status', { status });
    return t('picker.errors.failed');
}

function isPlaying(result: TorrentResult): boolean {
    return player.selection?.torrent.magnet === torrentId(result.link, result.hash);
}

function sortResults(results: TorrentResult[]): TorrentResult[] {
    return [...results].sort(
        (a, b) =>
            MATCH_RANK[a.accuracy] - MATCH_RANK[b.accuracy] ||
            Number(hasUnsupportedAudio(a)) - Number(hasUnsupportedAudio(b)) ||
            b.seeders - a.seeders ||
            Date.parse(b.date) - Date.parse(a.date)
    );
}

const context = computed<PickerContext>(() => ({
    episode: props.episode,
    anilistId: props.anilistId,
    titles: props.titles,
    episodeCount: props.episodeCount,
    mappings: props.mappings,
}));

async function triggerSearch() {
    const current = ++searchId;
    listError.value = null;
    listed.value = false;
    sources.value = [];

    const params = searchParams(
        context.value,
        mediaStore.mediaFor(props.anilistId),
        resolution.value
    );
    log.debug('params:', JSON.stringify({ ...params, media: undefined }));

    let extensions;
    try {
        extensions = (await window.api.extensions.list()).filter((e) => e.enabled);
    } catch (e) {
        listError.value = errorMessage(e);
        return;
    }
    if (current !== searchId) return;

    listed.value = true;
    sources.value = extensions.map((e) => ({
        id: e.id,
        name: e.name,
        icon: e.icon,
        status: 'loading',
        results: [],
    }));

    const update = (id: string, patch: Partial<Source>) => {
        if (current !== searchId) return;
        sources.value = sources.value.map((s) => (s.id === id ? { ...s, ...patch } : s));
    };

    for (const ext of extensions) {
        window.api.extensions
            .search(ext.id, 'single', params)
            .then((results) => {
                log.info(`${ext.id}: ${results.length} result(s)`);
                update(ext.id, { status: 'done', results: sortResults(results) });
            })
            .catch((e) => {
                log.error(`${ext.id}: ${errorMessage(e)}`);
                update(ext.id, { status: 'error', error: errorMessage(e) });
            });
    }
}

// The group last watched for this show comes first, so a series stays on one release
const best = computed(() => {
    if (searching.value) return null;
    const last = progress.latestFor(props.anilistId)?.selection.torrent.title;
    const results = sources.value.flatMap((s) => s.results);
    return topPick(results, last ? parseTitle(last).group : null);
});
const bestSource = computed(() => sources.value.find((s) => s.id === best.value?.extensionId));
const bestMeta = computed(() =>
    [
        bestSource.value?.name,
        best.value?.size && formatBytes(best.value.size),
        best.value?.seeders && t('picker.seeders', { n: best.value.seeders }),
        autoPickIn.value && t('picker.startsIn', { n: autoPickIn.value }),
    ].filter((part): part is string => Boolean(part))
);

// Swapping the release of what's already playing is always a manual choice
const replacing = computed(
    () =>
        player.selection?.media.anilistId === props.anilistId &&
        player.selection.episode.number === props.episode.number
);

let browsed = false;
const {
    remaining: autoPickIn,
    start: startAutoPick,
    stop: stopAutoPick,
} = useCountdown(() => {
    if (best.value) void pick(best.value);
});

function browse() {
    browsed = true;
    stopAutoPick();
}

watch(best, (result) => {
    stopAutoPick();
    const enabled = settingsStore.settings?.autoPickRelease;
    if (result && props.open && enabled && !browsed && !replacing.value) {
        startAutoPick(AUTO_PICK_S);
    }
});

onUnmounted(stopAutoPick);

watch(
    () => props.open,
    (open) => {
        browsed = false;
        stopAutoPick();
        if (open) void triggerSearch();
        else {
            searchId++;
            sources.value = [];
        }
    },
    { immediate: true }
);

watch(resolution, () => {
    if (props.open) void triggerSearch();
});

function manageExtensions() {
    emit('update:open', false);
    void router.push({ path: '/settings', query: { section: 'extensions' } });
}

async function pick(result: TorrentResult) {
    if (selecting.value) return;
    selecting.value = true;
    try {
        const media = mediaStore.mediaFor(props.anilistId);
        const summary = media
            ? mediaToSummary(media, accounts.titleOf(media))
            : {
                  anilistId: props.anilistId,
                  title: props.titles[0] ?? t('common.unknownTitle'),
                  episodeCount: props.episodeCount,
              };
        void player.startStream(selectionFor(summary, context.value, result), context.value);
        emit('update:open', false);
        await router.push('/player');
    } finally {
        selecting.value = false;
    }
}
</script>

<template>
    <DialogRoot :open="open" @update:open="emit('update:open', $event)">
        <DialogPortal :to="fullscreenElement ?? 'body'">
            <DialogOverlay class="dialog-overlay fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
            <DialogContent
                class="dialog-content no-drag fixed top-1/2 left-1/2 z-50 flex max-h-[84vh] w-[min(880px,calc(100vw-48px))] -translate-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-black/70 outline-none"
                @interact-outside="ignoreWindowControls"
            >
                <header class="flex gap-5 border-b border-line p-5">
                    <div
                        class="relative aspect-video w-44 shrink-0 overflow-hidden rounded-lg bg-raised"
                    >
                        <img
                            v-if="episode.image"
                            :src="episode.image"
                            class="absolute inset-0 size-full object-cover"
                        />
                        <span
                            class="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold"
                        >
                            {{ $t('mediaCard.episodeShort', { episode: episode.number }) }}
                        </span>
                    </div>

                    <div class="flex min-w-0 flex-1 flex-col">
                        <p class="truncate pr-8 text-xs font-medium text-faint">
                            {{ titles[0] }}
                        </p>
                        <DialogTitle class="truncate pr-8 font-display text-xl font-semibold">
                            {{ $t('player.episode', { episode: episode.number }) }}
                            <span
                                v-if="episode.number !== episodeNumber"
                                class="ml-1 text-sm font-medium text-faint"
                            >
                                {{ $t('picker.overall', { n: episodeNumber }) }}
                            </span>
                        </DialogTitle>
                        <DialogDescription class="truncate text-sm text-muted">
                            {{ episodeTitle ?? $t('picker.choose') }}
                        </DialogDescription>

                        <div v-if="!noSources" class="mt-auto flex items-center gap-3 pt-3">
                            <div class="flex rounded-full bg-raised p-0.5">
                                <button
                                    v-for="r in RESOLUTIONS"
                                    :key="r"
                                    :class="[
                                        'cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors',
                                        resolution === r
                                            ? 'bg-white text-black'
                                            : 'text-muted hover:text-white',
                                    ]"
                                    @click="resolution = r"
                                >
                                    {{ $t('picker.resolution', { r }) }}
                                </button>
                            </div>
                            <span class="text-xs text-faint">
                                {{ $t('picker.resultCount', { n: totalResults }, totalResults) }}
                                ·
                                {{
                                    $t('picker.sourceCount', { n: sources.length }, sources.length)
                                }}
                            </span>
                            <button
                                class="ml-auto grid size-8 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
                                :title="$t('picker.searchAgain')"
                                :disabled="searching"
                                @click="triggerSearch()"
                            >
                                <RefreshCw :size="14" :class="searching && 'animate-spin'" />
                            </button>
                        </div>
                    </div>

                    <DialogClose
                        class="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-full text-faint transition-colors hover:bg-white/10 hover:text-white"
                    >
                        <X :size="16" />
                    </DialogClose>
                </header>

                <div
                    class="min-h-0 flex-1 overflow-y-auto px-3 pb-3"
                    @wheel.passive="browse"
                    @pointerdown="browse"
                    @keydown="browse"
                >
                    <p
                        v-if="listError"
                        class="px-3 py-12 text-center text-sm text-red-300"
                        :title="listError"
                    >
                        {{ $t('picker.errors.list') }}
                    </p>

                    <div
                        v-else-if="noSources"
                        class="flex flex-col items-center px-3 py-14 text-center"
                    >
                        <p class="text-sm font-medium">{{ $t('picker.noExtensions') }}</p>
                        <p class="mt-1 max-w-sm text-sm text-muted">
                            {{ $t('picker.noExtensionsDetail') }}
                        </p>
                        <button
                            class="mt-5 cursor-pointer rounded-full bg-white/10 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20"
                            @click="manageExtensions"
                        >
                            {{ $t('picker.manageExtensions') }}
                        </button>
                    </div>

                    <div
                        v-if="best"
                        class="mt-3 flex items-center gap-4 rounded-xl bg-accent/8 px-4 py-3 ring-1 ring-accent/25"
                    >
                        <div class="min-w-0 flex-1">
                            <p class="truncate text-sm text-white/90" :title="best.title">
                                <span
                                    v-if="parseTitle(best.title).group"
                                    class="mr-1.5 font-semibold text-white"
                                >
                                    {{ parseTitle(best.title).group }}
                                </span>
                                {{ parseTitle(best.title).name }}
                            </p>
                            <p class="mt-1 truncate text-[11px] text-faint">
                                <span class="font-semibold text-accent">
                                    {{ $t('picker.topPick') }}
                                </span>
                                <template v-for="part in bestMeta" :key="part">
                                    · {{ part }}
                                </template>
                            </p>
                        </div>
                        <CountdownButton
                            :duration="autoPickIn ? AUTO_PICK_S : null"
                            :cancel-label="$t('picker.chooseMyself')"
                            :class="[
                                'h-9 shrink-0 rounded-full text-sm font-semibold text-black data-disabled:opacity-40',
                                autoPickIn ? 'bg-white/70' : 'bg-white',
                            ]"
                            :disabled="selecting"
                            @click="pick(best)"
                            @cancel="browse"
                        >
                            <Play :size="13" fill="currentColor" />
                            {{ $t('common.play') }}
                        </CountdownButton>
                    </div>

                    <section v-for="source in orderedSources" :key="source.id" class="mt-1">
                        <header
                            class="sticky top-0 z-10 flex items-center gap-2.5 bg-surface/95 px-3 pt-4 pb-2 backdrop-blur"
                        >
                            <img
                                v-if="source.icon"
                                :src="source.icon"
                                class="size-5 rounded-md object-cover"
                            />
                            <span
                                v-else
                                class="grid size-5 place-items-center rounded-md bg-raised text-[10px] font-bold uppercase"
                            >
                                {{ source.name[0] }}
                            </span>
                            <h3 class="text-sm font-semibold">{{ source.name }}</h3>
                            <span
                                v-if="source.status === 'loading'"
                                class="flex items-center gap-1.5 text-xs text-faint"
                            >
                                <Loader2 :size="12" class="animate-spin" />
                                {{ $t('picker.searching') }}
                            </span>
                            <span
                                v-else-if="source.status === 'error'"
                                class="flex min-w-0 items-center gap-1.5 text-xs text-red-300/80"
                                :title="source.error"
                            >
                                <AlertCircle :size="12" class="shrink-0" />
                                <span class="truncate">{{ sourceError(source.error ?? '') }}</span>
                            </span>
                            <span v-else class="text-xs text-faint">
                                {{
                                    $t(
                                        'picker.results',
                                        { n: source.results.length },
                                        source.results.length
                                    )
                                }}
                            </span>
                        </header>

                        <div v-if="source.status === 'loading'" class="space-y-1 px-1">
                            <div
                                v-for="i in 2"
                                :key="i"
                                class="h-14 animate-pulse rounded-xl bg-white/3"
                            />
                        </div>

                        <button
                            v-for="result in source.results"
                            :key="result.hash || result.link"
                            class="group flex w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/6 disabled:opacity-40"
                            :disabled="selecting"
                            @click="pick(result)"
                        >
                            <div class="min-w-0 flex-1">
                                <p class="truncate text-sm text-white/70" :title="result.title">
                                    <span
                                        v-if="parseTitle(result.title).group"
                                        class="mr-1.5 font-semibold text-accent"
                                    >
                                        {{ parseTitle(result.title).group }}
                                    </span>
                                    {{ parseTitle(result.title).name }}
                                </p>
                                <div class="mt-1 flex items-center gap-2 text-[11px] text-faint">
                                    <span
                                        :class="[
                                            'flex items-center gap-1',
                                            ACCURACY[result.accuracy].class,
                                        ]"
                                        :title="$t('picker.accuracy')"
                                    >
                                        <component
                                            :is="ACCURACY[result.accuracy].icon"
                                            :size="11"
                                            :class="ACCURACY[result.accuracy].iconClass"
                                        />
                                        {{ accuracyLabel(result.accuracy) }}
                                    </span>
                                    <span v-if="parseTitle(result.title).resolution" :class="CHIP">
                                        {{
                                            $t('picker.resolution', {
                                                r: parseTitle(result.title).resolution,
                                            })
                                        }}
                                    </span>
                                    <span v-if="result.type === 'best'" :class="CHIP">
                                        {{ $t('picker.bestRelease') }}
                                    </span>
                                    <span v-else-if="result.type === 'batch'" :class="CHIP">
                                        {{ $t('picker.batch') }}
                                    </span>
                                    <span
                                        v-if="isPlaying(result)"
                                        class="rounded bg-white/12 px-1.5 py-px font-medium text-white/80"
                                    >
                                        {{ $t('picker.playingNow') }}
                                    </span>
                                    <span
                                        v-if="hasUnsupportedAudio(result)"
                                        class="rounded bg-amber-400/12 px-1.5 py-px font-medium text-amber-300"
                                        :title="$t('picker.unsupportedAudioHint')"
                                    >
                                        {{ $t('picker.unsupportedAudio') }}
                                    </span>
                                    <span v-if="formatRelativeDate(result.date)">
                                        {{ formatRelativeDate(result.date) }}
                                    </span>
                                </div>
                            </div>

                            <div class="flex shrink-0 items-center gap-4 text-xs tabular-nums">
                                <span v-if="result.size" class="w-16 text-right text-faint">
                                    {{ formatBytes(result.size) }}
                                </span>
                                <span
                                    v-if="result.seeders"
                                    :class="[
                                        'flex w-12 items-center justify-end gap-1',
                                        result.seeders >= 10 ? 'text-emerald-400' : 'text-faint',
                                    ]"
                                    :title="$t('picker.seeders', { n: result.seeders })"
                                >
                                    <Sprout :size="12" />
                                    {{ result.seeders }}
                                </span>
                                <span
                                    class="grid size-8 place-items-center rounded-full bg-white text-black opacity-0 transition-opacity group-hover:opacity-100"
                                >
                                    <Play :size="13" fill="currentColor" />
                                </span>
                            </div>
                        </button>
                    </section>
                </div>
            </DialogContent>
        </DialogPortal>
    </DialogRoot>
</template>
