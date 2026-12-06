<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { ArrowDown, ArrowUp, Check, Copy, Radio } from '@lucide/vue';
import type { PeerFlag, TorrentDetails } from '@shared/ipc/api';
import SectionSidebar from '../components/SectionSidebar.vue';
import SettingsSection from '../components/settings/SettingsSection.vue';
import { formatBytes, formatPercent, formatRelativeDate, formatSpeed } from '../lib/format';
import { usePlayerStore } from '../stores/player';
import { t } from '../i18n';

const POLL_MS = 1000;
const FILTER_FROM = 8;

const SECTIONS = computed(() =>
    ['overview', 'files', 'peers', 'trackers'].map((id) => ({
        id,
        label: t(`torrent.sections.${id}`),
    }))
);

const player = usePlayerStore();
const details = ref<TorrentDetails | null>(null);
const loaded = ref(false);
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;

async function refresh() {
    details.value = await window.api.torrentDetails().catch(() => null);
    now.value = Date.now();
    loaded.value = true;
}

onMounted(() => {
    void refresh();
    timer = setInterval(refresh, POLL_MS);
});
onUnmounted(() => clearInterval(timer));
watch(() => player.streamId, refresh);

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

function formatElapsed(ms: number) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const copied = ref(false);
async function copyHash() {
    if (!details.value) return;
    await navigator.clipboard.writeText(details.value.infoHash);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
}

const PROTOCOLS = ['dht', 'lsd', 'pex', 'utp', 'portMapping', 'incoming', 'keepFiles'] as const;

const filter = ref('');
const files = computed(() => {
    const all = details.value?.files ?? [];
    const query = filter.value.trim().toLowerCase();
    return query ? all.filter((file) => file.path.toLowerCase().includes(query)) : all;
});

const FLAGS: PeerFlag[] = ['seeder', 'utp', 'incoming', 'encrypted'];

const STAT_LABEL = 'text-xs text-faint';
const TABLE = 'overflow-hidden rounded-xl bg-raised/60 ring-1 ring-line';
const HEAD = 'px-5 py-2.5 text-xs whitespace-nowrap text-faint';
const ROW = 'border-t border-line px-5 py-2.5 text-sm whitespace-nowrap';
</script>

