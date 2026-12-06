<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { Play } from '@lucide/vue';
import { useMediaStore } from '../stores/media';
import { useAccountsStore } from '../stores/accounts';
import { accentStyle } from '../lib/accent';
import { formatRelativeDate } from '../lib/format';
import { formatLabel, seasonLabel } from '../lib/media-labels';
import type { ContinueItem } from '../stores/progress';
import { t } from '../i18n';

const props = defineProps<{ item: ContinueItem }>();
const emit = defineEmits<{ play: [] }>();

const mediaStore = useMediaStore();
const accounts = useAccountsStore();

const media = computed(() => props.item.media);
const title = computed(() => accounts.titleOf(media.value));
const accent = computed(() => accentStyle(media.value.coverImage?.color));
const single = computed(() => media.value.format === 'MOVIE' || media.value.episodes === 1);

// The episode it resumes or starts, from the saved release or the show's episode list
const episode = computed(() =>
    mediaStore.episodesFor(media.value.id).find((ep) => ep.number === props.item.episode)
);
const saved = computed(() => props.item.record?.selection.episode);
const thumbnail = computed(
    () =>
        saved.value?.thumbnail ??
        episode.value?.image ??
        media.value.bannerImage ??
        media.value.coverImage?.large ??
        null
);
const episodeTitle = computed(() => saved.value?.title ?? episode.value?.title ?? null);

const watched = computed(() => {
    const record = props.item.record;
    return record ? Math.min(1, record.position / record.duration) : null;
});

// Continue items only include airing shows with an episode out, so it's new unless already started
const newEpisode = computed(() => !props.item.record && media.value.status === 'RELEASING');

const status = computed(() => {
    const record = props.item.record;
    if (record) {
        const left = Math.max(1, Math.ceil((record.duration - record.position) / 60));
        return t('mediaCard.minutesLeft', { n: left });
    }
    const aired = newEpisode.value && episode.value?.airDate;
    const when = aired && formatRelativeDate(aired);
    return when ? t('continueCard.aired', { when }) : t('continueCard.nextEpisode');
});

// The episode number reads on its own, so it needs no separator before the title
const detail = computed(() =>
    single.value
        ? [seasonLabel(media.value), formatLabel(media.value)].filter(Boolean)
        : [t('player.episodeShort', { episode: props.item.episode }), episodeTitle.value].filter(
              Boolean
          )
);

const playLabel = computed(() => {
    if (single.value) return props.item.record ? t('common.resume') : t('common.watch');
    const key = props.item.record ? 'mediaCard.resumeEpisode' : 'mediaCard.watchEpisode';
    return t(key, { episode: props.item.episode });
});

onMounted(() => {
    if (!single.value && !episode.value && !saved.value)
        void mediaStore.fetchEpisodes(media.value.id).catch(() => undefined);
});
</script>

<template>
    <div class="group/card" :style="accent">
        <button
            class="relative block aspect-video w-full cursor-pointer overflow-hidden rounded-xl bg-raised ring-1 ring-white/5 transition duration-200 hover:ring-accent/60"
            :aria-label="`${playLabel}, ${title}`"
            @click="emit('play')"
        >
            <img
                v-if="thumbnail"
                :src="thumbnail"
                alt=""
                class="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover/card:scale-[1.03]"
            />
            <span
                class="absolute inset-0 grid place-items-center bg-black/30 opacity-0 transition-opacity duration-200 group-hover/card:opacity-100"
            >
                <span class="grid size-11 place-items-center rounded-full bg-white text-black">
                    <Play :size="18" fill="currentColor" class="ml-0.5" />
                </span>
            </span>
            <span
                v-if="newEpisode"
                class="absolute top-2 right-2 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-black"
            >
                {{ $t('mediaCard.new') }}
            </span>
            <span v-if="watched !== null" class="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                <span class="block h-full bg-accent" :style="{ width: `${watched * 100}%` }" />
            </span>
        </button>

        <button
            class="mt-2.5 block w-full cursor-pointer px-0.5 text-left"
            @click="mediaStore.viewMedia(media)"
        >
            <span class="block text-[11px] text-faint">{{ status }}</span>
            <span
                class="block truncate text-[13px] leading-snug font-medium transition-colors hover:text-accent"
            >
                {{ title }}
            </span>
            <span class="flex gap-1.5 text-[11px] text-muted">
                <span
                    v-for="(part, i) in detail"
                    :key="i"
                    :class="i ? 'truncate' : 'shrink-0 font-medium text-white/60 tabular-nums'"
                >
                    {{ part }}
                </span>
            </span>
        </button>
    </div>
</template>
