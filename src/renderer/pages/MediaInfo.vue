<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
    Check,
    ChevronLeft,
    ChevronRight,
    Clapperboard,
    Eye,
    Pencil,
    Play,
    Plus,
    Star,
} from '@lucide/vue';
import Badge from '../components/ui/Badge.vue';
import MediaRow from '../components/MediaRow.vue';
import TorrentPickerDialog from '../components/TorrentPickerDialog.vue';
import TrailerDialog from '../components/TrailerDialog.vue';
import BrandIcon from '../components/ui/BrandIcon.vue';
import ListEntryDialog from '../components/ListEntryDialog.vue';
import FollowingEntries from '../components/FollowingEntries.vue';
import { genreLabel, mediaMeta, relationLabel, statusLabel, stripHtml } from '../lib/media-labels';
import { accentStyle } from '../lib/accent';
import { toast } from '../lib/toast';
import { i18n, t } from '../i18n';
import { useMediaStore } from '../stores/media';
import { useAccountsStore } from '../stores/accounts';
import { useListStore } from '../stores/list';
import { useLoadingStore } from '../stores/loading';
import { useProgressStore } from '../stores/progress';
import { isUnaired } from '../lib/watching';
import type { Episode } from '@shared/anizip/types';
import type { WatchProgress } from '@shared/ipc/api';

const EPISODES_PER_PAGE = 16;
const MIN_TAG_RANK = 60;
const MAX_TAGS = 8;
const PAGE_BUTTON =
    'grid h-9 min-w-9 cursor-pointer place-items-center rounded-full px-2 transition-colors disabled:cursor-default disabled:opacity-30';
const PAGE_IDLE = 'text-muted hover:bg-white/8 hover:text-white disabled:hover:bg-transparent';
const ROUND_BUTTON =
    'grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-white/10 transition-colors hover:bg-white/15 disabled:cursor-default disabled:opacity-40';

const STATUS_DOT: Record<string, string> = {
    RELEASING: 'bg-emerald-400',
    NOT_YET_RELEASED: 'bg-amber-400',
    CANCELLED: 'bg-red-400',
    HIATUS: 'bg-red-400',
};

const route = useRoute();
const mediaStore = useMediaStore();
const loadingBar = useLoadingStore();
const accounts = useAccountsStore();
const list = useListStore();
const progress = useProgressStore();

const routeMediaId = computed(() => Number(route.params.id));
const media = computed(() => mediaStore.mediaFor(routeMediaId.value));
// The romaji title when it isn't the one shown, otherwise the native one
const altTitle = computed(() => {
    const title = media.value?.title;
    if (!title) return null;
    const shown = accounts.titleOf(media.value!);
    return title.romaji && title.romaji !== shown ? title.romaji : title.native;
});
const episodes = computed(() => mediaStore.episodesFor(routeMediaId.value));
const episodesLoading = computed(() => mediaStore.episodesLoadingFor(routeMediaId.value));
const mappings = computed(() => mediaStore.mappingsFor(routeMediaId.value));
const selectedEpisode = ref<Episode | null>(null);
const dialogOpen = ref(false);
const listDialogOpen = ref(false);
const trailerOpen = ref(false);
const listEntry = computed(() => list.entryFor(routeMediaId.value));
const details = computed(() => mediaStore.detailsFor(routeMediaId.value));
const chosenPage = ref<number | null>(null);
const descriptionExpanded = ref(false);
const spoilersShown = ref(false);

const description = computed(() => stripHtml(media.value?.description));
const meta = computed(() => (media.value ? mediaMeta(media.value) : []));
const studio = computed(() => details.value?.studios[0] ?? null);