<template>
    <div v-if="!details" class="flex min-h-full flex-col px-8 py-8">
        <h1 class="font-display text-2xl font-semibold tracking-tight">
            {{ $t('torrent.title') }}
        </h1>
        <div
            v-if="loaded"
            class="flex flex-1 flex-col items-center justify-center pb-24 text-center"
        >
            <Radio :size="28" class="text-white/25" />
            <p class="mt-4 font-display text-lg font-medium">{{ $t('torrent.idle') }}</p>
            <p class="mt-1 max-w-xs text-sm text-balance text-muted">
                {{ $t('torrent.idleDescription') }}
            </p>
            <RouterLink
                to="/"
                class="mt-5 inline-flex h-8 items-center rounded-full bg-white/10 px-4 text-xs font-medium transition-colors hover:bg-white/20"
            >
                {{ $t('player.browse') }}
            </RouterLink>
        </div>
    </div>

    <div v-else class="flex min-h-full">
        <SectionSidebar :title="$t('torrent.title')" :sections="SECTIONS" />

        <div class="min-w-0 flex-1 px-8 py-8 pb-24">
            <div class="max-w-5xl space-y-12">
                <section id="overview" class="scroll-mt-6">
                    <h2 class="font-display text-xl leading-snug font-semibold break-words">
                        {{ details.name }}
                    </h2>
                    <button
                        class="mt-1 inline-flex cursor-pointer items-center gap-1.5 font-mono text-xs text-faint transition-colors hover:text-white/70"
                        :title="$t('torrent.copyHash')"
                        @click="copyHash"
                    >
                        {{ details.infoHash }}
                        <component :is="copied ? Check : Copy" :size="12" />
                    </button>

                    <div class="mt-6 rounded-xl bg-raised/60 p-5 ring-1 ring-line">
                        <div class="flex items-baseline justify-between gap-6">
                            <div class="min-w-0">
                                <p class="text-xs text-accent">{{ $t('torrent.streaming') }}</p>
                                <p class="mt-0.5 truncate text-sm font-medium">
                                    {{ fileName(details.video.path) }}
                                </p>
                            </div>
                            <p class="shrink-0 font-display text-3xl font-semibold tabular-nums">
                                {{ formatPercent(details.video.progress) }}
                            </p>
                        </div>
                        <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8">
                            <div
                                class="h-full rounded-full bg-accent transition-[width] duration-700"
                                :style="{ width: `${details.video.progress * 100}%` }"
                            />
                        </div>
                        <p class="mt-2 text-xs text-faint tabular-nums">
                            {{
                                $t('torrent.ofSize', {
                                    downloaded: formatBytes(details.video.downloaded),
                                    size: formatBytes(details.video.size),
                                })
                            }}
                        </p>

                        <dl class="mt-5 grid grid-cols-4 gap-4 border-t border-line pt-4">
                            <div>
                                <dt :class="STAT_LABEL">{{ $t('torrent.down') }}</dt>
                                <dd class="mt-0.5 text-lg font-medium tabular-nums">
                                    {{ formatSpeed(details.downloadSpeed) }}
                                </dd>
                            </div>
                            <div>
                                <dt :class="STAT_LABEL">{{ $t('torrent.up') }}</dt>
                                <dd class="mt-0.5 text-lg font-medium tabular-nums">
                                    {{ formatSpeed(details.uploadSpeed) }}
                                </dd>
                            </div>
                            <div>
                                <dt :class="STAT_LABEL">{{ $t('torrent.peerCount') }}</dt>
                                <dd class="mt-0.5 text-lg font-medium tabular-nums">
                                    {{ details.peers.length }}
                                </dd>
                            </div>
                            <div>
                                <dt :class="STAT_LABEL">{{ $t('torrent.elapsed') }}</dt>
                                <dd class="mt-0.5 text-lg font-medium tabular-nums">
                                    {{ formatElapsed(now - details.startedAt) }}
                                </dd>
                            </div>
                        </dl>
                    </div>

                    <dl class="mt-4 grid grid-cols-5 gap-4 px-5 text-sm tabular-nums">
                        <div>
                            <dt :class="STAT_LABEL">{{ $t('torrent.downloaded') }}</dt>
                            <dd class="mt-0.5">{{ formatBytes(details.downloaded) }}</dd>
                        </div>
                        <div>
                            <dt :class="STAT_LABEL">{{ $t('torrent.uploaded') }}</dt>
                            <dd class="mt-0.5">{{ formatBytes(details.uploaded) }}</dd>
                        </div>
                        <div>
                            <dt :class="STAT_LABEL">{{ $t('torrent.torrentSize') }}</dt>
                            <dd class="mt-0.5">{{ formatBytes(details.size) }}</dd>
                        </div>
                        <div>
                            <dt :class="STAT_LABEL">{{ $t('torrent.torrentProgress') }}</dt>
                            <dd class="mt-0.5">{{ formatPercent(details.progress) }}</dd>
                        </div>
                        <div>
                            <dt :class="STAT_LABEL">{{ $t('torrent.pieces') }}</dt>
                            <dd class="mt-0.5">
                                {{
                                    $t('torrent.piecesValue', {
                                        count: details.pieceCount,
                                        size: formatBytes(details.pieceSize),
                                    })
                                }}
                            </dd>
                        </div>
                    </dl>

                    <h3 class="mt-8 text-sm font-medium">{{ $t('torrent.connection') }}</h3>
                    <ul class="mt-3 grid grid-cols-3 gap-x-6 gap-y-3">
                        <li v-for="key in PROTOCOLS" :key="key" class="flex gap-2.5">
                            <span
                                :class="[
                                    'mt-1.5 size-1.5 shrink-0 rounded-full',
                                    details.protocols[key] ? 'bg-emerald-400' : 'bg-white/20',
                                ]"
                            />
                            <div>
                                <p :class="['text-sm', !details.protocols[key] && 'text-faint']">
                                    {{ $t(`torrent.protocols.${key}`) }}
                                </p>
                                <p class="text-xs text-faint">
                                    {{ $t(`torrent.protocols.${key}Description`) }}
                                </p>
                            </div>
                        </li>
                    </ul>
                </section>

                <SettingsSection
                    id="files"
                    bare
                    :title="$t('torrent.sections.files')"
                    :description="$t('torrent.filesDescription')"
                >
                    <div
                        v-if="details.files.length >= FILTER_FROM"
                        class="mb-3 flex items-center gap-3"
                    >
                        <input
                            v-model="filter"
                            type="text"
                            spellcheck="false"
                            :placeholder="$t('torrent.filterFiles')"
                            class="h-9 w-72 rounded-lg bg-white/5 px-3 text-sm ring-1 ring-line outline-none placeholder:text-faint focus:bg-white/8 focus:ring-white/20"
                        />
                        <span class="text-xs text-faint tabular-nums">
                            {{
                                $t('torrent.fileCount', {
                                    shown: files.length,
                                    total: details.files.length,
                                })
                            }}
                        </span>
                    </div>
                    <div :class="TABLE">
                        <div class="grid grid-cols-[1fr_6rem_9rem]">
                            <div :class="HEAD">{{ $t('torrent.columns.name') }}</div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.size') }}
                            </div>
                            <div :class="HEAD">{{ $t('torrent.columns.progress') }}</div>
                            <template v-for="file in files" :key="file.path">
                                <div :class="[ROW, 'min-w-0']">
                                    <p
                                        :class="[
                                            'truncate',
                                            file.selected ? 'font-medium' : 'text-muted',
                                        ]"
                                        :title="file.path"
                                    >
                                        {{ fileName(file.path) }}
                                    </p>
                                    <p v-if="file.selected" class="text-xs text-accent">
                                        {{ $t('torrent.streaming') }}
                                    </p>
                                </div>
                                <div :class="[ROW, 'text-right text-muted tabular-nums']">
                                    {{ formatBytes(file.size) }}
                                </div>
                                <div :class="[ROW, 'flex items-center gap-2.5']">
                                    <div class="h-1 flex-1 overflow-hidden rounded-full bg-white/8">
                                        <div
                                            :class="[
                                                'h-full rounded-full',
                                                file.selected ? 'bg-accent' : 'bg-white/40',
                                            ]"
                                            :style="{ width: `${file.progress * 100}%` }"
                                        />
                                    </div>
                                    <span class="w-9 text-right text-xs text-muted tabular-nums">
                                        {{ formatPercent(file.progress) }}
                                    </span>
                                </div>
                            </template>
                        </div>
                    </div>
                </SettingsSection>

                <SettingsSection
                    id="peers"
                    bare
                    :title="$t('torrent.sections.peers')"
                    :description="$t('torrent.peersDescription')"
                >
                    <div :class="TABLE">
                        <p v-if="details.peers.length === 0" class="px-5 py-4 text-sm text-faint">
                            {{ $t('torrent.noPeers') }}
                        </p>
                        <div
                            v-else
                            class="grid grid-cols-[minmax(10rem,1.2fr)_minmax(8rem,1fr)_6rem_5.5rem_5.5rem_5rem_5rem_auto]"
                        >
                            <div :class="HEAD">{{ $t('torrent.columns.address') }}</div>
                            <div :class="HEAD">{{ $t('torrent.columns.client') }}</div>
                            <div :class="HEAD">{{ $t('torrent.columns.progress') }}</div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.down') }}
                            </div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.up') }}
                            </div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.received') }}
                            </div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.sent') }}
                            </div>
                            <div :class="HEAD">{{ $t('torrent.columns.flags') }}</div>
                            <template v-for="peer in details.peers" :key="peer.address">
                                <div :class="[ROW, 'truncate font-mono text-xs leading-5']">
                                    {{ peer.address }}
                                </div>
                                <div :class="[ROW, 'truncate text-muted']">
                                    {{ peer.client || '—' }}
                                </div>
                                <div :class="[ROW, 'text-muted tabular-nums']">
                                    {{ formatPercent(peer.progress) }}
                                </div>
                                <div
                                    :class="[
                                        ROW,
                                        'flex items-center justify-end gap-1 tabular-nums',
                                        peer.downloadSpeed < 1 && 'text-faint',
                                    ]"
                                >
                                    <ArrowDown :size="11" class="shrink-0" />
                                    {{ formatSpeed(peer.downloadSpeed) }}
                                </div>
                                <div
                                    :class="[
                                        ROW,
                                        'flex items-center justify-end gap-1 tabular-nums',
                                        peer.uploadSpeed < 1 && 'text-faint',
                                    ]"
                                >
                                    <ArrowUp :size="11" class="shrink-0" />
                                    {{ formatSpeed(peer.uploadSpeed) }}
                                </div>
                                <div :class="[ROW, 'text-right text-muted tabular-nums']">
                                    {{ formatBytes(peer.downloaded) }}
                                </div>
                                <div :class="[ROW, 'text-right text-muted tabular-nums']">
                                    {{ formatBytes(peer.uploaded) }}
                                </div>
                                <div :class="[ROW, 'flex items-center gap-1']">
                                    <span
                                        v-for="flag in FLAGS.filter((f) => peer.flags.includes(f))"
                                        :key="flag"
                                        :title="$t(`torrent.flagTitles.${flag}`)"
                                        class="rounded border border-white/12 px-1.5 text-[10px] leading-4 text-muted"
                                    >
                                        {{ $t(`torrent.flags.${flag}`) }}
                                    </span>
                                </div>
                            </template>
                        </div>
                    </div>
                </SettingsSection>

                <SettingsSection
                    id="trackers"
                    bare
                    :title="$t('torrent.sections.trackers')"
                    :description="$t('torrent.trackersDescription')"
                >
                    <div :class="TABLE">
                        <p
                            v-if="details.trackers.length === 0"
                            class="px-5 py-4 text-sm text-faint"
                        >
                            {{ $t('torrent.noTrackers') }}
                        </p>
                        <div v-else class="grid grid-cols-[1fr_6rem_6rem_9rem]">
                            <div :class="HEAD">{{ $t('torrent.columns.tracker') }}</div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.seeders') }}
                            </div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.leechers') }}
                            </div>
                            <div :class="[HEAD, 'text-right']">
                                {{ $t('torrent.columns.announced') }}
                            </div>
                            <template v-for="tracker in details.trackers" :key="tracker.url">
                                <div
                                    :class="[ROW, 'truncate font-mono text-xs leading-5']"
                                    :title="tracker.url"
                                >
                                    {{ tracker.url }}
                                </div>
                                <div :class="[ROW, 'text-right tabular-nums']">
                                    {{ tracker.seeders ?? '—' }}
                                </div>
                                <div :class="[ROW, 'text-right tabular-nums']">
                                    {{ tracker.leechers ?? '—' }}
                                </div>
                                <div :class="[ROW, 'text-right text-muted']">
                                    {{
                                        tracker.lastAnnounce
                                            ? formatRelativeDate(
                                                  new Date(tracker.lastAnnounce).toISOString()
                                              )
                                            : $t('torrent.waiting')
                                    }}
                                </div>
                            </template>
                        </div>
                    </div>
                </SettingsSection>
            </div>
        </div>
    </div>
</template>
