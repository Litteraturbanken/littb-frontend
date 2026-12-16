<script setup lang="ts">
import { computed, useId } from "vue"
import type { RouteLocationRaw } from "vue-router"
import { canonicalNuxtHref, isNuxtInternalHref } from "../../lib/internal-navigation"
import {
    librarySortDirection,
    type LibraryImprintYearTarget,
    type LibraryPaginationModel,
    type LibrarySortOption
} from "../../lib/library/component-models"
import type { RelevanceSortKey } from "~/lib/library/navigation"
import type { LibraryResponse } from "~/lib/library/page-results"
import type { LibraryResult } from "~/lib/library/view-model"
import LibraryPagination from "./LibraryPagination.vue"

const props = defineProps<{
    response: LibraryResponse
    sortOptions: readonly LibrarySortOption<RelevanceSortKey>[]
    sortReversed: boolean
    imprintYearTargets: readonly LibraryImprintYearTarget[]
    loading: boolean
    pagination: LibraryPaginationModel
}>()
const emit = defineEmits<{
    selectSort: [sort: RelevanceSortKey]
    selectPage: [page: number]
}>()

const imprintYearTargetsByYear = computed(
    () => new Map(props.imprintYearTargets.map(target => [target.year, target.to]))
)
const sortDirectionId = `library-all-sort-direction-${useId()}`

const titleLinkTruncation = "whitespace-nowrap overflow-hidden text-ellipsis"

function titleLinkClass(item: LibraryResult): string | undefined {
    if (!item.fullTitle) return undefined
    // With a media-type label the wrapper owns the width, so the title shrinks
    // and the label stays visible beside it.
    return item.mediaTypeLabel
        ? `min-w-0 ${titleLinkTruncation}`
        : `block max-w-[calc(100vw-2rem)] lg:max-w-[32rem] ${titleLinkTruncation}`
}

function hasImprintYearTarget(year: string): boolean {
    return imprintYearTargetsByYear.value.has(year)
}

function imprintYearTo(year: string): RouteLocationRaw {
    return imprintYearTargetsByYear.value.get(year)!
}
</script>