const tags = computed(() => {
    const ranked = (media.value?.tags ?? [])
        .filter((tag) => tag?.name && (tag.rank ?? 0) >= MIN_TAG_RANK)
        .sort((a, b) => (b!.rank ?? 0) - (a!.rank ?? 0));
    const spoiler = (tag: (typeof ranked)[number]) => tag!.isGeneralSpoiler || tag!.isMediaSpoiler;
    return {
        open: ranked
            .filter((tag) => !spoiler(tag))
            .slice(0, MAX_TAGS)
            .map((tag) => tag!.name),
        spoilers: ranked.filter(spoiler).map((tag) => tag!.name),
    };
});

type Link = { label: string; icon: 'anilist' | 'myanimelist'; size: number; url: string };

// MyAnimeList's mark is a wide wordmark, so it gets more room
const links = computed(() => {
    const item = media.value;
    return [
        item?.siteUrl && { label: 'AniList', icon: 'anilist', size: 15, url: item.siteUrl },
        item?.idMal && {
            label: 'MyAnimeList',
            icon: 'myanimelist',
            size: 22,
            url: `https://myanimelist.net/anime/${item.idMal}`,
        },
    ].filter((link): link is Link => Boolean(link));
});

const sequel = computed(
    () => details.value?.related.find((r) => r.relation === 'SEQUEL')?.media ?? null
);

// Cards carry enough to know what the details will hold, so placeholders only stand in for what's coming
const detailsPending = ref(false);
const relatedAnime = computed(() =>
    (media.value?.relations?.edges ?? []).filter((edge) => edge?.node?.type === 'ANIME')
);
const expectsSequel = computed(() =>
    relatedAnime.value.some((edge) => edge?.relationType === 'SEQUEL')
);
const tagsPending = computed(() => detailsPending.value && !media.value?.tags);
const TAG_PLACEHOLDERS = [64, 52, 76, 58, 88, 60];
const relatedLabels = computed(
    () =>
        new Map(
            details.value?.related.map(({ relation, media }) => [media.id, relationLabel(relation)])
        )
);

// Only offer to expand when the clamp actually cuts something off
const descriptionEl = ref<HTMLElement | null>(null);
const descriptionClamped = ref(false);
function measureClamp() {
    const el = descriptionEl.value;
    if (el && !descriptionExpanded.value) {
        descriptionClamped.value = el.scrollHeight > el.clientHeight + 1;
    }
}
const clampObserver = new ResizeObserver(measureClamp);
watch(descriptionEl, (el) => {
    clampObserver.disconnect();
    if (el) clampObserver.observe(el);
});
watch(description, () => nextTick(measureClamp));

// AniList's banner first, then TMDB's backdrop; without either the cover is blurred into one
const backdrop = computed(
    () => media.value?.bannerImage ?? mediaStore.artFor(routeMediaId.value).backdrop
);
const fallbackThumbnail = computed(() => backdrop.value ?? media.value?.coverImage?.large ?? null);
type WatchAction = { episode: Episode | null; label: string; resume?: WatchProgress | null };

// Continues from whichever is newer, local playback or list progress. Finished shows start over,
// movies have no episode to name.
const watchAction = computed<WatchAction>(() => {
    const aired = episodes.value.filter((ep) => !isUnaired(ep));
    if (!aired.length) return { episode: null, label: t('mediaInfo.notAvailable') };

    const id = routeMediaId.value;
    const entry = list.entryFor(id);
    const local = progress.continuePoint(id);
    const watched = local ? local.episode - 1 : (entry?.progress ?? 0);
    const single = media.value?.format === 'MOVIE' || episodes.value.length === 1;
    const finished =
        (!local && entry?.status === 'COMPLETED') ||
        (watched > 0 && watched >= episodes.value.length);
    if (finished) {
        const label = single ? t('mediaInfo.rewatch') : t('mediaInfo.rewatchFromStart');
        return { episode: aired[0], label };
    }

    const next = watched ? episodes.value.find((ep) => ep.number === watched + 1) : aired[0];
    if (!next) return { episode: null, label: t('mediaInfo.caughtUp') };
    if (isUnaired(next)) {
        const label = next.airDate
            ? t('mediaInfo.airsOn', { episode: next.number, date: formatAirDate(next.airDate) })
            : t('mediaInfo.airsSoon', { episode: next.number });
        return { episode: null, label };
    }
    const resume = progress.resumable(id, next.number);
    const label = single
        ? t(resume ? 'common.resume' : 'common.watch')
        : t(resume ? 'mediaCard.resumeEpisode' : 'mediaCard.watchEpisode', {
              episode: next.number,
          });
    return { episode: next, label, resume };
});

