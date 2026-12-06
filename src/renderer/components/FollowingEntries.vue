<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue';
import { ChevronDown, Star } from '@lucide/vue';
import type { FollowingEntry } from '@shared/graphql/queries';
import { useFollowingEntries } from '../lib/following';
import { listStatusLabel } from '../lib/media-labels';
import { useAccountsStore } from '../stores/accounts';
import { useMediaStore } from '../stores/media';

const AVATARS = 5;
const STATUSES = ['CURRENT', 'REPEATING', 'COMPLETED', 'PAUSED', 'DROPPED', 'PLANNING'];

const props = defineProps<{ mediaId: number }>();

const accounts = useAccountsStore();
const mediaStore = useMediaStore();
const { entries, loading } = useFollowingEntries(toRef(props, 'mediaId'));

const episodeTotal = computed(() => mediaStore.episodeTotal(props.mediaId));
const scoreMax = computed(() => accounts.scoreScale().max);

const groups = computed(() =>
    STATUSES.map((status) => ({
        status,
        entries: entries.value
            .filter((e) => e.status === status)
            .sort(
                (a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.progress ?? 0) - (a.progress ?? 0)
            ),
    })).filter((group) => group.entries.length)
);

const largest = computed(() =>
    [...groups.value].sort((a, b) => b.entries.length - a.entries.length).slice(0, 2)
);

// Faces of people who have started it come before those only planning to
const faces = computed(() => groups.value.flatMap((group) => group.entries).slice(0, AVATARS));

const scored = computed(() => entries.value.filter((e) => e.score));
const average = computed(() => {
    if (!scored.value.length) return null;
    const mean = scored.value.reduce((sum, e) => sum + e.score!, 0) / scored.value.length;
    return mean.toFixed(scoreMax.value >= 100 ? 0 : 1);
});

const expanded = ref(false);
watch(
    () => props.mediaId,
    () => (expanded.value = false)
);

const progressOf = (entry: FollowingEntry) =>
    entry.progress && entry.status !== 'COMPLETED' && entry.status !== 'PLANNING'
        ? `${entry.progress}/${episodeTotal.value ?? '?'}`
        : null;
</script>

<template>
    <div
        v-if="loading && !entries.length"
        class="mt-6 flex h-9 animate-pulse items-center gap-3 pl-1"
        aria-busy="true"
    >
        <span class="flex -space-x-2">
            <span
                v-for="i in AVATARS"
                :key="i"
                class="size-7 rounded-full bg-raised ring-2 ring-surface"
            />
        </span>
        <span class="h-3 w-64 rounded bg-raised" />
    </div>
    <div v-else-if="entries.length" class="mt-6">
        <button
            :aria-expanded="expanded"
            aria-controls="following-list"
            @click="expanded = !expanded"
            class="flex w-fit cursor-pointer items-center gap-3 rounded-full py-1 pr-3 pl-1 text-sm transition-colors hover:bg-white/5"
        >
            <span class="flex -space-x-2">
                <img
                    v-for="entry in faces"
                    :key="entry.id"
                    :src="entry.user!.avatar?.medium ?? undefined"
                    alt=""
                    class="size-7 rounded-full bg-raised object-cover ring-2 ring-surface"
                />
            </span>
            <span class="font-medium text-white/85">
                {{ $t('mediaInfo.followingCount', { n: entries.length }, entries.length) }}
            </span>
            <span class="flex items-center gap-2 text-muted">
                <template v-for="group in largest" :key="group.status">
                    <span class="text-white/25">•</span>
                    <span>
                        {{
                            $t(
                                `mediaInfo.followingStatus.${group.status}`,
                                { n: group.entries.length },
                                group.entries.length
                            )
                        }}
                    </span>
                </template>
                <template v-if="average">
                    <span class="text-white/25">•</span>
                    <span
                        class="flex items-center gap-1 tabular-nums"
                        :title="$t('mediaInfo.averageScore', { n: scored.length }, scored.length)"
                    >
                        <Star :size="12" class="-mt-px fill-accent text-accent" />
                        {{ average }}
                    </span>
                </template>
            </span>
            <ChevronDown
                :size="14"
                :class="['text-faint transition-transform', expanded && 'rotate-180']"
            />
        </button>

        <div v-if="expanded" id="following-list" class="mt-3 flex max-w-4xl flex-col gap-4">
            <section v-for="group in groups" :key="group.status">
                <h3 class="mb-1 flex items-baseline gap-2 px-2 text-xs font-medium text-muted">
                    {{ listStatusLabel(group.status) }}
                    <span class="text-faint tabular-nums">{{ group.entries.length }}</span>
                </h3>
                <div class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-2">
                    <RouterLink
                        v-for="entry in group.entries"
                        :key="entry.id"
                        :to="`/profile/${entry.user!.id}`"
                        :title="entry.user!.isFollower ? $t('mediaInfo.mutual') : undefined"
                        class="flex h-10 min-w-0 items-center gap-2.5 rounded-lg px-2 transition-colors hover:bg-white/6"
                    >
                        <img
                            :src="entry.user!.avatar?.medium ?? undefined"
                            alt=""
                            class="size-7 shrink-0 rounded-full bg-raised object-cover"
                        />
                        <span class="min-w-0 flex-1 truncate text-sm font-medium text-white/85">
                            {{ entry.user!.name }}
                        </span>
                        <span v-if="progressOf(entry)" class="text-xs text-faint tabular-nums">
                            {{ progressOf(entry) }}
                        </span>
                        <span
                            class="flex w-11 items-center justify-end gap-1 text-xs text-muted tabular-nums"
                            :title="
                                entry.score
                                    ? $t('mediaInfo.scoreOutOf', {
                                          score: entry.score,
                                          max: scoreMax,
                                      })
                                    : undefined
                            "
                        >
                            <template v-if="entry.score">
                                <Star :size="11" class="-mt-px fill-accent text-accent" />
                                {{ entry.score }}
                            </template>
                        </span>
                    </RouterLink>
                </div>
            </section>
        </div>
    </div>
</template>
