<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { ArrowRight, Star, TrendingUp } from '@lucide/vue';
import type { Media } from '@shared/graphql/queries';
import { useMediaStore } from '../stores/media';
import { useAccountsStore } from '../stores/accounts';
import Badge from './ui/Badge.vue';
import HolidaySnow from './HolidaySnow.vue';
import { accentStyle, profileColor } from '../lib/accent';
import { useFollowingEntries } from '../lib/following';
import { genreLabel, mediaMeta, stripHtml } from '../lib/media-labels';
import { useSnow } from '../lib/holidays';
import { t } from '../i18n';

const SLIDE_MS = 7000;
const SEEN_AVATARS = 3;

const props = defineProps<{ items: Media[] }>();
const mediaStore = useMediaStore();
const accounts = useAccountsStore();
const snow = useSnow();

const heroIndex = ref(0);
const paused = ref(false);

const current = computed(() => props.items[heroIndex.value]);
const brokenLogos = ref(new Set<string>());
const logo = computed(() => {
    const url = current.value && mediaStore.artFor(current.value.id).logo;
    return url && !brokenLogos.value.has(url) ? url : null;
});
// AniList's banner first, then TMDB's backdrop; without either the cover is blurred into one
const backdrop = computed(
    () => current.value?.bannerImage ?? mediaStore.artFor(current.value?.id ?? 0).backdrop
);

// Only the slide on screen asks who has seen it, which keeps the dashboard to one request at a time
const { entries: following } = useFollowingEntries(computed(() => current.value?.id));
const seen = computed(() => following.value.filter((e) => e.status !== 'PLANNING'));
const seenLabel = computed(() => {
    const [first, ...rest] = seen.value;
    if (!first) return '';
    const name = first.user!.name;
    return rest.length
        ? t('hero.seenByOthers', { name, n: rest.length }, rest.length)
        : t('hero.seenBy', { name });
});

// Load every slide's art up front, so logos and backdrops don't pop in mid-slide
watch(
    () => props.items.map((item) => item.id),
    (ids) => ids.forEach((id) => void mediaStore.fetchArt(id)),
    { immediate: true }
);

function go(index: number) {
    if (!props.items.length) return;
    heroIndex.value = (index + props.items.length) % props.items.length;
}
</script>