const episodePages = computed(() =>
    Array.from({ length: Math.ceil(episodes.value.length / EPISODES_PER_PAGE) }, (_, i) =>
        episodes.value.slice(i * EPISODES_PER_PAGE, (i + 1) * EPISODES_PER_PAGE)
    )
);
const pageLabels = computed(() =>
    episodePages.value.map((page) =>
        t('mediaInfo.pageRange', { from: page[0].number, to: page[page.length - 1].number })
    )
);

// Opens on the next episode to watch until a page is picked
const pageIndex = computed(() => {
    const target = watchAction.value.episode?.number ?? episodes.value.find(isUnaired)?.number ?? 1;
    const page =
        chosenPage.value ??
        episodePages.value.findIndex((p) => p.some((ep) => ep.number === target));
    return Math.min(Math.max(page, 0), Math.max(episodePages.value.length - 1, 0));
});
const visibleEpisodes = computed(() => episodePages.value[pageIndex.value] ?? []);

// First, last and the neighbours of the current page, with null marking skipped pages
const pageItems = computed(() => {
    const last = episodePages.value.length - 1;
    const current = pageIndex.value;
    const shown = [...new Set([0, current - 1, current, current + 1, last])]
        .filter((i) => i >= 0 && i <= last)
        .sort((a, b) => a - b);
    return shown.flatMap((i, k) => {
        const gap = k ? i - shown[k - 1] : 1;
        return gap === 2 ? [i - 1, i] : gap > 2 ? [null, i] : [i];
    });
});

const pagerEl = ref<HTMLElement | null>(null);
const jumpDraft = ref('');

// The last page can be shorter, so keep the pager where it was instead of letting it shift
async function goToPage(index: number) {
    const el = pagerEl.value;
    const before = el?.getBoundingClientRect().top;
    chosenPage.value = index;
    await nextTick();
    if (el && before !== undefined) {
        el.closest('main')?.scrollBy(0, el.getBoundingClientRect().top - before);
    }
}

function jumpToEpisode() {
    const number = Number(jumpDraft.value);
    jumpDraft.value = '';
    if (!number) return;
    const index = episodePages.value.findIndex((p) => p[p.length - 1].number >= number);
    goToPage(index === -1 ? episodePages.value.length - 1 : index);
}

function startWatching(action: WatchAction) {
    if (action.resume && media.value) void progress.resume(media.value, action.resume);
    else if (action.episode) openDialog(action.episode);
}

// Only for an episode in progress, finished ones get the watched badge
function watchedFraction(ep: Episode): number | null {
    const record = progress.forEpisode(routeMediaId.value, ep.number);
    if (!record || record.finished) return null;
    return Math.min(1, record.position / record.duration);
}

// A rewatch keeps the episode watched, and shows its progress on top
function isWatched(ep: Episode): boolean {
    const record = progress.forEpisode(routeMediaId.value, ep.number);
    return ep.number <= (listEntry.value?.progress ?? 0) || Boolean(record?.finished);
}

// The router reuses this page when only the id changes, so load on every id
const loadError = ref<{ missing: boolean; detail?: string } | null>(null);