<template>
    <div class="result relevance pl-0 lg:ml-3 w-full lg:w-auto">
        <div class="text-base">
            <div class="inline-block sc mr-2">Sortera:</div>
            <ul class="part_header top_header mb-4 inline-block">
                <li v-for="item in sortOptions" :key="item.key" class="inline-block sc">
                    <NuxtLink
                        v-slot="{ href }"
                        custom
                        no-prefetch
                        :to="item.to"
                    ><a
                        :href="href || ''"
                        class="sort_item"
                        :class="{ active: item.active }"
                        :data-library-sort="item.key"
                        :aria-current="item.active ? 'true' : undefined"
                        :aria-describedby="item.active ? `${sortDirectionId}-${item.key}` : undefined"
                        @click.prevent="emit('selectSort', item.key)"
                        >{{ item.label }}</a
                    ></NuxtLink>
                    <template v-if="item.active"
                        ><span :id="`${sortDirectionId}-${item.key}`" class="sr-only"
                            >Aktiv sortering, {{ librarySortDirection("all", item.key, sortReversed) }}</span
                        >{{ " "
                        }}<i
                            aria-hidden="true"
                            class="fa"
                            :class="sortReversed ? 'fa-caret-up' : 'fa-caret-down'"
                        />
                    </template>
                </li>
            </ul>
        </div>
        <div
            v-if="loading"
            data-library-loading
            role="status"
            class="flex justify-center items-center spinner_row ng-fade transition duration-200 h-0"
        >
            <span class="sr-only">Laddar resultat</span>
            <i aria-hidden="true" class="spinner fa fa-spinner fa-pulse" />
        </div>
        <div v-if="!loading || response.data.length">
            <div v-if="response.failed" data-library-error role="alert">Ett fel uppstod.</div>
            <div v-else-if="!response.data.length" data-library-empty class="pb-4">
                Inga träffar.
            </div>
            <table v-else class="w-full -ml-4">
                <tbody>
                    <tr
                        v-for="(item, index) in response.data"
                        :key="`${item.index}:${item.primaryHref}:${index}`"
                        data-library-result
                        class="lg:table-row flex flex-col justify-between pb-2 lg:pb-0 -ml-2 hover:bg-gray-300 hover:bg-opacity-80 transition-colors duration-150"
                    >
                        <td class="lg:text-right lg:table-cell lg:w-px">
                            <span class="sc primarycolor whitespace-nowrap text-base">{{
                                item.sourceLabel
                            }}</span>
                        </td>
                        <td class="order-2 min-w-0">
                            <div
                                :class="
                                    item.mediaTypeLabel
                                        ? 'flex items-baseline max-w-[calc(100vw-2rem)] lg:max-w-[32rem]'
                                        : undefined
                                "
                            >
                                <span v-if="!item.primaryHref">{{ item.primaryLabel }}</span>
                                <a
                                    v-else-if="item.download || !isNuxtInternalHref(item.primaryHref)"
                                    :href="item.primaryHref"
                                    :download="item.download || undefined"
                                    :data-library-author-name="item.index === 'author' || undefined"
                                    :data-library-result-title="item.fullTitle ? '' : undefined"
                                    :title="
                                        item.fullTitle && item.fullTitle !== item.primaryLabel
                                            ? item.fullTitle
                                            : undefined
                                    "
                                    :class="titleLinkClass(item)"
                                >
                                    <template v-if="item.index === 'author'">
                                        <span class="surname">{{ item.authorSurname }}</span
                                        ><span v-if="item.authorGivenNames">,</span>
                                        {{ item.authorGivenNames }}
                                        <span
                                            v-if="item.mobileYearLabel"
                                            data-library-author-mobile-years
                                            class="lg:hidden"
                                            >{{ item.mobileYearLabel }}</span
                                        >
                                    </template>
                                    <template v-else>{{ item.primaryLabel }}</template>
                                </a>
                                <NuxtLink
                                    v-else
                                    :to="canonicalNuxtHref(item.primaryHref)"
                                    :data-library-author-name="item.index === 'author' || undefined"
                                    :data-library-result-title="item.fullTitle ? '' : undefined"
                                    :title="
                                        item.fullTitle && item.fullTitle !== item.primaryLabel
                                            ? item.fullTitle
                                            : undefined
                                    "
                                    :class="titleLinkClass(item)"
                                >
                                    <template v-if="item.index === 'author'">
                                        <span class="surname">{{ item.authorSurname }}</span
                                        ><span v-if="item.authorGivenNames">,</span>
                                        {{ item.authorGivenNames }}
                                        <span
                                            v-if="item.mobileYearLabel"
                                            data-library-author-mobile-years
                                            class="lg:hidden"
                                            >{{ item.mobileYearLabel }}</span
                                        >
                                    </template>
                                    <template v-else>{{ item.primaryLabel }}</template>
                                </NuxtLink>
                                <span
                                    v-if="item.mediaTypeLabel"
                                    data-library-media-type
                                    class="text-xs sc shrink-0 whitespace-nowrap ml-1"
                                    >(<span class="text-primary">{{ item.mediaTypeLabel }}</span>)</span
                                >
                            </div>
                            <ul v-if="item.highlights.length" class="highlight list-none p-0 m-0 sm:overflow-hidden">
                                <li
                                    v-for="(fragment, fragmentIndex) in item.highlights"
                                    :key="fragmentIndex"
                                    data-library-highlight
                                    class="text-xs leading-[1.875] relative z-10 sm:whitespace-nowrap"
                                >
                                    {{ "”… "
                                    }}<template
                                        v-for="(segment, segmentIndex) in fragment.segments"
                                        :key="segmentIndex"
                                        ><em
                                            v-if="segment.hit"
                                            data-library-highlight-hit
                                            class="hit"
                                            >{{ segment.text }}</em
                                        ><template v-else>{{ segment.text }}</template></template
                                    >{{ " …”" }}
                                </li>
                            </ul>
                        </td>
                        <td
                            class="lg:text-right hidden lg:table-cell text-base w-28 whitespace-nowrap"
                        >
                            <NuxtLink
                                v-if="
                                    item.index !== 'author' &&
                                    hasImprintYearTarget(item.yearLabel)
                                "
                                data-library-imprint-year
                                class="text-current"
                                :to="imprintYearTo(item.yearLabel)"
                                >{{ item.yearLabel }}</NuxtLink
                            ><template v-else>{{ item.yearLabel }}</template>
                        </td>
                        <td
                            class="lg:text-right lg:uppercase lg:text-sm lg:pl-4 order-1 lg:max-w-40"
                        >
                            <NuxtLink
                                v-if="item.authorHref"
                                :to="canonicalNuxtHref(item.authorHref)"
                                >{{ item.secondaryAuthor }}</NuxtLink
                            >
                            <span v-else class="text-gray-800">{{ item.secondaryAuthor }}</span>
                            <span
                                v-if="item.authorContribution"
                                data-library-author-contribution
                                class="text-gray-600 text-xs"
                                >&nbsp;{{ item.authorContribution }}</span
                            >
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <LibraryPagination
            v-if="pagination.pageCount > 1"
            :model="pagination"
            fit-container
            @select-page="emit('selectPage', $event)"
        />
    </div>
</template>