<template>
    <section
        class="relative h-[min(68vh,620px)] min-h-[440px] overflow-hidden"
        :style="accentStyle(current?.coverImage?.color)"
        @mouseenter="paused = true"
        @mouseleave="paused = false"
    >
        <Transition name="hero-fade">
            <div v-if="current" :key="current.id" class="absolute inset-0">
                <img
                    v-if="backdrop"
                    :src="backdrop"
                    class="absolute inset-0 size-full object-cover"
                />
                <img
                    v-else-if="current.coverImage?.large"
                    :src="current.coverImage.large"
                    class="absolute inset-0 size-full scale-110 object-cover opacity-50 blur-2xl"
                />
                <div v-else class="absolute inset-0 bg-raised" />
                <div
                    class="absolute inset-0 bg-linear-to-r from-surface from-5% via-surface/55 via-40% to-transparent to-75%"
                />
                <div
                    class="absolute inset-0 bg-linear-to-t from-surface via-transparent via-35% to-transparent"
                />
            </div>
        </Transition>

        <HolidaySnow v-if="snow" />

        <Transition name="hero-fade" mode="out-in">
            <div
                v-if="current"
                :key="current.id"
                class="relative z-10 flex h-full max-w-2xl flex-col justify-end gap-4 px-10 pb-14"
            >
                <p class="-mb-1 flex items-center gap-2 text-sm font-semibold text-white/85">
                    <TrendingUp :size="16" :stroke-width="2.5" class="text-accent" />
                    {{ $t('hero.trending', { rank: heroIndex + 1 }) }}
                </p>
                <h2 v-if="logo">
                    <img
                        :src="logo"
                        :alt="accounts.titleOf(current)"
                        class="max-h-32 max-w-md object-contain object-left drop-shadow-lg"
                        @error="brokenLogos = new Set(brokenLogos).add(logo)"
                    />
                </h2>
                <!-- The padding keeps line-clamp from clipping descenders on the last line -->
                <h2
                    v-else
                    class="line-clamp-2 pb-1 font-display text-5xl leading-[1.1] font-bold tracking-tight text-balance"
                >
                    {{ accounts.titleOf(current) }}
                </h2>

                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/70">
                    <span
                        v-if="current.averageScore"
                        class="flex items-center gap-1 font-semibold text-white"
                    >
                        <Star :size="14" class="fill-accent text-accent" />
                        {{ current.averageScore }}%
                    </span>
                    <template v-for="(part, i) in mediaMeta(current)" :key="part">
                        <span v-if="i || current.averageScore" class="text-white/25">•</span>
                        <span>{{ part }}</span>
                    </template>
                </div>

                <button
                    v-if="seen.length"
                    class="-mt-1 flex w-fit cursor-pointer items-center gap-2.5 text-sm text-white/70 transition-colors hover:text-white"
                    :title="seen.map((e) => e.user!.name).join(', ')"
                    @click="mediaStore.viewMedia(current)"
                >
                    <span class="flex -space-x-2">
                        <img
                            v-for="entry in seen.slice(0, SEEN_AVATARS)"
                            :key="entry.id"
                            :src="entry.user!.avatar?.medium ?? undefined"
                            class="size-6 rounded-full bg-raised object-cover ring-2 ring-surface"
                            :style="{
                                '--tw-ring-color': profileColor(entry.user!.options?.profileColor),
                            }"
                        />
                    </span>
                    {{ seenLabel }}
                </button>

                <p class="line-clamp-3 max-w-xl text-sm leading-relaxed text-muted">
                    {{ stripHtml(current.description) }}
                </p>

                <div class="mt-2 flex items-center gap-3">
                    <button
                        class="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-black transition hover:brightness-110 active:scale-[0.97]"
                        @click="mediaStore.viewMedia(current)"
                    >
                        {{ $t('common.viewShow') }}
                        <ArrowRight :size="15" />
                    </button>
                    <div v-if="current.genres?.length" class="ml-2 flex flex-wrap gap-1.5">
                        <Badge
                            v-for="genre in current.genres.filter(Boolean).slice(0, 3)"
                            :key="genre!"
                            variant="tag"
                            :query="{ genres: genre! }"
                        >
                            {{ genreLabel(genre!) }}
                        </Badge>
                    </div>
                </div>
            </div>
        </Transition>

        <div class="absolute right-10 bottom-14 z-10 flex gap-1.5">
            <button
                v-for="(item, i) in items"
                :key="item.id"
                class="h-1 w-8 cursor-pointer overflow-hidden rounded-full bg-white/20"
                :title="accounts.titleOf(item)"
                @click="go(i)"
            >
                <span
                    v-if="i === heroIndex"
                    :key="`${item.id}-${heroIndex}`"
                    :class="['hero-progress block h-full bg-white', paused && 'is-paused']"
                    :style="{ animationDuration: `${SLIDE_MS}ms` }"
                    @animationend="go(heroIndex + 1)"
                />
                <span v-else-if="i < heroIndex" class="block h-full bg-white/50" />
            </button>
        </div>
    </section>
</template>

<style scoped>
.hero-fade-enter-active,
.hero-fade-leave-active {
    transition: opacity 0.5s ease;
}
.hero-fade-leave-active {
    position: absolute;
    inset: 0;
}
.hero-fade-enter-from,
.hero-fade-leave-to {
    opacity: 0;
}

.hero-progress {
    animation: hero-progress linear forwards;
    transform-origin: left;
}
.hero-progress.is-paused {
    animation-play-state: paused;
}

@keyframes hero-progress {
    from {
        transform: scaleX(0);
    }
    to {
        transform: scaleX(1);
    }
}
</style>