async function load(id: number) {
    loadError.value = null;
    selectedEpisode.value = null;
    chosenPage.value = null;
    dialogOpen.value = false;
    listDialogOpen.value = false;
    trailerOpen.value = false;
    descriptionExpanded.value = false;
    spoilersShown.value = false;
    loadingBar.start();
    mediaStore.setSelectedMedia(id);
    void mediaStore.fetchArt(id);
    try {
        // Cards only carry list fields, so always load the details (streaming episodes etc.)
        const details = mediaStore.fetchMedia(id);
        detailsPending.value = !mediaStore.detailsFor(id);
        void details
            .catch(() => undefined)
            .finally(() => {
                if (routeMediaId.value === id) detailsPending.value = false;
            });
        const loadedMedia = media.value ?? (await details);
        if (!loadedMedia) {
            loadError.value = { missing: true };
            return;
        }
        if (loadedMedia.status !== 'NOT_YET_RELEASED') {
            await mediaStore.fetchEpisodes(id);
        }
    } catch (err) {
        if (media.value)
            toast.error(err instanceof Error ? err.message : t('mediaInfo.loadFailed'));
        else loadError.value = { missing: false, detail: err instanceof Error ? err.message : '' };
    } finally {
        loadingBar.finish();
    }
}

watch(routeMediaId, (id) => void load(id), { immediate: true });

const titleEl = ref<HTMLElement | null>(null);
const stickyVisible = ref(false);
const observer = new IntersectionObserver(
    ([entry]) => {
        stickyVisible.value = !entry.isIntersecting;
    },
    { threshold: 0 }
);

watch(titleEl, (el) => {
    observer.disconnect();
    stickyVisible.value = false;
    if (el) observer.observe(el);
});

onUnmounted(() => {
    observer.disconnect();
    clampObserver.disconnect();
});

function openDialog(ep: Episode) {
    selectedEpisode.value = ep;
    dialogOpen.value = true;
}

const formatAirDate = (date: string) =>
    new Date(date).toLocaleDateString(i18n.global.locale.value, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
</script>

<template>
    <div class="min-h-full pb-16" :style="accentStyle(media?.coverImage?.color)">
        <div class="sticky top-0 z-50 h-0 overflow-visible">
            <Transition name="sticky-fade">
                <div
                    v-if="stickyVisible && media"
                    class="flex items-center gap-3 border-b border-line bg-surface/85 px-8 py-3 backdrop-blur-md"
                >
                    <img
                        v-if="media.coverImage?.large"
                        :src="media.coverImage.large"
                        class="h-10 w-7 shrink-0 rounded object-cover"
                    />
                    <p class="truncate font-display font-semibold">
                        {{ accounts.titleOf(media) }}
                    </p>
                    <button
                        v-if="watchAction.episode"
                        class="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold text-black transition hover:brightness-110"
                        @click="startWatching(watchAction)"
                    >
                        <Play :size="12" fill="currentColor" /> {{ watchAction.label }}
                    </button>
                </div>
            </Transition>
        </div>

        <template v-if="media">
            <section class="relative h-[340px] overflow-hidden">
                <img
                    v-if="backdrop"
                    :src="backdrop"
                    class="absolute inset-0 size-full object-cover"
                />
                <img
                    v-else-if="media.coverImage?.large"
                    :src="media.coverImage.large"
                    class="absolute inset-0 size-full scale-110 object-cover opacity-50 blur-2xl"
                />
                <div
                    class="absolute inset-0 bg-linear-to-t from-surface via-surface/40 to-transparent"
                />
                <div
                    class="absolute inset-0 bg-linear-to-r from-surface/70 via-transparent to-transparent"
                />
            </section>

            <div class="mx-auto max-w-[1440px]">
                <div class="relative -mt-40 flex gap-8 px-10">
                    <div
                        class="aspect-2/3 w-[190px] min-[1400px]:w-[220px] shrink-0 self-start overflow-hidden rounded-xl bg-raised shadow-2xl shadow-black/70 ring-1 ring-white/10"
                    >
                        <img
                            v-if="media.coverImage?.large"
                            :src="media.coverImage.large"
                            class="size-full object-cover"
                        />
                    </div>

                    <div class="flex min-w-0 flex-1 flex-col justify-end pt-28">
                        <h1
                            ref="titleEl"
                            class="font-display text-4xl leading-tight font-bold tracking-tight text-balance select-text"
                        >
                            {{ accounts.titleOf(media) }}
                        </h1>
                        <p v-if="altTitle" class="mt-1 truncate text-sm text-muted select-text">
                            {{ altTitle }}
                        </p>

                        <div
                            class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted"
                        >
                            <span
                                v-if="media.averageScore"
                                class="flex items-center gap-1 font-semibold text-white"
                            >
                                <Star :size="14" class="fill-accent text-accent" />
                                {{ media.averageScore }}%
                            </span>
                            <span v-if="media.status" class="flex items-center gap-1.5">
                                <span
                                    :class="[
                                        'size-1.5 rounded-full',
                                        STATUS_DOT[media.status] ?? 'bg-white/40',
                                    ]"
                                />
                                {{ statusLabel(media.status) }}
                            </span>
                            <template v-for="part in meta" :key="part">
                                <span class="text-white/25">•</span>
                                <span>{{ part }}</span>
                            </template>
                            <template v-if="studio">
                                <span class="text-white/25">•</span>
                                <span>{{ studio }}</span>
                            </template>
                            <template v-else-if="detailsPending">
                                <span class="text-white/25">•</span>
                                <span class="h-3.5 w-24 animate-pulse rounded bg-raised" />
                            </template>
                        </div>

                        <div class="mt-5 flex items-center gap-3">
                            <button
                                class="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg whitespace-nowrap bg-accent px-5 py-2.5 text-sm font-semibold text-black transition hover:brightness-110 active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
                                :disabled="!watchAction.episode"
                                @click="startWatching(watchAction)"
                            >
                                <Play v-if="watchAction.episode" :size="15" fill="currentColor" />
                                {{ watchAction.label }}
                            </button>
                            <button
                                v-if="accounts.anilist"
                                :class="ROUND_BUTTON"
                                :disabled="accounts.anilistExpiry()?.expired"
                                :title="
                                    accounts.anilistExpiry()?.expired
                                        ? $t('mediaInfo.reconnectToEdit')
                                        : listEntry
                                          ? $t('mediaInfo.editEntry')
                                          : $t('mediaInfo.addToList')
                                "
                                @click="listDialogOpen = true"
                            >
                                <Pencil v-if="listEntry" :size="16" />
                                <Plus v-else :size="18" />
                            </button>
                            <button
                                v-if="details?.trailer"
                                :class="ROUND_BUTTON"
                                :title="$t('mediaInfo.trailer')"
                                @click="trailerOpen = true"
                            >
                                <Clapperboard :size="16" />
                            </button>
                            <span
                                v-else-if="detailsPending"
                                class="size-10 shrink-0 animate-pulse rounded-full bg-raised"
                            />
                            <a
                                v-for="link in links"
                                :key="link.icon"
                                :href="link.url"
                                target="_blank"
                                :class="ROUND_BUTTON"
                                :title="$t('mediaInfo.openOn', { site: link.label })"
                            >
                                <BrandIcon :name="link.icon" :size="link.size" />
                            </a>
                            <button
                                v-if="sequel"
                                class="ml-2 flex min-w-0 cursor-pointer items-center gap-1 text-sm text-muted transition-colors hover:text-white"
                                @click="mediaStore.viewMedia(sequel)"
                            >
                                <span class="shrink-0">{{ $t('mediaInfo.sequel') }}</span>
                                <span class="truncate font-medium text-white/80">
                                    {{ accounts.titleOf(sequel) }}
                                </span>
                                <ChevronRight :size="15" class="shrink-0" />
                            </button>
                            <span
                                v-else-if="detailsPending && expectsSequel"
                                class="ml-2 h-4 w-64 animate-pulse rounded bg-raised"
                            />
                        </div>

                        <div v-if="description" class="mt-6 max-w-[34rem]">
                            <p
                                ref="descriptionEl"
                                :class="[
                                    'text-sm leading-relaxed text-pretty text-muted select-text',
                                    !descriptionExpanded && 'line-clamp-3',
                                ]"
                            >
                                {{ description }}
                            </p>
                            <button
                                v-if="descriptionClamped"
                                class="mt-1.5 cursor-pointer text-xs font-semibold text-accent hover:underline"
                                @click="descriptionExpanded = !descriptionExpanded"
                            >
                                {{
                                    descriptionExpanded
                                        ? $t('mediaInfo.showLess')
                                        : $t('mediaInfo.showMore')
                                }}
                            </button>
                        </div>

                        <div
                            v-if="media.genres?.length || tags.open.length || tagsPending"
                            class="mt-5 flex flex-wrap items-center gap-1.5"
                        >
                            <Badge
                                v-for="genre in (media.genres ?? []).filter(Boolean)"
                                :key="genre!"
                                variant="tag"
                                :query="{ genres: genre! }"
                            >
                                {{ genreLabel(genre!) }}
                            </Badge>
                            <template v-if="tagsPending">
                                <span
                                    v-for="width in TAG_PLACEHOLDERS"
                                    :key="width"
                                    class="h-[23px] animate-pulse rounded-md bg-raised"
                                    :style="{ width: `${width}px` }"
                                />
                            </template>
                            <Badge
                                v-for="tag in tags.open"
                                :key="tag"
                                variant="tag"
                                :query="{ tags: tag }"
                            >
                                {{ tag }}
                            </Badge>
                            <template v-if="spoilersShown">
                                <Badge
                                    v-for="tag in tags.spoilers"
                                    :key="tag"
                                    variant="spoiler"
                                    :query="{ tags: tag }"
                                >
                                    {{ tag }}
                                </Badge>
                            </template>
                            <button
                                v-else-if="tags.spoilers.length"
                                class="flex cursor-pointer items-center gap-1 px-1.5 text-[11px] text-faint transition-colors hover:text-muted"
                                @click="spoilersShown = true"
                            >
                                <Eye :size="12" />
                                {{
                                    $t(
                                        'mediaInfo.spoilers',
                                        { n: tags.spoilers.length },
                                        tags.spoilers.length
                                    )
                                }}
                            </button>
                        </div>

                        <FollowingEntries :media-id="media.id" />
                    </div>
                </div>

                <section v-if="episodesLoading || episodes.length" class="mt-10 px-10">
                    <div class="mb-4 flex items-baseline gap-3">
                        <h2 class="font-display text-xl font-semibold tracking-tight">
                            {{ $t('mediaInfo.episodes') }}
                        </h2>
                        <span v-if="episodes.length" class="text-sm text-faint">
                            {{ episodes.length }}
                        </span>
                    </div>

                    <div
                        class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-5 gap-y-7"
                    >
                        <template v-if="episodesLoading">
                            <div v-for="i in 8" :key="i" class="animate-pulse">
                                <div class="aspect-video rounded-xl bg-raised" />
                                <div class="mt-3 h-3 w-3/4 rounded bg-raised" />
                                <div class="mt-2 h-2.5 w-1/2 rounded bg-raised" />
                            </div>
                        </template>

                        <button
                            v-for="ep in visibleEpisodes"
                            v-else
                            :key="ep.key"
                            data-episode
                            class="group cursor-pointer self-start text-left disabled:cursor-default"
                            :disabled="isUnaired(ep)"
                            @click="openDialog(ep)"
                        >
                            <div
                                :class="[
                                    'relative aspect-video overflow-hidden rounded-xl bg-raised ring-1 ring-white/5 transition group-enabled:group-hover:ring-accent/60',
                                    isUnaired(ep) && 'opacity-40',
                                    isWatched(ep) &&
                                        'opacity-50 grayscale group-hover:opacity-100 group-hover:grayscale-0',
                                ]"
                            >
                                <img
                                    v-if="ep.image"
                                    :src="ep.image"
                                    class="absolute inset-0 size-full object-cover transition duration-300 group-enabled:group-hover:scale-105"
                                />
                                <img
                                    v-else-if="fallbackThumbnail"
                                    :src="fallbackThumbnail"
                                    class="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-[2px]"
                                />
                                <div
                                    class="absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-transparent"
                                />
                                <div
                                    class="absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity group-enabled:group-hover:opacity-100"
                                >
                                    <span
                                        class="grid size-11 place-items-center rounded-full bg-white text-black"
                                    >
                                        <Play :size="18" fill="currentColor" />
                                    </span>
                                </div>
                                <span
                                    class="absolute bottom-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold"
                                >
                                    {{ $t('mediaCard.episodeShort', { episode: ep.number }) }}
                                </span>
                                <span
                                    v-if="ep.runtime"
                                    class="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] text-white/80"
                                >
                                    {{ $t('mediaInfo.runtime', { n: ep.runtime }) }}
                                </span>
                                <span
                                    v-if="isWatched(ep)"
                                    class="absolute top-2 right-2 flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold"
                                >
                                    <Check :size="12" :stroke-width="3" />
                                    {{ $t('mediaInfo.watched') }}
                                </span>
                                <div
                                    v-if="watchedFraction(ep) !== null"
                                    class="absolute inset-x-0 bottom-0 h-1 bg-white/20"
                                >
                                    <div
                                        class="h-full bg-accent"
                                        :style="{ width: `${watchedFraction(ep)! * 100}%` }"
                                    />
                                </div>
                            </div>
                            <p
                                :class="[
                                    'mt-2.5 truncate text-sm font-medium',
                                    isWatched(ep) && 'text-muted',
                                ]"
                            >
                                {{ ep.title || $t('player.episode', { episode: ep.number }) }}
                            </p>
                            <p
                                v-if="ep.overview"
                                class="mt-1 line-clamp-2 text-xs leading-relaxed text-faint"
                            >
                                {{ ep.overview }}
                            </p>
                            <p class="mt-1.5 text-[11px] text-faint">
                                <template v-if="ep.airDate">
                                    {{
                                        $t(isUnaired(ep) ? 'mediaInfo.airs' : 'mediaInfo.aired', {
                                            date: formatAirDate(ep.airDate),
                                        })
                                    }}
                                </template>
                                <template v-else-if="isUnaired(ep)">{{
                                    $t('mediaInfo.notAired')
                                }}</template>
                            </p>
                        </button>
                    </div>

                    <nav
                        ref="pagerEl"
                        v-if="!episodesLoading && episodePages.length > 1"
                        class="mt-8 grid grid-cols-[1fr_auto_1fr] items-center gap-4"
                    >
                        <div />
                        <div class="flex items-center gap-1 text-sm tabular-nums">
                            <button
                                :class="[PAGE_BUTTON, PAGE_IDLE]"
                                :disabled="pageIndex === 0"
                                :title="$t('mediaInfo.previousPage')"
                                @click="goToPage(pageIndex - 1)"
                            >
                                <ChevronLeft :size="16" />
                            </button>
                            <template v-for="(item, k) in pageItems" :key="item ?? `gap${k}`">
                                <span v-if="item === null" class="w-6 text-center text-faint"
                                    >…</span
                                >
                                <button
                                    v-else
                                    :class="[
                                        PAGE_BUTTON,
                                        item === pageIndex
                                            ? 'bg-white font-semibold text-black'
                                            : PAGE_IDLE,
                                    ]"
                                    :title="$t('mediaInfo.pageTitle', { range: pageLabels[item] })"
                                    @click="goToPage(item)"
                                >
                                    {{ item + 1 }}
                                </button>
                            </template>
                            <button
                                :class="[PAGE_BUTTON, PAGE_IDLE]"
                                :disabled="pageIndex === episodePages.length - 1"
                                :title="$t('mediaInfo.nextPage')"
                                @click="goToPage(pageIndex + 1)"
                            >
                                <ChevronRight :size="16" />
                            </button>
                        </div>
                        <label
                            class="flex h-9 w-36 items-center justify-self-end rounded-lg bg-white/5 px-3 ring-1 ring-line focus-within:ring-accent/60"
                        >
                            <input
                                v-model="jumpDraft"
                                type="number"
                                min="1"
                                :max="episodes.length"
                                :placeholder="$t('mediaInfo.goToEpisode')"
                                class="w-full min-w-0 [appearance:textfield] bg-transparent text-sm tabular-nums outline-none placeholder:text-faint [&::-webkit-inner-spin-button]:appearance-none"
                                @keydown.enter="jumpToEpisode"
                            />
                        </label>
                    </nav>
                </section>

                <MediaRow
                    :title="$t('mediaInfo.related')"
                    :items="details?.related.map((r) => r.media) ?? []"
                    :loading="detailsPending && relatedAnime.length > 0"
                    :placeholders="Math.min(relatedAnime.length, 8)"
                    :labels="relatedLabels"
                    gutter="px-10"
                    class="mt-4"
                />
                <MediaRow
                    :title="$t('mediaInfo.moreLikeThis')"
                    :items="details?.recommendations ?? []"
                    :loading="detailsPending"
                    gutter="px-10"
                />
            </div>
        </template>

        <div v-else-if="loadError" class="flex flex-col items-center px-10 py-40 text-center">
            <p class="font-display text-xl font-semibold">
                {{ loadError.missing ? $t('mediaInfo.notFound') : $t('mediaInfo.loadFailed') }}
            </p>
            <p class="mt-1 max-w-md text-sm text-muted">
                {{
                    loadError.missing
                        ? $t('mediaInfo.notFoundHint')
                        : $t('mediaInfo.loadFailedHint')
                }}
            </p>
            <p v-if="loadError.detail" class="mt-3 max-w-md text-xs text-faint select-text">
                {{ loadError.detail }}
            </p>
            <div class="mt-6 flex gap-2">
                <button
                    class="h-9 cursor-pointer rounded-lg bg-white/10 px-4 text-sm font-medium transition-colors hover:bg-white/15"
                    @click="$router.back()"
                >
                    {{ $t('common.back') }}
                </button>
                <button
                    v-if="!loadError.missing"
                    class="h-9 cursor-pointer rounded-lg bg-accent px-4 text-sm font-semibold text-black transition hover:brightness-110"
                    @click="load(routeMediaId)"
                >
                    {{ $t('search.tryAgain') }}
                </button>
            </div>
        </div>

        <template v-else>
            <div class="h-[340px] animate-pulse bg-raised/60" />
            <div class="mx-auto -mt-40 flex max-w-[1440px] gap-8 px-10">
                <div
                    class="aspect-2/3 w-[190px] animate-pulse rounded-xl bg-raised min-[1400px]:w-[220px]"
                />
            </div>
        </template>
    </div>

    <ListEntryDialog v-model:open="listDialogOpen" :media-id="routeMediaId" />
    <TrailerDialog
        v-if="details?.trailer && media"
        v-model:open="trailerOpen"
        :trailer="details.trailer"
        :title="accounts.titleOf(media)"
    />
    <TorrentPickerDialog
        v-if="selectedEpisode && media"
        v-model:open="dialogOpen"
        :episode="selectedEpisode"
        :anilist-id="media.id"
        :titles="[media.title?.romaji, media.title?.english].filter((t): t is string => !!t)"
        :episode-count="media.episodes ?? null"
        :mappings="mappings"
    />
</template>

<style scoped>
.sticky-fade-enter-active,
.sticky-fade-leave-active {
    transition:
        opacity 0.15s ease,
        transform 0.15s ease;
}
.sticky-fade-enter-from,
.sticky-fade-leave-to {
    opacity: 0;
    transform: translateY(-6px);
}
</style>
